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

import { V1alpha2DevWorkspace } from '@devfile/api';
import {
  AgentSandboxFailureReason,
  AgentSandboxStatus,
  AgentSandboxStatusInfo,
} from '@eclipse-che/common';

const GATEWAY_UNREACHABLE_PATTERN = /gateway/i;
const PROGRESS_TIMEOUT_PATTERN = /progress[\s-]*(timeout|deadline)|timed?\s*out/i;

/**
 * Maps a DevWorkspace to the agent sandbox status.
 *
 * Stopping only flips `spec.started`; a stopped sandbox stays listed and
 * mapped (the operator keeps the sandbox gateway route), so a `false`
 * `spec.started` wins over every condition.
 *
 * A `FailedStart: True` condition marks a failed sandbox. Gateway
 * unreachability and progress timeouts carry a `reason` so the UI does not
 * show a generic error; other failures keep only the condition message.
 *
 * A `Ready: True` condition marks a running sandbox. Everything else —
 * including a `Started: True` condition and freshly created sandboxes with
 * no conditions yet — is still starting.
 */
export function mapDevWorkspaceToAgentSandboxStatus(
  devWorkspace: V1alpha2DevWorkspace,
): AgentSandboxStatusInfo {
  if (devWorkspace.spec?.started === false) {
    return { status: AgentSandboxStatus.STOPPED };
  }

  const conditions = devWorkspace.status?.conditions ?? [];

  const failedStart = conditions.find(
    condition => condition.type === 'FailedStart' && condition.status === 'True',
  );
  if (failedStart) {
    const text = `${failedStart.reason ?? ''} ${failedStart.message ?? ''}`;
    if (GATEWAY_UNREACHABLE_PATTERN.test(text)) {
      return {
        status: AgentSandboxStatus.FAILED,
        reason: AgentSandboxFailureReason.GATEWAY_UNREACHABLE,
        ...(failedStart.message ? { message: failedStart.message } : {}),
      };
    }
    if (PROGRESS_TIMEOUT_PATTERN.test(text)) {
      return {
        status: AgentSandboxStatus.FAILED,
        reason: AgentSandboxFailureReason.PROGRESS_TIMEOUT,
        ...(failedStart.message ? { message: failedStart.message } : {}),
      };
    }
    return {
      status: AgentSandboxStatus.FAILED,
      ...(failedStart.message ? { message: failedStart.message } : {}),
    };
  }

  const ready = conditions.some(
    condition => condition.type === 'Ready' && condition.status === 'True',
  );
  if (ready) {
    return { status: AgentSandboxStatus.RUNNING };
  }

  return { status: AgentSandboxStatus.STARTING };
}
