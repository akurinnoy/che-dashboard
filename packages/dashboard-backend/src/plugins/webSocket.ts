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

import fastifyWebsocket from '@fastify/websocket';
import { FastifyInstance } from 'fastify';

import { EXEC_SUBPROTOCOL } from '@/services/agentSandbox/exec/execProtocol';

export async function registerWebSocket(server: FastifyInstance): Promise<void> {
  await server.register(fastifyWebsocket, {
    options: {
      // Frame bound for every WebSocket route: 64 KiB per message. ws
      // closes a connection whose frame exceeds the bound (1009), so a
      // hostile or broken client cannot buffer unbounded data. The exec
      // channel's frames are JSON envelopes of keystrokes and output
      // slices far below this; the object-watch channel's DevWorkspace
      // payloads sit far below it too.
      maxPayload: 64 * 1024,
      // Subprotocol selection happens here, at the plugin level: the
      // installed @fastify/websocket supports no per-route WebSocket
      // server options. The exec channel's protocol is selected whenever
      // the client offers it; any other offered set gets no subprotocol
      // at all, so nothing is negotiated that the server did not choose.
      // The object-watch route is unaffected: its client offers no
      // subprotocol, and ws only consults this hook when one is offered.
      handleProtocols: protocols => (protocols.has(EXEC_SUBPROTOCOL) ? EXEC_SUBPROTOCOL : false),
    },
  });
}
