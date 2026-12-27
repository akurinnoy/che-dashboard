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

import { V1alpha2DevWorkspace } from '@devfile/api';
import { V1Pod } from '@kubernetes/client-node';

import { getDevWorkspaceClient } from '@/routes/api/helpers/getDevWorkspaceClient';
import { AgentSandboxExecTarget } from '@/services/agentSandbox/exec/execTargetResolver';
import {
  createMockClusterReader,
  createMockTokenValidator,
  startMockExecSession,
} from '@/services/agentSandbox/exec/mockExecPort';

jest.mock('@/routes/api/helpers/getDevWorkspaceClient');

const getByName = jest.fn();
const mockGetDevWorkspaceClient = getDevWorkspaceClient as jest.Mock;

const TOKEN = 'user-token';
const NAMESPACE = 'user-dev';
const SANDBOX_NAME = 'my-sandbox';
const POD_NAME = 'sandbox-pod-1234';
const CONTAINER_NAME = 'main';

function buildDevWorkspace(): V1alpha2DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: { name: SANDBOX_NAME, namespace: NAMESPACE },
  };
}

function buildPod(): V1Pod {
  return {
    metadata: { name: POD_NAME, namespace: NAMESPACE },
    spec: { containers: [{ name: CONTAINER_NAME }] },
  };
}

function buildExecTarget(): AgentSandboxExecTarget {
  return {
    namespace: NAMESPACE,
    sandboxName: SANDBOX_NAME,
    podName: POD_NAME,
    containerName: CONTAINER_NAME,
    devWorkspaceUid: 'dw-uid-1',
  };
}

describe('createMockClusterReader', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetDevWorkspaceClient.mockReturnValue({
      devworkspaceApi: { getByName },
    });
  });

  test('resolves a previously registered pod', async () => {
    const reader = createMockClusterReader(TOKEN);
    const pod = buildPod();
    reader.registerPod(pod);

    await expect(reader.getPod(NAMESPACE, POD_NAME)).resolves.toBe(pod);
  });

  test('rejects an unknown pod name with a 404 status code', async () => {
    const reader = createMockClusterReader(TOKEN);

    let thrown: unknown;
    await reader.getPod(NAMESPACE, 'unknown-pod').catch((e: unknown) => (thrown = e));

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as { statusCode?: unknown }).statusCode).toBe(404);
  });

  test('keys the pod registry by namespace', async () => {
    const reader = createMockClusterReader(TOKEN);
    reader.registerPod(buildPod());

    // The pod is registered in NAMESPACE; asking from another namespace
    // must miss the registry, because pod fetches only ever use the
    // namespace the resolver passes.
    await expect(reader.getPod('other-namespace', POD_NAME)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  test('delegates DevWorkspace reads to the client of the given token', async () => {
    const reader = createMockClusterReader(TOKEN);
    const devWorkspace = buildDevWorkspace();
    getByName.mockResolvedValue(devWorkspace);

    await expect(reader.getDevWorkspace(NAMESPACE, SANDBOX_NAME)).resolves.toBe(devWorkspace);
    expect(mockGetDevWorkspaceClient).toHaveBeenCalledWith(TOKEN);
    expect(getByName).toHaveBeenCalledWith(NAMESPACE, SANDBOX_NAME);
  });

  test('resolves a registered DevWorkspace fixture without touching the client', async () => {
    const reader = createMockClusterReader(TOKEN);
    const devWorkspace = buildDevWorkspace();
    reader.registerDevWorkspace(NAMESPACE, SANDBOX_NAME, devWorkspace);

    await expect(reader.getDevWorkspace(NAMESPACE, SANDBOX_NAME)).resolves.toBe(devWorkspace);
    expect(mockGetDevWorkspaceClient).not.toHaveBeenCalled();
    expect(getByName).not.toHaveBeenCalled();
  });
});

describe('startMockExecSession', () => {
  test('emits the banner line on output', () => {
    const session = startMockExecSession(buildExecTarget(), 'shell');
    const outputs: string[] = [];
    session.onOutput(data => outputs.push(data));

    expect(outputs).toEqual([
      `mock exec attached to ${POD_NAME}/${CONTAINER_NAME} (command: shell)`,
    ]);
  });

  test('echoes written data back as an output event', () => {
    const session = startMockExecSession(buildExecTarget(), 'shell');
    const outputs: string[] = [];
    session.onOutput(data => outputs.push(data));

    session.write('echo hi');

    // The echo arrives after the banner, proving the stream stays intact.
    expect(outputs.indexOf('echo hi')).toBe(1);
  });

  test('records a resize without breaking the stream', () => {
    const session = startMockExecSession(buildExecTarget(), 'shell');
    const outputs: string[] = [];
    session.onOutput(data => outputs.push(data));

    expect(() => session.resize(120, 40)).not.toThrow();

    session.write('echo after resize');
    expect(outputs).toContain('echo after resize');
  });

  test('fires onExit(0) after close()', () => {
    const session = startMockExecSession(buildExecTarget(), 'shell');
    const exitCodes: number[] = [];
    session.onExit(exitCode => exitCodes.push(exitCode));

    session.close();

    expect(exitCodes).toEqual([0]);
  });

  test('every session is an independent PTY', () => {
    const first = startMockExecSession(buildExecTarget(), 'agent');
    const second = startMockExecSession(buildExecTarget(), 'agent');
    const firstOutputs: string[] = [];
    const secondOutputs: string[] = [];
    const secondExits: number[] = [];
    first.onOutput(data => firstOutputs.push(data));
    second.onOutput(data => secondOutputs.push(data));
    second.onExit(exitCode => secondExits.push(exitCode));

    first.write('echo hi');
    first.close();

    // The second session saw only its own banner and survives the first
    // session's teardown: one connection, one ephemeral PTY.
    expect(secondOutputs).toEqual([
      `mock exec attached to ${POD_NAME}/${CONTAINER_NAME} (command: agent)`,
    ]);
    expect(secondExits).toEqual([]);

    second.close();
  });
});

describe('createMockTokenValidator', () => {
  function buildToken(exp: number): string {
    const encodeSegment = (value: object): string =>
      Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
    return `${encodeSegment({ alg: 'none', typ: 'JWT' })}.${encodeSegment({ exp })}.mock-signature`;
  }

  test('accepts a token whose exp claim is in the future', () => {
    const validator = createMockTokenValidator();
    const futureExp = Math.floor(Date.now() / 1000) + 3600;

    expect(validator.isMockTokenNotExpired(buildToken(futureExp))).toBe(true);
  });

  test('rejects a token whose exp claim is in the past', () => {
    const validator = createMockTokenValidator();
    const pastExp = Math.floor(Date.now() / 1000) - 3600;

    expect(validator.isMockTokenNotExpired(buildToken(pastExp))).toBe(false);
  });

  test('rejects a revoked token even when its exp claim is in the future', () => {
    const token = buildToken(Math.floor(Date.now() / 1000) + 3600);
    const validator = createMockTokenValidator([token]);

    expect(validator.isMockTokenNotExpired(token)).toBe(false);
  });

  test('accepts a valid token that is absent from the revoked list', () => {
    const validator = createMockTokenValidator(['some-other-token']);
    const futureExp = Math.floor(Date.now() / 1000) + 3600;

    expect(validator.isMockTokenNotExpired(buildToken(futureExp))).toBe(true);
  });

  test('rejects a malformed token', () => {
    const validator = createMockTokenValidator();

    expect(validator.isMockTokenNotExpired('not-a-jwt')).toBe(false);
  });
});
