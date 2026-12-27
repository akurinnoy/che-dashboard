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

import { sanitizeForErrorMessage } from '@/services/agentSandbox/errors';
import { EXEC_DENIAL, ExecDenialCode } from '@/services/agentSandbox/exec/execProtocol';
import { AgentSandboxExecDeniedError } from '@/services/agentSandbox/exec/execTargetResolver';

/** How many exec sessions a single user may hold open at the same time. */
export const DEFAULT_MAX_SESSIONS_PER_USER = 2;

/** How long an exec session may stay silent before it is closed. */
export const DEFAULT_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

/**
 * A live exec session tracked by the registry. The route layer owns the
 * handle: `touch` marks the session as active, `close` tears it down with
 * the denial code that explains why.
 */
export interface ExecSessionHandle {
  userId: string;
  sessionId: string;
  touch(): void;
  close(denialCode: ExecDenialCode): void;
}

/** The bookkeeping the registry keeps for every live session. */
interface ExecSessionEntry {
  handle: ExecSessionHandle;
  userId: string;
  lastActivityAt: number;
  timer: NodeJS.Timeout;
}

/**
 * Tracks the live exec sessions per user: it enforces the per-user session
 * cap and closes sessions that stay silent for the idle timeout.
 *
 * Every session is counted against the user that opened it, so one user
 * cannot monopolize the exec channel by opening many parallel sessions.
 * Each session runs a timer: when it fires without any activity in between,
 * the session is removed and its handle is closed with the
 * `idle-timeout` denial code, which also frees the slot for a new session.
 */
export class ExecSessionRegistry {
  private readonly sessions = new Map<string, ExecSessionEntry>();
  private readonly maxSessionsPerUser: number;
  private readonly idleTimeoutMs: number;

  constructor(options?: { maxSessionsPerUser?: number; idleTimeoutMs?: number }) {
    this.maxSessionsPerUser = options?.maxSessionsPerUser ?? DEFAULT_MAX_SESSIONS_PER_USER;
    this.idleTimeoutMs = options?.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  }

  /**
   * Registers a live session and starts its idle timer. Refuses with
   * `invalid-request` when the session id is already tracked — a duplicate
   * id would silently replace the live session and orphan its idle timer,
   * which would later close the replacement while it is still active —
   * and with `session-limit-reached` when the user already holds the
   * maximum number of sessions. Both refusals leave the registry unchanged.
   */
  open(session: ExecSessionHandle): void {
    if (this.sessions.has(session.sessionId)) {
      throw new AgentSandboxExecDeniedError(
        EXEC_DENIAL.INVALID_REQUEST,
        `An exec session with the id "${sanitizeForErrorMessage(session.sessionId)}" is already tracked.`,
      );
    }
    if (this.countForUser(session.userId) >= this.maxSessionsPerUser) {
      throw new AgentSandboxExecDeniedError(
        EXEC_DENIAL.SESSION_LIMIT_REACHED,
        `The limit of ${this.maxSessionsPerUser} exec sessions is already reached.`,
      );
    }
    this.sessions.set(session.sessionId, {
      handle: session,
      userId: session.userId,
      lastActivityAt: Date.now(),
      timer: this.scheduleIdleTimeout(session.sessionId),
    });
  }

  /**
   * Removes a session and stops its idle timer without invoking the
   * handle's `close` — the caller is already tearing the session down
   * and knows why. Unknown ids are ignored.
   */
  close(sessionId: string): void {
    const entry = this.sessions.get(sessionId);
    if (!entry) {
      return;
    }
    clearTimeout(entry.timer);
    this.sessions.delete(sessionId);
  }

  /**
   * Marks a session as active: its idle timer restarts and the idle
   * window is measured from this moment. Unknown ids are ignored.
   */
  touch(sessionId: string): void {
    const entry = this.sessions.get(sessionId);
    if (!entry) {
      return;
    }
    entry.lastActivityAt = Date.now();
    clearTimeout(entry.timer);
    entry.timer = this.scheduleIdleTimeout(sessionId);
  }

  /** How many live sessions the given user currently holds. */
  countForUser(userId: string): number {
    let count = 0;
    this.sessions.forEach(entry => {
      if (entry.userId === userId) {
        count++;
      }
    });
    return count;
  }

  /**
   * Whether the idle window has fully elapsed since the last activity of
   * the session. Unknown sessions are never idle: a session that is not
   * tracked has nothing to time out.
   */
  isIdle(sessionId: string, nowMs: number): boolean {
    const entry = this.sessions.get(sessionId);
    if (!entry) {
      return false;
    }
    return nowMs - entry.lastActivityAt >= this.idleTimeoutMs;
  }

  /**
   * Arms the timer that closes an idle session. The session is removed
   * first, so the close callback cannot observe a registry that still
   * counts the session.
   */
  private scheduleIdleTimeout(sessionId: string): NodeJS.Timeout {
    return setTimeout(() => {
      const entry = this.sessions.get(sessionId);
      if (!entry) {
        return;
      }
      this.sessions.delete(sessionId);
      entry.handle.close(EXEC_DENIAL.IDLE_TIMEOUT);
    }, this.idleTimeoutMs);
  }
}
