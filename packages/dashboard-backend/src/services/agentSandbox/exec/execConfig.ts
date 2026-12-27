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
  DEFAULT_IDLE_TIMEOUT_MS,
  DEFAULT_MAX_SESSIONS_PER_USER,
} from '@/services/agentSandbox/exec/execSessionRegistry';

/**
 * How often a supervised exec session is checked: a keep-alive frame is
 * sent, the caller's token is re-validated, and the exec target is
 * re-resolved. Re-resolution runs on every keep-alive tick, so a changed
 * pod annotation or a stopped sandbox tears the session down promptly
 * instead of leaving a terminal session attached to a stale pod.
 */
export const DEFAULT_KEEP_ALIVE_INTERVAL_MS = 30_000;

/** The environment variables that override the exec session defaults. */
export const ENV_MAX_SESSIONS_PER_USER = 'AGENT_SANDBOX_EXEC_MAX_SESSIONS_PER_USER';
export const ENV_IDLE_TIMEOUT_MS = 'AGENT_SANDBOX_EXEC_IDLE_TIMEOUT_MS';
export const ENV_KEEP_ALIVE_INTERVAL_MS = 'AGENT_SANDBOX_EXEC_KEEP_ALIVE_INTERVAL_MS';

/** The exec session limits and timings an environment resolves to. */
export interface AgentSandboxExecConfig {
  maxSessionsPerUser: number;
  idleTimeoutMs: number;
  keepAliveIntervalMs: number;
}

/**
 * Narrows a number to a positive integer. Anything else — undefined, zero,
 * a negative number, or a fraction — yields undefined so the caller falls
 * back to the default.
 */
export function toPositiveInteger(value: number | undefined): number | undefined {
  return value !== undefined && Number.isInteger(value) && value > 0 ? value : undefined;
}

/**
 * Parses a positive integer from the environment. Anything else — a missing
 * value, zero, a negative number, a fraction, or prose — yields undefined
 * so the caller falls back to the default.
 */
export function parsePositiveIntegerEnv(value: string | undefined): number | undefined {
  if (!value) {
    return undefined;
  }
  return toPositiveInteger(Number(value));
}

/**
 * Resolves the exec session configuration from the environment: the
 * per-user session cap, the idle timeout, and the keep-alive interval.
 * Only a positive integer is honored per variable; anything else — a
 * missing value, zero, a negative number, a fraction, or prose — falls
 * back to that variable's default, so one malformed value cannot spoil
 * the others.
 *
 * @param env the environment to resolve from, injectable for tests
 * @returns the resolved configuration
 */
export function resolveAgentSandboxExecConfig(env: NodeJS.ProcessEnv): AgentSandboxExecConfig {
  return {
    maxSessionsPerUser:
      parsePositiveIntegerEnv(env[ENV_MAX_SESSIONS_PER_USER]) ?? DEFAULT_MAX_SESSIONS_PER_USER,
    idleTimeoutMs: parsePositiveIntegerEnv(env[ENV_IDLE_TIMEOUT_MS]) ?? DEFAULT_IDLE_TIMEOUT_MS,
    keepAliveIntervalMs:
      parsePositiveIntegerEnv(env[ENV_KEEP_ALIVE_INTERVAL_MS]) ?? DEFAULT_KEEP_ALIVE_INTERVAL_MS,
  };
}
