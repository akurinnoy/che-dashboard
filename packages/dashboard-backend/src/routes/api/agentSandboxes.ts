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
  isDevWorkspaceNameCollisionError,
  sanitizeForErrorMessage,
} from '@/services/agentSandbox/errors';
import { mapDevWorkspaceToAgentSandboxStatus } from '@/services/agentSandbox/status';
import {
  assertAgentSandboxImagePinned,
  getAgentSandboxWorkloadKind,
  validateAgentSandboxDevWorkspace,
} from '@/services/agentSandbox/validation';
import { getSchema } from '@/services/helpers';
import { logger } from '@/utils/logger';

const tags = ['Agent Sandbox'];

// Syntactic check only — provider names are pass-through values validated
// syntactically here; the authoritative validation happens outside the
// dashboard when the sandbox starts.
const PROVIDER_NAME_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/;

// DNS-1123 label: the format the generated sandbox names use, and what the
// Kubernetes API requires of metadata.name.
const SANDBOX_NAME_PATTERN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const SANDBOX_NAME_MAX_LENGTH = 63;

/**
 * Registers the agent sandbox routes.
 *
 * Agent-sandbox-specific validation failures return the
 * `AgentSandboxErrorResponse` `{ code, message }` body, while payload
 * JSON-schema failures (missing or mistyped fields) produce Fastify's
 * default 400 error body.
 */
export function registerAgentSandboxesRoutes(instance: FastifyInstance) {
  instance.register(async server => {
    server.post(
      `${baseApiPath}/namespace/:namespace/agent-sandboxes`,
      getSchema({ tags, params: namespacedSchema, body: agentSandboxCreateSchema }),
      async function (request: FastifyRequest, reply: FastifyReply) {
        const { namespace } = request.params as restParams.INamespacedParams;
        const { name: rawName, providerName, project } = request.body as AgentSandboxCreateRequest;
        // A blank name means "generate one" — only non-blank names are validated.
        const name = rawName?.trim();
        // Authentication comes first: an unauthenticated request must get a 401
        // before any cluster access, so the response cannot disclose feature
        // state derived from the cluster configuration.
        const token = getToken(request);

        try {
          if (!PROVIDER_NAME_PATTERN.test(providerName)) {
            throw new AgentSandboxValidationError(
              AgentSandboxErrorCode.INVALID_PROVIDER_NAME,
              `The provider name "${sanitizeForErrorMessage(providerName)}" is invalid: it must start with an alphanumeric character and contain only letters, digits, dots, underscores and hyphens (max 63 characters).`,
            );
          }

          if (name && (!SANDBOX_NAME_PATTERN.test(name) || name.length > SANDBOX_NAME_MAX_LENGTH)) {
            throw new AgentSandboxValidationError(
              AgentSandboxErrorCode.INVALID_SANDBOX_NAME,
              `The sandbox name "${sanitizeForErrorMessage(name)}" is invalid: it must be a DNS-1123 label (lowercase alphanumeric characters or "-", starting and ending with an alphanumeric, max 63 characters).`,
            );
          }

          const serviceAccountToken = getServiceAccountToken();
          const { serverConfigApi } = getDevWorkspaceClient(serviceAccountToken);
          const cheCustomResource = await serverConfigApi.fetchCheCustomResource();
          if (!serverConfigApi.isAgentSandboxEnabled(cheCustomResource)) {
            logger.warn('The agent sandbox feature is disabled in the cluster configuration.');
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
          // pre-validation contract for future update flows. A failure here means
          // a builder regression, so it is logged server-side before surfacing
          // as a client-facing 400.
          try {
            validateAgentSandboxDevWorkspace(devWorkspace);
          } catch (error) {
            logger.warn(error, 'The generated agent sandbox DevWorkspace failed pre-validation');
            throw error;
          }

          const { headers, devWorkspace: created } = await getDevWorkspaceClient(
            token,
          ).devworkspaceApi.create(devWorkspace, namespace);

          reply
            .headers(headers)
            .send({ devWorkspace: created, status: mapDevWorkspaceToAgentSandboxStatus(created) });
        } catch (error) {
          if (isAgentSandboxValidationError(error)) {
            reply.code(400).send({ code: error.code, message: error.message });
            return;
          }
          if (isDevWorkspaceNameCollisionError(error)) {
            reply.code(409).send({
              code: AgentSandboxErrorCode.SANDBOX_ALREADY_EXISTS,
              message: 'An agent sandbox with this name already exists in the namespace.',
            });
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

    // Like the lifecycle routes below, get-by-name deliberately does not
    // re-verify the workload-kind attribute (AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE):
    // it returns whatever DevWorkspace matches the name, mirroring the existing
    // devworkspace routes' direct-operation style. Kubernetes RBAC already
    // scopes access to the caller's own resources, and the list endpoint is
    // the authoritative filtered view of agent sandboxes.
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

    // The lifecycle routes (start, stop, delete below) deliberately do not
    // re-verify the workload-kind attribute (AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE):
    // they operate directly on whatever DevWorkspace matches the name, mirroring
    // the existing devworkspace routes' style. Kubernetes RBAC already scopes
    // access to the caller's own resources, and a kind check would add a fetch
    // round-trip per operation. The list endpoint is the authoritative filtered
    // view of agent sandboxes. A DevWorkspace not created by this router may
    // lack spec.started, in which case the start/stop `replace` op fails with
    // the error the Kubernetes API returns.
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
