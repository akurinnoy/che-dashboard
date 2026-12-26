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

import { act, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { NavigateFunction } from 'react-router-dom';

import AgentSpaceDetails from '@/pages/AgentSpace/Details';
import { ROUTE } from '@/Routes';
import { subscribeAgentSandboxWatch } from '@/services/agentSpace/agentSandboxWatch';
import { getAgentSandbox } from '@/services/backend-client/agentSandboxApi';
import devfileApi from '@/services/devfileApi';
import { MockStoreBuilder } from '@/store/__mocks__/mockStore';

jest.mock('@/services/backend-client/agentSandboxApi', () => ({
  getAgentSandbox: jest.fn(),
}));

const unsubscribeMock = jest.fn();

jest.mock('@/services/agentSpace/agentSandboxWatch', () => ({
  subscribeAgentSandboxWatch: jest.fn(() => ({ unsubscribe: unsubscribeMock })),
}));

describe('AgentSpaceDetails', () => {
  const namespace = 'user-che';
  const agentName = 'agent-sandbox';

  beforeEach(() => {
    jest.mocked(subscribeAgentSandboxWatch).mockClear();
    jest.mocked(subscribeAgentSandboxWatch).mockReturnValue({ unsubscribe: unsubscribeMock });
    unsubscribeMock.mockClear();
    jest.mocked(getAgentSandbox).mockReset();
    jest.mocked(getAgentSandbox).mockResolvedValue(buildDevWorkspace('Running'));
  });

  it('should navigate home and neither watch nor fetch when the feature flag is off', () => {
    const navigate = jest.fn();

    renderComponent(false, navigate);

    expect(navigate).toHaveBeenCalledWith(ROUTE.HOME);
    expect(subscribeAgentSandboxWatch).not.toHaveBeenCalled();
    expect(getAgentSandbox).not.toHaveBeenCalled();
    expect(unsubscribeMock).not.toHaveBeenCalled();
  });

  it('should watch and fetch the agent sandbox when the feature flag is on', async () => {
    renderComponent(true);

    expect(subscribeAgentSandboxWatch).toHaveBeenCalledTimes(1);
    expect(subscribeAgentSandboxWatch).toHaveBeenCalledWith(
      namespace,
      agentName,
      expect.any(Function),
    );
    expect(getAgentSandbox).toHaveBeenCalledTimes(1);
    expect(getAgentSandbox).toHaveBeenCalledWith(namespace, agentName);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status')).toHaveTextContent('Running'),
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(agentName);
  });

  it('should show the live status delivered by the watch', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildDevWorkspace('Starting'));
    renderComponent(true);

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildDevWorkspace('Running'));
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status')).toHaveTextContent('Running'),
    );
  });

  it('should unsubscribe from the watch on unmount', () => {
    const { unmount } = renderComponent(true);

    unmount();

    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
  });

  it('should show an error alert when fetching the agent sandbox fails', async () => {
    jest.mocked(getAgentSandbox).mockRejectedValue(new Error('Failed to fetch the agent sandbox.'));

    renderComponent(true);

    await waitFor(() => expect(screen.getByTestId('agent-details-error')).toBeTruthy());
    expect(screen.getByTestId('agent-details-error')).toHaveTextContent(
      'Failed to fetch the agent sandbox.',
    );
    expect(screen.queryByTestId('agent-details-status')).toBeNull();
  });

  it('should ignore the fetch result when the watch already delivered an update', async () => {
    let resolveFetch: (devworkspace: devfileApi.DevWorkspace) => void = () => undefined;
    jest.mocked(getAgentSandbox).mockReturnValue(
      new Promise<devfileApi.DevWorkspace>(resolve => {
        resolveFetch = resolve;
      }),
    );

    renderComponent(true);

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildDevWorkspace('Running'));
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status')).toHaveTextContent('Running'),
    );

    await act(async () => {
      resolveFetch(buildDevWorkspace('Stopped'));
    });

    expect(screen.getByTestId('agent-details-status')).toHaveTextContent('Running');
  });

  it('should replace the fetch error with the status when the watch delivers an update', async () => {
    jest.mocked(getAgentSandbox).mockRejectedValue(new Error('Failed to fetch the agent sandbox.'));

    renderComponent(true);

    await waitFor(() => expect(screen.getByTestId('agent-details-error')).toBeTruthy());

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildDevWorkspace('Running'));
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status')).toHaveTextContent('Running'),
    );
    expect(screen.queryByTestId('agent-details-error')).toBeNull();
  });

  function buildDevWorkspace(phase: string): devfileApi.DevWorkspace {
    return {
      apiVersion: 'workspace.devfile.io/v1alpha2',
      kind: 'DevWorkspace',
      metadata: { name: agentName, namespace, uid: 'test-uid' },
      spec: { started: true, template: { components: [] } },
      status: { phase, devworkspaceId: 'test-devworkspace-id' },
    } as devfileApi.DevWorkspace;
  }

  function renderComponent(
    agentSandboxEnabled: boolean,
    navigate: NavigateFunction = jest.fn(),
  ): ReturnType<typeof render> {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled }).build();
    return render(
      <Provider store={store}>
        <AgentSpaceDetails navigate={navigate} namespace={namespace} agentName={agentName} />
      </Provider>,
    );
  }
});
