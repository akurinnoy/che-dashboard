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

import { EXEC_DENIAL } from '@/services/agentSandbox/exec/execProtocol';
import {
  DEFAULT_IDLE_TIMEOUT_MS,
  DEFAULT_MAX_SESSIONS_PER_USER,
  ExecSessionHandle,
  ExecSessionRegistry,
} from '@/services/agentSandbox/exec/execSessionRegistry';
import { AgentSandboxExecDeniedError } from '@/services/agentSandbox/exec/execTargetResolver';

const USER_ID = 'user-1';
const OTHER_USER_ID = 'user-2';
const IDLE_TIMEOUT_MS = 60 * 1000;

function buildHandle(userId: string, sessionId: string): ExecSessionHandle {
  return {
    userId,
    sessionId,
    touch: jest.fn<void, []>(),
    close: jest.fn<void, [string]>(),
  };
}

describe('ExecSessionRegistry', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(0);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('exposes the documented defaults', () => {
    expect(DEFAULT_MAX_SESSIONS_PER_USER).toBe(2);
    expect(DEFAULT_IDLE_TIMEOUT_MS).toBe(30 * 60 * 1000);
  });

  test('refuses the third session of a user with the default cap of 2', () => {
    const registry = new ExecSessionRegistry();

    registry.open(buildHandle(USER_ID, 'session-1'));
    registry.open(buildHandle(USER_ID, 'session-2'));

    expect(() => registry.open(buildHandle(USER_ID, 'session-3'))).toThrow(
      AgentSandboxExecDeniedError,
    );
    expect(() => registry.open(buildHandle(USER_ID, 'session-3'))).toThrow(
      expect.objectContaining({ code: EXEC_DENIAL.SESSION_LIMIT_REACHED }),
    );
  });

  test('refuses the second session of a user under a custom cap of 1', () => {
    const registry = new ExecSessionRegistry({ maxSessionsPerUser: 1 });

    registry.open(buildHandle(USER_ID, 'session-1'));

    expect(() => registry.open(buildHandle(USER_ID, 'session-2'))).toThrow(
      expect.objectContaining({ code: EXEC_DENIAL.SESSION_LIMIT_REACHED }),
    );
  });

  test('refuses an open whose session id is already tracked, leaving the registry unchanged', () => {
    const registry = new ExecSessionRegistry({ idleTimeoutMs: IDLE_TIMEOUT_MS });
    const first = buildHandle(USER_ID, 'session-1');
    registry.open(first);

    const duplicate = buildHandle(USER_ID, 'session-1');
    expect(() => registry.open(duplicate)).toThrow(AgentSandboxExecDeniedError);
    expect(() => registry.open(duplicate)).toThrow(
      expect.objectContaining({ code: EXEC_DENIAL.INVALID_REQUEST }),
    );
    expect(() => registry.open(buildHandle(OTHER_USER_ID, 'session-1'))).toThrow(
      expect.objectContaining({ code: EXEC_DENIAL.INVALID_REQUEST }),
    );
    expect(registry.countForUser(USER_ID)).toBe(1);

    // the tracked session keeps its own idle timer; the refused duplicates
    // must not have armed one, so only the tracked handle times out.
    jest.advanceTimersByTime(IDLE_TIMEOUT_MS);
    expect(duplicate.close).not.toHaveBeenCalled();
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(first.close).toHaveBeenCalledWith(EXEC_DENIAL.IDLE_TIMEOUT);
  });

  test('a session-limit refusal leaves the registry unchanged', () => {
    const registry = new ExecSessionRegistry({
      maxSessionsPerUser: 1,
      idleTimeoutMs: IDLE_TIMEOUT_MS,
    });
    const first = buildHandle(USER_ID, 'session-1');
    registry.open(first);

    const refused = buildHandle(USER_ID, 'session-2');
    expect(() => registry.open(refused)).toThrow(
      expect.objectContaining({ code: EXEC_DENIAL.SESSION_LIMIT_REACHED }),
    );
    expect(registry.countForUser(USER_ID)).toBe(1);

    jest.advanceTimersByTime(IDLE_TIMEOUT_MS);
    expect(refused.close).not.toHaveBeenCalled();
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(registry.countForUser(USER_ID)).toBe(0);
  });

  test('does not refuse sessions of other users when one user is at the cap', () => {
    const registry = new ExecSessionRegistry();

    registry.open(buildHandle(USER_ID, 'session-1'));
    registry.open(buildHandle(USER_ID, 'session-2'));

    expect(() => registry.open(buildHandle(OTHER_USER_ID, 'session-3'))).not.toThrow();
  });

  test('closes an idle session with idle-timeout and frees its slot', () => {
    const registry = new ExecSessionRegistry({
      maxSessionsPerUser: 1,
      idleTimeoutMs: IDLE_TIMEOUT_MS,
    });
    const first = buildHandle(USER_ID, 'session-1');

    registry.open(first);

    jest.advanceTimersByTime(IDLE_TIMEOUT_MS - 1);
    expect(first.close).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(first.close).toHaveBeenCalledWith(EXEC_DENIAL.IDLE_TIMEOUT);
    expect(registry.countForUser(USER_ID)).toBe(0);

    expect(() => registry.open(buildHandle(USER_ID, 'session-2'))).not.toThrow();
  });

  test('keeps a session alive across several idle windows while it is touched', () => {
    const registry = new ExecSessionRegistry({ idleTimeoutMs: IDLE_TIMEOUT_MS });
    const handle = buildHandle(USER_ID, 'session-1');

    registry.open(handle);

    for (let round = 0; round < 3; round++) {
      jest.advanceTimersByTime(IDLE_TIMEOUT_MS - 1000);
      registry.touch('session-1');
    }
    expect(handle.close).not.toHaveBeenCalled();

    jest.advanceTimersByTime(IDLE_TIMEOUT_MS);
    expect(handle.close).toHaveBeenCalledWith(EXEC_DENIAL.IDLE_TIMEOUT);
  });

  test('close removes a session without invoking its handle and stops the idle timer', () => {
    const registry = new ExecSessionRegistry({ idleTimeoutMs: IDLE_TIMEOUT_MS });
    const first = buildHandle(USER_ID, 'session-1');
    const second = buildHandle(USER_ID, 'session-2');

    registry.open(first);
    registry.open(second);

    registry.close('session-1');

    expect(registry.countForUser(USER_ID)).toBe(1);
    expect(first.close).not.toHaveBeenCalled();

    jest.advanceTimersByTime(5 * IDLE_TIMEOUT_MS);
    expect(first.close).not.toHaveBeenCalled();
    expect(second.close).toHaveBeenCalledWith(EXEC_DENIAL.IDLE_TIMEOUT);
  });

  test('closing an unknown session is a no-op', () => {
    const registry = new ExecSessionRegistry();
    const handle = buildHandle(USER_ID, 'session-1');

    registry.open(handle);
    registry.close('unknown-session');

    expect(registry.countForUser(USER_ID)).toBe(1);
    expect(handle.close).not.toHaveBeenCalled();
  });

  test('countForUser reflects open and closed sessions per user', () => {
    const registry = new ExecSessionRegistry();

    registry.open(buildHandle(USER_ID, 'session-1'));
    registry.open(buildHandle(USER_ID, 'session-2'));
    registry.open(buildHandle(OTHER_USER_ID, 'session-3'));

    expect(registry.countForUser(USER_ID)).toBe(2);
    expect(registry.countForUser(OTHER_USER_ID)).toBe(1);
    expect(registry.countForUser('user-3')).toBe(0);

    registry.close('session-1');
    expect(registry.countForUser(USER_ID)).toBe(1);
  });

  test('isIdle reports whether the idle window has elapsed since the last activity', () => {
    const registry = new ExecSessionRegistry({ idleTimeoutMs: IDLE_TIMEOUT_MS });
    const handle = buildHandle(USER_ID, 'session-1');

    registry.open(handle);

    expect(registry.isIdle('session-1', IDLE_TIMEOUT_MS - 1)).toBe(false);
    expect(registry.isIdle('session-1', IDLE_TIMEOUT_MS)).toBe(true);

    jest.setSystemTime(30 * 1000);
    registry.touch('session-1');
    expect(registry.isIdle('session-1', 30 * 1000 + IDLE_TIMEOUT_MS - 1)).toBe(false);
    expect(registry.isIdle('session-1', 30 * 1000 + IDLE_TIMEOUT_MS)).toBe(true);

    expect(registry.isIdle('unknown-session', Date.now())).toBe(false);
  });
});
