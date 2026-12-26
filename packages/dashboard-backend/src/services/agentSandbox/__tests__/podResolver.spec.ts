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

import { getDevWorkspaceClient } from '@/routes/api/helpers/getDevWorkspaceClient';
import {
  AgentSandboxPodAnnotationInvalidError,
  AgentSandboxPodNotProvisionedError,
  resolveAgentSandboxPodName,
} from '@/services/agentSandbox/podResolver';

jest.mock('@/routes/api/helpers/getDevWorkspaceClient');

const getByName = jest.fn();
const mockGetDevWorkspaceClient = getDevWorkspaceClient as jest.Mock;

function buildDevWorkspace(annotations?: { [key: string]: string }): V1alpha2DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: {
      name: 'my-sandbox',
      namespace: 'user-dev',
      annotations,
    },
  };
}

describe('resolveAgentSandboxPodName', () => {
  const token = 'user-token';
  const namespace = 'user-dev';
  const sandboxName = 'my-sandbox';

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetDevWorkspaceClient.mockReturnValue({
      devworkspaceApi: { getByName },
    });
  });

  test('resolves the pod name from the DevWorkspace annotation', async () => {
    getByName.mockResolvedValue(
      buildDevWorkspace({ 'controller.devfile.io/openshell-sandbox': 'sandbox-pod-1234' }),
    );

    await expect(resolveAgentSandboxPodName(token, namespace, sandboxName)).resolves.toEqual(
      'sandbox-pod-1234',
    );
  });

  test('fetches the DevWorkspace with the caller token', async () => {
    getByName.mockResolvedValue(
      buildDevWorkspace({ 'controller.devfile.io/openshell-sandbox': 'sandbox-pod-1234' }),
    );

    await resolveAgentSandboxPodName(token, namespace, sandboxName);

    expect(mockGetDevWorkspaceClient).toHaveBeenCalledWith('user-token');
    expect(getByName).toHaveBeenCalledWith('user-dev', 'my-sandbox');
  });

  test('throws AgentSandboxPodNotProvisionedError while the annotation is missing', async () => {
    getByName.mockResolvedValue(buildDevWorkspace());

    let thrown: unknown;
    await resolveAgentSandboxPodName(token, namespace, sandboxName).catch(
      (e: unknown) => (thrown = e),
    );

    expect(thrown).toBeInstanceOf(AgentSandboxPodNotProvisionedError);
    const error = thrown as AgentSandboxPodNotProvisionedError;
    expect(error.message).toContain('controller.devfile.io/openshell-sandbox');
    expect(error.message).toContain('still provisioning');
  });

  test('throws AgentSandboxPodNotProvisionedError while the annotation is an empty string', async () => {
    getByName.mockResolvedValue(
      buildDevWorkspace({ 'controller.devfile.io/openshell-sandbox': '' }),
    );

    let thrown: unknown;
    await resolveAgentSandboxPodName(token, namespace, sandboxName).catch(
      (e: unknown) => (thrown = e),
    );

    expect(thrown).toBeInstanceOf(AgentSandboxPodNotProvisionedError);
  });

  test('propagates DevWorkspace fetch errors', async () => {
    const fetchError = new Error('not found');
    getByName.mockRejectedValue(fetchError);

    await expect(resolveAgentSandboxPodName(token, namespace, sandboxName)).rejects.toBe(
      fetchError,
    );
  });

  test('resolves a dotted DNS-1123 subdomain pod name', async () => {
    getByName.mockResolvedValue(
      buildDevWorkspace({
        'controller.devfile.io/openshell-sandbox': 'sandbox-pod-1234.user-dev.svc.cluster.local',
      }),
    );

    await expect(resolveAgentSandboxPodName(token, namespace, sandboxName)).resolves.toEqual(
      'sandbox-pod-1234.user-dev.svc.cluster.local',
    );
  });

  test('throws a typed error when the annotation holds an invalid pod name', async () => {
    getByName.mockResolvedValue(
      buildDevWorkspace({ 'controller.devfile.io/openshell-sandbox': 'NotAValidPodName!' }),
    );

    let thrown: unknown;
    await resolveAgentSandboxPodName(token, namespace, sandboxName).catch(
      (e: unknown) => (thrown = e),
    );

    expect(thrown).toBeInstanceOf(AgentSandboxPodAnnotationInvalidError);
    const error = thrown as AgentSandboxPodAnnotationInvalidError;
    expect(error.message).toContain('controller.devfile.io/openshell-sandbox');
    expect(error.message).toContain('my-sandbox');
    expect(error.message).toContain('NotAValidPodName!');
  });

  test('strips control characters and truncates the sandbox name in the provisioning error message', async () => {
    // The control character and the oversized tail must never reach the
    // client-facing error message.
    const hostileName = `evil\nsandbox-${'x'.repeat(100)}`;
    getByName.mockResolvedValue(buildDevWorkspace());

    let thrown: unknown;
    await resolveAgentSandboxPodName(token, namespace, hostileName).catch(
      (e: unknown) => (thrown = e),
    );

    expect(thrown).toBeInstanceOf(AgentSandboxPodNotProvisionedError);
    const message = (thrown as Error).message;
    expect(message).not.toContain('\n');
    expect(message).not.toContain(hostileName);
    // The sanitized name is the control character stripped and the rest
    // truncated to 64 characters.
    const sanitized = `evilsandbox-${'x'.repeat(52)}`;
    expect(message).toContain(sanitized);
    expect(message).not.toContain(`${sanitized}x`);
  });

  test('strips control characters from the invalid pod name in the error message', async () => {
    getByName.mockResolvedValue(
      buildDevWorkspace({
        'controller.devfile.io/openshell-sandbox': 'pod\nEVIL',
      }),
    );

    let thrown: unknown;
    await resolveAgentSandboxPodName(token, namespace, sandboxName).catch(
      (e: unknown) => (thrown = e),
    );

    expect(thrown).toBeInstanceOf(AgentSandboxPodAnnotationInvalidError);
    expect((thrown as Error).message).not.toContain('\n');
  });
});
