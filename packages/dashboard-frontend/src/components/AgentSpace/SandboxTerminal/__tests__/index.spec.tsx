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

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import SandboxTerminal, {
  DARK_TERMINAL_THEME,
  LIGHT_TERMINAL_THEME,
} from '@/components/AgentSpace/SandboxTerminal';
import { loadXterm } from '@/components/AgentSpace/SandboxTerminal/loadXterm';
import type { ExecCommand, ExecDenialCode } from '@/services/agentSpace/execProtocol';
import type { ExecConnectionCallbacks } from '@/services/agentSpace/execWebSocket';
import { openExecConnection } from '@/services/agentSpace/execWebSocket';

const mockOpenExecConnection = openExecConnection as jest.Mock;
const mockLoadXterm = loadXterm as jest.Mock;

interface MockConnection {
  sendInput: jest.Mock;
  sendResize: jest.Mock;
  close: jest.Mock;
}

interface CapturedConnectionCall {
  namespace: string;
  agentName: string;
  command: ExecCommand;
  callbacks: ExecConnectionCallbacks;
}

const mockConnections: MockConnection[] = [];
const mockCapturedCalls: CapturedConnectionCall[] = [];

jest.mock('@/services/agentSpace/execWebSocket', () => ({
  openExecConnection: jest.fn(
    (
      namespace: string,
      agentName: string,
      command: ExecCommand,
      callbacks: ExecConnectionCallbacks,
    ) => {
      mockCapturedCalls.push({ namespace, agentName, command, callbacks });
      const connection: MockConnection = {
        sendInput: jest.fn(),
        sendResize: jest.fn(),
        close: jest.fn(),
      };
      mockConnections.push(connection);
      return connection;
    },
  ),
}));

class MockTerminal {
  static instances: MockTerminal[] = [];

  open = jest.fn();
  write = jest.fn();
  dispose = jest.fn();
  focus = jest.fn();
  loadAddon = jest.fn();
  onData = jest.fn((listener: (data: string) => void) => {
    this.dataListeners.push(listener);
    return { dispose: jest.fn() };
  });

  cols = 80;
  rows = 24;
  options: { theme?: Record<string, string> } = {};

  private readonly dataListeners: Array<(data: string) => void> = [];

  constructor(options: { theme?: Record<string, string> }) {
    this.options = options;
    MockTerminal.instances.push(this);
  }

  emitData(data: string): void {
    this.dataListeners.forEach(listener => listener(data));
  }
}

class MockFitAddon {
  static instances: MockFitAddon[] = [];

  fit = jest.fn();
  dispose = jest.fn();

  constructor() {
    MockFitAddon.instances.push(this);
  }
}

jest.mock('@/components/AgentSpace/SandboxTerminal/loadXterm', () => ({
  loadXterm: jest.fn(() => Promise.resolve({ Terminal: MockTerminal, FitAddon: MockFitAddon })),
}));

class ResizeObserverStub {
  static instances: ResizeObserverStub[] = [];

  observe = jest.fn();
  unobserve = jest.fn();
  disconnect = jest.fn();
  trigger = jest.fn(() => {
    this.callback([], this as unknown as ResizeObserver);
  });

  constructor(private readonly callback: ResizeObserverCallback) {
    ResizeObserverStub.instances.push(this);
  }
}

Object.defineProperty(globalThis, 'ResizeObserver', {
  configurable: true,
  writable: true,
  value: ResizeObserverStub,
});

function renderTerminal(command: ExecCommand = 'shell') {
  return render(
    <SandboxTerminal namespace="test-namespace" agentName="test-agent" command={command} />,
  );
}

function currentCallbacks(): ExecConnectionCallbacks {
  const call = mockCapturedCalls[mockCapturedCalls.length - 1];
  if (!call) {
    throw new Error('no exec connection was opened');
  }
  return call.callbacks;
}

function currentConnection(): MockConnection {
  const connection = mockConnections[mockConnections.length - 1];
  if (!connection) {
    throw new Error('no exec connection was opened');
  }
  return connection;
}

function currentTerminal(): MockTerminal {
  const terminal = MockTerminal.instances[MockTerminal.instances.length - 1];
  if (!terminal) {
    throw new Error('no terminal was created');
  }
  return terminal;
}

function currentFitAddon(): MockFitAddon {
  const fitAddon = MockFitAddon.instances[MockFitAddon.instances.length - 1];
  if (!fitAddon) {
    throw new Error('no fit addon was created');
  }
  return fitAddon;
}

function currentResizeObserver(): ResizeObserverStub {
  const observer = ResizeObserverStub.instances[ResizeObserverStub.instances.length - 1];
  if (!observer) {
    throw new Error('no resize observer was created');
  }
  return observer;
}

/** Opens the current session and waits until the terminal is mounted. */
async function openSession(): Promise<void> {
  await act(async () => {
    currentCallbacks().onOpen();
  });
  await waitFor(() => expect(MockTerminal.instances.length).toBeGreaterThan(0));
}

describe('SandboxTerminal', () => {
  beforeEach(() => {
    mockConnections.length = 0;
    mockCapturedCalls.length = 0;
    MockTerminal.instances.length = 0;
    MockFitAddon.instances.length = 0;
    ResizeObserverStub.instances.length = 0;
    jest.clearAllMocks();
    document.documentElement.classList.remove('pf-v6-theme-dark');
  });

  test('renders the connecting state before the session opens', () => {
    renderTerminal();

    expect(mockOpenExecConnection).toHaveBeenCalledTimes(1);
    expect(mockOpenExecConnection).toHaveBeenCalledWith(
      'test-namespace',
      'test-agent',
      'shell',
      expect.anything(),
    );
    expect(screen.getByTestId('sandbox-terminal-state')).toHaveTextContent('Connecting');
    expect(mockLoadXterm).not.toHaveBeenCalled();
  });

  test('mounts the terminal into the container after the session opens', async () => {
    renderTerminal();
    await openSession();

    const terminal = currentTerminal();
    const container = screen.getByTestId('sandbox-terminal-container');
    expect(terminal.open).toHaveBeenCalledWith(container);
    expect(terminal.loadAddon).toHaveBeenCalledWith(currentFitAddon());
    expect(screen.queryByTestId('sandbox-terminal-state')).not.toBeInTheDocument();
  });

  test('writes process output to the terminal', async () => {
    renderTerminal();
    await openSession();

    await act(async () => {
      currentCallbacks().onOutput('hello from the sandbox');
    });

    expect(currentTerminal().write).toHaveBeenCalledWith('hello from the sandbox');
  });

  test('writes output that arrived before the terminal was mounted', async () => {
    let resolveBundle:
      | ((bundle: { Terminal: typeof MockTerminal; FitAddon: typeof MockFitAddon }) => void)
      | undefined;
    mockLoadXterm.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveBundle = resolve;
        }),
    );

    renderTerminal();
    await act(async () => {
      currentCallbacks().onOpen();
    });
    await act(async () => {
      currentCallbacks().onOutput('early prompt');
    });

    await act(async () => {
      resolveBundle?.({ Terminal: MockTerminal, FitAddon: MockFitAddon });
    });

    await waitFor(() => expect(MockTerminal.instances.length).toBeGreaterThan(0));
    expect(currentTerminal().write).toHaveBeenCalledWith('early prompt');

    await act(async () => {
      currentCallbacks().onOutput('late output');
    });
    expect(currentTerminal().write).toHaveBeenCalledWith('late output');
  });

  test('renders the error state with a reconnect button when loading xterm fails', async () => {
    mockLoadXterm.mockRejectedValueOnce(new Error('chunk download failed'));

    renderTerminal();
    await act(async () => {
      currentCallbacks().onOpen();
    });

    await waitFor(() =>
      expect(screen.getByTestId('sandbox-terminal-state')).toHaveTextContent('failed unexpectedly'),
    );
    expect(screen.getByTestId('sandbox-terminal-reconnect')).toBeInTheDocument();
    expect(MockTerminal.instances).toHaveLength(0);
    // A failed chunk download must not leave a live connection behind:
    // nothing consumes its output anymore.
    expect(currentConnection().close).toHaveBeenCalledTimes(1);
  });

  test('caps the pending output buffered while the terminal has not mounted', async () => {
    let resolveBundle:
      | ((bundle: { Terminal: typeof MockTerminal; FitAddon: typeof MockFitAddon }) => void)
      | undefined;
    mockLoadXterm.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveBundle = resolve;
        }),
    );

    renderTerminal();
    await act(async () => {
      currentCallbacks().onOpen();
    });

    const chunkA = 'a'.repeat(100 * 1024);
    const chunkB = 'b'.repeat(100 * 1024);
    const chunkC = 'c'.repeat(100 * 1024);
    await act(async () => {
      currentCallbacks().onOutput(chunkA);
      currentCallbacks().onOutput(chunkB);
      currentCallbacks().onOutput(chunkC);
    });

    await act(async () => {
      resolveBundle?.({ Terminal: MockTerminal, FitAddon: MockFitAddon });
    });
    await waitFor(() => expect(MockTerminal.instances.length).toBeGreaterThan(0));

    const terminal = currentTerminal();
    // 300 KiB were buffered while the terminal did not exist; only the
    // newest ~256 KiB survive, so the earliest chunk is dropped.
    expect(terminal.write).toHaveBeenCalledWith(chunkB);
    expect(terminal.write).toHaveBeenCalledWith(chunkC);
    expect(terminal.write).not.toHaveBeenCalledWith(chunkA);
  });

  test.each<[ExecDenialCode, string]>([
    ['still-provisioning', 'still provisioning'],
    ['forbidden', 'permission'],
    ['exec-webhook-unavailable', 'currently unavailable'],
    ['agent-sandbox-disabled', 'currently unavailable'],
    ['sandbox-stopped', 'is stopped'],
    ['sandbox-not-found', 'was not found'],
    ['session-limit-reached', 'maximum number of open terminal sessions'],
    ['unauthenticated', 'not available yet'],
    ['token-expired', 'Your session has expired'],
    ['idle-timeout', 'has ended'],
    ['sandbox-target-changed', 'has ended'],
    ['origin-rejected', 'failed unexpectedly'],
    ['subprotocol-rejected', 'failed unexpectedly'],
    ['invalid-request', 'failed unexpectedly'],
    ['client-target-refused', 'failed unexpectedly'],
    ['supervisor-target-refused', 'failed unexpectedly'],
    ['label-mismatch-refused', 'failed unexpectedly'],
    ['internal-error', 'failed unexpectedly'],
  ])('renders a distinct state for the %s denial', (code: ExecDenialCode, expected: string) => {
    const { unmount } = renderTerminal();

    act(() => {
      currentCallbacks().onError(code, 'denied by the backend');
    });

    expect(screen.getByTestId('sandbox-terminal-state')).toHaveTextContent(expected);
    unmount();
  });

  test('states plainly that the agent terminal is unavailable when unauthenticated', () => {
    renderTerminal();

    act(() => {
      currentCallbacks().onError('unauthenticated', 'connection refused');
    });

    const alert = screen.getByTestId('sandbox-terminal-state');
    expect(alert.className).toContain('pf-m-danger');
    expect(alert).toHaveTextContent(
      'The agent terminal is not available yet — the gateway session bridge is pending. Contact your administrator or use the IDE terminal.',
    );
    // a reload cannot fix this state: no reconnect affordance is offered
    expect(screen.queryByTestId('sandbox-terminal-reconnect')).not.toBeInTheDocument();
    expect(screen.getByTestId('sandbox-terminal-notice')).toHaveTextContent(
      "This terminal is a plain shell in the agent's sandbox. It is not the agent's supervised domain.",
    );
  });

  test('renders the reload guidance when the session token expires', () => {
    renderTerminal();

    act(() => {
      currentCallbacks().onError('token-expired', 'session expired');
    });

    const alert = screen.getByTestId('sandbox-terminal-state');
    expect(alert.className).toContain('pf-m-warning');
    expect(alert).toHaveTextContent('Your session has expired. Reload the page and try again.');
    expect(screen.queryByTestId('sandbox-terminal-reconnect')).not.toBeInTheDocument();
  });

  test('falls back to the error state for an unknown denial code', () => {
    renderTerminal();

    act(() => {
      currentCallbacks().onError('unknown-future-code', 'unknown code');
    });

    expect(screen.getByTestId('sandbox-terminal-state')).toHaveTextContent('failed unexpectedly');
  });

  test('shows the closed state when the connection drops', () => {
    renderTerminal();

    act(() => {
      currentCallbacks().onClose();
    });

    expect(screen.getByTestId('sandbox-terminal-state')).toHaveTextContent('has ended');
    expect(screen.getByTestId('sandbox-terminal-reconnect')).toBeInTheDocument();
  });

  test('keeps the more specific denial state when the connection closes afterwards', () => {
    renderTerminal();

    act(() => {
      currentCallbacks().onError('forbidden', 'no access');
      currentCallbacks().onClose();
    });

    expect(screen.getByTestId('sandbox-terminal-state')).toHaveTextContent('permission');
    expect(screen.queryByTestId('sandbox-terminal-reconnect')).not.toBeInTheDocument();
  });

  test('reconnects through a fresh connection after the session exits', async () => {
    renderTerminal();
    await openSession();

    const firstTerminal = currentTerminal();
    const firstConnection = currentConnection();

    act(() => {
      currentCallbacks().onExit(0);
    });

    expect(screen.getByTestId('sandbox-terminal-state')).toHaveTextContent('has ended');
    expect(screen.getByTestId('sandbox-terminal-reconnect')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('sandbox-terminal-reconnect'));

    expect(firstConnection.close).toHaveBeenCalled();
    expect(firstTerminal.dispose).toHaveBeenCalled();
    expect(mockOpenExecConnection).toHaveBeenCalledTimes(2);

    await openSession();

    expect(MockTerminal.instances.length).toBe(2);
    expect(currentTerminal()).not.toBe(firstTerminal);
    expect(currentConnection()).not.toBe(firstConnection);
    expect(screen.queryByTestId('sandbox-terminal-state')).not.toBeInTheDocument();
  });

  test('ignores output frames from the superseded connection after reconnecting', async () => {
    renderTerminal();
    await openSession();

    const firstCallbacks = currentCallbacks();
    const firstTerminal = currentTerminal();

    act(() => {
      firstCallbacks.onExit(0);
    });

    fireEvent.click(screen.getByTestId('sandbox-terminal-reconnect'));
    await openSession();

    const secondTerminal = currentTerminal();
    expect(secondTerminal).not.toBe(firstTerminal);

    await act(async () => {
      firstCallbacks.onOutput('stale frame from the first connection');
    });

    expect(secondTerminal.write).not.toHaveBeenCalledWith('stale frame from the first connection');
  });

  test('reconnects from the error state without a mounted terminal', async () => {
    renderTerminal();

    act(() => {
      currentCallbacks().onError('internal-error', 'boom');
    });

    expect(screen.getByTestId('sandbox-terminal-reconnect')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('sandbox-terminal-reconnect'));

    expect(mockOpenExecConnection).toHaveBeenCalledTimes(2);
    await openSession();
    expect(screen.queryByTestId('sandbox-terminal-state')).not.toBeInTheDocument();
  });

  test('fits and reports the terminal size when the container resizes', async () => {
    renderTerminal();
    await openSession();

    const terminal = currentTerminal();
    terminal.cols = 120;
    terminal.rows = 35;

    act(() => {
      currentResizeObserver().trigger();
    });

    expect(currentFitAddon().fit).toHaveBeenCalled();
    expect(currentConnection().sendResize).toHaveBeenCalledWith(120, 35);
  });

  test('fits and reports the terminal size when the window resizes', async () => {
    renderTerminal();
    await openSession();

    const terminal = currentTerminal();
    terminal.cols = 100;
    terminal.rows = 40;

    fireEvent(window, new Event('resize'));

    expect(currentFitAddon().fit).toHaveBeenCalled();
    expect(currentConnection().sendResize).toHaveBeenLastCalledWith(100, 40);
  });

  test('sends terminal input to the sandbox', async () => {
    renderTerminal();
    await openSession();

    act(() => {
      currentTerminal().emitData('ls -la\r');
    });

    expect(currentConnection().sendInput).toHaveBeenCalledWith('ls -la\r');
  });

  test('stops sending terminal input after the session exits', async () => {
    renderTerminal();
    await openSession();

    const connection = currentConnection();
    const terminal = currentTerminal();

    act(() => {
      terminal.emitData('before exit\r');
    });
    expect(connection.sendInput).toHaveBeenCalledTimes(1);

    act(() => {
      currentCallbacks().onExit(0);
    });
    act(() => {
      terminal.emitData('after exit\r');
    });

    expect(connection.sendInput).toHaveBeenCalledTimes(1);
    expect(connection.sendInput).toHaveBeenCalledWith('before exit\r');
  });

  test('closes the connection and disposes the terminal on unmount', async () => {
    const { unmount } = renderTerminal();
    await openSession();

    const connection = currentConnection();
    const terminal = currentTerminal();
    const resizeObserver = currentResizeObserver();
    const mutationDisconnectSpy = jest.spyOn(MutationObserver.prototype, 'disconnect');

    unmount();

    expect(connection.close).toHaveBeenCalled();
    expect(terminal.dispose).toHaveBeenCalled();
    expect(resizeObserver.disconnect).toHaveBeenCalled();
    expect(mutationDisconnectSpy).toHaveBeenCalled();
    mutationDisconnectSpy.mockRestore();
  });

  test('exposes the shell terminal region with an accessible label', () => {
    renderTerminal('shell');

    const container = screen.getByTestId('sandbox-terminal-container');
    expect(container).toHaveAttribute('role', 'region');
    expect(container).toHaveAttribute('tabindex', '0');
    expect(container).toHaveAttribute('aria-label', 'Agent sandbox terminal');
  });

  test('exposes the harness terminal region with an accessible label', () => {
    renderTerminal('agent');

    expect(screen.getByTestId('sandbox-terminal-container')).toHaveAttribute(
      'aria-label',
      'Agent harness terminal',
    );
  });

  test('shows the plain-shell notice for the shell command', () => {
    renderTerminal('shell');

    expect(screen.getByTestId('sandbox-terminal-notice')).toHaveTextContent(
      "This terminal is a plain shell in the agent's sandbox. It is not the agent's supervised domain.",
    );
  });

  test('shows the harness notice for the agent command', () => {
    renderTerminal('agent');

    expect(screen.getByTestId('sandbox-terminal-notice')).toHaveTextContent(
      'This is the agent harness interface running in the sandbox.',
    );
  });

  test('follows the dark theme class on the document element', async () => {
    renderTerminal();
    await openSession();

    const terminal = currentTerminal();
    expect(terminal.options.theme).toEqual(LIGHT_TERMINAL_THEME);

    act(() => {
      document.documentElement.classList.add('pf-v6-theme-dark');
    });
    await waitFor(() => expect(terminal.options.theme).toEqual(DARK_TERMINAL_THEME));

    act(() => {
      document.documentElement.classList.remove('pf-v6-theme-dark');
    });
    await waitFor(() => expect(terminal.options.theme).toEqual(LIGHT_TERMINAL_THEME));
  });
});
