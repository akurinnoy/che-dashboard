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

import { AgentSandboxStatus } from '@eclipse-che/common';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { NavigateFunction } from 'react-router-dom';

import AgentSpaceList from '@/pages/AgentSpace/List';
import { ROUTE } from '@/Routes';
import { subscribeAgentSandboxesWatch } from '@/services/agentSpace/agentSandboxesWatch';
import {
  AgentSandboxListEntry,
  listAgentSandboxes,
} from '@/services/backend-client/agentSandboxApi';
import devfileApi from '@/services/devfileApi';
import { che } from '@/services/models';
import { MockStoreBuilder } from '@/store/__mocks__/mockStore';

jest.mock('@/services/backend-client/agentSandboxApi', () => ({
  listAgentSandboxes: jest.fn(),
}));

const unsubscribeMock = jest.fn();

jest.mock('@/services/agentSpace/agentSandboxesWatch', () => ({
  subscribeAgentSandboxesWatch: jest.fn(() => ({ unsubscribe: unsubscribeMock })),
}));

describe('AgentSpaceList', () => {
  const namespace = 'user-che';
  const defaultNamespaces: che.KubernetesNamespace[] = [
    { name: namespace, attributes: { default: 'true', phase: 'Active' } },
  ];

  const navigateMock = jest.fn();

  beforeEach(() => {
    navigateMock.mockClear();
    jest.mocked(subscribeAgentSandboxesWatch).mockClear();
    jest.mocked(subscribeAgentSandboxesWatch).mockReturnValue({ unsubscribe: unsubscribeMock });
    unsubscribeMock.mockClear();
    jest.mocked(listAgentSandboxes).mockReset();
    jest.mocked(listAgentSandboxes).mockResolvedValue([]);
  });

  it('should navigate home and neither watch nor fetch when the feature flag is off', () => {
    renderComponent(false, navigateMock);

    expect(navigateMock).toHaveBeenCalledWith(ROUTE.HOME);
    expect(listAgentSandboxes).not.toHaveBeenCalled();
    expect(subscribeAgentSandboxesWatch).not.toHaveBeenCalled();
    expect(unsubscribeMock).not.toHaveBeenCalled();
  });

  it('should fetch and watch the agent sandboxes when the feature flag is on', () => {
    renderComponent(true);

    expect(subscribeAgentSandboxesWatch).toHaveBeenCalledTimes(1);
    expect(subscribeAgentSandboxesWatch).toHaveBeenCalledWith(
      namespace,
      expect.any(Function),
      expect.any(Function),
    );
    expect(listAgentSandboxes).toHaveBeenCalledTimes(1);
    expect(listAgentSandboxes).toHaveBeenCalledWith(namespace);
  });

  it('should show the empty state with the create call to action when the list resolves empty', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'No agents' })).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: /create/i }));

    expect(navigateMock).toHaveBeenCalledWith(ROUTE.AGENT_SPACE_CREATE);
  });

  it('should show the loading state while the initial fetch is pending', () => {
    jest
      .mocked(listAgentSandboxes)
      .mockReturnValue(new Promise<AgentSandboxListEntry[]>(() => undefined));

    renderComponent(true);

    expect(screen.getByTestId('agents-list-loading')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No agents' })).toBeNull();
    expect(screen.queryByRole('grid')).toBeNull();
  });

  it('should show an error alert with the failure message when fetching fails', async () => {
    jest.mocked(listAgentSandboxes).mockRejectedValue(new Error('Failed to list agent sandboxes.'));

    renderComponent(true);

    await waitFor(() => expect(screen.getByTestId('agents-list-error')).toBeInTheDocument());
    expect(screen.getByTestId('agents-list-error')).toHaveTextContent(
      'Failed to list agent sandboxes.',
    );
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });

  it('should re-fetch the list when retry is clicked', async () => {
    jest.mocked(listAgentSandboxes).mockRejectedValue(new Error('Failed to list agent sandboxes.'));

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    expect(listAgentSandboxes).toHaveBeenCalledTimes(2);
  });

  it('should unsubscribe from the watch on unmount', () => {
    const { unmount } = renderComponent(true);

    unmount();

    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
  });

  it('should add an agent delivered by the watch without re-fetching', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'No agents' })).toBeInTheDocument(),
    );

    const watchChangeCallback = jest.mocked(subscribeAgentSandboxesWatch).mock.calls[0][1];
    act(() => {
      watchChangeCallback(buildDevWorkspace());
    });

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());
    expect(listAgentSandboxes).toHaveBeenCalledTimes(1);
  });

  it('should apply the retry result when a watch event lands together with the retry click', async () => {
    jest.mocked(listAgentSandboxes).mockRejectedValue(new Error('Failed to list agent sandboxes.'));

    renderComponent(true);

    await waitFor(() => expect(screen.getByTestId('agents-list-error')).toBeInTheDocument());

    jest.mocked(listAgentSandboxes).mockResolvedValue([buildListEntry()]);
    const watchDeletedCallback = jest.mocked(subscribeAgentSandboxesWatch).mock.calls[0][2];
    act(() => {
      watchDeletedCallback(buildDevWorkspace());
      fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    });

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());
    expect(screen.queryByTestId('agents-list-loading')).toBeNull();
    expect(screen.queryByTestId('agents-list-error')).toBeNull();
  });

  it('should show the retry failure when a watch event lands together with the retry click', async () => {
    jest.mocked(listAgentSandboxes).mockRejectedValue(new Error('First failure.'));

    renderComponent(true);

    await waitFor(() => expect(screen.getByTestId('agents-list-error')).toBeInTheDocument());

    jest.mocked(listAgentSandboxes).mockRejectedValue(new Error('Second failure.'));
    const watchDeletedCallback = jest.mocked(subscribeAgentSandboxesWatch).mock.calls[0][2];
    act(() => {
      watchDeletedCallback(buildDevWorkspace());
      fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    });

    await waitFor(() =>
      expect(screen.getByTestId('agents-list-error')).toHaveTextContent('Second failure.'),
    );
    expect(screen.queryByTestId('agents-list-loading')).toBeNull();
  });

  it('should clear the error alert when a watch event delivers an update', async () => {
    jest.mocked(listAgentSandboxes).mockRejectedValue(new Error('Failed to list agent sandboxes.'));

    renderComponent(true);

    await waitFor(() => expect(screen.getByTestId('agents-list-error')).toBeInTheDocument());

    const watchDeletedCallback = jest.mocked(subscribeAgentSandboxesWatch).mock.calls[0][2];
    act(() => {
      watchDeletedCallback(buildDevWorkspace());
    });

    await waitFor(() => expect(screen.queryByTestId('agents-list-error')).toBeNull());
  });

  it('should remove a deleted agent delivered by the watch', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildListEntry()]);

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    const watchDeletedCallback = jest.mocked(subscribeAgentSandboxesWatch).mock.calls[0][2];
    act(() => {
      watchDeletedCallback(buildDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'No agents' })).toBeInTheDocument(),
    );
    expect(screen.queryByRole('grid')).toBeNull();
  });

  it('should render the agents table when the list is not empty', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildListEntry()]);

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());
    expect(screen.getByRole('grid')).toHaveAttribute('aria-label', 'Agents');
    expect(
      screen.getByRole('button', { name: buildDevWorkspace().metadata.name }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('agents-list-loading')).toBeNull();
    expect(screen.queryByTestId('agents-list-error')).toBeNull();
  });

  function buildListEntry(): AgentSandboxListEntry {
    return { devWorkspace: buildDevWorkspace(), status: { status: AgentSandboxStatus.RUNNING } };
  }

  function buildDevWorkspace(): devfileApi.DevWorkspace {
    return {
      apiVersion: 'workspace.devfile.io/v1alpha2',
      kind: 'DevWorkspace',
      metadata: { name: 'agent-sandbox-abcd1234', namespace, uid: 'test-uid' },
      spec: { started: true, template: { components: [] } },
      status: { phase: 'Running', devworkspaceId: 'test-devworkspace-id' },
    } as devfileApi.DevWorkspace;
  }

  function renderComponent(
    agentSandboxEnabled: boolean,
    navigate: NavigateFunction = navigateMock,
  ): ReturnType<typeof render> {
    const store = new MockStoreBuilder()
      .withClusterConfig({ agentSandboxEnabled })
      .withInfrastructureNamespace(defaultNamespaces)
      .build();
    return render(
      <Provider store={store}>
        <AgentSpaceList navigate={navigate} />
      </Provider>,
    );
  }
});
