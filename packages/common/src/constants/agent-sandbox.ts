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

/**
 * The attribute of the workload kind of a workspace.
 * Part of the operator webhook contract: the webhook validates the value of
 * this attribute before a workspace can be created or updated.
 */
export const AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE =
  'controller.devfile.io/workload-kind';

/**
 * The workload kind that turns a workspace into an agent sandbox.
 */
export const AGENT_SANDBOX_WORKLOAD_KIND = 'openshell';

/**
 * The attribute carrying the name of the provider used by the agent sandbox.
 * Provider names only — no credentials or endpoints are stored in the value.
 */
export const AGENT_SANDBOX_PROVIDER_ATTRIBUTE =
  'controller.devfile.io/openshell-provider';

/**
 * The pod annotation marking the sandbox pod of an agent sandbox.
 * It is set by the DevWorkspace operator once the sandbox pod exists and is
 * absent while the agent is still provisioning.
 */
export const AGENT_SANDBOX_POD_ANNOTATION =
  'controller.devfile.io/openshell-sandbox';

/**
 * The lifecycle status of an agent sandbox.
 */
export enum AgentSandboxStatus {
  STARTING = 'Starting',
  RUNNING = 'Running',
  STOPPED = 'Stopped',
  FAILED = 'Failed',
}

/**
 * The machine-readable reason of an agent sandbox failure.
 */
export enum AgentSandboxFailureReason {
  GATEWAY_UNREACHABLE = 'GatewayUnreachable',
  PROGRESS_TIMEOUT = 'ProgressTimeout',
}

/**
 * The machine-readable field-error keys of the agent sandbox API.
 * The UI maps these codes to user-facing messages.
 */
export enum AgentSandboxErrorCode {
  AGENT_SANDBOX_DISABLED = 'AgentSandboxDisabled',
  IMAGE_NOT_CONFIGURED = 'ImageNotConfigured',
  IMAGE_WITHOUT_DIGEST = 'ImageWithoutDigest',
  UNKNOWN_WORKLOAD_KIND = 'UnknownWorkloadKind',
  WORKLOAD_KIND_IMMUTABLE = 'WorkloadKindImmutable',
  TOO_MANY_CONTAINER_COMPONENTS = 'TooManyContainerComponents',
  INVALID_PROVIDER_NAME = 'InvalidProviderName',
}
