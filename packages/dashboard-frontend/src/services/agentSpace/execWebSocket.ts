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

import {
  buildExecWebSocketUrl,
  EXEC_DENIAL_CODES,
  EXEC_SUBPROTOCOL,
  type ExecCommand,
  type ExecDenialCode,
  type ExecServerFrame,
} from '@/services/agentSpace/execProtocol';

/** Lookup set for validating error-frame codes against the wire contract. */
const DENIAL_CODE_SET = new Set<string>(EXEC_DENIAL_CODES);

/**
 * Checks whether a raw frame value is a denial code the backend can actually
 * send. Frames carrying anything else are treated as malformed and ignored.
 */
function isExecDenialCode(value: unknown): value is ExecDenialCode {
  return typeof value === 'string' && DENIAL_CODE_SET.has(value);
}

/** Callbacks invoked for the lifetime events of an exec connection. */
export interface ExecConnectionCallbacks {
  onOpen(): void;
  onOutput(data: string): void;
  onError(code: ExecDenialCode, message: string): void;
  onExit(exitCode: number): void;
  onClose(): void;
}

/** A handle for an established exec connection. */
export interface ExecConnection {
  /**
   * Sends terminal input to the sandbox process. The frame is silently
   * dropped while the socket is not open (still connecting or already
   * closed) — sending on a non-open socket throws in the browser, and after
   * the session ends there is nothing on the other side to receive it.
   */
  sendInput(data: string): void;
  /**
   * Reports the terminal size to the sandbox. Dropped under the same
   * conditions as `sendInput`.
   */
  sendResize(cols: number, rows: number): void;
  close(): void;
}

/**
 * Parses a raw server frame value, returning `undefined` for anything that
 * does not match the exec wire protocol.
 */
function parseServerFrame(raw: unknown): ExecServerFrame | undefined {
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const candidate = raw as {
    op?: unknown;
    data?: unknown;
    code?: unknown;
    message?: unknown;
    exitCode?: unknown;
  };
  switch (candidate.op) {
    case 'output':
      return typeof candidate.data === 'string'
        ? { op: 'output', data: candidate.data }
        : undefined;
    case 'error':
      return isExecDenialCode(candidate.code) && typeof candidate.message === 'string'
        ? { op: 'error', code: candidate.code, message: candidate.message }
        : undefined;
    case 'exit':
      return typeof candidate.exitCode === 'number'
        ? { op: 'exit', exitCode: candidate.exitCode }
        : undefined;
    case 'keep-alive':
      return { op: 'keep-alive' };
    default:
      return undefined;
  }
}

/**
 * Opens an exec WebSocket connection to the given agent sandbox.
 *
 * Server frames are dispatched to the matching callback; malformed frames are
 * ignored silently. Client frames are serialized as JSON.
 */
export function openExecConnection(
  namespace: string,
  sandboxName: string,
  command: ExecCommand,
  callbacks: ExecConnectionCallbacks,
): ExecConnection {
  const socket = new WebSocket(buildExecWebSocketUrl(namespace, sandboxName, command), [
    EXEC_SUBPROTOCOL,
  ]);

  let closed = false;

  socket.onopen = () => callbacks.onOpen();

  socket.onmessage = (event: MessageEvent<string>) => {
    let frame: unknown;
    try {
      frame = JSON.parse(event.data);
    } catch {
      return;
    }
    const parsed = parseServerFrame(frame);
    if (!parsed) {
      return;
    }
    switch (parsed.op) {
      case 'output':
        callbacks.onOutput(parsed.data);
        break;
      case 'error':
        callbacks.onError(parsed.code, parsed.message);
        break;
      case 'exit':
        callbacks.onExit(parsed.exitCode);
        break;
      case 'keep-alive':
        break;
    }
  };

  socket.onclose = () => {
    if (closed) {
      return;
    }
    closed = true;
    callbacks.onClose();
  };

  return {
    sendInput: (data: string) => {
      if (socket.readyState !== WebSocket.OPEN) {
        return;
      }
      socket.send(JSON.stringify({ op: 'input', data }));
    },
    sendResize: (cols: number, rows: number) => {
      if (socket.readyState !== WebSocket.OPEN) {
        return;
      }
      socket.send(JSON.stringify({ op: 'resize', cols, rows }));
    },
    close: () => {
      socket.close();
    },
  };
}
