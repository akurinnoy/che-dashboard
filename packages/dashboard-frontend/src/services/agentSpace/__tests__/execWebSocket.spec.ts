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

import { buildExecWebSocketUrl, EXEC_SUBPROTOCOL } from '@/services/agentSpace/execProtocol';
import type { ExecConnection, ExecConnectionCallbacks } from '@/services/agentSpace/execWebSocket';
import { openExecConnection } from '@/services/agentSpace/execWebSocket';

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  static readonly CONNECTING = WebSocket.CONNECTING;
  static readonly OPEN = WebSocket.OPEN;
  static readonly CLOSED = WebSocket.CLOSED;

  readonly url: string;
  readonly protocols: string[] | string | undefined;
  readonly sent: string[] = [];
  readyState: number = MockWebSocket.CONNECTING;
  closeCalls = 0;

  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(url: string, protocols?: string[] | string) {
    this.url = url;
    this.protocols = protocols;
    MockWebSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closeCalls++;
  }

  simulateOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  simulateMessage(data: string): void {
    this.onmessage?.({ data });
  }

  simulateClose(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }

  simulateError(): void {
    this.onerror?.();
  }
}

describe('openExecConnection', () => {
  const namespace = 'user-che';
  const sandboxName = 'sandbox one';
  const command = 'agent' as const;

  const originalWebSocket = globalThis.WebSocket;
  let callbacks: {
    onOpen: jest.Mock;
    onOutput: jest.Mock;
    onError: jest.Mock;
    onExit: jest.Mock;
    onClose: jest.Mock;
  };

  beforeAll(() => {
    (globalThis as unknown as { WebSocket: unknown }).WebSocket = MockWebSocket;
  });

  afterAll(() => {
    (globalThis as unknown as { WebSocket: unknown }).WebSocket = originalWebSocket;
  });

  beforeEach(() => {
    MockWebSocket.instances = [];
    callbacks = {
      onOpen: jest.fn(),
      onOutput: jest.fn(),
      onError: jest.fn(),
      onExit: jest.fn(),
      onClose: jest.fn(),
    };
  });

  function openConnection(overrides?: Partial<ExecConnectionCallbacks>): {
    connection: ExecConnection;
    socket: MockWebSocket;
  } {
    const connection = openExecConnection(namespace, sandboxName, command, {
      ...callbacks,
      ...overrides,
    } as ExecConnectionCallbacks);
    expect(MockWebSocket.instances).toHaveLength(1);
    return { connection, socket: MockWebSocket.instances[0] };
  }

  it('should open the socket with the built URL and the exec subprotocol', () => {
    const { socket } = openConnection();

    expect(socket.url).toBe(
      `ws://${window.location.host}/dashboard/api/agent-sandbox/exec` +
        `?namespace=user-che&sandboxName=sandbox%20one&command=agent`,
    );
    expect(socket.protocols).toEqual(['v4.channel.k8s.io']);
  });

  it('should build the exec WebSocket URL with encoded query values', () => {
    expect(buildExecWebSocketUrl('user-che', 'sandbox one', 'shell')).toBe(
      `ws://${window.location.host}/dashboard/api/agent-sandbox/exec` +
        `?namespace=user-che&sandboxName=sandbox%20one&command=shell`,
    );
  });

  it('should build a wss URL when the page is served over https', () => {
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { protocol: 'https:', host: 'che.example' },
    });
    try {
      expect(buildExecWebSocketUrl('user-che', 'sandbox-one', 'agent')).toBe(
        'wss://che.example/dashboard/api/agent-sandbox/exec' +
          '?namespace=user-che&sandboxName=sandbox-one&command=agent',
      );
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        writable: true,
        value: originalLocation,
      });
    }
  });

  it('should invoke onOpen when the socket opens', () => {
    const { socket } = openConnection();

    socket.simulateOpen();

    expect(callbacks.onOpen).toHaveBeenCalledTimes(1);
  });

  it('should invoke onOutput with the data of an output frame', () => {
    const { socket } = openConnection();

    socket.simulateMessage('{"op":"output","data":"hi"}');

    expect(callbacks.onOutput).toHaveBeenCalledTimes(1);
    expect(callbacks.onOutput).toHaveBeenCalledWith('hi');
  });

  it('should invoke onError with the code and message of an error frame', () => {
    const { socket } = openConnection();

    socket.simulateMessage('{"op":"error","code":"forbidden","message":"not allowed"}');

    expect(callbacks.onError).toHaveBeenCalledTimes(1);
    expect(callbacks.onError).toHaveBeenCalledWith('forbidden', 'not allowed');
  });

  it('should invoke onExit with the exit code of an exit frame', () => {
    const { socket } = openConnection();

    socket.simulateMessage('{"op":"exit","exitCode":0}');

    expect(callbacks.onExit).toHaveBeenCalledTimes(1);
    expect(callbacks.onExit).toHaveBeenCalledWith(0);
  });

  it('should tolerate keep-alive frames without invoking any callback', () => {
    const { socket } = openConnection();

    socket.simulateMessage('{"op":"keep-alive"}');
    socket.simulateOpen();

    expect(callbacks.onOpen).toHaveBeenCalledTimes(1);
    expect(callbacks.onOutput).not.toHaveBeenCalled();
    expect(callbacks.onError).not.toHaveBeenCalled();
    expect(callbacks.onExit).not.toHaveBeenCalled();
    expect(callbacks.onClose).not.toHaveBeenCalled();
  });

  it('should pass an unknown denial code through to onError', () => {
    const { socket } = openConnection();

    socket.simulateMessage('{"op":"error","code":"nonsense-code","message":"boom"}');

    expect(callbacks.onError).toHaveBeenCalledTimes(1);
    expect(callbacks.onError).toHaveBeenCalledWith('nonsense-code', 'boom');
  });

  it('should ignore malformed frames without throwing', () => {
    const { socket } = openConnection();

    expect(() => {
      socket.simulateMessage('not a json frame');
      socket.simulateMessage('{"op":"output","data":123}');
      socket.simulateMessage('{"op":"error","code":"forbidden"}');
      socket.simulateMessage('{"op":"error","code":42,"message":"boom"}');
      socket.simulateMessage('{"op":"exit","exitCode":"zero"}');
      socket.simulateMessage('{"op":"unknown","data":"hi"}');
      socket.simulateMessage('[1, 2, 3]');
      socket.simulateMessage('"just a string"');
    }).not.toThrow();

    expect(callbacks.onOpen).not.toHaveBeenCalled();
    expect(callbacks.onOutput).not.toHaveBeenCalled();
    expect(callbacks.onError).not.toHaveBeenCalled();
    expect(callbacks.onExit).not.toHaveBeenCalled();
    expect(callbacks.onClose).not.toHaveBeenCalled();
  });

  it('should send input frames as JSON', () => {
    const { connection, socket } = openConnection();
    socket.simulateOpen();

    connection.sendInput('ls');

    expect(socket.sent).toEqual(['{"op":"input","data":"ls"}']);
  });

  it('should send resize frames as JSON', () => {
    const { connection, socket } = openConnection();
    socket.simulateOpen();

    connection.sendResize(120, 40);

    expect(socket.sent).toEqual(['{"op":"resize","cols":120,"rows":40}']);
  });

  it('should drop input and resize frames before the socket opens', () => {
    const { connection, socket } = openConnection();

    expect(() => {
      connection.sendInput('ls');
      connection.sendResize(120, 40);
    }).not.toThrow();

    expect(socket.sent).toEqual([]);
  });

  it('should drop input and resize frames after the socket closes', () => {
    const { connection, socket } = openConnection();
    socket.simulateOpen();
    socket.simulateClose();

    expect(() => {
      connection.sendInput('ls');
      connection.sendResize(120, 40);
    }).not.toThrow();

    expect(socket.sent).toEqual([]);
  });

  it('should invoke onClose exactly once when the socket closes', () => {
    const { socket } = openConnection();

    socket.simulateClose();
    socket.simulateClose();

    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
  });

  it('should dispatch a pre-open failure to onError and report it only once', () => {
    const { socket } = openConnection();

    socket.simulateError();
    socket.simulateClose();

    expect(callbacks.onError).toHaveBeenCalledTimes(1);
    expect(callbacks.onError).toHaveBeenCalledWith(
      'connection-failed',
      'The exec connection could not be established.',
    );
    // The close that follows the error must not also surface: the
    // failure is reported exactly once.
    expect(callbacks.onClose).not.toHaveBeenCalled();
  });

  it('should close the underlying socket', () => {
    const { connection, socket } = openConnection();

    connection.close();

    expect(socket.closeCalls).toBe(1);
  });

  it('should expose the exec subprotocol constant', () => {
    expect(EXEC_SUBPROTOCOL).toBe('v4.channel.k8s.io');
  });
});
