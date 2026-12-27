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

import { getDevWorkspaceClient } from '@/routes/api/helpers/getDevWorkspaceClient';
import { sanitizeForErrorMessage } from '@/services/agentSandbox/errors';

// DNS-1123 subdomain: the shape of a pod object name in Kubernetes —
// lowercase alphanumeric segments separated by dots, dashes allowed inside
// a segment, each segment at most 63 characters, the whole name at most 253.
const POD_NAME_MAX_LENGTH = 253;
const POD_NAME_SEGMENT_MAX_LENGTH = 63;
const POD_NAME_SEGMENT_PATTERN = /^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?$/;

export function isValidPodName(podName: string): boolean {
  if (podName.length > POD_NAME_MAX_LENGTH) {
    return false;
  }
  return podName
    .split('.')
    .every(
      segment =>
        segment.length <= POD_NAME_SEGMENT_MAX_LENGTH && POD_NAME_SEGMENT_PATTERN.test(segment),
    );
}

/**
 * Thrown when the sandbox pod cannot be named yet because the DevWorkspace
 * does not carry the pod annotation published by the DevWorkspace operator.
 */
export class AgentSandboxPodNotProvisionedError extends Error {
  constructor(sandboxName: string) {
    super(
      `The agent of sandbox "${sanitizeForErrorMessage(sandboxName)}" is still provisioning: the ` +
        `"${AGENT_SANDBOX_POD_ANNOTATION}" annotation is not set on the DevWorkspace yet.`,
    );
    this.name = 'AgentSandboxPodNotProvisionedError';
  }
}

/**
 * Thrown when the pod annotation holds a value that is not a valid pod
 * name. The annotation is writable by anyone who can update the sandbox's
 * DevWorkspace, so a malformed value is treated as a corrupted or tampered
 * annotation rather than a provisioning state, and is never returned to the
 * caller as a pod name.
 */
export class AgentSandboxPodAnnotationInvalidError extends Error {
  constructor(sandboxName: string, podName: string) {
    super(
      `The "${AGENT_SANDBOX_POD_ANNOTATION}" annotation of sandbox ` +
        `"${sanitizeForErrorMessage(sandboxName)}" holds an invalid pod name ` +
        `"${sanitizeForErrorMessage(podName)}".`,
    );
    this.name = 'AgentSandboxPodAnnotationInvalidError';
  }
}

/**
 * Resolves the name of the pod running the sandbox agent of the given sandbox.
 *
 * This is the ownership helper for the terminal relay: it tells which pod a
 * terminal connection request may target. The pod name is read from the
 * annotation published by the DevWorkspace operator once the sandbox pod
 * exists — it is not taken from the terminal-relay request itself. The
 * DevWorkspace is fetched with the caller's token, so Kubernetes RBAC
 * decides whether the caller may read the sandbox.
 *
 * The annotation is writable by users holding DevWorkspace update rights
 * through the generic devworkspace routes, so this helper only validates
 * its shape: a value that is not a DNS-1123 subdomain is rejected with
 * {@link AgentSandboxPodAnnotationInvalidError} instead of being returned
 * as a pod name. The exec relay verifies pod ownership before using the
 * resolved name as an exec target, through the labels the DevWorkspace
 * operator stamps on sandbox pods: a pod that does not carry the
 * `controller.devfile.io/devworkspace_id` label matching the sandbox's
 * DevWorkspace uid is refused.
 *
 * The helper is stateless: callers re-resolve the pod name on every use
 * instead of caching it, so a restarted sandbox is picked up immediately.
 *
 * Fetch errors propagate unchanged: an RBAC denial or a missing sandbox
 * surfaces as the Kubernetes API error and belongs to the caller.
 *
 * A documented fallback, intentionally not implemented yet, is a
 * label-selector lookup over the Sandbox custom resource; it is deferred
 * until the user's read RBAC on that resource is verified.
 *
 * @param token the caller's token used to build the DevWorkspace client
 * @param namespace the namespace of the sandbox
 * @param sandboxName the name of the sandbox DevWorkspace
 * @returns the name of the pod running the sandbox agent
 * @throws AgentSandboxPodNotProvisionedError while the sandbox pod is not provisioned yet
 * @throws AgentSandboxPodAnnotationInvalidError when the annotation holds an invalid pod name
 */
export async function resolveAgentSandboxPodName(
  token: string,
  namespace: string,
  sandboxName: string,
): Promise<string> {
  const { devworkspaceApi } = getDevWorkspaceClient(token);
  const devWorkspace = await devworkspaceApi.getByName(namespace, sandboxName);
  const podName = devWorkspace.metadata?.annotations?.[AGENT_SANDBOX_POD_ANNOTATION];
  if (!podName) {
    throw new AgentSandboxPodNotProvisionedError(sandboxName);
  }
  if (!isValidPodName(podName)) {
    throw new AgentSandboxPodAnnotationInvalidError(sandboxName, podName);
  }
  return podName;
}
