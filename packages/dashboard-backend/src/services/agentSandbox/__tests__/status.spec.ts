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
import { AgentSandboxFailureReason, AgentSandboxStatus } from '@eclipse-che/common';

import { mapDevWorkspaceToAgentSandboxStatus } from '@/services/agentSandbox/status';

interface Condition {
  type: string;
  status: string;
  reason?: string;
  message?: string;
}

function buildDevWorkspace(started: boolean, conditions: Condition[] = []): V1alpha2DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: { name: 'agent-sandbox-abcd1234', namespace: 'user-dev' },
    spec: { started },
    status: conditions.length > 0 ? { conditions } : undefined,
  } as unknown as V1alpha2DevWorkspace;
}

describe('mapDevWorkspaceToAgentSandboxStatus', () => {
  test('maps a not started devworkspace to Stopped', () => {
    const devWorkspace = buildDevWorkspace(false);

    expect(mapDevWorkspaceToAgentSandboxStatus(devWorkspace)).toStrictEqual({
      status: AgentSandboxStatus.STOPPED,
    });
  });

  test('maps a Ready devworkspace to Running', () => {
    const devWorkspace = buildDevWorkspace(true, [{ type: 'Ready', status: 'True' }]);

    expect(mapDevWorkspaceToAgentSandboxStatus(devWorkspace)).toStrictEqual({
      status: AgentSandboxStatus.RUNNING,
    });
  });

  test('maps a Started-only devworkspace to Starting', () => {
    const devWorkspace = buildDevWorkspace(true, [{ type: 'Started', status: 'True' }]);

    expect(mapDevWorkspaceToAgentSandboxStatus(devWorkspace)).toStrictEqual({
      status: AgentSandboxStatus.STARTING,
    });
  });

  test('maps a freshly created devworkspace to Starting', () => {
    const devWorkspace = buildDevWorkspace(true);

    expect(mapDevWorkspaceToAgentSandboxStatus(devWorkspace)).toStrictEqual({
      status: AgentSandboxStatus.STARTING,
    });
  });

  test('maps a gateway failure to Failed with the GatewayUnreachable reason', () => {
    const devWorkspace = buildDevWorkspace(true, [
      {
        type: 'FailedStart',
        status: 'True',
        reason: 'GatewayUnavailable',
        message: 'the workspace gateway is unreachable',
      },
    ]);

    expect(mapDevWorkspaceToAgentSandboxStatus(devWorkspace)).toStrictEqual({
      status: AgentSandboxStatus.FAILED,
      reason: AgentSandboxFailureReason.GATEWAY_UNREACHABLE,
      message: 'the workspace gateway is unreachable',
    });
  });

  test('maps a progress timeout to Failed with the ProgressTimeout reason', () => {
    const devWorkspace = buildDevWorkspace(true, [
      {
        type: 'FailedStart',
        status: 'True',
        reason: 'ProgressTimeout',
        message: 'workspace failed to start: timed out waiting for the deployment',
      },
    ]);

    expect(mapDevWorkspaceToAgentSandboxStatus(devWorkspace)).toStrictEqual({
      status: AgentSandboxStatus.FAILED,
      reason: AgentSandboxFailureReason.PROGRESS_TIMEOUT,
      message: 'workspace failed to start: timed out waiting for the deployment',
    });
  });

  test('maps a generic failure to Failed without a reason', () => {
    const devWorkspace = buildDevWorkspace(true, [
      {
        type: 'FailedStart',
        status: 'True',
        reason: 'ComponentStartFailure',
        message: 'container exited with error',
      },
    ]);

    expect(mapDevWorkspaceToAgentSandboxStatus(devWorkspace)).toStrictEqual({
      status: AgentSandboxStatus.FAILED,
      message: 'container exited with error',
    });
  });

  test('maps a FailedStart condition without a message to Failed without a message key', () => {
    const devWorkspace = buildDevWorkspace(true, [{ type: 'FailedStart', status: 'True' }]);

    expect(mapDevWorkspaceToAgentSandboxStatus(devWorkspace)).toStrictEqual({
      status: AgentSandboxStatus.FAILED,
    });
  });

  test('ignores a FailedStart condition that is not True', () => {
    const devWorkspace = buildDevWorkspace(true, [
      {
        type: 'FailedStart',
        status: 'False',
        reason: 'GatewayUnavailable',
        message: 'the workspace gateway is unreachable',
      },
      { type: 'Ready', status: 'True' },
    ]);

    expect(mapDevWorkspaceToAgentSandboxStatus(devWorkspace)).toStrictEqual({
      status: AgentSandboxStatus.RUNNING,
    });
  });
});
