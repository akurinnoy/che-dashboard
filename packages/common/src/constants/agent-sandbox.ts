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
 * The annotation telling the sandbox controller to skip the gateway cleanup
 * when the sandbox is deleted. It is the explicit operator-side escape hatch:
 * the dashboard sets it on the DevWorkspace only when the client explicitly
 * asks for it, right before the sandbox is deleted.
 */
export const AGENT_SANDBOX_SKIP_CLEANUP_ANNOTATION =
  'controller.devfile.io/openshell-skip-cleanup';

/**
 * The lifecycle status of an agent sandbox.
 */
export enum AgentSandboxStatus {
  /** The sandbox is being provisioned and has not reported a terminal condition yet */
  STARTING = 'Starting',
  /** The sandbox DevWorkspace reported a Ready condition and the sandbox is usable */
  RUNNING = 'Running',
  /** The sandbox is not running (spec.started is false) but is still listed and can be restarted */
  STOPPED = 'Stopped',
  /** The sandbox DevWorkspace reported a FailedStart condition and cannot start */
  FAILED = 'Failed',
}

/**
 * The machine-readable reason of an agent sandbox failure.
 */
export enum AgentSandboxFailureReason {
  /** The sandbox gateway route could not be reached while the sandbox was starting */
  GATEWAY_UNREACHABLE = 'GatewayUnreachable',
  /** The sandbox exceeded the allowed progress window before becoming ready */
  PROGRESS_TIMEOUT = 'ProgressTimeout',
}

/**
 * The machine-readable field-error keys of the agent sandbox API.
 * The UI maps these codes to user-facing messages.
 */
export enum AgentSandboxErrorCode {
  /** The agent sandbox feature is turned off in the cluster configuration */
  AGENT_SANDBOX_DISABLED = 'AgentSandboxDisabled',
  /** The cluster configuration does not define the agent sandbox image */
  IMAGE_NOT_CONFIGURED = 'ImageNotConfigured',
  /** The configured agent sandbox image is not pinned by digest */
  IMAGE_WITHOUT_DIGEST = 'ImageWithoutDigest',
  /** The DevWorkspace workload kind attribute is missing or not the agent sandbox kind */
  UNKNOWN_WORKLOAD_KIND = 'UnknownWorkloadKind',
  /** A provisioned sandbox would change its workload kind, which is not allowed */
  WORKLOAD_KIND_IMMUTABLE = 'WorkloadKindImmutable',
  /** The devfile carries more than one container component */
  TOO_MANY_CONTAINER_COMPONENTS = 'TooManyContainerComponents',
  /** The requested provider name does not match the allowed pattern */
  INVALID_PROVIDER_NAME = 'InvalidProviderName',
  /** The requested sandbox name is not a valid DNS-1123 label */
  INVALID_SANDBOX_NAME = 'InvalidSandboxName',
  /** No agent sandbox exists under the requested name (typed 404) */
  SANDBOX_NOT_FOUND = 'SandboxNotFound',
  /** An agent sandbox (or another DevWorkspace) already exists under the requested name (typed 409) */
  SANDBOX_ALREADY_EXISTS = 'SandboxAlreadyExists',
}
