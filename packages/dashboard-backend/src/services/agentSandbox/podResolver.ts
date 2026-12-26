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

/**
 * Thrown when the sandbox pod cannot be named yet because the DevWorkspace
 * does not carry the pod annotation published by the DevWorkspace operator.
 */
export class AgentSandboxPodNotProvisionedError extends Error {
  constructor(sandboxName: string) {
    super(
      `The agent of sandbox "${sandboxName}" is still provisioning: the ` +
        `"${AGENT_SANDBOX_POD_ANNOTATION}" annotation is not set on the DevWorkspace yet.`,
    );
    this.name = 'AgentSandboxPodNotProvisionedError';
  }
}

/**
 * Resolves the name of the pod running the sandbox agent of the given sandbox.
 *
 * This is the ownership helper for the terminal relay: it tells which pod a
 * terminal connection request may target. The pod name is read from the
 * annotation published by the DevWorkspace operator once the sandbox pod
 * exists — it never comes from client input, so the relay cannot be pointed
 * at an arbitrary pod by crafting a request. The DevWorkspace is fetched
 * with the caller's token, so Kubernetes RBAC decides whether the caller
 * owns the sandbox.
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
  return podName;
}
