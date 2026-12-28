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

import { AGENT_SANDBOX_POD_ANNOTATION } from '@eclipse-che/common';
import { V1Pod } from '@kubernetes/client-node';

import { getDevWorkspaceClient } from '@/routes/api/helpers/getDevWorkspaceClient';
import {
  isAgentSandboxValidationError,
  sanitizeForErrorMessage,
} from '@/services/agentSandbox/errors';
import { EXEC_DENIAL, ExecDenialCode } from '@/services/agentSandbox/exec/execProtocol';
import {
  AgentSandboxPodAnnotationInvalidError,
  AgentSandboxPodNotProvisionedError,
  isValidPodName,
} from '@/services/agentSandbox/podResolver';
import { assertAgentSandboxDevWorkspaceIsSandbox } from '@/services/agentSandbox/validation';
import { logger } from '@/utils/logger';

// The name prefix of the supervisor pod and of the supervisor container
// inside a sandbox pod: anything under this prefix belongs to the
// supervisor and must never be offered as an exec target.
const SUPERVISOR_NAME_PREFIX = 'os-supervisor-';

// Labels the DevWorkspace operator stamps on the sandbox pod. They let the
// resolver verify that the annotation-addressed pod really belongs to the
// sandbox's DevWorkspace and to the calling user, without trusting the
// annotation alone.
const DEVWORKSPACE_ID_LABEL = 'controller.devfile.io/devworkspace_id';
const CREATOR_LABEL = 'controller.devfile.io/creator';

/**
 * A refusal raised while resolving an exec target. The code is one of the
 * {@link EXEC_DENIAL} values the exec protocol sends to the client; the
 * message is safe to forward because every interpolated part is sanitized.
 */
export class AgentSandboxExecDeniedError extends Error {
  constructor(
    public readonly code: ExecDenialCode,
    message: string,
  ) {
    super(message);
    this.name = 'AgentSandboxExecDeniedError';
  }
}

/** The DevWorkspace shape the cluster reader returns. */
export type AgentSandboxDevWorkspace = Awaited<
  ReturnType<ReturnType<typeof getDevWorkspaceClient>['devworkspaceApi']['getByName']>
>;

/**
 * Reads the cluster objects the resolution needs. Both methods must fetch
 * with the caller's credentials, so Kubernetes RBAC decides what the caller
 * may see.
 */
export interface AgentSandboxClusterReader {
  getDevWorkspace(namespace: string, sandboxName: string): Promise<AgentSandboxDevWorkspace>;
  getPod(namespace: string, podName: string): Promise<V1Pod>;
}

/** The pod and container an exec connection is attached to. */
export interface AgentSandboxExecTarget {
  namespace: string;
  sandboxName: string;
  podName: string;
  containerName: string;
  devWorkspaceUid: string | undefined;
}

/**
 * Returns the pod and container an exec connection to the given sandbox
 * must target, or refuses with an {@link AgentSandboxExecDeniedError}.
 *
 * Authorization chain: the caller is authenticated by their token, the
 * DevWorkspace is read with that token and asserted to be an agent sandbox
 * (so a regular IDE workspace under the same name is not addressable),
 * and the pod is read with the same token — every step is subject to
 * Kubernetes RBAC, and the resolver adds no privileges of its own. The
 * pod annotation is used for routing only: it decides which pod to attach
 * to, never whether the caller may attach.
 *
 * Both cluster reads are made strictly in the caller's namespace, so the
 * resolved target cannot point outside it. The pod annotation is writable
 * by anyone who can update the DevWorkspace, so the resolved pod is
 * cross-checked against the labels the DevWorkspace operator stamps on
 * sandbox pods — and the check fails closed: the pod must carry the
 * `devworkspace_id` label and it must match the DevWorkspace uid, so a
 * pod without the operator's labels (an attacker-created pod, or one not
 * yet stamped) is refused. The `creator` label, when present, must match
 * the caller id. Supervisor pods and supervisor containers are refused
 * outright: the supervisor holds the sandbox control plane and must not
 * be reachable through the exec channel.
 *
 * Read failures are mapped to denial codes the client can present:
 * an unauthorized DevWorkspace or pod read (401) is `unauthenticated`
 * (the caller's credential was rejected), a forbidden DevWorkspace read
 * is `forbidden`, a missing DevWorkspace is `sandbox-not-found`, a
 * missing pod is `sandbox-stopped` (the pod object is created by the
 * operator only while the sandbox runs), and a forbidden pod read is
 * `forbidden`. Any other read error propagates unchanged.
 * A 401 may be systemic rather than a single caller's stale credential:
 * until the real gateway session bridge exists, the token reaching the
 * cluster can be rejected for every caller, so the original reader error
 * is logged as a bridge-gap canary before the denial is raised.
 *
 * @param request the caller id and the namespace and name of the sandbox
 * @param reader the cluster reader bound to the caller's token
 * @returns the exec target: pod, container, and the DevWorkspace uid
 * @throws AgentSandboxExecDeniedError when the exec target is refused
 */
export async function resolveAgentSandboxExecTarget(
  request: { callerId: string; namespace: string; sandboxName: string },
  reader: AgentSandboxClusterReader,
): Promise<AgentSandboxExecTarget> {
  const { namespace, sandboxName } = request;

  let devWorkspace: AgentSandboxDevWorkspace;
  try {
    devWorkspace = await reader.getDevWorkspace(namespace, sandboxName);
  } catch (error) {
    const statusCode = getErrorStatusCode(error);
    if (statusCode === 401) {
      logger.error(
        error,
        `Agent sandbox exec: the cluster rejected the credential reading the agent sandbox "${sanitizeForErrorMessage(sandboxName)}".`,
      );
      throw new AgentSandboxExecDeniedError(
        EXEC_DENIAL.UNAUTHENTICATED,
        `The cluster rejected your credentials while reading the agent sandbox "${sanitizeForErrorMessage(sandboxName)}".`,
      );
    }
    if (statusCode === 403) {
      throw new AgentSandboxExecDeniedError(
        EXEC_DENIAL.FORBIDDEN,
        `Reading the agent sandbox "${sanitizeForErrorMessage(sandboxName)}" is not allowed.`,
      );
    }
    if (statusCode === 404) {
      throw new AgentSandboxExecDeniedError(
        EXEC_DENIAL.SANDBOX_NOT_FOUND,
        `No agent sandbox named "${sanitizeForErrorMessage(sandboxName)}" exists in this namespace.`,
      );
    }
    throw error;
  }

  try {
    assertAgentSandboxDevWorkspaceIsSandbox(devWorkspace, sandboxName);
  } catch (error) {
    if (isAgentSandboxValidationError(error)) {
      throw new AgentSandboxExecDeniedError(EXEC_DENIAL.SANDBOX_NOT_FOUND, error.message);
    }
    throw error;
  }

  const podName = readPodName(devWorkspace, sandboxName);

  if (podName.startsWith(SUPERVISOR_NAME_PREFIX)) {
    throw new AgentSandboxExecDeniedError(
      EXEC_DENIAL.SUPERVISOR_TARGET_REFUSED,
      'The exec target points at the supervisor, which is not reachable over the exec channel.',
    );
  }

  let pod: V1Pod;
  try {
    pod = await reader.getPod(namespace, podName);
  } catch (error) {
    const statusCode = getErrorStatusCode(error);
    if (statusCode === 401) {
      logger.error(
        error,
        `Agent sandbox exec: the cluster rejected the credential reading the pod of the agent sandbox "${sanitizeForErrorMessage(sandboxName)}".`,
      );
      throw new AgentSandboxExecDeniedError(
        EXEC_DENIAL.UNAUTHENTICATED,
        `The cluster rejected your credentials while reading the pod of the agent sandbox "${sanitizeForErrorMessage(sandboxName)}".`,
      );
    }
    if (statusCode === 404) {
      throw new AgentSandboxExecDeniedError(
        EXEC_DENIAL.SANDBOX_STOPPED,
        `The agent sandbox "${sanitizeForErrorMessage(sandboxName)}" is not running.`,
      );
    }
    if (statusCode === 403) {
      throw new AgentSandboxExecDeniedError(
        EXEC_DENIAL.FORBIDDEN,
        `Reading the pod of the agent sandbox "${sanitizeForErrorMessage(sandboxName)}" is not allowed.`,
      );
    }
    throw error;
  }

  const devWorkspaceUid = devWorkspace.metadata?.uid;
  crossCheckPodLabels(pod, devWorkspaceUid, request.callerId, sandboxName);

  const container = (pod.spec?.containers ?? []).find(
    candidate => !candidate.name.startsWith(SUPERVISOR_NAME_PREFIX),
  );
  if (!container) {
    throw new AgentSandboxExecDeniedError(
      EXEC_DENIAL.SUPERVISOR_TARGET_REFUSED,
      `The pod of the agent sandbox "${sanitizeForErrorMessage(sandboxName)}" exposes no container outside the supervisor.`,
    );
  }

  return {
    namespace,
    sandboxName,
    podName,
    containerName: container.name,
    devWorkspaceUid,
  };
}

/**
 * Reads and validates the sandbox pod annotation of the DevWorkspace.
 * Both a missing and a malformed annotation mean the sandbox is not
 * usable yet, so both surface as a provisioning state.
 */
function readPodName(devWorkspace: AgentSandboxDevWorkspace, sandboxName: string): string {
  const podName = devWorkspace.metadata?.annotations?.[AGENT_SANDBOX_POD_ANNOTATION];
  if (!podName) {
    throw new AgentSandboxExecDeniedError(
      EXEC_DENIAL.STILL_PROVISIONING,
      new AgentSandboxPodNotProvisionedError(sandboxName).message,
    );
  }
  if (!isValidPodName(podName)) {
    throw new AgentSandboxExecDeniedError(
      EXEC_DENIAL.STILL_PROVISIONING,
      new AgentSandboxPodAnnotationInvalidError(sandboxName, podName).message,
    );
  }
  return podName;
}

/**
 * Verifies that the annotation-addressed pod carries the labels of the
 * sandbox's DevWorkspace, and fails closed: the pod must carry the
 * `devworkspace_id` label and it must match the DevWorkspace uid, so a
 * pod the operator never stamped is refused — see the resolver's doc
 * comment. The `creator` label, when present, must match the caller id.
 */
function crossCheckPodLabels(
  pod: V1Pod,
  devWorkspaceUid: string | undefined,
  callerId: string,
  sandboxName: string,
): void {
  const refuse = (): AgentSandboxExecDeniedError =>
    new AgentSandboxExecDeniedError(
      EXEC_DENIAL.LABEL_MISMATCH_REFUSED,
      `The pod of the agent sandbox "${sanitizeForErrorMessage(sandboxName)}" does not belong to the requested sandbox.`,
    );

  const labels = pod.metadata?.labels;
  const devWorkspaceId = labels?.[DEVWORKSPACE_ID_LABEL];
  if (devWorkspaceId === undefined || devWorkspaceId !== devWorkspaceUid) {
    throw refuse();
  }

  const creator = labels?.[CREATOR_LABEL];
  if (creator !== undefined && creator !== callerId) {
    throw refuse();
  }
}

/**
 * Narrows a reader error to its HTTP status code. The dashboard client
 * wraps API errors preserving the code on `statusCode`; anything else
 * (a network error, a bug) has no code and must not be classified.
 */
function getErrorStatusCode(error: unknown): number | undefined {
  if (error instanceof Error) {
    const statusCode = (error as { statusCode?: unknown }).statusCode;
    return typeof statusCode === 'number' ? statusCode : undefined;
  }
  return undefined;
}
