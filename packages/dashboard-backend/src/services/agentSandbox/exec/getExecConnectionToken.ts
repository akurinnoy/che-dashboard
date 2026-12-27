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

/**
 * MOCK — swap-ready. The name of the gateway-bridged session cookie.
 *
 * Browsers cannot set an `Authorization` header on a WebSocket upgrade, so
 * the production path does not carry the bearer token in the upgrade
 * request. Instead, the gateway bridges the caller's session into a cookie
 * of this name that it forwards with the upgrade. That bridge is mocked
 * here: this module simply reads the cookie the gateway would set, so the
 * surrounding exec plumbing can be built and tested without the gateway.
 * Swapping in the real bridge means producing this cookie in the gateway,
 * not changing this module's contract.
 *
 * Never log the value read here: it is the caller's credential.
 */
const SESSION_COOKIE_NAME = 'agent_sandbox_session';

const BEARER_PREFIX = 'Bearer ';

/** The decoded payload segment of a JWT, narrowed to the claims read here. */
interface ExecTokenPayload {
  preferred_username?: unknown;
  sub?: unknown;
}

/**
 * Returns the caller's token of an exec connection attempt, or undefined
 * when the attempt carries no token at all.
 *
 * Two paths are recognized, in this order:
 * - `Authorization: Bearer <token>` — the local/dev path, where the client
 *   is a script that can set headers on the upgrade freely;
 * - the `agent_sandbox_session` cookie — the MOCK gateway cookie bridge
 *   described on {@link SESSION_COOKIE_NAME}, the production path.
 *
 * The returned value is the caller's credential. Never log it.
 *
 * @param request the upgrade request
 * @returns the bearer token, or undefined when neither path yields one
 */
export function getExecConnectionToken(request: FastifyRequest): string | undefined {
  const authorization = request.headers.authorization;
  if (typeof authorization === 'string' && authorization.startsWith(BEARER_PREFIX)) {
    const token = authorization.slice(BEARER_PREFIX.length).trim();
    if (token) {
      return token;
    }
  }

  const cookie = request.headers.cookie;
  if (typeof cookie === 'string') {
    for (const part of cookie.split(';')) {
      const separatorIndex = part.indexOf('=');
      if (separatorIndex < 0) {
        continue;
      }
      const name = part.slice(0, separatorIndex).trim();
      if (name === SESSION_COOKIE_NAME) {
        const value = part.slice(separatorIndex + 1).trim();
        if (value) {
          return value;
        }
      }
    }
  }

  return undefined;
}

/**
 * Decodes the base64url payload segment of a JWT. Anything malformed — a
 * wrong segment count, an undecodable segment, a non-JSON body, or a
 * non-object body — yields undefined.
 */
function decodeTokenPayload(token: string): ExecTokenPayload | undefined {
  const segments = token.split('.');
  if (segments.length !== 3) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null) {
      return undefined;
    }
    return parsed as ExecTokenPayload;
  } catch {
    return undefined;
  }
}

/**
 * Decodes the caller id the token's claims name — the `preferred_username`
 * claim, falling back to `sub` — WITHOUT verifying the token: no signature,
 * expiry, issuer, or audience check runs here, so the value is only as
 * trustworthy as the verification the caller performs around it. A token
 * whose payload names neither claim, or that cannot be decoded, yields
 * undefined. The "Unchecked" in the name is load-bearing: callers must not
 * treat the result as proof of identity, only as the id the token claims.
 *
 * @param token the caller's token
 * @returns the caller id the token's claims name, or undefined
 */
export function decodeExecCallerIdUnchecked(token: string): string | undefined {
  const payload = decodeTokenPayload(token);
  if (payload === undefined) {
    return undefined;
  }
  if (typeof payload.preferred_username === 'string' && payload.preferred_username) {
    return payload.preferred_username;
  }
  if (typeof payload.sub === 'string' && payload.sub) {
    return payload.sub;
  }
  return undefined;
}
