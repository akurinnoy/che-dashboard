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

import type { V1alpha2DevWorkspaceStatusConditions } from '@devfile/api';
import { AGENT_SANDBOX_PROVIDER_ATTRIBUTE } from '@eclipse-che/common';
import {
  AgentSandboxFailureReason,
  AgentSandboxStatus,
  type AgentSandboxStatusInfo,
  helpers,
} from '@eclipse-che/common';

import { AGENT_HARNESSES } from '@/services/agentSpace/catalog';
import devfileApi from '@/services/devfileApi';

/**
 * The lifecycle status of an agent sandbox as shown by the UI.
 */
export type AgentStatus = 'Starting' | 'Running' | 'Stopped' | 'Failed';

/**
 * The user-facing description of an agent sandbox status: the status itself,
 * its visible label, and an optional failure explanation.
 */
export interface AgentStatusDescriptor {
  status: AgentStatus;
  label: string;
  reason: string | undefined;
}

/**
 * The visible label of every agent sandbox status.
 */
export const AGENT_STATUS_LABELS: Record<AgentStatus, string> = {
  Starting: 'Starting',
  Running: 'Running',
  Stopped: 'Stopped',
  Failed: 'Failed',
};

const GATEWAY_UNREACHABLE_MESSAGE =
  'The agent sandbox gateway is unreachable. Make sure the cluster route is reachable and start the agent again.';

const PROGRESS_TIMEOUT_MESSAGE =
  'The agent sandbox did not become ready in time and the start timed out. Start the agent again or contact the administrator.';

/**
 * Converts the contract status enum to the UI status. The status arrives as
 * raw JSON over HTTP, so a value the contract does not know yet — a backend
 * and frontend version skew — falls back to the safe `Stopped` default.
 */
function toAgentStatus(status: AgentSandboxStatus): AgentStatus {
  switch (status) {
    case AgentSandboxStatus.STARTING:
      return 'Starting';
    case AgentSandboxStatus.RUNNING:
      return 'Running';
    case AgentSandboxStatus.STOPPED:
      return 'Stopped';
    case AgentSandboxStatus.FAILED:
      return 'Failed';
    default:
      return 'Stopped';
  }
}

/**
 * Builds a descriptor from a status and an optional failure explanation.
 * A failure explanation only makes sense for a failed or stopped sandbox —
 * a stopped sandbox can carry the reason of the failure that preceded the stop.
 */
function describeStatus(status: AgentStatus, reason?: string): AgentStatusDescriptor {
  return { status, label: AGENT_STATUS_LABELS[status], reason };
}

/**
 * Resolves the user-facing failure explanation from a classified failure
 * reason: the friendly message when the reason is known, the fallback —
 * the raw message — otherwise.
 */
function describeFailureReason(
  reason: AgentSandboxFailureReason | undefined,
  fallbackMessage: string | undefined,
): string | undefined {
  switch (reason) {
    case AgentSandboxFailureReason.GATEWAY_UNREACHABLE:
      return GATEWAY_UNREACHABLE_MESSAGE;
    case AgentSandboxFailureReason.PROGRESS_TIMEOUT:
      return PROGRESS_TIMEOUT_MESSAGE;
    default:
      return fallbackMessage;
  }
}

/**
 * Describes a status info reported by the backend.
 */
function describeStatusInfo(statusInfo: AgentSandboxStatusInfo): AgentStatusDescriptor {
  const status = toAgentStatus(statusInfo.status);
  const reason =
    status === 'Failed' || status === 'Stopped'
      ? describeFailureReason(statusInfo.reason, statusInfo.message)
      : undefined;
  return describeStatus(status, reason);
}

/**
 * Resolves the user-facing failure explanation of a `FailedStart: True`
 * condition: the condition is classified by the shared classifier — the
 * same one the backend uses — and a classified reason maps to the same
 * friendly message as the status info path, so the explanation does not
 * flicker between a full fetch and a live watch update. Every other failure
 * keeps the raw condition message.
 */
function describeFailedStartCondition(
  failedStart: V1alpha2DevWorkspaceStatusConditions,
): string | undefined {
  const reason = helpers.agentSandbox.classifyAgentSandboxFailureReason(
    failedStart.reason,
    failedStart.message,
  );
  return describeFailureReason(reason, failedStart.message);
}

/**
 * Derives the status from the DevWorkspace alone, mirroring the backend
 * mapping: a `false` `spec.started` wins over every condition and maps to
 * `Stopped`, keeping the `FailedStart` condition's failure explanation when
 * the sandbox was stopped after a failure so a clean stop and a
 * stop-after-failure stay distinguishable; a `Ready: True` condition is
 * checked before a `FailedStart: True` condition so a stale failure cannot
 * mask a recovered sandbox; a `FailedStart: True` condition marks a failure
 * explained by the condition; the phase is the fallback when no condition
 * decides.
 */
function describeDevWorkspace(devworkspace: devfileApi.DevWorkspace): AgentStatusDescriptor {
  const conditions = devworkspace.status?.conditions ?? [];
  const failedStart = conditions.find(
    condition => condition.type === 'FailedStart' && condition.status === 'True',
  );

  if (devworkspace.spec?.started === false) {
    return describeStatus(
      'Stopped',
      failedStart ? describeFailedStartCondition(failedStart) : undefined,
    );
  }

  const ready = conditions.some(
    condition => condition.type === 'Ready' && condition.status === 'True',
  );
  if (ready) {
    return describeStatus('Running');
  }

  if (failedStart) {
    return describeStatus('Failed', describeFailedStartCondition(failedStart));
  }

  switch (devworkspace.status?.phase) {
    case 'Running':
      return describeStatus('Running');
    case 'Failed':
      return describeStatus('Failed');
    default:
      return describeStatus('Starting');
  }
}

/**
 * Maps a DevWorkspace and its backend-reported status info to the
 * user-facing status descriptor of an agent sandbox.
 *
 * The status info wins when present: it is the backend's authoritative
 * mapping of the DevWorkspace, so the DevWorkspace phase is ignored.
 * Without a status info — live watch updates deliver only a DevWorkspace —
 * the backend mapping is mirrored: a `false` `spec.started` maps to
 * `Stopped` regardless of the phase, keeping the `FailedStart` condition's
 * failure explanation when the sandbox was stopped after a failure, a
 * `Ready: True` condition maps to `Running` before a `FailedStart: True`
 * condition is considered, a `FailedStart: True` condition maps to `Failed`
 * explained by the condition, and everything else is still `Starting` unless
 * the phase says otherwise. Missing inputs map to the safe `Stopped`
 * default.
 */
export function getAgentStatus(
  devworkspace: devfileApi.DevWorkspace | undefined,
  statusInfo: AgentSandboxStatusInfo | undefined,
): AgentStatusDescriptor {
  if (statusInfo) {
    return describeStatusInfo(statusInfo);
  }
  if (!devworkspace) {
    return describeStatus('Stopped');
  }
  return describeDevWorkspace(devworkspace);
}

/**
 * The placeholder rendered for a missing agent-space value.
 */
export const EMPTY_VALUE = '—';

/**
 * Reads the provider name of the harness the agent runs, stored by the
 * backend builder in the template attributes. Anything but a non-blank
 * string — including a missing attribute — renders as an empty value.
 */
export function getProviderName(devworkspace: devfileApi.DevWorkspace): string {
  const provider = devworkspace.spec?.template.attributes?.[AGENT_SANDBOX_PROVIDER_ATTRIBUTE];
  return typeof provider === 'string' && provider !== '' ? provider : EMPTY_VALUE;
}

/**
 * Maps the raw provider attribute of a DevWorkspace to the catalog's harness
 * display label (e.g. `opencode` renders as `OpenCode`), matching a catalog
 * entry's `providerName` or `id` case-insensitively. An unknown provider
 * renders verbatim and a missing attribute as an empty value.
 */
export function getHarnessDisplayName(devworkspace: devfileApi.DevWorkspace): string {
  const provider = getProviderName(devworkspace);
  if (provider === EMPTY_VALUE) {
    return EMPTY_VALUE;
  }
  const harness = AGENT_HARNESSES.find(
    candidate =>
      candidate.providerName?.toLowerCase() === provider.toLowerCase() ||
      candidate.id.toLowerCase() === provider.toLowerCase(),
  );
  return harness ? harness.label : provider;
}

/** A stopped or failed agent can be started; a starting or running one cannot. */
export function canStartAgent(status: AgentStatus): boolean {
  return status === 'Stopped' || status === 'Failed';
}

/** A starting or running agent can be stopped; a stopped or failed one cannot. */
export function canStopAgent(status: AgentStatus): boolean {
  return status === 'Starting' || status === 'Running';
}
