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

import { EXEC_DENIAL, ExecDenialCode } from '@/services/agentSandbox/exec/execProtocol';
import { AgentSandboxExecTarget } from '@/services/agentSandbox/exec/execTargetResolver';
import { logger } from '@/utils/logger';

/**
 * How often a supervised exec session is checked: a keep-alive frame is
 * sent, the caller's token is re-validated, and the exec target is
 * re-resolved. Re-resolution runs on every keep-alive tick, so a changed
 * pod annotation or a stopped sandbox tears the session down promptly
 * instead of leaving a terminal session attached to a stale pod.
 */
export const DEFAULT_KEEP_ALIVE_INTERVAL_MS = 30_000;

/** The environment variable that overrides the default keep-alive interval. */
const ENV_KEEP_ALIVE_INTERVAL = 'AGENT_SANDBOX_EXEC_KEEP_ALIVE_INTERVAL_MS';

/** The interval configured through the environment, parsed once at module load. */
const ENV_KEEP_ALIVE_INTERVAL_MS = parsePositiveInteger(process.env[ENV_KEEP_ALIVE_INTERVAL]);

/**
 * Narrows a number to a positive integer. Anything else — a missing value,
 * zero, a negative number, or a fraction — yields undefined so the caller
 * falls back to the default.
 */
function toPositiveInteger(value: number | undefined): number | undefined {
  return value !== undefined && Number.isInteger(value) && value > 0 ? value : undefined;
}

/**
 * Parses a positive integer. Anything else — a missing value, zero, a
 * negative number, a fraction, or prose — yields undefined so the caller
 * falls back to the default.
 */
function parsePositiveInteger(value: string | undefined): number | undefined {
  if (!value) {
    return undefined;
  }
  return toPositiveInteger(Number(value));
}

/**
 * A live exec session under supervision. `sendKeepAlive` keeps the
 * connection from going idle; `close` tears it down with the denial code
 * that explains why.
 */
export interface SupervisedExecSession {
  sendKeepAlive(): void;
  close(denialCode: ExecDenialCode): void;
}

/** The state of the world the supervision checks on every keep-alive tick. */
export interface ExecSupervisionDeps {
  /** The pod the session is currently attached to. */
  currentPodName: string;
  /** Whether the caller's token is still valid. */
  validateToken(): boolean;
  /**
   * Re-resolves the exec target. Any rejection — a changed or missing
   * annotation, a stopped sandbox, or any other failure — is treated as
   * a changed target: the session is closed rather than kept open on a
   * target that can no longer be proven safe.
   */
  reResolveTarget(): Promise<AgentSandboxExecTarget>;
  /**
   * Overrides the keep-alive interval. Only a positive integer is honored;
   * anything else — zero, a negative number, a fraction — falls back to the
   * environment or the 30 s default, so a malformed value cannot cause a
   * keep-alive storm.
   */
  keepAliveIntervalMs?: number;
}

/**
 * Starts supervising an exec session. Every keep-alive interval the session
 * is pinged, the caller's token is re-validated, and the exec target is
 * re-resolved: an invalid token closes the session with `token-expired`,
 * and a target that resolved to a different pod — or failed to resolve at
 * all — closes it with `sandbox-target-changed`, because the pod annotation
 * is writable and the session must never outlive the target it was opened
 * against. An unchanged target keeps the session open.
 *
 * Supervision fails closed: any unexpected error — a session handle that
 * throws on `sendKeepAlive` or `close`, or a failure inside the re-resolve
 * chain — is logged and closes the session with `sandbox-target-changed`
 * rather than crashing the process or leaving a session unsupervised. A
 * session whose health cannot be proven is not kept open.
 *
 * The re-resolutions are chained onto a single promise, so a slow
 * re-resolution queues the next check instead of stacking concurrent
 * cluster reads. Returns a function that stops the supervision; calling it
 * more than once is safe. Once the session is closed — by the supervision
 * itself or through the returned function — no further tick runs.
 */
export function startExecSupervision(
  session: SupervisedExecSession,
  deps: ExecSupervisionDeps,
): () => void {
  const intervalMs =
    toPositiveInteger(deps.keepAliveIntervalMs) ??
    ENV_KEEP_ALIVE_INTERVAL_MS ??
    DEFAULT_KEEP_ALIVE_INTERVAL_MS;

  let closed = false;
  let reResolveChain: Promise<void> = Promise.resolve();

  const close = (denialCode: ExecDenialCode): void => {
    if (closed) {
      return;
    }
    closed = true;
    clearInterval(timer);
    try {
      session.close(denialCode);
    } catch (error) {
      logger.error(error, 'Agent sandbox exec supervision: closing the session failed.');
    }
  };

  const reResolveAndCheck = async (): Promise<void> => {
    if (closed) {
      return;
    }
    let target: AgentSandboxExecTarget;
    try {
      target = await deps.reResolveTarget();
    } catch {
      close(EXEC_DENIAL.SANDBOX_TARGET_CHANGED);
      return;
    }
    if (closed) {
      return;
    }
    if (target.podName !== deps.currentPodName) {
      close(EXEC_DENIAL.SANDBOX_TARGET_CHANGED);
    }
  };

  // The terminal handler of the re-resolve chain. It turns any rejection
  // that escaped reResolveAndCheck into a fail-closed close, and it keeps
  // the chain fulfilled so the next tick keeps supervising instead of
  // chaining onto a rejected promise forever.
  const failClosedOnChainError = (error: unknown): void => {
    logger.error(
      error,
      'Agent sandbox exec supervision: the keep-alive check failed; closing the session.',
    );
    close(EXEC_DENIAL.SANDBOX_TARGET_CHANGED);
  };

  const tick = (): void => {
    if (closed) {
      return;
    }
    try {
      session.sendKeepAlive();
      if (!deps.validateToken()) {
        close(EXEC_DENIAL.TOKEN_EXPIRED);
        return;
      }
      reResolveChain = reResolveChain.then(reResolveAndCheck).catch(failClosedOnChainError);
    } catch (error) {
      logger.error(error, 'Agent sandbox exec supervision: the keep-alive tick failed.');
      close(EXEC_DENIAL.SANDBOX_TARGET_CHANGED);
    }
  };

  const timer: NodeJS.Timeout = setInterval(tick, intervalMs);

  return (): void => {
    if (closed) {
      return;
    }
    closed = true;
    clearInterval(timer);
  };
}
