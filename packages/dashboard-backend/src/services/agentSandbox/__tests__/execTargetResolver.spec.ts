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
import {
  AGENT_SANDBOX_POD_ANNOTATION,
  AGENT_SANDBOX_WORKLOAD_KIND,
  AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE,
} from '@eclipse-che/common';
import { V1Pod } from '@kubernetes/client-node';

import { EXEC_DENIAL } from '@/services/agentSandbox/exec/execProtocol';
import {
  AgentSandboxClusterReader,
  AgentSandboxExecDeniedError,
  resolveAgentSandboxExecTarget,
} from '@/services/agentSandbox/exec/execTargetResolver';
import { logger } from '@/utils/logger';

jest.mock('@/utils/logger', () => ({
  logger: {
    debug: jest.fn(),
    error: jest.fn(),
    fatal: jest.fn(),
    info: jest.fn(),
    trace: jest.fn(),
    warn: jest.fn(),
  },
  stream: jest.fn(),
  updateLogLevel: jest.fn(),
}));

const CALLER_ID = 'user-1';
const NAMESPACE = 'user-dev';
const SANDBOX_NAME = 'my-sandbox';
const POD_NAME = 'sandbox-pod-1234';
const DEVWORKSPACE_UID = 'dw-uid-1';
const DEVWORKSPACE_ID_LABEL = 'controller.devfile.io/devworkspace_id';
const CREATOR_LABEL = 'controller.devfile.io/creator';

/** Shaped like the dashboard client's wrapped API errors: an Error with a statusCode. */
class ReaderError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ReaderError';
  }
}

function buildDevWorkspace(overrides?: {
  annotations?: { [key: string]: string };
  workloadKind?: string;
  uid?: string;
}): V1alpha2DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: {
      name: SANDBOX_NAME,
      namespace: NAMESPACE,
      uid: overrides && 'uid' in overrides ? overrides.uid : DEVWORKSPACE_UID,
      annotations: overrides?.annotations ?? { [AGENT_SANDBOX_POD_ANNOTATION]: POD_NAME },
    },
    spec: {
      started: true,
      template: {
        attributes: {
          [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]:
            overrides?.workloadKind ?? AGENT_SANDBOX_WORKLOAD_KIND,
        },
        components: [],
      },
    },
  };
}

function buildPod(options?: {
  labels?: { [key: string]: string };
  containers?: { name: string }[];
}): V1Pod {
  return {
    metadata: {
      name: POD_NAME,
      // The labels the DevWorkspace operator stamps on the pod; the
      // resolver's fail-closed cross-check requires the matching pair.
      labels:
        options && 'labels' in options
          ? options.labels
          : {
              [DEVWORKSPACE_ID_LABEL]: DEVWORKSPACE_UID,
              [CREATOR_LABEL]: CALLER_ID,
            },
    },
    spec: { containers: options?.containers ?? [{ name: 'main' }] },
  };
}

const getDevWorkspace = jest.fn<Promise<V1alpha2DevWorkspace>, [string, string]>();
const getPod = jest.fn<Promise<V1Pod>, [string, string]>();

function buildReader(): AgentSandboxClusterReader {
  return { getDevWorkspace, getPod };
}

function setupHappyPath(pod: V1Pod = buildPod()): void {
  getDevWorkspace.mockResolvedValue(buildDevWorkspace());
  getPod.mockResolvedValue(pod);
}

async function captureDenial(promise: Promise<unknown>): Promise<AgentSandboxExecDeniedError> {
  let thrown: unknown;
  await promise.catch((e: unknown) => (thrown = e));
  expect(thrown).toBeInstanceOf(AgentSandboxExecDeniedError);
  return thrown as AgentSandboxExecDeniedError;
}

describe('resolveAgentSandboxExecTarget', () => {
  const request = { callerId: CALLER_ID, namespace: NAMESPACE, sandboxName: SANDBOX_NAME };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('resolves the target from the annotation and the pod container', async () => {
    setupHappyPath(
      buildPod({
        labels: { [DEVWORKSPACE_ID_LABEL]: DEVWORKSPACE_UID, [CREATOR_LABEL]: CALLER_ID },
        containers: [{ name: 'main' }],
      }),
    );

    await expect(resolveAgentSandboxExecTarget(request, buildReader())).resolves.toEqual({
      namespace: NAMESPACE,
      sandboxName: SANDBOX_NAME,
      podName: POD_NAME,
      containerName: 'main',
      devWorkspaceUid: DEVWORKSPACE_UID,
    });
  });

  test('reads the DevWorkspace and the pod strictly in the caller namespace', async () => {
    setupHappyPath();

    await resolveAgentSandboxExecTarget(request, buildReader());

    expect(getDevWorkspace).toHaveBeenCalledTimes(1);
    expect(getDevWorkspace).toHaveBeenCalledWith(NAMESPACE, SANDBOX_NAME);
    expect(getPod).toHaveBeenCalledTimes(1);
    expect(getPod).toHaveBeenCalledWith(NAMESPACE, POD_NAME);
  });

  test('refuses with still-provisioning while the pod annotation is missing', async () => {
    getDevWorkspace.mockResolvedValue(buildDevWorkspace({ annotations: {} }));

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.STILL_PROVISIONING);
    expect(getPod).not.toHaveBeenCalled();
  });

  test('refuses with still-provisioning while the pod annotation is an empty string', async () => {
    getDevWorkspace.mockResolvedValue(
      buildDevWorkspace({ annotations: { [AGENT_SANDBOX_POD_ANNOTATION]: '' } }),
    );

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.STILL_PROVISIONING);
  });

  test('refuses with still-provisioning when the annotation holds an invalid pod name', async () => {
    getDevWorkspace.mockResolvedValue(
      buildDevWorkspace({ annotations: { [AGENT_SANDBOX_POD_ANNOTATION]: 'NotAValidPodName!' } }),
    );

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.STILL_PROVISIONING);
    expect(getPod).not.toHaveBeenCalled();
  });

  test('refuses with sandbox-not-found when the DevWorkspace is not an agent sandbox', async () => {
    getDevWorkspace.mockResolvedValue(buildDevWorkspace({ workloadKind: 'regular' }));

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.SANDBOX_NOT_FOUND);
    expect(getPod).not.toHaveBeenCalled();
  });

  test('refuses with forbidden when reading the DevWorkspace is denied', async () => {
    getDevWorkspace.mockRejectedValue(new ReaderError(403, 'forbidden'));

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.FORBIDDEN);
  });

  test('refuses with sandbox-not-found when the DevWorkspace does not exist', async () => {
    getDevWorkspace.mockRejectedValue(new ReaderError(404, 'not found'));

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.SANDBOX_NOT_FOUND);
  });

  test('refuses with unauthenticated when reading the DevWorkspace fails with unauthorized', async () => {
    const readerError = new ReaderError(401, 'unauthorized');
    getDevWorkspace.mockRejectedValue(readerError);

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.UNAUTHENTICATED);
    expect(getPod).not.toHaveBeenCalled();
    // the bridge-gap canary: the original reader error is logged before the denial
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      readerError,
      expect.stringContaining('reading the agent sandbox'),
    );
  });

  test('rethrows unexpected DevWorkspace read errors unchanged', async () => {
    const readerError = new ReaderError(500, 'api server unavailable');
    getDevWorkspace.mockRejectedValue(readerError);

    await expect(resolveAgentSandboxExecTarget(request, buildReader())).rejects.toBe(readerError);
  });

  test('refuses with supervisor-target-refused when the annotation names a supervisor pod', async () => {
    getDevWorkspace.mockResolvedValue(
      buildDevWorkspace({ annotations: { [AGENT_SANDBOX_POD_ANNOTATION]: 'os-supervisor-xyz' } }),
    );

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.SUPERVISOR_TARGET_REFUSED);
    expect(getPod).not.toHaveBeenCalled();
  });

  test('refuses with supervisor-target-refused when every pod container is a supervisor container', async () => {
    setupHappyPath(buildPod({ containers: [{ name: 'os-supervisor-1' }] }));

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.SUPERVISOR_TARGET_REFUSED);
  });

  test('selects the first container that is not a supervisor container', async () => {
    setupHappyPath(buildPod({ containers: [{ name: 'os-supervisor-1' }, { name: 'main' }] }));

    await expect(resolveAgentSandboxExecTarget(request, buildReader())).resolves.toMatchObject({
      containerName: 'main',
    });
  });

  test('refuses with label-mismatch-refused when the pod devworkspace_id label differs from the DevWorkspace uid', async () => {
    setupHappyPath(
      buildPod({
        labels: { [DEVWORKSPACE_ID_LABEL]: 'other-uid', [CREATOR_LABEL]: CALLER_ID },
      }),
    );

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.LABEL_MISMATCH_REFUSED);
  });

  test('refuses with label-mismatch-refused when the pod creator label differs from the caller id', async () => {
    setupHappyPath(
      buildPod({
        labels: { [DEVWORKSPACE_ID_LABEL]: DEVWORKSPACE_UID, [CREATOR_LABEL]: 'someone-else' },
      }),
    );

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.LABEL_MISMATCH_REFUSED);
  });

  test('refuses with label-mismatch-refused when the pod carries no labels at all', async () => {
    setupHappyPath(buildPod({ labels: undefined }));

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.LABEL_MISMATCH_REFUSED);
  });

  test('refuses with label-mismatch-refused when the pod labels omit the devworkspace_id label', async () => {
    setupHappyPath(buildPod({ labels: { [CREATOR_LABEL]: CALLER_ID, 'other-label': 'value' } }));

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.LABEL_MISMATCH_REFUSED);
  });

  test('refuses with label-mismatch-refused when the DevWorkspace carries no uid', async () => {
    getDevWorkspace.mockResolvedValue(buildDevWorkspace({ uid: undefined }));
    getPod.mockResolvedValue(buildPod({ labels: { [DEVWORKSPACE_ID_LABEL]: DEVWORKSPACE_UID } }));

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.LABEL_MISMATCH_REFUSED);
  });

  test('resolves when the creator label is absent but the devworkspace_id label matches', async () => {
    setupHappyPath(buildPod({ labels: { [DEVWORKSPACE_ID_LABEL]: DEVWORKSPACE_UID } }));

    await expect(resolveAgentSandboxExecTarget(request, buildReader())).resolves.toMatchObject({
      podName: POD_NAME,
      containerName: 'main',
    });
  });

  test('refuses with sandbox-stopped when reading the pod fails with not found', async () => {
    getDevWorkspace.mockResolvedValue(buildDevWorkspace());
    getPod.mockRejectedValue(new ReaderError(404, 'not found'));

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.SANDBOX_STOPPED);
  });

  test('refuses with unauthenticated when reading the pod fails with unauthorized', async () => {
    const readerError = new ReaderError(401, 'unauthorized');
    getDevWorkspace.mockResolvedValue(buildDevWorkspace());
    getPod.mockRejectedValue(readerError);

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.UNAUTHENTICATED);
    // the bridge-gap canary: the original reader error is logged before the denial
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      readerError,
      expect.stringContaining('reading the pod'),
    );
  });

  test('refuses with forbidden when reading the pod is denied', async () => {
    getDevWorkspace.mockResolvedValue(buildDevWorkspace());
    getPod.mockRejectedValue(new ReaderError(403, 'forbidden'));

    const denial = await captureDenial(resolveAgentSandboxExecTarget(request, buildReader()));

    expect(denial.code).toBe(EXEC_DENIAL.FORBIDDEN);
  });
});
