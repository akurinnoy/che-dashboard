/*
 * Copyright (c) 2018-2025 Red Hat, Inc.
 * This program and the accompanying materials are made
 * available under the terms of the Eclipse Public License 2.0
 * which is available at https://www.eclipse.org/legal/epl-2.0/
 *
 * SPDX-License-Identifier: EPL-2.0
 *
 * Contributors:
 *   Red Hat, Inc. - initial API and implementation
 */

import { Alert, AlertVariant, Button } from '@patternfly/react-core';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { loadXterm, type XtermBundle } from '@/components/AgentSpace/SandboxTerminal/loadXterm';
import type { ExecCommand, ExecDenialCode } from '@/services/agentSpace/execProtocol';
import { type ExecConnection, openExecConnection } from '@/services/agentSpace/execWebSocket';

/**
 * The largest PTY output buffered while the lazily-loaded terminal does not
 * exist yet. Beyond it the oldest chunks are dropped: a terminal that mounts
 * late shows the newest output, and an unbounded buffer cannot grow while
 * the terminal is missing.
 */
const MAX_PENDING_OUTPUT_BYTES = 256 * 1024;

/**
 * v1 terminal design notes:
 *
 * - Every connection starts an ephemeral PTY inside the sandbox. The session
 *   ends when the connection closes, and reconnecting starts a fresh PTY; the
 *   scrollback of the previous session is not preserved.
 * - Persisting sessions across reconnects (for example by attaching to a
 *   terminal multiplexer running in the sandbox image) is deferred. The attach
 *   mechanism is owned by the sandbox image, not by the dashboard.
 * - Concurrent-session semantics (a pause-agent affordance and a read-only
 *   observation mode) are tracked as follow-up work.
 * - The authentication and authorization path of the exec endpoint has not
 *   been security-reviewed yet; that review is known-open.
 */

export type SandboxTerminalState =
  | 'connecting'
  | 'ready'
  | 'provisioning'
  | 'denied'
  | 'unavailable'
  | 'stopped'
  | 'not-found'
  | 'session-limit'
  | 'unauthenticated'
  | 'token-expired'
  | 'closed'
  | 'error';

export interface SandboxTerminalProps {
  namespace: string;
  agentName: string;
  command: ExecCommand;
}

type XtermTerminal = InstanceType<XtermBundle['Terminal']>;
type XtermFitAddon = InstanceType<XtermBundle['FitAddon']>;
type XtermTheme = NonNullable<XtermTerminal['options']['theme']>;

/** xterm palette derived from the PatternFly light theme colors. */
export const LIGHT_TERMINAL_THEME: XtermTheme = {
  background: '#ffffff',
  foreground: '#151515',
  cursor: '#0066cc',
  cursorAccent: '#ffffff',
  selectionBackground: '#bee1f4',
  black: '#151515',
  red: '#c9190b',
  green: '#3e8635',
  yellow: '#f0ab00',
  blue: '#0066cc',
  magenta: '#8476d1',
  cyan: '#007d7c',
  white: '#f0f0f0',
  brightBlack: '#6a6e73',
  brightRed: '#ee0000',
  brightGreen: '#92d400',
  brightYellow: '#ec7a08',
  brightBlue: '#73bcf7',
  brightMagenta: '#bcabff',
  brightCyan: '#63d6d3',
  brightWhite: '#ffffff',
};

/** xterm palette derived from the PatternFly dark theme colors. */
export const DARK_TERMINAL_THEME: XtermTheme = {
  background: '#1b1d21',
  foreground: '#f0f0f0',
  cursor: '#92c5ff',
  cursorAccent: '#1b1d21',
  selectionBackground: '#2f4c8f',
  black: '#151515',
  red: '#ff7d72',
  green: '#69be2a',
  yellow: '#f9e67f',
  blue: '#53b6ff',
  magenta: '#bcabff',
  cyan: '#71d3e1',
  white: '#f0f0f0',
  brightBlack: '#9c9ca4',
  brightRed: '#fe5e53',
  brightGreen: '#7ee0a7',
  brightYellow: '#fecb00',
  brightBlue: '#92c5ff',
  brightMagenta: '#cbc1f8',
  brightCyan: '#8ae9e8',
  brightWhite: '#ffffff',
};

/**
 * Maps every backend denial code to the terminal state it renders. Kept
 * exhaustive against the wire protocol so a new code cannot slip in silently.
 */
const DENIAL_STATE: Record<ExecDenialCode, SandboxTerminalState> = {
  unauthenticated: 'unauthenticated',
  'origin-rejected': 'error',
  'subprotocol-rejected': 'error',
  'agent-sandbox-disabled': 'unavailable',
  'invalid-request': 'error',
  'client-target-refused': 'error',
  'still-provisioning': 'provisioning',
  'sandbox-not-found': 'not-found',
  forbidden: 'denied',
  'sandbox-stopped': 'stopped',
  'supervisor-target-refused': 'error',
  'label-mismatch-refused': 'error',
  'exec-webhook-unavailable': 'unavailable',
  'session-limit-reached': 'session-limit',
  'idle-timeout': 'closed',
  'token-expired': 'token-expired',
  'sandbox-target-changed': 'closed',
  'internal-error': 'error',
};

/**
 * Resolves the state for a denial code, falling back to the generic error
 * state for codes the frontend does not know yet. The fallback is the live
 * path on backend/frontend skew: the exec client passes unknown codes
 * through, so an unrecognized denial always surfaces instead of leaving the
 * terminal stuck connecting.
 */
function denialState(code: string): SandboxTerminalState {
  return DENIAL_STATE[code as ExecDenialCode] ?? 'error';
}

interface SandboxTerminalNotice {
  variant: AlertVariant;
  title: string;
}

const STATE_NOTICES: Record<Exclude<SandboxTerminalState, 'ready'>, SandboxTerminalNotice> = {
  connecting: {
    variant: AlertVariant.info,
    title: 'Connecting to the agent sandbox...',
  },
  provisioning: {
    variant: AlertVariant.info,
    title: 'The agent sandbox is still provisioning. Wait for the agent to start and try again.',
  },
  denied: {
    variant: AlertVariant.danger,
    title: 'You do not have permission to open a terminal in this agent sandbox.',
  },
  unavailable: {
    variant: AlertVariant.warning,
    title: 'The sandbox terminal service is currently unavailable. Try again later.',
  },
  stopped: {
    variant: AlertVariant.warning,
    title: 'The agent sandbox is stopped. Start the agent before opening a terminal.',
  },
  'not-found': {
    variant: AlertVariant.danger,
    title: 'The agent sandbox was not found. It may have been deleted.',
  },
  'session-limit': {
    variant: AlertVariant.warning,
    title:
      'You have reached the maximum number of open terminal sessions. Close a terminal in another tab or window and try again.',
  },
  /*
   * gateway-bridge: `unauthenticated` and `token-expired` render distinct
   * notices, but the backend still conflates them at connect time — an
   * expired token is denied `unauthenticated` there, and `token-expired`
   * is only emitted at teardown, so the split state is currently
   * unreachable on a fresh connection. Reunifying the backend mapping is
   * deferred to the real gateway session-bridge work.
   */
  unauthenticated: {
    variant: AlertVariant.danger,
    title:
      'The agent terminal is not available yet — the gateway session bridge is pending. Contact your administrator or use the IDE terminal.',
  },
  'token-expired': {
    variant: AlertVariant.warning,
    title: 'Your session has expired. Reload the page and try again.',
  },
  closed: {
    variant: AlertVariant.info,
    title: 'The terminal session has ended.',
  },
  error: {
    variant: AlertVariant.danger,
    title: 'The terminal session failed unexpectedly. Try reconnecting.',
  },
};

const NOTICE_COPY: Record<ExecCommand, string> = {
  shell:
    "This terminal is a plain shell in the agent's sandbox. It is not the agent's supervised domain.",
  agent: 'This is the agent harness interface running in the sandbox.',
};

const CONTAINER_ARIA_LABEL: Record<ExecCommand, string> = {
  shell: 'Agent sandbox terminal',
  agent: 'Agent harness terminal',
};

function isDarkTheme(): boolean {
  return document.documentElement.classList.contains('pf-v6-theme-dark');
}

const SandboxTerminal: React.FunctionComponent<SandboxTerminalProps> = ({
  namespace,
  agentName,
  command,
}) => {
  const [state, setState] = useState<SandboxTerminalState>('connecting');
  const [reconnectCounter, setReconnectCounter] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const connectionRef = useRef<ExecConnection | null>(null);
  const terminalRef = useRef<XtermTerminal | null>(null);
  const fitAddonRef = useRef<XtermFitAddon | null>(null);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);
  const themeObserverRef = useRef<MutationObserver | null>(null);
  // True only while the current connection's PTY can still accept input and
  // resize events. Flipped off as soon as the session ends, so keystrokes
  // into the still-mounted terminal (kept for scrollback) do nothing.
  const sessionLiveRef = useRef(false);
  // PTY output that arrived before the lazily-loaded terminal existed. The
  // buffer belongs to the current connection: it is reset whenever a new
  // connection opens, so a fresh session never flushes stale frames. Its
  // total size is capped: while the terminal is missing nothing drains the
  // buffer, so the oldest chunks are dropped beyond the cap.
  const pendingOutputRef = useRef<string[]>([]);
  const pendingOutputBytesRef = useRef(0);

  const fitAndNotify = useCallback(() => {
    const terminal = terminalRef.current;
    const fitAddon = fitAddonRef.current;
    if (!terminal || !fitAddon) {
      return;
    }
    fitAddon.fit();
    if (sessionLiveRef.current) {
      connectionRef.current?.sendResize(terminal.cols, terminal.rows);
    }
  }, []);

  const disposeTerminal = useCallback(() => {
    themeObserverRef.current?.disconnect();
    themeObserverRef.current = null;
    window.removeEventListener('resize', fitAndNotify);
    resizeObserverRef.current?.disconnect();
    resizeObserverRef.current = null;
    fitAddonRef.current?.dispose();
    fitAddonRef.current = null;
    terminalRef.current?.dispose();
    terminalRef.current = null;
  }, [fitAndNotify]);

  // Opens the exec connection for the current sandbox. Re-runs (closing the
  // previous connection and terminal) whenever the target changes or the user
  // reconnects; each run is a fresh ephemeral PTY.
  useEffect(() => {
    disposeTerminal();
    setState('connecting');
    sessionLiveRef.current = false;
    pendingOutputRef.current = [];
    pendingOutputBytesRef.current = 0;
    let active = true;
    const connection = openExecConnection(namespace, agentName, command, {
      onOpen: () => {
        if (active) {
          sessionLiveRef.current = true;
          setState('ready');
        }
      },
      onOutput: (data: string) => {
        // Frames already in flight from a superseded connection must not
        // leak into the fresh terminal or its pending-output buffer.
        if (!active) {
          return;
        }
        const terminal = terminalRef.current;
        if (terminal) {
          terminal.write(data);
        } else {
          // The xterm chunk loads lazily after the first open; hold early
          // PTY output (prompt, MOTD) until the terminal exists. Past the
          // cap the oldest chunks are dropped — the newest output is what
          // a late-mounting terminal needs, and nothing drains the buffer
          // while the terminal is missing.
          pendingOutputRef.current.push(data);
          pendingOutputBytesRef.current += data.length;
          while (
            pendingOutputBytesRef.current > MAX_PENDING_OUTPUT_BYTES &&
            pendingOutputRef.current.length > 1
          ) {
            const dropped = pendingOutputRef.current.shift();
            pendingOutputBytesRef.current -= dropped?.length ?? 0;
          }
        }
      },
      onError: (code: string) => {
        if (active) {
          sessionLiveRef.current = false;
          setState(denialState(code));
        }
      },
      onExit: () => {
        if (active) {
          sessionLiveRef.current = false;
          setState(prevState =>
            prevState === 'connecting' || prevState === 'ready' ? 'closed' : prevState,
          );
        }
      },
      onClose: () => {
        if (active) {
          sessionLiveRef.current = false;
          setState(prevState =>
            prevState === 'connecting' || prevState === 'ready' ? 'closed' : prevState,
          );
        }
      },
    });
    connectionRef.current = connection;
    return () => {
      active = false;
      sessionLiveRef.current = false;
      connection.close();
      connectionRef.current = null;
      disposeTerminal();
    };
  }, [namespace, agentName, command, reconnectCounter, disposeTerminal]);

  // Loads xterm only after the first successful open, so users who never open
  // the terminal tab never download the asynchronous xterm chunk.
  useEffect(() => {
    if (state !== 'ready' || terminalRef.current) {
      return;
    }
    const element = containerRef.current;
    if (!element) {
      return;
    }
    let active = true;
    loadXterm()
      .then((bundle: XtermBundle) => {
        if (!active || terminalRef.current) {
          return;
        }
        const terminal = new bundle.Terminal({
          cursorBlink: true,
          theme: isDarkTheme() ? DARK_TERMINAL_THEME : LIGHT_TERMINAL_THEME,
        });
        terminal.open(element);
        const fitAddon = new bundle.FitAddon();
        terminal.loadAddon(fitAddon);
        terminal.onData(data => {
          if (sessionLiveRef.current) {
            connectionRef.current?.sendInput(data);
          }
        });
        terminal.focus();
        terminalRef.current = terminal;
        fitAddonRef.current = fitAddon;

        // Flush PTY output that arrived while the terminal did not exist
        // yet, then let subsequent frames write directly.
        const pendingOutput = pendingOutputRef.current;
        pendingOutputRef.current = [];
        pendingOutputBytesRef.current = 0;
        pendingOutput.forEach(chunk => terminal.write(chunk));

        const resizeObserver = new ResizeObserver(() => fitAndNotify());
        resizeObserver.observe(element);
        resizeObserverRef.current = resizeObserver;
        window.addEventListener('resize', fitAndNotify);

        const themeObserver = new MutationObserver(() => {
          terminal.options.theme = isDarkTheme() ? DARK_TERMINAL_THEME : LIGHT_TERMINAL_THEME;
        });
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['class'],
        });
        themeObserverRef.current = themeObserver;

        fitAndNotify();
      })
      .catch(() => {
        // A failed xterm chunk download must surface as the error state
        // (alert + Reconnect), never a silent blank terminal — and the
        // connection must not survive it: no terminal will ever consume
        // its output again, and its pending buffer would grow unbounded.
        if (active) {
          connectionRef.current?.close();
          connectionRef.current = null;
          sessionLiveRef.current = false;
          setState('error');
        }
      });
    return () => {
      active = false;
    };
  }, [state, reconnectCounter, fitAndNotify]);

  const reconnectable = state === 'closed' || state === 'error';

  return (
    <div>
      <p data-testid="sandbox-terminal-notice">{NOTICE_COPY[command]}</p>
      {state !== 'ready' && (
        <Alert
          data-testid="sandbox-terminal-state"
          isInline
          title={STATE_NOTICES[state].title}
          variant={STATE_NOTICES[state].variant}
        />
      )}
      {reconnectable && (
        <Button
          data-testid="sandbox-terminal-reconnect"
          onClick={() => setReconnectCounter(counter => counter + 1)}
        >
          Reconnect
        </Button>
      )}
      <div
        ref={containerRef}
        aria-label={CONTAINER_ARIA_LABEL[command]}
        data-testid="sandbox-terminal-container"
        role="region"
        tabIndex={0}
      />
    </div>
  );
};

export default SandboxTerminal;
