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

import { FastifyRequest } from 'fastify';

import { EXEC_DENIAL, EXEC_SUBPROTOCOL } from '@/services/agentSandbox/exec/execProtocol';
import { AgentSandboxExecDeniedError } from '@/services/agentSandbox/exec/execTargetResolver';

/**
 * Comma-separated origins the exec upgrade accepts beyond the request's
 * own host — set when the dashboard is served under a different origin
 * than the one the browser upgrades from.
 */
const ALLOWED_ORIGINS_ENV = 'AGENT_SANDBOX_EXEC_ALLOWED_ORIGINS';

/**
 * Asserts that a WebSocket upgrade to the exec channel may proceed, and
 * refuses cross-site WebSocket hijacking attempts.
 *
 * A hijacked page on another origin can open a WebSocket to this server
 * while riding the victim's ambient credentials, so the upgrade must be
 * pinned to the site the caller is really on. Two checks enforce that:
 * - the `origin` header must be present and its host must be the request's
 *   own `host`, or one of the comma-separated origins configured through
 *   `AGENT_SANDBOX_EXEC_ALLOWED_ORIGINS`;
 * - the `sec-websocket-protocol` header must offer the exec subprotocol,
 *   so a connection that never intended to speak the exec channel — and
 *   therefore was not started by the dashboard's own client — is refused.
 *
 * The function returns silently on success and throws an
 * {@link AgentSandboxExecDeniedError} with the matching denial code
 * otherwise.
 *
 * @param request the upgrade request
 * @throws AgentSandboxExecDeniedError with `origin-rejected` or
 *   `subprotocol-rejected`
 */
export function assertAllowedExecUpgrade(request: FastifyRequest): void {
  assertOriginAllowed(request);
  assertSubprotocolOffered(request);
}

/**
 * Narrows a header to its first string value: proxies occasionally repeat
 * a header, and the first occurrence is the one the client sent.
 */
function readHeader(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

/** Refuses the upgrade unless the origin is the request's own host or allowlisted. */
function assertOriginAllowed(request: FastifyRequest): void {
  const origin = readHeader(request.headers.origin);
  const host = readHeader(request.headers.host);
  if (!origin || !host) {
    throw new AgentSandboxExecDeniedError(
      EXEC_DENIAL.ORIGIN_REJECTED,
      'The exec connection must state the origin it is upgraded from.',
    );
  }

  let originHost: string | undefined;
  try {
    originHost = new URL(origin).host;
  } catch {
    originHost = undefined;
  }

  if (originHost === host || readAllowedOrigins().includes(origin)) {
    return;
  }
  throw new AgentSandboxExecDeniedError(
    EXEC_DENIAL.ORIGIN_REJECTED,
    'The origin of the exec connection is not allowed to upgrade.',
  );
}

/** Refuses the upgrade unless the client offers the exec subprotocol. */
function assertSubprotocolOffered(request: FastifyRequest): void {
  const offered = readHeader(request.headers['sec-websocket-protocol']);
  const protocols = (offered ?? '')
    .split(',')
    .map(protocol => protocol.trim())
    .filter(protocol => protocol.length > 0);
  if (protocols.includes(EXEC_SUBPROTOCOL)) {
    return;
  }
  throw new AgentSandboxExecDeniedError(
    EXEC_DENIAL.SUBPROTOCOL_REJECTED,
    'The exec connection must offer the exec channel subprotocol.',
  );
}

/** Reads the allowlisted origins from the environment, trimmed and without empty entries. */
function readAllowedOrigins(): string[] {
  const configured = process.env[ALLOWED_ORIGINS_ENV];
  if (!configured) {
    return [];
  }
  return configured
    .split(',')
    .map(origin => origin.trim())
    .filter(origin => origin.length > 0);
}
