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

import type { V1alpha2DevWorkspace } from '@devfile/api';

import {
  AgentSandbox,
  AgentSandboxCreateRequest,
  AgentSandboxErrorCode,
  AgentSandboxErrorResponse,
  AgentSandboxFailureReason,
  AgentSandboxList,
  AgentSandboxStatus,
  AgentSandboxStatusInfo,
  AGENT_SANDBOX_POD_ANNOTATION,
  AGENT_SANDBOX_PROVIDER_ATTRIBUTE,
  AGENT_SANDBOX_WORKLOAD_KIND,
  AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE,
} from '../';

describe('Agent sandbox constants', () => {
  it('should export the workload kind attribute', () => {
    expect(AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE).toBe(
      'controller.devfile.io/workload-kind',
    );
  });

  it('should export the workload kind value', () => {
    expect(AGENT_SANDBOX_WORKLOAD_KIND).toBe('openshell');
  });

  it('should export the provider attribute', () => {
    expect(AGENT_SANDBOX_PROVIDER_ATTRIBUTE).toBe(
      'controller.devfile.io/openshell-provider',
    );
  });

  it('should export the pod annotation', () => {
    expect(AGENT_SANDBOX_POD_ANNOTATION).toBe(
      'controller.devfile.io/openshell-sandbox',
    );
  });
});

describe('AgentSandboxStatus', () => {
  it('should define the documented values', () => {
    expect(AgentSandboxStatus.STARTING).toBe('Starting');
    expect(AgentSandboxStatus.RUNNING).toBe('Running');
    expect(AgentSandboxStatus.STOPPED).toBe('Stopped');
    expect(AgentSandboxStatus.FAILED).toBe('Failed');
  });
});

describe('AgentSandboxFailureReason', () => {
  it('should define the documented values', () => {
    expect(AgentSandboxFailureReason.GATEWAY_UNREACHABLE).toBe(
      'GatewayUnreachable',
    );
    expect(AgentSandboxFailureReason.PROGRESS_TIMEOUT).toBe('ProgressTimeout');
  });
});

describe('AgentSandboxErrorCode', () => {
  it('should define the documented values', () => {
    expect(AgentSandboxErrorCode.AGENT_SANDBOX_DISABLED).toBe(
      'AgentSandboxDisabled',
    );
    expect(AgentSandboxErrorCode.IMAGE_NOT_CONFIGURED).toBe(
      'ImageNotConfigured',
    );
    expect(AgentSandboxErrorCode.IMAGE_WITHOUT_DIGEST).toBe(
      'ImageWithoutDigest',
    );
    expect(AgentSandboxErrorCode.UNKNOWN_WORKLOAD_KIND).toBe(
      'UnknownWorkloadKind',
    );
    expect(AgentSandboxErrorCode.WORKLOAD_KIND_IMMUTABLE).toBe(
      'WorkloadKindImmutable',
    );
    expect(AgentSandboxErrorCode.TOO_MANY_CONTAINER_COMPONENTS).toBe(
      'TooManyContainerComponents',
    );
    expect(AgentSandboxErrorCode.INVALID_PROVIDER_NAME).toBe(
      'InvalidProviderName',
    );
    expect(AgentSandboxErrorCode.INVALID_SANDBOX_NAME).toBe(
      'InvalidSandboxName',
    );
    expect(AgentSandboxErrorCode.SANDBOX_NOT_FOUND).toBe('SandboxNotFound');
    expect(AgentSandboxErrorCode.SANDBOX_ALREADY_EXISTS).toBe(
      'SandboxAlreadyExists',
    );
  });
});

describe('Agent sandbox DTOs', () => {
  // Compile-time only: the literals below must type-check against the DTOs —
  // ts-jest fails this suite when a DTO shape drifts. Runtime expect() calls
  // on local literals would only assert them against themselves; the wire
  // contract is pinned by the backend route validation tests.
  test('DTOs accept the documented shapes', () => {
    const createRequest: AgentSandboxCreateRequest = {
      providerName: 'openai',
      project: {
        repositoryUrl: 'https://github.com/acme/repo.git',
        revision: 'main',
      },
    };

    const statusInfo: AgentSandboxStatusInfo = {
      status: AgentSandboxStatus.FAILED,
      reason: AgentSandboxFailureReason.GATEWAY_UNREACHABLE,
      message: 'gateway is unreachable',
    };

    const sandbox: AgentSandbox = {
      devWorkspace: {} as unknown as V1alpha2DevWorkspace,
      status: statusInfo,
    };

    const list: AgentSandboxList = {
      items: [sandbox],
    };

    const errorResponse: AgentSandboxErrorResponse = {
      code: AgentSandboxErrorCode.AGENT_SANDBOX_DISABLED,
      message: 'the agent sandbox feature is disabled',
    };

    expect([
      createRequest,
      statusInfo,
      sandbox,
      list,
      errorResponse,
    ]).toBeDefined();
  });

  test('the create request accepts an empty /sandbox with no project', () => {
    const createRequest: AgentSandboxCreateRequest = {
      providerName: 'openai',
    };

    expect(createRequest).toBeDefined();
  });
});
