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

import { resolveAgentSandboxExecConfig } from '@/services/agentSandbox/exec/execConfig';

describe('Agent sandbox exec config resolution', () => {
  test('falls back to the defaults for a missing environment', () => {
    expect(resolveAgentSandboxExecConfig({})).toEqual({
      maxSessionsPerUser: 2,
      idleTimeoutMs: 1_800_000,
      keepAliveIntervalMs: 30_000,
    });
  });

  test('honors valid positive integer values', () => {
    const config = resolveAgentSandboxExecConfig({
      AGENT_SANDBOX_EXEC_MAX_SESSIONS_PER_USER: '5',
      AGENT_SANDBOX_EXEC_IDLE_TIMEOUT_MS: '120000',
      AGENT_SANDBOX_EXEC_KEEP_ALIVE_INTERVAL_MS: '15000',
    });

    expect(config).toEqual({
      maxSessionsPerUser: 5,
      idleTimeoutMs: 120_000,
      keepAliveIntervalMs: 15_000,
    });
  });

  test.each([
    ['a zero value', '0'],
    ['a negative value', '-3'],
    ['a fractional value', '2.5'],
    ['a non-numeric value', 'soon'],
    ['an empty value', ''],
  ])('falls back to the default for %s', (_label: string, value: string) => {
    const config = resolveAgentSandboxExecConfig({
      AGENT_SANDBOX_EXEC_MAX_SESSIONS_PER_USER: value,
      AGENT_SANDBOX_EXEC_IDLE_TIMEOUT_MS: value,
      AGENT_SANDBOX_EXEC_KEEP_ALIVE_INTERVAL_MS: value,
    });

    expect(config).toEqual({
      maxSessionsPerUser: 2,
      idleTimeoutMs: 1_800_000,
      keepAliveIntervalMs: 30_000,
    });
  });

  test('falls back per variable: a malformed value does not spoil the valid ones', () => {
    const config = resolveAgentSandboxExecConfig({
      AGENT_SANDBOX_EXEC_MAX_SESSIONS_PER_USER: 'not-a-number',
      AGENT_SANDBOX_EXEC_IDLE_TIMEOUT_MS: '900000',
      AGENT_SANDBOX_EXEC_KEEP_ALIVE_INTERVAL_MS: '0',
    });

    expect(config).toEqual({
      maxSessionsPerUser: 2,
      idleTimeoutMs: 900_000,
      keepAliveIntervalMs: 30_000,
    });
  });

  test('ignores unrelated environment variables', () => {
    const config = resolveAgentSandboxExecConfig({
      AGENT_SANDBOX_EXEC_IDLE_TIMEOUT_MS: '600000',
      SOME_OTHER_VARIABLE: '1',
    });

    expect(config).toEqual({
      maxSessionsPerUser: 2,
      idleTimeoutMs: 600_000,
      keepAliveIntervalMs: 30_000,
    });
  });
});
