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

import { V1alpha2DevWorkspace, V1alpha2DevWorkspaceStatusConditions } from '@devfile/api';
import {
  AgentSandboxFailureReason,
  AgentSandboxStatus,
  AgentSandboxStatusInfo,
  helpers,
} from '@eclipse-che/common';

/**
 * Classifies the failure reason of a `FailedStart: True` condition. The
 * classification is shared with the frontend status mirror, so a full fetch
 * and a DevWorkspace-only live watch update classify the same condition
 * identically.
 */
function classifyFailureReason(
  failedStart: V1alpha2DevWorkspaceStatusConditions,
): AgentSandboxFailureReason | undefined {
  return helpers.agentSandbox.classifyAgentSandboxFailureReason(
    failedStart.reason,
    failedStart.message,
  );
}

/**
 * Attaches the classified failure reason and the condition message to a
 * status. The `reason` key is only present when the failure classifies,
 * and the `message` key is only present when the condition carries one.
 */
function withFailureDetails(
  status: AgentSandboxStatus,
  failedStart: V1alpha2DevWorkspaceStatusConditions,
): AgentSandboxStatusInfo {
  const reason = classifyFailureReason(failedStart);
  return {
    status,
    ...(reason ? { reason } : {}),
    ...(failedStart.message ? { message: failedStart.message } : {}),
  };
}

/**
 * Maps a DevWorkspace to the agent sandbox status.
 *
 * Stopping only flips `spec.started`; a stopped sandbox stays listed and
 * mapped (the operator keeps the sandbox gateway route), so a `false`
 * `spec.started` wins over every condition. When the sandbox was stopped
 * after a start failure, the `Stopped` status still carries the
 * `FailedStart` condition's historical failure reason and message, so the
 * UI can tell a clean stop from a stop-after-failure; the raw DevWorkspace
 * keeps the condition either way. A cleanly stopped sandbox maps to a bare
 * `Stopped` without extra keys.
 *
 * A `Ready: True` condition is the operator's authoritative running signal
 * and is checked before `FailedStart: True`, so a stale `FailedStart`
 * condition cannot mask a recovered sandbox.
 *
 * A `FailedStart: True` condition marks a failed sandbox. Gateway
 * unreachability and progress timeouts carry a `reason` so the UI does not
 * show a generic error; other failures keep only the condition message.
 *
 * Everything else — including a `Started: True` condition and freshly
 * created sandboxes with no conditions yet — is still starting.
 */
export function mapDevWorkspaceToAgentSandboxStatus(
  devWorkspace: V1alpha2DevWorkspace,
): AgentSandboxStatusInfo {
  const conditions = devWorkspace.status?.conditions ?? [];
  const failedStart = conditions.find(
    condition => condition.type === 'FailedStart' && condition.status === 'True',
  );

  if (devWorkspace.spec?.started === false) {
    return failedStart
      ? withFailureDetails(AgentSandboxStatus.STOPPED, failedStart)
      : { status: AgentSandboxStatus.STOPPED };
  }

  const ready = conditions.some(
    condition => condition.type === 'Ready' && condition.status === 'True',
  );
  if (ready) {
    return { status: AgentSandboxStatus.RUNNING };
  }

  if (failedStart) {
    return withFailureDetails(AgentSandboxStatus.FAILED, failedStart);
  }

  return { status: AgentSandboxStatus.STARTING };
}
