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

import { AgentSandboxStatusInfo, helpers } from '@eclipse-che/common';

import { AxiosWrapper } from '@/services/axios-wrapper/axiosWrapper';
import { dashboardBackendPrefix } from '@/services/backend-client/const';
import devfileApi from '@/services/devfileApi';

/**
 * Parameters for creating an agent sandbox.
 */
export interface CreateAgentSandboxParams {
  /** Name of the provider backing the selected harness; sent as the provider name. */
  harness: string;
  /** Public HTTPS git repository URL; omitted for an empty /sandbox. */
  location?: string;
}

/**
 * The response of the agent sandbox endpoints:
 * the backing DevWorkspace plus the mapped sandbox status.
 */
interface AgentSandboxResponse {
  devWorkspace: devfileApi.DevWorkspace;
  status: AgentSandboxStatusInfo;
}

export async function createAgentSandbox(
  namespace: string,
  params: CreateAgentSandboxParams,
): Promise<devfileApi.DevWorkspace> {
  try {
    const response =
      await AxiosWrapper.createToRetryMissedBearerTokenError().post<AgentSandboxResponse>(
        `${dashboardBackendPrefix}/namespace/${namespace}/agent-sandboxes`,
        {
          providerName: params.harness,
          ...(params.location !== undefined ? { project: { repositoryUrl: params.location } } : {}),
        },
      );
    return response.data.devWorkspace;
  } catch (e) {
    throw new Error(`Failed to create an agent sandbox. ${helpers.errors.getMessage(e)}`);
  }
}

export async function getAgentSandbox(
  namespace: string,
  agentName: string,
): Promise<devfileApi.DevWorkspace> {
  try {
    const response =
      await AxiosWrapper.createToRetryMissedBearerTokenError().get<AgentSandboxResponse>(
        `${dashboardBackendPrefix}/namespace/${namespace}/agent-sandboxes/${agentName}`,
      );
    return response.data.devWorkspace;
  } catch (e) {
    throw new Error(
      `Failed to fetch the agent sandbox '${agentName}'. ${helpers.errors.getMessage(e)}`,
    );
  }
}

export async function startAgentSandbox(
  namespace: string,
  agentName: string,
): Promise<devfileApi.DevWorkspace> {
  try {
    const response =
      await AxiosWrapper.createToRetryMissedBearerTokenError().post<AgentSandboxResponse>(
        `${dashboardBackendPrefix}/namespace/${namespace}/agent-sandboxes/${agentName}/start`,
      );
    return response.data.devWorkspace;
  } catch (e) {
    throw new Error(
      `Failed to start the agent sandbox '${agentName}'. ${helpers.errors.getMessage(e)}`,
    );
  }
}

/**
 * An agent sandbox entry of the namespace list:
 * the backing DevWorkspace plus the mapped sandbox status.
 */
export interface AgentSandboxListEntry {
  devWorkspace: devfileApi.DevWorkspace;
  status: AgentSandboxStatusInfo;
}

export async function listAgentSandboxes(namespace: string): Promise<AgentSandboxListEntry[]> {
  try {
    const response = await AxiosWrapper.createToRetryMissedBearerTokenError().get<{
      items?: AgentSandboxListEntry[];
    }>(`${dashboardBackendPrefix}/namespace/${namespace}/agent-sandboxes`);
    return response.data.items ?? [];
  } catch (e) {
    throw new Error(`Failed to list agent sandboxes. ${helpers.errors.getMessage(e)}`);
  }
}

export async function stopAgentSandbox(
  namespace: string,
  agentName: string,
): Promise<devfileApi.DevWorkspace> {
  try {
    const response =
      await AxiosWrapper.createToRetryMissedBearerTokenError().post<AgentSandboxResponse>(
        `${dashboardBackendPrefix}/namespace/${namespace}/agent-sandboxes/${agentName}/stop`,
      );
    return response.data.devWorkspace;
  } catch (e) {
    throw new Error(
      `Failed to stop the agent sandbox '${agentName}'. ${helpers.errors.getMessage(e)}`,
    );
  }
}

export async function deleteAgentSandbox(
  namespace: string,
  agentName: string,
  skipCleanup?: boolean,
): Promise<void> {
  try {
    const url = `${dashboardBackendPrefix}/namespace/${namespace}/agent-sandboxes/${agentName}`;
    await AxiosWrapper.createToRetryMissedBearerTokenError().delete(
      skipCleanup === true ? `${url}?skipCleanup=true` : url,
    );
  } catch (e) {
    throw new Error(
      `Failed to delete the agent sandbox '${agentName}'. ${helpers.errors.getMessage(e)}`,
    );
  }
}
