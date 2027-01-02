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

import { AlertVariant } from '@patternfly/react-core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { NavigateFunction } from 'react-router-dom';

import { container } from '@/inversify.config';
import CreateAgentPage from '@/pages/AgentSpace/Create';
import { AGENT_SAMPLES, AgentSample, getOfferedHarnesses } from '@/services/agentSpace/catalog';
import { GIT_REPO_PRIVATE_MESSAGE } from '@/services/agentSpace/errors';
import { AppAlerts } from '@/services/alerts/appAlerts';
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

// The default sample set mirrors the real offering; the sample-location
// test appends a sample carrying a location to the mocked array.
jest.mock('@/services/agentSpace/catalog', () => ({
  ...jest.requireActual('@/services/agentSpace/catalog'),
  getOfferedHarnesses: jest.fn(),
  AGENT_SAMPLES: [
    {
      id: 'universal-developer-agent',
      title: 'Universal Developer Agent Image',
      description:
        'An agent on the Universal Developer Image with an empty /sandbox. No repository is cloned.',
    },
  ],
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
  const showAlertMock = jest.fn();

  beforeEach(() => {
    navigateMock.mockClear();
    showAlertMock.mockClear();
    jest.mocked(getOfferedHarnesses).mockReset();
    jest
      .mocked(getOfferedHarnesses)
      .mockReturnValue([{ id: 'opencode', label: 'OpenCode', providerName: 'opencode' }]);
    jest.mocked(getDataResolver).mockReset();
    jest.mocked(getDataResolver).mockResolvedValue({});
    jest.mocked(createAgentSandbox).mockReset();
    jest.mocked(createAgentSandbox).mockResolvedValue(buildDevWorkspace());
    jest.mocked(startAgentSandbox).mockReset();
    jest.mocked(startAgentSandbox).mockResolvedValue(buildDevWorkspace());

    container.snapshot();
    container.rebind(AppAlerts).toConstantValue({
      showAlert: showAlertMock,
    } as unknown as AppAlerts);
  });

  afterEach(() => {
    container.restore();
  });

  it('should render the Create Agent page', () => {
    renderComponent();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Create Agent');
    expect(screen.getByTestId('agent-harness-toggle')).toHaveTextContent('OpenCode');
    expect(screen.getByRole('heading', { level: 2, name: 'Select a Harness' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Import from Git' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Select a Sample' })).toBeTruthy();
    expect(screen.getByText('Universal Developer Agent Image')).toBeTruthy();
  });

  it('should render an OR divider between the Git and Sample sections', () => {
    renderComponent();

    const divider = screen.getByTestId('agent-create-or-divider');
    expect(divider).toHaveTextContent('OR');
    const gitHeading = screen.getByRole('heading', { name: 'Import from Git' });
    const samplesHeading = screen.getByRole('heading', { name: 'Select a Sample' });
    expect(
      Boolean(gitHeading.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(divider.compareDocumentPosition(samplesHeading) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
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

  it('should create the agent from a sample location', async () => {
    const sampleLocation = 'https://github.com/org/sample-repo';
    (AGENT_SAMPLES as AgentSample[]).push({
      id: 'sample-repo',
      title: 'Sample Repo',
      description: 'Starts an agent from a curated repository.',
      location: sampleLocation,
    });

    try {
      renderComponent();

      fireEvent.click(screen.getAllByTestId('agent-sample-card')[1]);

      await waitFor(() => expect(getDataResolver).toHaveBeenCalledWith(sampleLocation));
      await waitFor(() =>
        expect(createAgentSandbox).toHaveBeenCalledWith(namespace, {
          harness: 'opencode',
          location: sampleLocation,
        }),
      );
      await waitFor(() => expect(startAgentSandbox).toHaveBeenCalledWith(namespace, agentName));
      await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(agentDetailsLocation));
    } finally {
      (AGENT_SAMPLES as AgentSample[]).pop();
    }
  });

  it('should send the harness provider name, not its id, when creating', async () => {
    jest
      .mocked(getOfferedHarnesses)
      .mockReturnValue([{ id: 'harness-id', label: 'Harness', providerName: 'provider-name' }]);

    renderComponent();

    fireEvent.change(screen.getByRole('textbox', { name: 'Git repo URL' }), {
      target: { value: gitRepoUrl },
    });
    fireEvent.click(screen.getByTestId('agent-create-and-open-button'));

    await waitFor(() =>
      expect(createAgentSandbox).toHaveBeenCalledWith(namespace, {
        harness: 'provider-name',
        location: gitRepoUrl,
      }),
    );
  });

  it('should validate the repository and create the agent from a git location', async () => {
    renderComponent();

    fireEvent.change(screen.getByRole('textbox', { name: 'Git repo URL' }), {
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

    fireEvent.change(screen.getByRole('textbox', { name: 'Git repo URL' }), {
      target: { value: gitRepoUrl },
    });
    fireEvent.click(screen.getByTestId('agent-create-and-open-button'));

    await waitFor(() => expect(screen.getByTestId('agent-git-repo-error')).toBeTruthy());
    expect(screen.getByTestId('agent-git-repo-error')).toHaveTextContent(GIT_REPO_PRIVATE_MESSAGE);
    expect(createAgentSandbox).not.toHaveBeenCalled();
    expect(startAgentSandbox).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('should clear the git repo error when the URL is edited', async () => {
    jest
      .mocked(getDataResolver)
      .mockRejectedValueOnce(
        new Error('Failed to resolve data. Requests to private addresses are not allowed'),
      );

    renderComponent();

    fireEvent.change(screen.getByRole('textbox', { name: 'Git repo URL' }), {
      target: { value: gitRepoUrl },
    });
    fireEvent.click(screen.getByTestId('agent-create-and-open-button'));

    await waitFor(() => expect(screen.getByTestId('agent-git-repo-error')).toBeTruthy());

    fireEvent.change(screen.getByRole('textbox', { name: 'Git repo URL' }), {
      target: { value: 'https://github.com/org/another-repo' },
    });

    expect(screen.queryByTestId('agent-git-repo-error')).toBeNull();
  });

  it('should show a creation error and re-enable the create button when creating fails', async () => {
    jest.mocked(createAgentSandbox).mockRejectedValue(new Error('boom'));

    renderComponent();

    fireEvent.change(screen.getByRole('textbox', { name: 'Git repo URL' }), {
      target: { value: gitRepoUrl },
    });
    const createButton = screen.getByTestId('agent-create-and-open-button');
    fireEvent.click(createButton);

    await waitFor(() => expect(screen.getByTestId('agent-creation-error')).toBeTruthy());
    expect(screen.getByTestId('agent-creation-error')).toHaveTextContent('boom');
    expect(createButton).toBeEnabled();
  });

  it('should ignore a second create while one is already in progress', async () => {
    jest.mocked(createAgentSandbox).mockReturnValue(new Promise(() => {}));

    renderComponent();

    fireEvent.change(screen.getByRole('textbox', { name: 'Git repo URL' }), {
      target: { value: gitRepoUrl },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('agent-create-and-open-button'));
      fireEvent.click(screen.getByTestId('agent-create-and-open-button'));
    });

    expect(createAgentSandbox).toHaveBeenCalledTimes(1);
  });

  it('should navigate to the details page with a warning when starting the sandbox fails', async () => {
    jest
      .mocked(startAgentSandbox)
      .mockRejectedValueOnce(new Error(`Failed to start the agent sandbox '${agentName}'. boom`));

    renderComponent();

    fireEvent.click(screen.getByTestId('agent-sample-card'));

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(agentDetailsLocation));
    expect(screen.queryByTestId('agent-creation-error')).toBeNull();
    expect(showAlertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: AlertVariant.warning,
        title: `Failed to start the agent sandbox '${agentName}'. boom`,
      }),
    );
    expect(createAgentSandbox).toHaveBeenCalledTimes(1);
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

    fireEvent.change(screen.getByRole('textbox', { name: 'Git repo URL' }), {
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
