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
  AGENT_SANDBOX_SKIP_CLEANUP_ANNOTATION,
  AGENT_SANDBOX_WORKLOAD_KIND,
  AgentSandboxCreateRequest,
  AgentSandboxErrorCode,
  AgentSandboxList,
} from '@eclipse-che/common';
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { baseApiPath } from '@/constants/config';
import {
  agentSandboxCreateSchema,
  agentSandboxDeleteQuerySchema,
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
  assertAgentSandboxDevWorkspaceIsSandbox,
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

interface IAgentSandboxDeleteQuery {
  skipCleanup?: string;
}

/**
 * Validates a requested sandbox name, whether it comes from the create
 * payload or a route path parameter. Called before any cluster access, so a
 * malformed name gets a typed 400 instead of an opaque apiserver error.
 *
 * Throws an {@link AgentSandboxValidationError} with
 * {@link AgentSandboxErrorCode.INVALID_SANDBOX_NAME} when the name is not a
 * valid DNS-1123 label.
 */
function assertValidSandboxName(name: string): void {
  if (!SANDBOX_NAME_PATTERN.test(name) || name.length > SANDBOX_NAME_MAX_LENGTH) {
    throw new AgentSandboxValidationError(
      AgentSandboxErrorCode.INVALID_SANDBOX_NAME,
      `The sandbox name "${sanitizeForErrorMessage(name)}" is invalid: it must be a DNS-1123 label (lowercase alphanumeric characters or "-", starting and ending with an alphanumeric, max 63 characters).`,
    );
  }
}

/**
 * Sends the typed `AgentSandboxErrorResponse` body for a validation failure:
 * a missing sandbox maps to 404, every other validation code to 400.
 */
function sendAgentSandboxValidationError(reply: FastifyReply, error: AgentSandboxValidationError) {
  reply
    .code(error.code === AgentSandboxErrorCode.SANDBOX_NOT_FOUND ? 404 : 400)
    .send({ code: error.code, message: error.message });
}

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

          if (name) {
            assertValidSandboxName(name);
          }

          const serviceAccountToken = getServiceAccountToken();
          const { serverConfigApi } = getDevWorkspaceClient(serviceAccountToken);
          const cheCustomResource = await serverConfigApi.fetchCheCustomResource();
          // The enabled flag gates creation and starting: existing sandboxes
          // stay gettable, stoppable and deletable while it is off, but not
          // startable, so operators can wind them down after disabling the
          // feature.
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
            sendAgentSandboxValidationError(reply, error);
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

    // The by-name routes verify the workload-kind attribute before reading
    // or mutating the DevWorkspace: only agent sandboxes — DevWorkspaces
    // whose workload-kind attribute is the agent sandbox kind — are
    // addressable here, so a regular IDE workspace under the same name
    // cannot be read, patched or deleted through the agent sandbox routes
    // and the request fails with a typed 404. A DevWorkspace that does not
    // exist at all still propagates the Kubernetes API 404 unchanged.
    server.get(
      `${baseApiPath}/namespace/:namespace/agent-sandboxes/:sandboxName`,
      getSchema({ tags, params: namespacedSandboxSchema }),
      async function (request: FastifyRequest, reply: FastifyReply) {
        const { namespace, sandboxName } = request.params as restParams.INamespacedSandboxParams;
        try {
          assertValidSandboxName(sandboxName);
          const { devworkspaceApi } = getDevWorkspaceClient(getToken(request));
          const devWorkspace = await devworkspaceApi.getByName(namespace, sandboxName);
          assertAgentSandboxDevWorkspaceIsSandbox(devWorkspace, sandboxName);
          return {
            devWorkspace,
            status: mapDevWorkspaceToAgentSandboxStatus(devWorkspace),
          };
        } catch (error) {
          if (isAgentSandboxValidationError(error)) {
            sendAgentSandboxValidationError(reply, error);
            return;
          }
          throw error;
        }
      },
    );

    // The lifecycle routes below fetch the DevWorkspace and verify the
    // workload-kind attribute before mutating it (see the get-by-name route
    // above): the JSON-Patch `replace` of /spec/started and the delete are
    // only issued for a DevWorkspace that is an agent sandbox.
    server.post(
      `${baseApiPath}/namespace/:namespace/agent-sandboxes/:sandboxName/start`,
      getSchema({ tags, params: namespacedSandboxSchema }),
      async function (request: FastifyRequest, reply: FastifyReply) {
        const { namespace, sandboxName } = request.params as restParams.INamespacedSandboxParams;
        try {
          assertValidSandboxName(sandboxName);
          // Starting is gated like creation (see the create route above): a
          // disabled feature refuses the start before any cluster access.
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

          const { devworkspaceApi } = getDevWorkspaceClient(getToken(request));
          const devWorkspace = await devworkspaceApi.getByName(namespace, sandboxName);
          assertAgentSandboxDevWorkspaceIsSandbox(devWorkspace, sandboxName);
          // `replace` is safe because every agent sandbox DevWorkspace carries
          // spec.started.
          const { headers, devWorkspace: patched } = await devworkspaceApi.patch(
            namespace,
            sandboxName,
            [{ op: 'replace', path: '/spec/started', value: true }],
          );
          reply
            .headers(headers)
            .send({ devWorkspace: patched, status: mapDevWorkspaceToAgentSandboxStatus(patched) });
        } catch (error) {
          if (isAgentSandboxValidationError(error)) {
            sendAgentSandboxValidationError(reply, error);
            return;
          }
          throw error;
        }
      },
    );

    server.post(
      `${baseApiPath}/namespace/:namespace/agent-sandboxes/:sandboxName/stop`,
      getSchema({ tags, params: namespacedSandboxSchema }),
      async function (request: FastifyRequest, reply: FastifyReply) {
        const { namespace, sandboxName } = request.params as restParams.INamespacedSandboxParams;
        try {
          assertValidSandboxName(sandboxName);
          const { devworkspaceApi } = getDevWorkspaceClient(getToken(request));
          const devWorkspace = await devworkspaceApi.getByName(namespace, sandboxName);
          assertAgentSandboxDevWorkspaceIsSandbox(devWorkspace, sandboxName);
          // Stopping only flips spec.started; the operator keeps the sandbox
          // gateway route.
          const { headers, devWorkspace: patched } = await devworkspaceApi.patch(
            namespace,
            sandboxName,
            [{ op: 'replace', path: '/spec/started', value: false }],
          );
          reply
            .headers(headers)
            .send({ devWorkspace: patched, status: mapDevWorkspaceToAgentSandboxStatus(patched) });
        } catch (error) {
          if (isAgentSandboxValidationError(error)) {
            sendAgentSandboxValidationError(reply, error);
            return;
          }
          throw error;
        }
      },
    );

    server.delete(
      `${baseApiPath}/namespace/:namespace/agent-sandboxes/:sandboxName`,
      getSchema({
        tags,
        params: namespacedSandboxSchema,
        querystring: agentSandboxDeleteQuerySchema,
        response: {
          204: {
            description: 'The agent sandbox DevWorkspace is successfully marked for deletion',
            type: 'null',
          },
        },
      }),
      async function (request: FastifyRequest, reply: FastifyReply) {
        const { namespace, sandboxName } = request.params as restParams.INamespacedSandboxParams;
        const { skipCleanup } = request.query as IAgentSandboxDeleteQuery;
        try {
          assertValidSandboxName(sandboxName);
          const { devworkspaceApi } = getDevWorkspaceClient(getToken(request));
          const devWorkspace = await devworkspaceApi.getByName(namespace, sandboxName);
          assertAgentSandboxDevWorkspaceIsSandbox(devWorkspace, sandboxName);
          if (skipCleanup === 'true') {
            // The dashboard only sets the annotation here; honoring it and
            // skipping the gateway cleanup when the sandbox is deleted is the
            // sandbox controller's job, outside the dashboard. The route never
            // sets it silently — it is only ever set when the client
            // explicitly passes the query param. A JSON-Patch `add` on an
            // existing member replaces it, so this works whether or not the
            // DevWorkspace already carries annotations.
            await devworkspaceApi.patch(namespace, sandboxName, [
              {
                op: 'add',
                path: '/metadata/annotations',
                value: {
                  ...(devWorkspace.metadata?.annotations ?? {}),
                  [AGENT_SANDBOX_SKIP_CLEANUP_ANNOTATION]: 'true',
                },
              },
            ]);
          }
          // The DevWorkspace is deleted and the operator's finalizer performs
          // the cleanup — the dashboard deletes nothing else.
          await devworkspaceApi.delete(namespace, sandboxName);

          reply.code(204).send();
        } catch (error) {
          if (isAgentSandboxValidationError(error)) {
            sendAgentSandboxValidationError(reply, error);
            return;
          }
          throw error;
        }
      },
    );
  });
}
