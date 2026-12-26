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

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { NavigateFunction } from 'react-router-dom';

import CreateAgentPage from '@/pages/AgentSpace/Create';
import { GIT_REPO_PRIVATE_MESSAGE } from '@/services/agentSpace/errors';
import { createAgentSandbox, startAgentSandbox } from '@/services/backend-client/agentSandboxApi';
import { getDataResolver } from '@/services/backend-client/dataResolverApi';
import devfileApi from '@/services/devfileApi';
import { che } from '@/services/models';
import { MockStoreBuilder } from '@/store/__mocks__/mockStore';

jest.mock('@/services/backend-client/agentSandboxApi', () => ({
  createAgentSandbox: jest.fn(),
  startAgentSandbox: jest.fn(),
  getAgentSandbox: jest.fn(),
}));

jest.mock('@/services/backend-client/dataResolverApi', () => ({
  getDataResolver: jest.fn(),
}));

describe('CreateAgentPage', () => {
  const namespace = 'user-namespace';
  const agentName = 'agent-sandbox-abcd1234';
  const gitRepoUrl = 'https://github.com/org/repo';
  const agentDetailsLocation = `/agents/${namespace}/${agentName}`;
  const defaultNamespaces: che.KubernetesNamespace[] = [
    { name: namespace, attributes: { default: 'true', phase: 'Active' } },
  ];

  const navigateMock = jest.fn();

  beforeEach(() => {
    navigateMock.mockClear();
    jest.mocked(getDataResolver).mockReset();
    jest.mocked(getDataResolver).mockResolvedValue({});
    jest.mocked(createAgentSandbox).mockReset();
    jest.mocked(createAgentSandbox).mockResolvedValue(buildDevWorkspace());
    jest.mocked(startAgentSandbox).mockReset();
    jest.mocked(startAgentSandbox).mockResolvedValue(buildDevWorkspace());
  });

  it('should render the Create Agent page', () => {
    renderComponent();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Create Agent');
    expect(screen.getByTestId('agent-harness-toggle')).toHaveTextContent('OpenCode');
    expect(screen.getByRole('heading', { name: 'Import from Git' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Select a Sample' })).toBeTruthy();
    expect(screen.getByText('Universal Developer Agent')).toBeTruthy();
  });

  it('should create, start and navigate to the agent details on a sample click', async () => {
    renderComponent();

    fireEvent.click(screen.getByTestId('agent-sample-card'));

    await waitFor(() =>
      expect(createAgentSandbox).toHaveBeenCalledWith(namespace, { harness: 'opencode' }),
    );
    await waitFor(() => expect(startAgentSandbox).toHaveBeenCalledWith(namespace, agentName));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(agentDetailsLocation));
  });

  it('should validate the repository and create the agent from a git location', async () => {
    renderComponent();

    fireEvent.change(screen.getByLabelText('agent-git-repo-url'), {
      target: { value: gitRepoUrl },
    });
    fireEvent.click(screen.getByTestId('agent-create-and-open-button'));

    await waitFor(() => expect(getDataResolver).toHaveBeenCalledWith(gitRepoUrl));
    await waitFor(() =>
      expect(createAgentSandbox).toHaveBeenCalledWith(namespace, {
        harness: 'opencode',
        location: gitRepoUrl,
      }),
    );
    await waitFor(() => expect(startAgentSandbox).toHaveBeenCalledWith(namespace, agentName));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(agentDetailsLocation));
  });

  it('should show the git repo error and not create the agent when resolving fails', async () => {
    jest
      .mocked(getDataResolver)
      .mockRejectedValue(
        new Error('Failed to resolve data. Requests to private addresses are not allowed'),
      );

    renderComponent();

    fireEvent.change(screen.getByLabelText('agent-git-repo-url'), {
      target: { value: gitRepoUrl },
    });
    fireEvent.click(screen.getByTestId('agent-create-and-open-button'));

    await waitFor(() => expect(screen.getByTestId('agent-git-repo-error')).toBeTruthy());
    expect(screen.getByTestId('agent-git-repo-error')).toHaveTextContent(GIT_REPO_PRIVATE_MESSAGE);
    expect(createAgentSandbox).not.toHaveBeenCalled();
    expect(startAgentSandbox).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('should show a creation error and re-enable the create button when creating fails', async () => {
    jest.mocked(createAgentSandbox).mockRejectedValue(new Error('boom'));

    renderComponent();

    fireEvent.change(screen.getByLabelText('agent-git-repo-url'), {
      target: { value: gitRepoUrl },
    });
    const createButton = screen.getByTestId('agent-create-and-open-button');
    fireEvent.click(createButton);

    await waitFor(() => expect(screen.getByTestId('agent-creation-error')).toBeTruthy());
    expect(screen.getByTestId('agent-creation-error')).toHaveTextContent('boom');
    expect(createButton).toBeEnabled();
  });

  it('should show a creation error and not create the agent without a default namespace', async () => {
    renderComponent(navigateMock, []);

    fireEvent.click(screen.getByTestId('agent-sample-card'));

    await waitFor(() => expect(screen.getByTestId('agent-creation-error')).toBeTruthy());
    expect(screen.getByTestId('agent-creation-error')).toHaveTextContent(
      'No default namespace is available.',
    );
    expect(createAgentSandbox).not.toHaveBeenCalled();
    expect(startAgentSandbox).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('should show a creation error and not start the agent when the created sandbox has no name', async () => {
    jest.mocked(createAgentSandbox).mockResolvedValue(buildDevWorkspaceWithoutName());

    renderComponent();

    fireEvent.change(screen.getByLabelText('agent-git-repo-url'), {
      target: { value: gitRepoUrl },
    });
    fireEvent.click(screen.getByTestId('agent-create-and-open-button'));

    await waitFor(() => expect(screen.getByTestId('agent-creation-error')).toBeTruthy());
    expect(screen.getByTestId('agent-creation-error')).toHaveTextContent(
      'Failed to create an agent sandbox. The created sandbox has no name.',
    );
    expect(startAgentSandbox).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  function renderComponent(
    navigate: NavigateFunction = navigateMock,
    namespaces: che.KubernetesNamespace[] = defaultNamespaces,
  ): ReturnType<typeof render> {
    const store = new MockStoreBuilder().withInfrastructureNamespace(namespaces, false).build();
    return render(
      <Provider store={store}>
        <CreateAgentPage navigate={navigate} />
      </Provider>,
    );
  }

  function buildDevWorkspace(): devfileApi.DevWorkspace {
    return {
      apiVersion: 'workspace.devfile.io/v1alpha2',
      kind: 'DevWorkspace',
      metadata: { name: agentName, namespace, uid: 'test-uid' },
      spec: { started: true, template: { components: [] } },
      status: { phase: 'Running', devworkspaceId: 'test-devworkspace-id' },
    } as devfileApi.DevWorkspace;
  }

  function buildDevWorkspaceWithoutName(): devfileApi.DevWorkspace {
    return {
      apiVersion: 'workspace.devfile.io/v1alpha2',
      kind: 'DevWorkspace',
      metadata: { namespace, uid: 'test-uid' },
      spec: { started: true, template: { components: [] } },
      status: { phase: 'Running', devworkspaceId: 'test-devworkspace-id' },
    } as unknown as devfileApi.DevWorkspace;
  }
});
