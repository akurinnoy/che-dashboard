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

import { dashboardBackendPrefix } from '@/services/backend-client/const';

/**
 * Wire protocol of the agent sandbox exec WebSocket.
 *
 * The `ExecDenialCode` literals mirror the backend `EXEC_DENIAL` contract
 * one-to-one and must not drift: every code the backend is known to send in
 * an `error` frame has a literal here, and vice versa. Codes the frontend
 * does not know yet (backend/frontend skew) are not rejected — they travel
 * in error frames as plain strings and the UI maps them to its generic
 * error state.
 */

/**
 * The WebSocket subprotocol negotiated with the exec endpoint. Only the
 * NAME is the Kubernetes channel protocol's — it matches the subprotocol
 * the cluster-side pods/exec plumbing negotiates, pinning this socket to
 * the exec purpose. The frames are NOT the Kubernetes binary channel wire
 * format: this client speaks the JSON envelopes defined below.
 */
export const EXEC_SUBPROTOCOL = 'v4.channel.k8s.io';

/** The command to run inside the agent sandbox. */
export type ExecCommand = 'agent' | 'shell';

/**
 * Every reason code the backend reports in an `error` frame, as a runtime
 * array. Mirrors the backend `EXEC_DENIAL` values one-to-one; the
 * `ExecDenialCode` union is derived from this array so the wire contract and
 * the type cannot drift apart.
 */
export const EXEC_DENIAL_CODES = [
  'unauthenticated',
  'origin-rejected',
  'subprotocol-rejected',
  'agent-sandbox-disabled',
  'invalid-request',
  'client-target-refused',
  'still-provisioning',
  'sandbox-not-found',
  'forbidden',
  'sandbox-stopped',
  'supervisor-target-refused',
  'label-mismatch-refused',
  'exec-webhook-unavailable',
  'session-limit-reached',
  'idle-timeout',
  'token-expired',
  'sandbox-target-changed',
  'internal-error',
] as const;

/**
 * The reason codes the backend reports in an `error` frame.
 * Kept in sync with the backend `EXEC_DENIAL` values.
 */
export type ExecDenialCode = (typeof EXEC_DENIAL_CODES)[number];

/** A frame the client sends to the sandbox process stdin. */
export interface ExecClientInputFrame {
  op: 'input';
  data: string;
}

/** A frame the client sends when the terminal size changes. */
export interface ExecClientResizeFrame {
  op: 'resize';
  cols: number;
  rows: number;
}

/** A frame the client sends to close the session. */
export interface ExecClientCloseFrame {
  op: 'close';
}

/** A frame the client can send over the exec WebSocket. */
export type ExecClientFrame = ExecClientInputFrame | ExecClientResizeFrame | ExecClientCloseFrame;

/** A frame the sandbox sends with process output. */
export interface ExecServerOutputFrame {
  op: 'output';
  data: string;
}

/**
 * A frame the backend sends when it refuses or drops the session. The `code`
 * is typed as a plain `string` rather than `ExecDenialCode`: on
 * backend/frontend skew the backend may report a code this frontend does not
 * know yet, and such frames must reach the UI, which maps unknown codes to
 * its generic error state.
 */
export interface ExecServerErrorFrame {
  op: 'error';
  code: string;
  message: string;
}

/** A frame the backend sends when the process exits. */
export interface ExecServerExitFrame {
  op: 'exit';
  exitCode: number;
}

/** A frame the backend sends to keep the connection alive. */
export interface ExecServerKeepAliveFrame {
  op: 'keep-alive';
}

/** A frame the backend can send over the exec WebSocket. */
export type ExecServerFrame =
  | ExecServerOutputFrame
  | ExecServerErrorFrame
  | ExecServerExitFrame
  | ExecServerKeepAliveFrame;

/**
 * Builds the exec endpoint URL for the given sandbox.
 *
 * The scheme follows the page protocol: `wss:` when the dashboard is served
 * over `https:`, `ws:` otherwise. Query values are URL-encoded; only the
 * `namespace`, `sandboxName` and `command` parameters are ever sent.
 */
export function buildExecWebSocketUrl(
  namespace: string,
  sandboxName: string,
  command: ExecCommand,
): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const params = `namespace=${encodeURIComponent(namespace)}&sandboxName=${encodeURIComponent(
    sandboxName,
  )}&command=${command}`;
  return `${proto}//${window.location.host}${dashboardBackendPrefix}/agent-sandbox/exec?${params}`;
}
