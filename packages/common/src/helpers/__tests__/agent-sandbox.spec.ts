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

import { AgentSandboxFailureReason } from '../../constants';

import { classifyAgentSandboxFailureReason } from '../agent-sandbox';

describe('classifyAgentSandboxFailureReason', () => {
  it('maps the gateway reason codes to the gateway failure reason', () => {
    expect(
      classifyAgentSandboxFailureReason('GatewayUnavailable', undefined),
    ).toBe(AgentSandboxFailureReason.GATEWAY_UNREACHABLE);
    expect(
      classifyAgentSandboxFailureReason('GatewayUnreachable', undefined),
    ).toBe(AgentSandboxFailureReason.GATEWAY_UNREACHABLE);
  });

  it('maps the progress timeout reason code to the progress timeout failure reason', () => {
    expect(
      classifyAgentSandboxFailureReason('ProgressTimeout', undefined),
    ).toBe(AgentSandboxFailureReason.PROGRESS_TIMEOUT);
  });

  it('matches known reason codes case-insensitively', () => {
    expect(
      classifyAgentSandboxFailureReason('gatewayunavailable', undefined),
    ).toBe(AgentSandboxFailureReason.GATEWAY_UNREACHABLE);
    expect(
      classifyAgentSandboxFailureReason('GATEWAYUNREACHABLE', undefined),
    ).toBe(AgentSandboxFailureReason.GATEWAY_UNREACHABLE);
    expect(
      classifyAgentSandboxFailureReason('progressTimeout', undefined),
    ).toBe(AgentSandboxFailureReason.PROGRESS_TIMEOUT);
    expect(
      classifyAgentSandboxFailureReason('PROGRESSTIMEOUT', undefined),
    ).toBe(AgentSandboxFailureReason.PROGRESS_TIMEOUT);
  });

  it('classifies a gateway-unreachable message via the fallback when the reason code is unknown', () => {
    expect(
      classifyAgentSandboxFailureReason(
        'SomeNewCode',
        'the workspace gateway is unreachable',
      ),
    ).toBe(AgentSandboxFailureReason.GATEWAY_UNREACHABLE);
  });

  it('classifies a progress-context message via the fallback when the reason code is unknown', () => {
    expect(
      classifyAgentSandboxFailureReason(
        'SomeNewCode',
        'start progress deadline exceeded during sync',
      ),
    ).toBe(AgentSandboxFailureReason.PROGRESS_TIMEOUT);
  });

  it('does not classify a registry bad gateway message as a gateway failure', () => {
    expect(
      classifyAgentSandboxFailureReason(
        'ComponentStartFailure',
        'bad gateway from registry',
      ),
    ).toBeUndefined();
  });

  it('does not classify a plain request timed out message as a progress timeout', () => {
    expect(
      classifyAgentSandboxFailureReason(
        'ComponentStartFailure',
        'request timed out',
      ),
    ).toBeUndefined();
  });

  it('does not classify a failure that carries neither a known code nor matching free text', () => {
    expect(
      classifyAgentSandboxFailureReason(
        'ComponentStartFailure',
        'container exited with error',
      ),
    ).toBeUndefined();
  });

  it('returns undefined for empty inputs', () => {
    expect(classifyAgentSandboxFailureReason('', '')).toBeUndefined();
  });

  it('returns undefined for missing inputs', () => {
    expect(
      classifyAgentSandboxFailureReason(undefined, undefined),
    ).toBeUndefined();
    expect(
      classifyAgentSandboxFailureReason(
        undefined,
        'container exited with error',
      ),
    ).toBeUndefined();
    expect(
      classifyAgentSandboxFailureReason('ComponentStartFailure', undefined),
    ).toBeUndefined();
  });
});
