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
  AGENT_SANDBOX_WORKLOAD_KIND,
  AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE,
  AgentSandboxErrorCode,
} from '@eclipse-che/common';

import { AgentSandboxValidationError } from '@/services/agentSandbox/errors';

const IMAGE_DIGEST_PATTERN = /@sha256:[a-f0-9]{64}$/i;

/**
 * Returns the configured agent sandbox image after checking it is pinned by
 * digest. The image always comes from cluster configuration, never from user
 * input, so an unpinned reference is a server misconfiguration rather than a
 * client error in the request payload.
 *
 * Throws an {@link AgentSandboxValidationError} when the image is missing or
 * not pinned by digest.
 */
export function assertAgentSandboxImagePinned(image: string | undefined): string {
  if (!image) {
    throw new AgentSandboxValidationError(
      AgentSandboxErrorCode.IMAGE_NOT_CONFIGURED,
      'The agent sandbox image is not configured. Set spec.agentSandbox.image in the CheCluster custom resource.',
    );
  }

  if (!IMAGE_DIGEST_PATTERN.test(image)) {
    throw new AgentSandboxValidationError(
      AgentSandboxErrorCode.IMAGE_WITHOUT_DIGEST,
      `The configured agent sandbox image "${image}" is not pinned by digest. Set spec.agentSandbox.image to a digest-pinned reference such as "quay.io/org/agent@sha256:<digest>".`,
    );
  }

  return image;
}

/**
 * Returns the workload kind attribute of the given DevWorkspace, or undefined
 * when the attribute is not set.
 */
export function getAgentSandboxWorkloadKind(
  devWorkspace: V1alpha2DevWorkspace,
): string | undefined {
  const attributes: { [key: string]: string } | undefined = devWorkspace.spec?.template?.attributes;
  return attributes?.[AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE];
}

/**
 * Pre-validates an agent sandbox DevWorkspace before it is sent to the
 * cluster. The checks mirror what the operator's webhook rejects anyway, so
 * the UI gets a field error instead of a 500 from a failed request.
 *
 * Boundary: a devfile with zero container components currently passes this
 * pre-validation — the operator's webhook rejects it on the cluster side. The
 * builder always emits exactly one container component, so the case only
 * arises in future update flows.
 *
 * Throws an {@link AgentSandboxValidationError} when the DevWorkspace is not a
 * valid agent sandbox.
 */
export function validateAgentSandboxDevWorkspace(
  devWorkspace: V1alpha2DevWorkspace,
  existing?: V1alpha2DevWorkspace,
): void {
  const workloadKind = getAgentSandboxWorkloadKind(devWorkspace);
  if (workloadKind !== AGENT_SANDBOX_WORKLOAD_KIND) {
    throw new AgentSandboxValidationError(
      AgentSandboxErrorCode.UNKNOWN_WORKLOAD_KIND,
      `The workload kind "${workloadKind ?? '<missing>'}" is not supported for an agent sandbox. Set the "${AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE}" devfile attribute to "${AGENT_SANDBOX_WORKLOAD_KIND}".`,
    );
  }

  if (existing?.status?.devworkspaceId) {
    const existingWorkloadKind = getAgentSandboxWorkloadKind(existing);
    if (existingWorkloadKind !== workloadKind) {
      throw new AgentSandboxValidationError(
        AgentSandboxErrorCode.WORKLOAD_KIND_IMMUTABLE,
        'The workload kind of a provisioned agent sandbox cannot be changed. Delete the agent sandbox and create a new one instead.',
      );
    }
  }

  const containerComponents = (devWorkspace.spec?.template?.components ?? []).filter(
    component => component.container !== undefined,
  );
  if (containerComponents.length > 1) {
    throw new AgentSandboxValidationError(
      AgentSandboxErrorCode.TOO_MANY_CONTAINER_COMPONENTS,
      'An agent sandbox devfile must not contain more than one container component.',
    );
  }
}
