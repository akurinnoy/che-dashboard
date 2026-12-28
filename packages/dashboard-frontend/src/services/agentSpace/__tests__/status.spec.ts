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
  AgentSandboxFailureReason,
  AgentSandboxStatus,
  type AgentSandboxStatusInfo,
} from '@eclipse-che/common';

import {
  AGENT_STATUS_LABELS,
  type AgentStatus,
  canStartAgent,
  canStopAgent,
  getAgentStatus,
} from '@/services/agentSpace/status';
import devfileApi from '@/services/devfileApi';

interface DevWorkspaceCondition {
  type: string;
  status: string;
  message?: string;
  reason?: string;
}

function buildDevWorkspace(
  spec: { started?: boolean } = {},
  status: { phase?: string; conditions?: DevWorkspaceCondition[] } = {},
): devfileApi.DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: { name: 'test-agent', namespace: 'user-che', uid: 'test-uid' },
    spec: { started: spec.started ?? true, template: { components: [] } },
    status: {
      devworkspaceId: 'test-devworkspace-id',
      ...(status.phase ? { phase: status.phase } : {}),
      ...(status.conditions ? { conditions: status.conditions } : {}),
    },
  } as devfileApi.DevWorkspace;
}

describe('getAgentStatus', () => {
  it('should map a starting devworkspace without status info to Starting', () => {
    const devworkspace = buildDevWorkspace({ started: true }, { phase: 'Starting' });

    expect(getAgentStatus(devworkspace, undefined)).toEqual({
      status: 'Starting',
      label: 'Starting',
      reason: undefined,
    });
  });

  it('should map a running phase to Running', () => {
    const devworkspace = buildDevWorkspace({ started: true }, { phase: 'Running' });

    expect(getAgentStatus(devworkspace, undefined)).toEqual({
      status: 'Running',
      label: 'Running',
      reason: undefined,
    });
  });

  it('should map a not started devworkspace to Stopped regardless of the phase', () => {
    expect(
      getAgentStatus(buildDevWorkspace({ started: false }, { phase: 'Running' }), undefined),
    ).toEqual({ status: 'Stopped', label: 'Stopped', reason: undefined });

    expect(
      getAgentStatus(buildDevWorkspace({ started: false }, { phase: 'Failed' }), undefined),
    ).toEqual({ status: 'Stopped', label: 'Stopped', reason: undefined });
  });

  it('should keep the failed start message of a sandbox stopped after a failure when deriving from the devworkspace alone', () => {
    const devworkspace = buildDevWorkspace(
      { started: false },
      {
        phase: 'Failed',
        conditions: [{ type: 'FailedStart', status: 'True', message: 'pod failed to start' }],
      },
    );

    expect(getAgentStatus(devworkspace, undefined)).toEqual({
      status: 'Stopped',
      label: 'Stopped',
      reason: 'pod failed to start',
    });
  });

  it('should classify a known failure reason code of a stopped sandbox when deriving from the devworkspace alone', () => {
    const devworkspace = buildDevWorkspace(
      { started: false },
      {
        phase: 'Failed',
        conditions: [
          {
            type: 'FailedStart',
            status: 'True',
            reason: 'GatewayUnreachable',
            message: 'raw operator message',
          },
        ],
      },
    );

    const descriptor = getAgentStatus(devworkspace, undefined);

    expect(descriptor.status).toBe('Stopped');
    expect(descriptor.reason?.toLowerCase()).toContain('gateway');
    expect(descriptor.reason?.toLowerCase()).toContain('unreachable');
    expect(descriptor.reason).not.toBe('raw operator message');
  });

  it('should map a failed phase to Failed', () => {
    const devworkspace = buildDevWorkspace({ started: true }, { phase: 'Failed' });

    expect(getAgentStatus(devworkspace, undefined)).toEqual({
      status: 'Failed',
      label: 'Failed',
      reason: undefined,
    });
  });

  it('should map an unreachable gateway failure to a reason mentioning an unreachable gateway', () => {
    const statusInfo: AgentSandboxStatusInfo = {
      status: AgentSandboxStatus.FAILED,
      reason: AgentSandboxFailureReason.GATEWAY_UNREACHABLE,
    };

    const descriptor = getAgentStatus(buildDevWorkspace(), statusInfo);

    expect(descriptor.status).toBe('Failed');
    expect(descriptor.label).toBe('Failed');
    expect(descriptor.reason?.toLowerCase()).toContain('gateway');
    expect(descriptor.reason?.toLowerCase()).toContain('unreachable');
  });

  it('should use the status info message as the reason of an unclassified failure', () => {
    const message = 'supervisor runtime incompatible with the gateway version';
    const statusInfo: AgentSandboxStatusInfo = {
      status: AgentSandboxStatus.FAILED,
      message,
    };

    const descriptor = getAgentStatus(buildDevWorkspace(), statusInfo);

    expect(descriptor.status).toBe('Failed');
    expect(descriptor.reason).toBe(message);
  });

  it('should map a progress timeout failure to a reason mentioning the timeout', () => {
    const statusInfo: AgentSandboxStatusInfo = {
      status: AgentSandboxStatus.FAILED,
      reason: AgentSandboxFailureReason.PROGRESS_TIMEOUT,
    };

    const descriptor = getAgentStatus(buildDevWorkspace(), statusInfo);

    expect(descriptor.status).toBe('Failed');
    expect(descriptor.reason?.toLowerCase()).toContain('timed out');
  });

  it('should keep the failure reason of a sandbox stopped after a failure', () => {
    const statusInfo: AgentSandboxStatusInfo = {
      status: AgentSandboxStatus.STOPPED,
      reason: AgentSandboxFailureReason.GATEWAY_UNREACHABLE,
    };

    const descriptor = getAgentStatus(buildDevWorkspace(), statusInfo);

    expect(descriptor.status).toBe('Stopped');
    expect(descriptor.label).toBe('Stopped');
    expect(descriptor.reason?.toLowerCase()).toContain('unreachable');
  });

  it('should map an unrecognized status info status to the Stopped descriptor', () => {
    const statusInfo: AgentSandboxStatusInfo = {
      status: 'BogusStatus' as unknown as AgentSandboxStatus,
    };

    expect(getAgentStatus(buildDevWorkspace(), statusInfo)).toEqual({
      status: 'Stopped',
      label: 'Stopped',
      reason: undefined,
    });
  });

  it('should let the status info win over a conflicting devworkspace phase', () => {
    const devworkspace = buildDevWorkspace(
      { started: true },
      {
        phase: 'Running',
        conditions: [{ type: 'Ready', status: 'True' }],
      },
    );
    const statusInfo: AgentSandboxStatusInfo = { status: AgentSandboxStatus.STOPPED };

    expect(getAgentStatus(devworkspace, statusInfo)).toEqual({
      status: 'Stopped',
      label: 'Stopped',
      reason: undefined,
    });
  });

  it('should default to Stopped when both inputs are missing', () => {
    expect(getAgentStatus(undefined, undefined)).toEqual({
      status: 'Stopped',
      label: 'Stopped',
      reason: undefined,
    });
  });

  it('should map a ready condition to Running when deriving from the devworkspace alone', () => {
    const devworkspace = buildDevWorkspace(
      { started: true },
      {
        phase: 'Running',
        conditions: [{ type: 'Ready', status: 'True' }],
      },
    );

    expect(getAgentStatus(devworkspace, undefined)).toEqual({
      status: 'Running',
      label: 'Running',
      reason: undefined,
    });
  });

  it('should prefer a ready condition over a stale failed start condition', () => {
    const devworkspace = buildDevWorkspace(
      { started: true },
      {
        phase: 'Running',
        conditions: [
          { type: 'FailedStart', status: 'True', message: 'pod failed to start' },
          { type: 'Ready', status: 'True' },
        ],
      },
    );

    expect(getAgentStatus(devworkspace, undefined)).toEqual({
      status: 'Running',
      label: 'Running',
      reason: undefined,
    });
  });

  it('should map a failed start condition to Failed with the condition message when deriving from the devworkspace alone', () => {
    const devworkspace = buildDevWorkspace(
      { started: true },
      {
        phase: 'Starting',
        conditions: [{ type: 'FailedStart', status: 'True', message: 'pod failed to start' }],
      },
    );

    expect(getAgentStatus(devworkspace, undefined)).toEqual({
      status: 'Failed',
      label: 'Failed',
      reason: 'pod failed to start',
    });
  });

  it('should classify a gateway-pattern message of an unknown reason code when deriving from the devworkspace alone', () => {
    const devworkspace = buildDevWorkspace(
      { started: true },
      {
        phase: 'Failed',
        conditions: [
          {
            type: 'FailedStart',
            status: 'True',
            reason: 'SomeNewCode',
            message: 'the workspace gateway is unreachable',
          },
        ],
      },
    );

    const watchDescriptor = getAgentStatus(devworkspace, undefined);
    const fetchDescriptor = getAgentStatus(buildDevWorkspace(), {
      status: AgentSandboxStatus.FAILED,
      reason: AgentSandboxFailureReason.GATEWAY_UNREACHABLE,
      message: 'the workspace gateway is unreachable',
    });

    expect(watchDescriptor.status).toBe('Failed');
    expect(watchDescriptor.reason).toBe(fetchDescriptor.reason);
    expect(watchDescriptor.reason).not.toBe('the workspace gateway is unreachable');
  });

  it('should render the same failure explanation on the fetch path and the watch path', () => {
    const condition = {
      type: 'FailedStart',
      status: 'True',
      reason: 'SomeNewCode',
      message: 'start progress deadline exceeded during sync',
    };
    const devworkspace = buildDevWorkspace(
      { started: true },
      { phase: 'Failed', conditions: [condition] },
    );

    const watchDescriptor = getAgentStatus(devworkspace, undefined);
    const fetchDescriptor = getAgentStatus(devworkspace, {
      status: AgentSandboxStatus.FAILED,
      reason: AgentSandboxFailureReason.PROGRESS_TIMEOUT,
      message: condition.message,
    });

    expect(watchDescriptor).toEqual(fetchDescriptor);
  });
});

describe('AGENT_STATUS_LABELS', () => {
  it('should expose the visible label of every status', () => {
    const statuses: AgentStatus[] = ['Starting', 'Running', 'Stopped', 'Failed'];

    statuses.forEach(status => expect(AGENT_STATUS_LABELS[status]).toBe(status));
  });
});

describe('canStartAgent', () => {
  test('allows starting exactly a stopped or failed agent', () => {
    expect(canStartAgent('Stopped')).toBe(true);
    expect(canStartAgent('Failed')).toBe(true);
    expect(canStartAgent('Starting')).toBe(false);
    expect(canStartAgent('Running')).toBe(false);
  });
});

describe('canStopAgent', () => {
  test('allows stopping exactly a starting or running agent', () => {
    expect(canStopAgent('Starting')).toBe(true);
    expect(canStopAgent('Running')).toBe(true);
    expect(canStopAgent('Stopped')).toBe(false);
    expect(canStopAgent('Failed')).toBe(false);
  });
});
