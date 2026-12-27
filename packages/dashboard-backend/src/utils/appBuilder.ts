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

import fastify, { FastifyInstance } from 'fastify';

import buildApp from '@/app';

jest.mock('args');

export async function setup(options?: {
  env?: { [envName: string]: string };
}): Promise<FastifyInstance> {
  process.env = Object.assign(
    {
      CHE_HOST: 'localhost',
      // App-level tests build the whole app, including the exec route; the
      // mock exec wiring refuses to run outside a local run unless this
      // override is set, so the test environment opts in explicitly —
      // a jest run is exactly the "isolated test deployment" the override
      // exists for.
      AGENT_SANDBOX_EXEC_ALLOW_MOCK: 'true',
    },
    options?.env,
  );

  const server = fastify({
    logger: false,
  });

  await buildApp(server);
  await server.ready();

  return server;
}

export function teardown(server: FastifyInstance): void {
  server.close();
}
