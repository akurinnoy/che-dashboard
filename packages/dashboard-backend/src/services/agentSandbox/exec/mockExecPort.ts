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

import { V1Pod } from '@kubernetes/client-node';

import { getDevWorkspaceClient } from '@/routes/api/helpers/getDevWorkspaceClient';
import { ExecCommand } from '@/services/agentSandbox/exec/execProtocol';
import {
  AgentSandboxClusterReader,
  AgentSandboxDevWorkspace,
  AgentSandboxExecTarget,
} from '@/services/agentSandbox/exec/execTargetResolver';

/**
 * MOCK — swap-ready. This module fakes the cluster boundary of the agent
 * sandbox exec channel so the surrounding plumbing can be built and tested
 * without a live cluster. The real implementation is the exec plumbing of
 * the Kubernetes client: a WebSocket negotiated with the
 * `v4.channel.k8s.io` subprotocol against the apiserver's `pods/exec`
 * endpoint. Each exported factory below names its own swap point.
 *
 * Known-open questions, kept as questions rather than assumptions:
 * - Does the exec admission verdict apply to pods without the operator's
 *   labels?
 * - Is supervision inherited through pods/exec?
 * - How does the WebSocket upgrade traverse the gateway?
 * - In a multi-replica deployment, must a connection not be load-balanced
 *   mid-session?
 */

/**
 * A live exec session against a sandbox container. The mock mirrors the
 * surface of the real pods/exec stream: `write` feeds stdin, `onOutput`
 * receives stdout, `resize` updates the terminal size, and `close`
 * terminates the session.
 */
export interface MockExecSession {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  close(): void;
  onOutput(cb: (data: string) => void): void;
  onExit(cb: (exitCode: number) => void): void;
}

/**
 * The error a mock cluster read raises for an object that was never
 * registered. It carries `statusCode: 404`, the shape of the wrapped API
 * errors the exec target resolver classifies.
 */
class MockObjectNotFoundError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'MockObjectNotFoundError';
  }
}

/**
 * MOCK — swap-ready: the real implementation reads DevWorkspaces and pods
 * through the Kubernetes client with the caller's token, so Kubernetes RBAC
 * decides what the caller may see.
 *
 * Builds a cluster reader backed by in-memory fixture registries. Pod
 * reads come only from the pod registry, keyed by `namespace/podName`, so
 * a pod fetch never escapes the namespace the resolver passes. A
 * DevWorkspace read resolves a registered fixture when one exists;
 * otherwise it delegates to the devworkspace client of the given token —
 * the same jest-mockable client every backend spec already fakes.
 *
 * @param token the caller's token, forwarded to the devworkspace client
 * @returns the reader plus the fixture registration methods
 */
export function createMockClusterReader(token: string): AgentSandboxClusterReader & {
  registerPod(pod: V1Pod): void;
  registerDevWorkspace(namespace: string, name: string, dw: AgentSandboxDevWorkspace): void;
} {
  const pods = new Map<string, V1Pod>();
  const devWorkspaces = new Map<string, AgentSandboxDevWorkspace>();

  return {
    async getDevWorkspace(
      namespace: string,
      sandboxName: string,
    ): Promise<AgentSandboxDevWorkspace> {
      const registered = devWorkspaces.get(`${namespace}/${sandboxName}`);
      if (registered !== undefined) {
        return registered;
      }
      return getDevWorkspaceClient(token).devworkspaceApi.getByName(namespace, sandboxName);
    },

    async getPod(namespace: string, podName: string): Promise<V1Pod> {
      const pod = pods.get(`${namespace}/${podName}`);
      if (pod === undefined) {
        throw new MockObjectNotFoundError(
          404,
          `No pod named "${podName}" is registered in the namespace "${namespace}".`,
        );
      }
      return pod;
    },

    registerPod(pod: V1Pod): void {
      const namespace = pod.metadata?.namespace;
      const podName = pod.metadata?.name;
      if (!namespace || !podName) {
        throw new Error('A registered pod must carry a namespace and a name.');
      }
      pods.set(`${namespace}/${podName}`, pod);
    },

    registerDevWorkspace(namespace: string, name: string, dw: AgentSandboxDevWorkspace): void {
      devWorkspaces.set(`${namespace}/${name}`, dw);
    },
  };
}

/**
 * MOCK — swap-ready: the real implementation is the upgraded pods/exec
 * stream of the Kubernetes client, negotiated with the
 * `v4.channel.k8s.io` subprotocol against the apiserver.
 *
 * Simulates an ephemeral PTY on the resolved exec target. Every call
 * produces an independent session: a fresh PTY per connection. The session
 * queues a banner line naming the pod, container, and command, delivers it
 * to the first `onOutput` listener, echoes written data back as output,
 * records resizes, and invokes every `onExit` listener with exit code 0
 * once `close` is called. Output produced before a listener registers is
 * buffered and flushed on registration, so the banner is never lost.
 *
 * @param target the pod and container the session attaches to
 * @param command the kind of interactive session to open
 * @returns the session handle
 */
export function startMockExecSession(
  target: AgentSandboxExecTarget,
  command: ExecCommand,
): MockExecSession {
  let closed = false;
  const outputListeners: Array<(data: string) => void> = [];
  const exitListeners: Array<(exitCode: number) => void> = [];
  // Recorded but never surfaced: the resize frames of a real PTY change
  // the terminal size without producing output.
  const resizes: Array<{ cols: number; rows: number }> = [];
  const pendingOutput: string[] = [
    `mock exec attached to ${target.podName}/${target.containerName} (command: ${command})`,
  ];

  const emit = (data: string): void => {
    if (outputListeners.length === 0) {
      pendingOutput.push(data);
      return;
    }
    outputListeners.forEach(listener => listener(data));
  };

  return {
    write(data: string): void {
      if (closed) {
        return;
      }
      emit(data);
    },

    resize(cols: number, rows: number): void {
      if (closed) {
        return;
      }
      resizes.push({ cols, rows });
    },

    close(): void {
      if (closed) {
        return;
      }
      closed = true;
      exitListeners.forEach(listener => listener(0));
    },

    onOutput(cb: (data: string) => void): void {
      outputListeners.push(cb);
      // Flush everything emitted before this listener registered.
      while (pendingOutput.length > 0) {
        const data = pendingOutput.shift();
        if (data !== undefined) {
          cb(data);
        }
      }
    },

    onExit(cb: (exitCode: number) => void): void {
      if (closed) {
        cb(0);
        return;
      }
      exitListeners.push(cb);
    },
  };
}

/** The decoded payload segment of a JWT, narrowed to the claims read here. */
interface DecodedTokenPayload {
  exp?: unknown;
}

/**
 * Decodes the base64url payload segment of a JWT. Anything malformed — a
 * wrong segment count, an undecodable segment, a non-JSON body, or a
 * non-object body — yields undefined.
 */
function decodeTokenPayload(token: string): DecodedTokenPayload | undefined {
  const segments = token.split('.');
  if (segments.length !== 3) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null) {
      return undefined;
    }
    return parsed as DecodedTokenPayload;
  } catch {
    return undefined;
  }
}

/**
 * MOCK — swap-ready: the real implementation validates the caller's token
 * through the platform's own token introspection, not by decoding the
 * token locally.
 *
 * Builds the mock token check for supervision: `isMockTokenNotExpired`
 * answers whether a token is decodable and its `exp` claim (seconds since
 * the epoch) is still in the future. It is NOT an authentication check: it
 * verifies no signature, issuer, or audience, and a forged token with a
 * future `exp` passes it. A revoked or malformed token is reported as
 * expired.
 *
 * @param revoked tokens that must never pass the check
 * @returns the validator exposing isMockTokenNotExpired
 */
export function createMockTokenValidator(revoked: string[] = []): {
  isMockTokenNotExpired(token: string): boolean;
} {
  const revokedTokens = new Set(revoked);
  return {
    isMockTokenNotExpired(token: string): boolean {
      if (revokedTokens.has(token)) {
        return false;
      }
      const payload = decodeTokenPayload(token);
      if (payload === undefined || typeof payload.exp !== 'number') {
        return false;
      }
      return payload.exp > Date.now() / 1000;
    },
  };
}
