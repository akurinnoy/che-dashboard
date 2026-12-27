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

import {
  AgentSandboxValidationError,
  sanitizeForErrorMessage,
} from '@/services/agentSandbox/errors';
import { logger } from '@/utils/logger';

// DNS-1123 label: the format the Kubernetes API requires of namespace and
// DevWorkspace names — lowercase alphanumeric characters or "-", starting
// and ending with an alphanumeric, max 63 characters.
const DNS_1123_LABEL_MAX_LENGTH = 63;
const DNS_1123_LABEL_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

/**
 * Whether a value is a valid DNS-1123 label — the format the Kubernetes
 * API requires of namespace and object names. Both the agent sandbox REST
 * routes and the exec channel validate their names against this rule, so
 * a malformed name is refused with a typed error instead of surfacing as
 * an opaque apiserver failure.
 */
export function isDns1123Label(value: string): boolean {
  return value.length <= DNS_1123_LABEL_MAX_LENGTH && DNS_1123_LABEL_PATTERN.test(value);
}

// Fully anchored digest-pinned image reference: a registry host (optionally
// with a port) and repository path segments, an optional tag, and a sha256
// digest. Policy decisions: a tag before the digest is allowed (tag@digest
// still pins the content), and only sha256 digests are accepted (lowercase
// hex). The (?![\s\S]) end anchor rejects any trailing content, including a
// trailing newline.
const IMAGE_DIGEST_PATTERN =
  /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?::\d{1,5})?(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*(?::[a-zA-Z0-9_][a-zA-Z0-9._-]{0,127})?@sha256:[a-f0-9]{64}(?![\s\S])/;

/**
 * Returns the configured agent sandbox image after checking it is pinned by
 * digest. The image always comes from cluster configuration, never from user
 * input, so an unpinned reference is a server misconfiguration rather than a
 * client error in the request payload. The configured value is logged
 * server-side and never echoed back to the client.
 *
 * Throws an {@link AgentSandboxValidationError} when the image is missing or
 * not pinned by digest.
 */
export function assertAgentSandboxImagePinned(image: string | undefined): string {
  if (!image) {
    logger.warn('The agent sandbox image is not configured in the cluster configuration.');
    throw new AgentSandboxValidationError(
      AgentSandboxErrorCode.IMAGE_NOT_CONFIGURED,
      'The agent sandbox image is not configured. Set spec.agentSandbox.image in the CheCluster custom resource.',
    );
  }

  if (!IMAGE_DIGEST_PATTERN.test(image)) {
    logger.warn(`The configured agent sandbox image "${image}" is not pinned by digest.`);
    throw new AgentSandboxValidationError(
      AgentSandboxErrorCode.IMAGE_WITHOUT_DIGEST,
      'The configured agent sandbox image is not pinned by digest. Set spec.agentSandbox.image to a digest-pinned reference such as "quay.io/org/agent@sha256:<digest>".',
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
 * Builder invariant: the dashboard's builder always emits exactly one
 * container component named `sandbox`, so a freshly built DevWorkspace passes
 * by construction. Boundary: a devfile with zero container components
 * intentionally passes this pre-validation — only more than one container
 * component is rejected here, because the operator's webhook rejects zero
 * components server-side and the builder always emits one, so the case only
 * arises in future update flows.
 *
 * The `existing` branch deliberately rejects converting a provisioned
 * non-sandbox DevWorkspace into a sandbox: WORKLOAD_KIND_IMMUTABLE fires when
 * `existing` has a devworkspaceId and its workload-kind attribute is missing
 * or different. Delete the DevWorkspace and create a new one instead.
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

/**
 * Asserts that the given DevWorkspace is an agent sandbox: its workload-kind
 * attribute must be the agent sandbox workload kind. The by-name agent
 * sandbox routes call this before reading or mutating a DevWorkspace, so a
 * regular IDE workspace under the same name is not addressable through the
 * agent sandbox routes and surfaces as a typed 404 instead. A DevWorkspace
 * that does not exist at all still propagates the Kubernetes API error from
 * the devworkspace client — this check only classifies an existing object.
 *
 * Throws an {@link AgentSandboxValidationError} with
 * {@link AgentSandboxErrorCode.SANDBOX_NOT_FOUND} when the DevWorkspace is
 * not an agent sandbox.
 */
export function assertAgentSandboxDevWorkspaceIsSandbox(
  devWorkspace: V1alpha2DevWorkspace,
  sandboxName: string,
): void {
  if (getAgentSandboxWorkloadKind(devWorkspace) !== AGENT_SANDBOX_WORKLOAD_KIND) {
    throw new AgentSandboxValidationError(
      AgentSandboxErrorCode.SANDBOX_NOT_FOUND,
      `No agent sandbox named "${sanitizeForErrorMessage(sandboxName)}" exists in this namespace.`,
    );
  }
}
