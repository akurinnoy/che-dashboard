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

import {
  AGENT_SANDBOX_WORKLOAD_KIND,
  AgentSandboxCreateRequest,
  AgentSandboxErrorCode,
  AgentSandboxList,
} from '@eclipse-che/common';
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { baseApiPath } from '@/constants/config';
import {
  agentSandboxCreateSchema,
  namespacedSandboxSchema,
  namespacedSchema,
} from '@/constants/schemas';
import { restParams } from '@/models';
import { getDevWorkspaceClient } from '@/routes/api/helpers/getDevWorkspaceClient';
import { getServiceAccountToken } from '@/routes/api/helpers/getServiceAccountToken';
import { getToken } from '@/routes/api/helpers/getToken';
import { buildAgentSandboxDevWorkspace } from '@/services/agentSandbox/devfile';
import {
  AgentSandboxValidationError,
  isAgentSandboxValidationError,
} from '@/services/agentSandbox/errors';
import { mapDevWorkspaceToAgentSandboxStatus } from '@/services/agentSandbox/status';
import {
  assertAgentSandboxImagePinned,
  getAgentSandboxWorkloadKind,
  validateAgentSandboxDevWorkspace,
} from '@/services/agentSandbox/validation';
import { getSchema } from '@/services/helpers';

const tags = ['Agent Sandbox'];

// Syntactic check only — provider catalog membership is validated by the operator.
const PROVIDER_NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/;

export function registerAgentSandboxesRoutes(instance: FastifyInstance) {
  instance.register(async server => {
    server.post(
      `${baseApiPath}/namespace/:namespace/agent-sandboxes`,
      getSchema({ tags, params: namespacedSchema, body: agentSandboxCreateSchema }),
      async function (request: FastifyRequest, reply: FastifyReply) {
        const { namespace } = request.params as restParams.INamespacedParams;
        const { name, providerName, project } = request.body as AgentSandboxCreateRequest;

        try {
          if (!PROVIDER_NAME_PATTERN.test(providerName)) {
            throw new AgentSandboxValidationError(
              AgentSandboxErrorCode.INVALID_PROVIDER_NAME,
              `The provider name "${providerName}" is invalid: it must start with an alphanumeric character and contain only letters, digits, dots, underscores and hyphens (max 63 characters).`,
            );
          }

          const serviceAccountToken = getServiceAccountToken();
          const { serverConfigApi } = getDevWorkspaceClient(serviceAccountToken);
          const cheCustomResource = await serverConfigApi.fetchCheCustomResource();
          if (!serverConfigApi.isAgentSandboxEnabled(cheCustomResource)) {
            throw new AgentSandboxValidationError(
              AgentSandboxErrorCode.AGENT_SANDBOX_DISABLED,
              'The agent sandbox feature is disabled on this cluster (spec.agentSandbox.enabled).',
            );
          }

          const image = assertAgentSandboxImagePinned(
            serverConfigApi.getAgentSandboxImage(cheCustomResource),
          );

          const devWorkspace = buildAgentSandboxDevWorkspace({
            namespace,
            name,
            providerName,
            project,
            image,
          });

          // Defensive: the builder output is valid by construction; this wires the
          // pre-validation contract for future update flows.
          validateAgentSandboxDevWorkspace(devWorkspace);

          const { headers, devWorkspace: created } = await getDevWorkspaceClient(
            getToken(request),
          ).devworkspaceApi.create(devWorkspace, namespace);

          reply
            .headers(headers)
            .send({ devWorkspace: created, status: mapDevWorkspaceToAgentSandboxStatus(created) });
        } catch (error) {
          if (isAgentSandboxValidationError(error)) {
            reply.code(400).send({ code: error.code, message: error.message });
            return;
          }
          throw error;
        }
      },
    );

    server.get(
      `${baseApiPath}/namespace/:namespace/agent-sandboxes`,
      getSchema({ tags, params: namespacedSchema }),
      async function (request: FastifyRequest) {
        const { namespace } = request.params as restParams.INamespacedParams;
        const list = await getDevWorkspaceClient(getToken(request)).devworkspaceApi.listInNamespace(
          namespace,
        );
        const items = (list.items ?? [])
          .filter(
            devWorkspace =>
              getAgentSandboxWorkloadKind(devWorkspace) === AGENT_SANDBOX_WORKLOAD_KIND,
          )
          .map(devWorkspace => ({
            devWorkspace,
            status: mapDevWorkspaceToAgentSandboxStatus(devWorkspace),
          }));
        return { items } as AgentSandboxList;
      },
    );

    server.get(
      `${baseApiPath}/namespace/:namespace/agent-sandboxes/:sandboxName`,
      getSchema({ tags, params: namespacedSandboxSchema }),
      async function (request: FastifyRequest) {
        const { namespace, sandboxName } = request.params as restParams.INamespacedSandboxParams;
        const devWorkspace = await getDevWorkspaceClient(
          getToken(request),
        ).devworkspaceApi.getByName(namespace, sandboxName);
        return {
          devWorkspace,
          status: mapDevWorkspaceToAgentSandboxStatus(devWorkspace),
        };
      },
    );

    server.post(
      `${baseApiPath}/namespace/:namespace/agent-sandboxes/:sandboxName/start`,
      getSchema({ tags, params: namespacedSandboxSchema }),
      async function (request: FastifyRequest, reply: FastifyReply) {
        const { namespace, sandboxName } = request.params as restParams.INamespacedSandboxParams;
        // `replace` is safe because every DevWorkspace created by this router
        // carries spec.started.
        const { headers, devWorkspace } = await getDevWorkspaceClient(
          getToken(request),
        ).devworkspaceApi.patch(namespace, sandboxName, [
          { op: 'replace', path: '/spec/started', value: true },
        ]);
        reply
          .headers(headers)
          .send({ devWorkspace, status: mapDevWorkspaceToAgentSandboxStatus(devWorkspace) });
      },
    );

    server.post(
      `${baseApiPath}/namespace/:namespace/agent-sandboxes/:sandboxName/stop`,
      getSchema({ tags, params: namespacedSandboxSchema }),
      async function (request: FastifyRequest, reply: FastifyReply) {
        const { namespace, sandboxName } = request.params as restParams.INamespacedSandboxParams;
        // Stopping only flips spec.started; the operator keeps the sandbox
        // gateway route.
        const { headers, devWorkspace } = await getDevWorkspaceClient(
          getToken(request),
        ).devworkspaceApi.patch(namespace, sandboxName, [
          { op: 'replace', path: '/spec/started', value: false },
        ]);
        reply
          .headers(headers)
          .send({ devWorkspace, status: mapDevWorkspaceToAgentSandboxStatus(devWorkspace) });
      },
    );

    server.delete(
      `${baseApiPath}/namespace/:namespace/agent-sandboxes/:sandboxName`,
      getSchema({
        tags,
        params: namespacedSandboxSchema,
        response: {
          204: {
            description: 'The agent sandbox DevWorkspace is successfully marked for deletion',
            type: 'null',
          },
        },
      }),
      async function (request: FastifyRequest, reply: FastifyReply) {
        const { namespace, sandboxName } = request.params as restParams.INamespacedSandboxParams;
        // The DevWorkspace is deleted and the operator's finalizer performs
        // the cleanup — the dashboard deletes nothing else.
        await getDevWorkspaceClient(getToken(request)).devworkspaceApi.delete(
          namespace,
          sandboxName,
        );

        reply.code(204).send();
      },
    );
  });
}
