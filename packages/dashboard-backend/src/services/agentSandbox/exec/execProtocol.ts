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

/**
 * The WebSocket subprotocol of the exec channel. It is the standard
 * Kubernetes channel protocol: the binary frames of the upgraded
 * connection carry one channel per stream, so a text frame prefixed with
 * a channel byte maps onto stdin, stdout, and stderr.
 */
export const EXEC_SUBPROTOCOL = 'v4.channel.k8s.io';

/**
 * The machine-readable denial codes of the exec channel. Every refusal
 * the server can signal is named here, so the client can map a denial to
 * a user-facing message without parsing prose.
 */
export const EXEC_DENIAL = {
  UNAUTHENTICATED: 'unauthenticated',
  ORIGIN_REJECTED: 'origin-rejected',
  SUBPROTOCOL_REJECTED: 'subprotocol-rejected',
  AGENT_SANDBOX_DISABLED: 'agent-sandbox-disabled',
  INVALID_REQUEST: 'invalid-request',
  CLIENT_TARGET_REFUSED: 'client-target-refused',
  STILL_PROVISIONING: 'still-provisioning',
  SANDBOX_NOT_FOUND: 'sandbox-not-found',
  FORBIDDEN: 'forbidden',
  SANDBOX_STOPPED: 'sandbox-stopped',
  SUPERVISOR_TARGET_REFUSED: 'supervisor-target-refused',
  LABEL_MISMATCH_REFUSED: 'label-mismatch-refused',
  EXEC_WEBHOOK_UNAVAILABLE: 'exec-webhook-unavailable',
  SESSION_LIMIT_REACHED: 'session-limit-reached',
  IDLE_TIMEOUT: 'idle-timeout',
  TOKEN_EXPIRED: 'token-expired',
  SANDBOX_TARGET_CHANGED: 'sandbox-target-changed',
  INTERNAL_ERROR: 'internal-error',
} as const;

export type ExecDenialCode = (typeof EXEC_DENIAL)[keyof typeof EXEC_DENIAL];

/** The kind of interactive session a client asks to open on the sandbox. */
export type ExecCommand = 'agent' | 'shell';

/** A frame sent by the client over the exec channel. */
export type ExecClientFrame =
  | { op: 'input'; data: string }
  | { op: 'resize'; cols: number; rows: number }
  | { op: 'close' };

/** A frame sent by the server over the exec channel. */
export type ExecServerFrame =
  | { op: 'output'; data: string }
  | { op: 'error'; code: ExecDenialCode; message: string }
  | { op: 'exit'; exitCode: number }
  | { op: 'keep-alive' };
