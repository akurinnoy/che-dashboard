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
} from '@eclipse-che/common';

// The fallback patterns require reachability or progress context so that
// unrelated free text — a registry "bad gateway" during an image pull, a
// plain "request timed out" — does not misclassify the failure. Messages
// like "timed out waiting for the deployment" without the ProgressTimeout
// reason code now fall back to a generic failure: the reason code is the
// primary signal and the fallback only catches explicit progress wording.
const GATEWAY_UNREACHABLE_PATTERN =
  /gateway[^\n]{0,40}(unreachable|unavailable)|unreachable[^\n]{0,40}gateway/i;
const PROGRESS_TIMEOUT_PATTERN = /progress[\s-]*(timeout|deadline)/i;

/**
 * Classifies the failure reason of a `FailedStart: True` condition.
 *
 * Known condition reason codes are matched first, case-insensitively: the
 * operator's `GatewayUnavailable` and `GatewayUnreachable` codes map to the
 * contract's `GatewayUnreachable` reason, and `ProgressTimeout` maps to
 * `ProgressTimeout`. When no known code matches, the regex fallback
 * inspects the free-text reason and message. The operator's reason
 * vocabulary is not fully verified yet, so the fallback is deliberately
 * kept for conditions that carry no known code.
 */
function classifyFailureReason(
  failedStart: V1alpha2DevWorkspaceStatusConditions,
): AgentSandboxFailureReason | undefined {
  switch (failedStart.reason?.toLowerCase()) {
    case 'gatewayunavailable':
    case 'gatewayunreachable':
      return AgentSandboxFailureReason.GATEWAY_UNREACHABLE;
    case 'progresstimeout':
      return AgentSandboxFailureReason.PROGRESS_TIMEOUT;
  }
  const text = `${failedStart.reason ?? ''} ${failedStart.message ?? ''}`;
  if (GATEWAY_UNREACHABLE_PATTERN.test(text)) {
    return AgentSandboxFailureReason.GATEWAY_UNREACHABLE;
  }
  if (PROGRESS_TIMEOUT_PATTERN.test(text)) {
    return AgentSandboxFailureReason.PROGRESS_TIMEOUT;
  }
  return undefined;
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
