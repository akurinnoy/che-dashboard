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

import { assertAllowedExecUpgrade } from '@/services/agentSandbox/exec/execOriginAllowlist';
import { EXEC_DENIAL, EXEC_SUBPROTOCOL } from '@/services/agentSandbox/exec/execProtocol';
import { AgentSandboxExecDeniedError } from '@/services/agentSandbox/exec/execTargetResolver';
import {
  decodeExecCallerIdUnchecked,
  getExecConnectionToken,
} from '@/services/agentSandbox/exec/getExecConnectionToken';

const ALLOWED_ORIGINS_ENV = 'AGENT_SANDBOX_EXEC_ALLOWED_ORIGINS';
const originalAllowedOrigins = process.env[ALLOWED_ORIGINS_ENV];

/**
 * Builds the minimal request surface the exec connection auth reads: the
 * headers alone, cast to FastifyRequest the way the other backend specs
 * cast partial fakes.
 */
function buildRequest(headers: Record<string, string | undefined>): FastifyRequest {
  return { headers } as unknown as FastifyRequest;
}

/** Encodes a JWT whose payload carries the given claims. */
function buildJwt(payload: Record<string, unknown>): string {
  const encodeSegment = (value: object): string =>
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
  return `${encodeSegment({ alg: 'none', typ: 'JWT' })}.${encodeSegment(payload)}.mock-signature`;
}

/** Runs the guard and returns the denial it raised, if any. */
function captureDenial(run: () => void): AgentSandboxExecDeniedError | undefined {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(AgentSandboxExecDeniedError);
    return error as AgentSandboxExecDeniedError;
  }
  return undefined;
}

describe('getExecConnectionToken', () => {
  test('returns the bearer token of an authorization header', () => {
    const request = buildRequest({ authorization: 'Bearer abc' });

    expect(getExecConnectionToken(request)).toBe('abc');
  });

  test('returns the value of the session cookie among other cookies', () => {
    const request = buildRequest({
      cookie: 'theme=dark; agent_sandbox_session=session-token-123; other=value',
    });

    expect(getExecConnectionToken(request)).toBe('session-token-123');
  });

  test('returns undefined when neither a bearer header nor the session cookie is present', () => {
    const request = buildRequest({});

    expect(getExecConnectionToken(request)).toBeUndefined();
  });
});

describe('decodeExecCallerIdUnchecked', () => {
  test('decodes the preferred_username claim of the token payload', () => {
    const token = buildJwt({ preferred_username: 'alice', sub: 'user-123' });

    expect(decodeExecCallerIdUnchecked(token)).toBe('alice');
  });

  test('falls back to the sub claim when preferred_username is absent', () => {
    const token = buildJwt({ sub: 'user-123' });

    expect(decodeExecCallerIdUnchecked(token)).toBe('user-123');
  });

  test('returns undefined for a malformed token', () => {
    expect(decodeExecCallerIdUnchecked('not-a-jwt')).toBeUndefined();
  });
});

describe('assertAllowedExecUpgrade', () => {
  afterAll(() => {
    if (originalAllowedOrigins === undefined) {
      delete process.env[ALLOWED_ORIGINS_ENV];
    } else {
      process.env[ALLOWED_ORIGINS_ENV] = originalAllowedOrigins;
    }
  });

  test('accepts a same-host origin that offers the exec subprotocol', () => {
    const request = buildRequest({
      host: 'che.example',
      origin: 'https://che.example',
      'sec-websocket-protocol': `base64, ${EXEC_SUBPROTOCOL}`,
    });

    expect(() => assertAllowedExecUpgrade(request)).not.toThrow();
  });

  test('rejects a foreign origin with origin-rejected', () => {
    const request = buildRequest({
      host: 'che.example',
      origin: 'https://evil.example',
      'sec-websocket-protocol': EXEC_SUBPROTOCOL,
    });

    const denial = captureDenial(() => assertAllowedExecUpgrade(request));
    expect(denial?.code).toBe(EXEC_DENIAL.ORIGIN_REJECTED);
  });

  test('rejects a missing origin header with origin-rejected', () => {
    const request = buildRequest({
      host: 'che.example',
      'sec-websocket-protocol': EXEC_SUBPROTOCOL,
    });

    const denial = captureDenial(() => assertAllowedExecUpgrade(request));
    expect(denial?.code).toBe(EXEC_DENIAL.ORIGIN_REJECTED);
  });

  test('accepts an origin listed in the allowed origins environment variable', () => {
    process.env[ALLOWED_ORIGINS_ENV] = 'https://trusted.example';
    const request = buildRequest({
      host: 'che.example',
      origin: 'https://trusted.example',
      'sec-websocket-protocol': EXEC_SUBPROTOCOL,
    });

    expect(() => assertAllowedExecUpgrade(request)).not.toThrow();
  });

  test('accepts a same-host origin when the host header carries an explicit default port', () => {
    const request = buildRequest({
      host: 'che.example:443',
      origin: 'https://che.example',
      'sec-websocket-protocol': EXEC_SUBPROTOCOL,
    });

    expect(() => assertAllowedExecUpgrade(request)).not.toThrow();
  });

  test('accepts a same-host origin regardless of case', () => {
    const request = buildRequest({
      host: 'CHE.Example',
      origin: 'https://che.example',
      'sec-websocket-protocol': EXEC_SUBPROTOCOL,
    });

    expect(() => assertAllowedExecUpgrade(request)).not.toThrow();
  });

  test('accepts an allowlist entry with a trailing slash or an explicit default port', () => {
    process.env[ALLOWED_ORIGINS_ENV] = 'https://trusted.example/, https://other.example:443';
    const trusted = buildRequest({
      host: 'che.example',
      origin: 'https://trusted.example',
      'sec-websocket-protocol': EXEC_SUBPROTOCOL,
    });
    const withPort = buildRequest({
      host: 'che.example',
      origin: 'https://other.example',
      'sec-websocket-protocol': EXEC_SUBPROTOCOL,
    });

    expect(() => assertAllowedExecUpgrade(trusted)).not.toThrow();
    expect(() => assertAllowedExecUpgrade(withPort)).not.toThrow();
  });

  test('accepts an allowlist entry regardless of case', () => {
    process.env[ALLOWED_ORIGINS_ENV] = 'https://Trusted.Example';
    const request = buildRequest({
      host: 'che.example',
      origin: 'https://trusted.example',
      'sec-websocket-protocol': EXEC_SUBPROTOCOL,
    });

    expect(() => assertAllowedExecUpgrade(request)).not.toThrow();
  });

  test('rejects an allowlist entry without a scheme instead of matching everything', () => {
    process.env[ALLOWED_ORIGINS_ENV] = 'trusted.example';
    const request = buildRequest({
      host: 'che.example',
      origin: 'https://trusted.example',
      'sec-websocket-protocol': EXEC_SUBPROTOCOL,
    });

    const denial = captureDenial(() => assertAllowedExecUpgrade(request));
    expect(denial?.code).toBe(EXEC_DENIAL.ORIGIN_REJECTED);
    delete process.env[ALLOWED_ORIGINS_ENV];
  });

  test('rejects a subprotocol that omits the exec subprotocol with subprotocol-rejected', () => {
    const request = buildRequest({
      host: 'che.example',
      origin: 'https://che.example',
      'sec-websocket-protocol': 'v5.channel.k8s.io',
    });

    const denial = captureDenial(() => assertAllowedExecUpgrade(request));
    expect(denial?.code).toBe(EXEC_DENIAL.SUBPROTOCOL_REJECTED);
  });
});
