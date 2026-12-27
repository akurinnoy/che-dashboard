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

import { randomBytes } from 'node:crypto';
import { PassThrough } from 'node:stream';

import fastify, { FastifyInstance } from 'fastify';

import { registerWebSocket } from '@/plugins/webSocket';
import { EXEC_SUBPROTOCOL } from '@/services/agentSandbox/exec/execProtocol';

/** The parsed head of an upgrade response: status line and headers. */
interface HandshakeResponse {
  statusLine: string;
  headers: { [name: string]: string };
}

/**
 * Performs a real WebSocket upgrade through the fastify stack — no
 * listening socket, the request and its duplex stream are fed straight
 * into the server's 'upgrade' event the way the plugin's own injectWS
 * helper does it.
 */
async function performUpgrade(
  server: FastifyInstance,
  offeredProtocol: string | undefined,
): Promise<HandshakeResponse> {
  const socket = new PassThrough();
  const upgradeRequest = {
    method: 'GET',
    url: '/ws-route',
    httpVersion: '1.1',
    headers: {
      connection: 'upgrade',
      upgrade: 'websocket',
      host: 'localhost',
      'sec-websocket-version': '13',
      'sec-websocket-key': randomBytes(16).toString('base64'),
      ...(offeredProtocol ? { 'sec-websocket-protocol': offeredProtocol } : {}),
    },
  };

  const handshake = new Promise<HandshakeResponse>((resolve, reject) => {
    let buffered = '';
    const onData = (chunk: Buffer): void => {
      buffered += chunk.toString('utf8');
      const headerEnd = buffered.indexOf('\r\n\r\n');
      if (headerEnd < 0) {
        return;
      }
      socket.removeListener('data', onData);
      const [statusLine, ...headerLines] = buffered.slice(0, headerEnd).split('\r\n');
      const headers: { [name: string]: string } = {};
      for (const line of headerLines) {
        const separator = line.indexOf(':');
        headers[line.slice(0, separator).toLowerCase()] = line.slice(separator + 1).trim();
      }
      resolve({ statusLine, headers });
    };
    socket.on('data', onData);
    socket.on('error', reject);
  });

  server.server.emit('upgrade', upgradeRequest, socket, Buffer.alloc(0));

  const timeout = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('The upgrade response did not arrive.')), 2_000);
  });
  return Promise.race([handshake, timeout]);
}

describe('registerWebSocket subprotocol negotiation', () => {
  let server: FastifyInstance;

  beforeAll(async () => {
    server = fastify({ logger: false });
    await registerWebSocket(server);
    server.get('/ws-route', { websocket: true }, () => {
      // The handler never runs for these tests: only the handshake
      // response headers are asserted, and they are written by the
      // WebSocket server before any handler is invoked.
    });
    await server.ready();
  });

  afterAll(async () => {
    await server.close();
  });

  test('selects the exec subprotocol when the client offers it', async () => {
    const response = await performUpgrade(server, EXEC_SUBPROTOCOL);

    expect(response.statusLine).toContain('101');
    expect(response.headers['sec-websocket-protocol']).toBe(EXEC_SUBPROTOCOL);
  });

  test('selects the exec subprotocol even when it is not the first offer', async () => {
    const response = await performUpgrade(server, `other.proto, ${EXEC_SUBPROTOCOL}`);

    expect(response.headers['sec-websocket-protocol']).toBe(EXEC_SUBPROTOCOL);
  });

  test('selects no subprotocol when the exec protocol is not offered', async () => {
    const response = await performUpgrade(server, 'other.proto');

    expect(response.statusLine).toContain('101');
    expect(response.headers['sec-websocket-protocol']).toBeUndefined();
  });

  test('bounds every frame to 64 KiB at the WebSocket server level', () => {
    // ws closes a connection whose frame exceeds the bound (1009), so a
    // hostile or broken client cannot buffer unbounded data. The bound
    // applies to every WebSocket route; the object-watch channel's
    // DevWorkspace payloads sit far below it.
    expect(server.websocketServer.options.maxPayload).toBe(64 * 1024);
  });
});
