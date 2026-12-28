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
  AGENT_SANDBOX_WORKLOAD_KIND,
  AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE,
  AgentSandboxStatus,
} from '@eclipse-che/common';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { NavigateFunction } from 'react-router-dom';

import AgentSpaceList from '@/pages/AgentSpace/List';
import { ROUTE } from '@/Routes';
import { subscribeAgentSandboxesWatch } from '@/services/agentSpace/agentSandboxesWatch';
import {
  AgentSandboxListEntry,
  deleteAgentSandbox,
  listAgentSandboxes,
  startAgentSandbox,
  stopAgentSandbox,
} from '@/services/backend-client/agentSandboxApi';
import devfileApi from '@/services/devfileApi';
import { che } from '@/services/models';
import { MockStoreBuilder } from '@/store/__mocks__/mockStore';

jest.mock('@/services/backend-client/agentSandboxApi', () => ({
  deleteAgentSandbox: jest.fn(),
  listAgentSandboxes: jest.fn(),
  startAgentSandbox: jest.fn(),
  stopAgentSandbox: jest.fn(),
}));

const unsubscribeMock = jest.fn();

jest.mock('@/services/agentSpace/agentSandboxesWatch', () => ({
  subscribeAgentSandboxesWatch: jest.fn(() => ({ unsubscribe: unsubscribeMock })),
}));

describe('AgentSpaceList', () => {
  const namespace = 'user-che';
  const secondAgentName = 'agent-sandbox-efgh5678';
  const secondAgentUid = 'test-uid-efgh5678';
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
    jest.mocked(startAgentSandbox).mockReset();
    jest.mocked(stopAgentSandbox).mockReset();
    jest.mocked(deleteAgentSandbox).mockReset();
  });

  it('should stay on the loading state without fetching or watching while no default namespace is present', () => {
    renderComponent(true, navigateMock, []);

    expect(screen.getByTestId('agents-list-loading')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No agents' })).toBeNull();
    expect(listAgentSandboxes).not.toHaveBeenCalled();
    expect(subscribeAgentSandboxesWatch).not.toHaveBeenCalled();
    expect(unsubscribeMock).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('should fetch and watch the agent sandboxes', () => {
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
    // the empty state carries its own create call to action: the header
    // button belongs to the populated list and must not be duplicated here
    expect(screen.queryByTestId('agents-create-button')).toBeNull();
  });

  it('should offer a create button in the header of the populated list', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildListEntry()]);

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    const createButton = screen.getByTestId('agents-create-button');
    expect(createButton).toHaveAccessibleName('Create Agent');
    expect(createButton.querySelector('svg')).toBeTruthy();
    fireEvent.click(createButton);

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
    expect(screen.queryByTestId('agents-create-button')).toBeNull();
  });

  it('should show an error alert with the failure message when fetching fails', async () => {
    jest.mocked(listAgentSandboxes).mockRejectedValue(new Error('Failed to list agent sandboxes.'));

    renderComponent(true);

    await waitFor(() => expect(screen.getByTestId('agents-list-error')).toBeInTheDocument());
    expect(screen.getByTestId('agents-list-error')).toHaveTextContent(
      'Failed to list agent sandboxes.',
    );
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    expect(screen.queryByTestId('agents-create-button')).toBeNull();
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

  it('should drive the full lifecycle through the watch without re-fetching', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildStoppedListEntry()]);

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());
    expect(screen.getByText('Stopped')).toBeInTheDocument();

    const watchChangeCallback = jest.mocked(subscribeAgentSandboxesWatch).mock.calls[0][1];
    const watchDeletedCallback = jest.mocked(subscribeAgentSandboxesWatch).mock.calls[0][2];
    const row = () => screen.getByRole('row', { name: /agent-sandbox-abcd1234/ });

    const assertLifecycleStep = async (label: string): Promise<void> => {
      await waitFor(() => expect(within(row()).getByText(label)).toBeInTheDocument());
      expect(listAgentSandboxes).toHaveBeenCalledTimes(1);
    };

    act(() => {
      watchChangeCallback(buildWatchedDevWorkspace(true, 'Starting'));
    });
    await assertLifecycleStep('Starting');

    act(() => {
      watchChangeCallback(buildWatchedDevWorkspace(true, 'Running'));
    });
    await assertLifecycleStep('Running');

    act(() => {
      watchChangeCallback(buildWatchedDevWorkspace(false, 'Stopped'));
    });
    // a stopped sandbox is retained: the row persists with its badge
    await assertLifecycleStep('Stopped');

    act(() => {
      watchChangeCallback(buildWatchedDevWorkspace(true, 'Starting'));
    });
    await assertLifecycleStep('Starting');

    act(() => {
      watchDeletedCallback(buildWatchedDevWorkspace(true, 'Starting'));
    });

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'No agents' })).toBeInTheDocument(),
    );
    expect(screen.queryByRole('grid')).toBeNull();
    expect(listAgentSandboxes).toHaveBeenCalledTimes(1);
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

  it('should start a stopped agent from the name link and navigate to its details', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildStoppedListEntry()]);
    let resolveStart!: (devworkspace: devfileApi.DevWorkspace) => void;
    jest
      .mocked(startAgentSandbox)
      .mockReturnValue(new Promise<devfileApi.DevWorkspace>(resolve => (resolveStart = resolve)));

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'agent-sandbox-abcd1234' }));

    expect(startAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234');
    expect(screen.getByTestId('agent-opening')).toBeInTheDocument();
    expect(screen.getByTestId('agent-opening')).toHaveTextContent(/starting/i);
    expect(navigateMock).not.toHaveBeenCalled();

    await act(async () => {
      resolveStart(buildDevWorkspace());
    });

    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith(`/agents/${namespace}/agent-sandbox-abcd1234`),
    );
    expect(screen.queryByTestId('agent-opening')).toBeNull();
  });

  it('should navigate to the details of a running agent immediately without starting it', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildListEntry()]);

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'agent-sandbox-abcd1234' }));

    expect(navigateMock).toHaveBeenCalledWith(`/agents/${namespace}/agent-sandbox-abcd1234`);
    expect(startAgentSandbox).not.toHaveBeenCalled();
    expect(screen.queryByTestId('agent-opening')).toBeNull();
  });

  it('should stop the agent after confirmation and update its status badge without re-fetching', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildListEntry()]);
    jest.mocked(stopAgentSandbox).mockResolvedValue(buildStoppedDevWorkspace());

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());
    expect(screen.getByText('Running')).toBeInTheDocument();

    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop' }));

    const dialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    expect(within(dialog).getByText(/agent-sandbox-abcd1234/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await waitFor(() =>
      expect(stopAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234'),
    );
    await waitFor(() => expect(screen.getByText('Stopped')).toBeInTheDocument());
    expect(screen.queryByText('Running')).toBeNull();
    expect(listAgentSandboxes).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('should start a stopped agent after confirmation and update its status badge without re-fetching', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildStoppedListEntry()]);
    jest.mocked(startAgentSandbox).mockResolvedValue(buildDevWorkspace());

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());
    expect(screen.getByText('Stopped')).toBeInTheDocument();

    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Start' }));

    const dialog = screen.getByRole('dialog', { name: 'Start agent?' });
    expect(within(dialog).getByText(/agent-sandbox-abcd1234/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await waitFor(() =>
      expect(startAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234'),
    );
    await waitFor(() => expect(screen.getByText('Running')).toBeInTheDocument());
    expect(listAgentSandboxes).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('should show the failure in the alert and keep the agent running when the stop confirmation fails', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildListEntry()]);
    jest
      .mocked(stopAgentSandbox)
      .mockRejectedValue(
        new Error("Failed to stop the agent sandbox 'agent-sandbox-abcd1234'. boom"),
      );

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());
    expect(screen.getByText('Running')).toBeInTheDocument();

    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop' }));

    const dialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await waitFor(() =>
      expect(stopAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234'),
    );
    await waitFor(() => expect(screen.getByTestId('agents-list-error')).toBeInTheDocument());
    expect(screen.getByTestId('agents-list-error')).toHaveTextContent(
      "Failed to stop the agent sandbox 'agent-sandbox-abcd1234'. boom",
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Running')).toBeInTheDocument();
    expect(screen.queryByText('Stopped')).toBeNull();
    expect(listAgentSandboxes).toHaveBeenCalledTimes(1);

    // the failed attempt must not leave Confirm disabled when the dialog reopens
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop' }));

    const reopenedDialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    expect(within(reopenedDialog).getByRole('button', { name: 'Confirm' })).toBeEnabled();
  });

  it('should show the failure in the alert and keep the agent stopped when the start confirmation fails', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildStoppedListEntry()]);
    jest
      .mocked(startAgentSandbox)
      .mockRejectedValue(
        new Error("Failed to start the agent sandbox 'agent-sandbox-abcd1234'. boom"),
      );

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());
    expect(screen.getByText('Stopped')).toBeInTheDocument();

    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Start' }));

    const dialog = screen.getByRole('dialog', { name: 'Start agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await waitFor(() =>
      expect(startAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234'),
    );
    await waitFor(() => expect(screen.getByTestId('agents-list-error')).toBeInTheDocument());
    expect(screen.getByTestId('agents-list-error')).toHaveTextContent(
      "Failed to start the agent sandbox 'agent-sandbox-abcd1234'. boom",
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Stopped')).toBeInTheDocument();
    expect(screen.queryByText('Running')).toBeNull();
    expect(listAgentSandboxes).toHaveBeenCalledTimes(1);
  });

  it('should show the failure in the alert when starting a stopped agent from the name link fails', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildStoppedListEntry()]);
    jest
      .mocked(startAgentSandbox)
      .mockRejectedValue(
        new Error("Failed to start the agent sandbox 'agent-sandbox-abcd1234'. Cluster refused."),
      );

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'agent-sandbox-abcd1234' }));

    await waitFor(() => expect(screen.getByTestId('agents-list-error')).toBeInTheDocument());
    expect(screen.getByTestId('agents-list-error')).toHaveTextContent(
      "Failed to start the agent sandbox 'agent-sandbox-abcd1234'. Cluster refused.",
    );
    expect(screen.queryByTestId('agent-opening')).toBeNull();
    expect(navigateMock).not.toHaveBeenCalled();
    expect(screen.getByText('Stopped')).toBeInTheDocument();
  });

  it('should close the confirmation modal without calling the api on cancel', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildListEntry()]);

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    fireEvent.click(buildKebabToggle('agent-sandbox-abcd1234'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop' }));

    const dialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stopAgentSandbox).not.toHaveBeenCalled();
    expect(screen.getByText('Running')).toBeInTheDocument();
  });

  it('should close the confirmation modal without calling the api when Escape is pressed', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildListEntry()]);

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    fireEvent.click(buildKebabToggle('agent-sandbox-abcd1234'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop' }));

    expect(screen.getByRole('dialog', { name: 'Stop agent?' })).toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stopAgentSandbox).not.toHaveBeenCalled();
    expect(screen.getByText('Running')).toBeInTheDocument();
  });

  it('should reset the pending confirmation state when Escape cancels a confirm in flight', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildListEntry()]);
    jest
      .mocked(stopAgentSandbox)
      .mockReturnValue(new Promise<devfileApi.DevWorkspace>(() => undefined));

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop' }));

    const dialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(within(dialog).getByRole('button', { name: 'Confirm' })).toBeDisabled();

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop' }));

    const reopenedDialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    expect(within(reopenedDialog).getByRole('button', { name: 'Confirm' })).toBeEnabled();
  });

  it('should keep the reopened stop confirmation untouched when a canceled stop rejects late', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildListEntry()]);
    let rejectStop!: (reason: Error) => void;
    jest
      .mocked(stopAgentSandbox)
      .mockImplementationOnce(
        () => new Promise<devfileApi.DevWorkspace>((_resolve, reject) => (rejectStop = reject)),
      );

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    // start the agent stop and cancel it while it hangs
    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop' }));
    const firstDialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    fireEvent.click(within(firstDialog).getByRole('button', { name: 'Confirm' }));
    await waitFor(() =>
      expect(stopAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234'),
    );
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    // reopen the same agent's stop confirmation without confirming it
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop' }));
    const reopenedDialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    expect(within(reopenedDialog).getByText(/agent-sandbox-abcd1234/)).toBeInTheDocument();
    expect(within(reopenedDialog).getByRole('button', { name: 'Confirm' })).toBeEnabled();

    await act(async () => {
      rejectStop(
        new Error(
          "Failed to stop the agent sandbox 'agent-sandbox-abcd1234'. The gateway is unreachable.",
        ),
      );
    });

    const liveDialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    expect(
      within(liveDialog).getByText(
        "Are you sure you want to stop the agent 'agent-sandbox-abcd1234'?",
      ),
    ).toBeInTheDocument();
    expect(within(liveDialog).getByRole('button', { name: 'Confirm' })).toBeEnabled();
    expect(screen.queryByTestId('agents-list-error')).toBeNull();
    expect(
      screen.getByRole('row', { name: /agent-sandbox-abcd1234/, hidden: true }),
    ).toBeInTheDocument();
  });

  it('should keep the reopened stop confirmation untouched when a canceled stop resolves late', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildListEntry()]);
    let resolveStop!: (devworkspace: devfileApi.DevWorkspace) => void;
    jest
      .mocked(stopAgentSandbox)
      .mockImplementationOnce(
        () => new Promise<devfileApi.DevWorkspace>(resolve => (resolveStop = resolve)),
      );

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    // start the agent stop and cancel it while it hangs
    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop' }));
    const firstDialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    fireEvent.click(within(firstDialog).getByRole('button', { name: 'Confirm' }));
    await waitFor(() =>
      expect(stopAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234'),
    );
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    // reopen the same agent's stop confirmation without confirming it
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop' }));
    const reopenedDialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    expect(within(reopenedDialog).getByText(/agent-sandbox-abcd1234/)).toBeInTheDocument();
    expect(within(reopenedDialog).getByRole('button', { name: 'Confirm' })).toBeEnabled();

    await act(async () => {
      resolveStop(buildStoppedDevWorkspace());
    });

    const liveDialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    expect(within(liveDialog).getByText(/agent-sandbox-abcd1234/)).toBeInTheDocument();
    expect(within(liveDialog).getByRole('button', { name: 'Confirm' })).toBeEnabled();
    expect(screen.queryByTestId('agents-list-error')).toBeNull();
    // the row reflects the stale success, but the reopened modal must stay open
    expect(
      within(screen.getByRole('row', { name: /agent-sandbox-abcd1234/, hidden: true })).getByText(
        'Stopped',
      ),
    ).toBeInTheDocument();
  });

  it('should open the delete confirmation from the kebab Delete action', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildStoppedListEntry()]);

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    expect(within(dialog).getByText(/agent-sandbox-abcd1234/)).toBeInTheDocument();
    expect(within(dialog).getByTestId('agent-skip-cleanup')).toBeInTheDocument();
    expect(within(dialog).getByTestId('agent-skip-cleanup')).not.toBeChecked();
  });

  it('should delete a stopped agent after confirmation and keep the row gone when the watch DELETED event also fires', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildStoppedListEntry()]);
    jest.mocked(deleteAgentSandbox).mockResolvedValue(undefined);

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() =>
      expect(deleteAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234', false),
    );
    await waitFor(() => expect(screen.queryByRole('grid')).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();

    const watchDeletedCallback = jest.mocked(subscribeAgentSandboxesWatch).mock.calls[0][2];
    act(() => {
      watchDeletedCallback(buildStoppedDevWorkspace());
    });

    expect(screen.getByRole('heading', { name: 'No agents' })).toBeInTheDocument();
    expect(screen.queryByTestId('agents-list-error')).toBeNull();
    expect(deleteAgentSandbox).toHaveBeenCalledTimes(1);
  });

  it('should delete an agent with the skip-cleanup escape hatch when the checkbox is checked', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildStoppedListEntry()]);
    jest.mocked(deleteAgentSandbox).mockResolvedValue(undefined);

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(dialog).getByTestId('agent-skip-cleanup'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() =>
      expect(deleteAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234', true),
    );
    await waitFor(() => expect(screen.queryByRole('grid')).toBeNull());
  });

  it('should keep the row and show the failure inside the modal when the delete fails, and retry only on the user confirmation', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildStoppedListEntry()]);
    jest.mocked(deleteAgentSandbox).mockResolvedValue(undefined);
    jest
      .mocked(deleteAgentSandbox)
      .mockRejectedValueOnce(
        new Error(
          "Failed to delete the agent sandbox 'agent-sandbox-abcd1234'. The agent sandbox gateway is unreachable.",
        ),
      );

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(screen.getByTestId('agent-delete-error')).toBeInTheDocument());
    expect(screen.getByTestId('agent-delete-error')).toHaveTextContent(
      /agent sandbox gateway is unreachable/,
    );
    // the open modal hides the page content from the accessibility tree,
    // so the row is asserted through a hidden-aware role query
    expect(screen.getByRole('grid', { hidden: true })).toBeInTheDocument();
    expect(screen.getByText('Stopped')).toBeInTheDocument();
    expect(within(dialog).getByTestId('agent-skip-cleanup')).toBeInTheDocument();
    expect(deleteAgentSandbox).toHaveBeenCalledTimes(1);

    fireEvent.click(within(dialog).getByTestId('agent-skip-cleanup'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(deleteAgentSandbox).toHaveBeenCalledTimes(2));
    expect(deleteAgentSandbox).toHaveBeenLastCalledWith(namespace, 'agent-sandbox-abcd1234', true);
    await waitFor(() => expect(screen.queryByRole('grid')).toBeNull());
    expect(screen.queryByTestId('agent-delete-error')).toBeNull();
  });

  it('should close the delete modal without calling the api on cancel', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildStoppedListEntry()]);

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(deleteAgentSandbox).not.toHaveBeenCalled();
    expect(screen.getByText('Stopped')).toBeInTheDocument();
  });

  it('should keep another agent delete modal open when a canceled delete resolves late', async () => {
    jest
      .mocked(listAgentSandboxes)
      .mockResolvedValue([buildStoppedListEntry(), buildSecondStoppedListEntry()]);
    let resolveDelete!: () => void;
    jest
      .mocked(deleteAgentSandbox)
      .mockImplementation((_namespace, agentName) =>
        agentName === 'agent-sandbox-abcd1234'
          ? new Promise<void>(resolve => (resolveDelete = resolve))
          : Promise.resolve(),
      );

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    // start the first agent delete and cancel it while it is in flight
    const firstKebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(firstKebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const firstDialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(firstDialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(deleteAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234', false),
    );
    fireEvent.click(within(firstDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // open the second agent delete modal before the stale promise settles
    fireEvent.click(buildKebabToggle(secondAgentName));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(
      within(screen.getByRole('dialog', { name: 'Delete agent?' })).getByText(
        new RegExp(secondAgentName),
      ),
    ).toBeInTheDocument();

    await act(async () => {
      resolveDelete();
    });

    const secondDialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    expect(within(secondDialog).getByText(new RegExp(secondAgentName))).toBeInTheDocument();
    expect(screen.queryByTestId('agent-delete-error')).toBeNull();
    // the first agent row is still gone because its delete did succeed
    expect(screen.queryByRole('row', { name: /agent-sandbox-abcd1234/, hidden: true })).toBeNull();
    expect(
      screen.getByRole('row', { name: new RegExp(secondAgentName), hidden: true }),
    ).toBeInTheDocument();
  });

  it('should keep the second delete attempt of the same agent pending when the canceled first attempt resolves late', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildStoppedListEntry()]);
    let resolveFirstDelete!: () => void;
    let resolveSecondDelete!: () => void;
    jest
      .mocked(deleteAgentSandbox)
      .mockImplementationOnce(() => new Promise<void>(resolve => (resolveFirstDelete = resolve)))
      .mockImplementationOnce(() => new Promise<void>(resolve => (resolveSecondDelete = resolve)));

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    // start the first delete of the agent and cancel it while it is in flight
    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const firstDialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(firstDialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(deleteAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234', false),
    );
    fireEvent.click(within(firstDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // confirm the delete of the same agent again
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const secondDialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(secondDialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleteAgentSandbox).toHaveBeenCalledTimes(2));
    expect(within(secondDialog).getByRole('button', { name: 'Delete' })).toBeDisabled();

    // the stale first attempt must not touch the second attempt's pending state
    await act(async () => {
      resolveFirstDelete();
    });

    const liveDialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    expect(within(liveDialog).getByText(/agent-sandbox-abcd1234/)).toBeInTheDocument();
    expect(within(liveDialog).getByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(screen.queryByTestId('agent-delete-error')).toBeNull();

    await act(async () => {
      resolveSecondDelete();
    });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(deleteAgentSandbox).toHaveBeenCalledTimes(2);
  });

  it('should keep another agent delete modal open when a canceled delete rejects late', async () => {
    jest
      .mocked(listAgentSandboxes)
      .mockResolvedValue([buildStoppedListEntry(), buildSecondStoppedListEntry()]);
    let rejectDelete!: (reason: Error) => void;
    jest
      .mocked(deleteAgentSandbox)
      .mockImplementation((_namespace, agentName) =>
        agentName === 'agent-sandbox-abcd1234'
          ? new Promise<void>((_resolve, reject) => (rejectDelete = reject))
          : Promise.resolve(),
      );

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    // start the first agent delete and cancel it while it is in flight
    const firstKebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(firstKebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const firstDialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(firstDialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(deleteAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234', false),
    );
    fireEvent.click(within(firstDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // open the second agent delete modal before the stale promise rejects
    fireEvent.click(buildKebabToggle(secondAgentName));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(
      within(screen.getByRole('dialog', { name: 'Delete agent?' })).getByText(
        new RegExp(secondAgentName),
      ),
    ).toBeInTheDocument();

    await act(async () => {
      rejectDelete(
        new Error(
          "Failed to delete the agent sandbox 'agent-sandbox-abcd1234'. The gateway is unreachable.",
        ),
      );
    });

    const secondDialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    expect(within(secondDialog).getByText(new RegExp(secondAgentName))).toBeInTheDocument();
    expect(screen.queryByTestId('agent-delete-error')).toBeNull();
    expect(within(secondDialog).queryByText(/agent-sandbox-abcd1234/)).not.toBeInTheDocument();
    // both rows are untouched: the first delete failed, the second was never confirmed
    expect(
      screen.getByRole('row', { name: /agent-sandbox-abcd1234/, hidden: true }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('row', { name: new RegExp(secondAgentName), hidden: true }),
    ).toBeInTheDocument();
  });

  it('should keep the reopened delete modal of the same agent intact when a canceled delete rejects late', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildStoppedListEntry()]);
    let rejectDelete!: (reason: Error) => void;
    jest
      .mocked(deleteAgentSandbox)
      .mockImplementationOnce(
        () => new Promise<void>((_resolve, reject) => (rejectDelete = reject)),
      );

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    // start the agent delete and cancel it while it hangs
    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const firstDialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(firstDialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(deleteAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234', false),
    );
    fireEvent.click(within(firstDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // reopen the same agent's delete modal without confirming it
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const reopenedDialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    expect(within(reopenedDialog).getByText(/agent-sandbox-abcd1234/)).toBeInTheDocument();
    expect(within(reopenedDialog).getByRole('button', { name: 'Delete' })).toBeEnabled();

    await act(async () => {
      rejectDelete(
        new Error(
          "Failed to delete the agent sandbox 'agent-sandbox-abcd1234'. The gateway is unreachable.",
        ),
      );
    });

    const liveDialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    expect(
      within(liveDialog).getByText(
        "Are you sure you want to delete the agent 'agent-sandbox-abcd1234'?",
      ),
    ).toBeInTheDocument();
    expect(within(liveDialog).getByRole('button', { name: 'Delete' })).toBeEnabled();
    expect(screen.queryByTestId('agent-delete-error')).toBeNull();
    expect(
      screen.getByRole('row', { name: /agent-sandbox-abcd1234/, hidden: true }),
    ).toBeInTheDocument();
  });

  it('should keep the reopened delete modal of the same agent intact when a canceled delete resolves late', async () => {
    jest.mocked(listAgentSandboxes).mockResolvedValue([buildStoppedListEntry()]);
    let resolveDelete!: () => void;
    jest
      .mocked(deleteAgentSandbox)
      .mockImplementationOnce(() => new Promise<void>(resolve => (resolveDelete = resolve)));

    renderComponent(true);

    await waitFor(() => expect(screen.getByRole('grid')).toBeInTheDocument());

    // start the agent delete and cancel it while it hangs
    const kebab = () => buildKebabToggle('agent-sandbox-abcd1234');
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const firstDialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(firstDialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(deleteAgentSandbox).toHaveBeenCalledWith(namespace, 'agent-sandbox-abcd1234', false),
    );
    fireEvent.click(within(firstDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // reopen the same agent's delete modal without confirming it
    fireEvent.click(kebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const reopenedDialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    expect(within(reopenedDialog).getByText(/agent-sandbox-abcd1234/)).toBeInTheDocument();
    expect(within(reopenedDialog).getByRole('button', { name: 'Delete' })).toBeEnabled();

    await act(async () => {
      resolveDelete();
    });

    const liveDialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    expect(within(liveDialog).getByText(/agent-sandbox-abcd1234/)).toBeInTheDocument();
    expect(within(liveDialog).getByRole('button', { name: 'Delete' })).toBeEnabled();
    expect(screen.queryByTestId('agent-delete-error')).toBeNull();
    // the row is gone because the first delete did succeed, but the reopened
    // modal must stay open and untouched
    expect(screen.queryByRole('row', { name: /agent-sandbox-abcd1234/, hidden: true })).toBeNull();
  });

  function buildKebabToggle(agentName: string): HTMLButtonElement {
    const row = screen.getByRole('row', { name: new RegExp(agentName) });
    return within(row).getByRole('button', { name: `Actions for ${agentName}` });
  }

  function buildListEntry(): AgentSandboxListEntry {
    return { devWorkspace: buildDevWorkspace(), status: { status: AgentSandboxStatus.RUNNING } };
  }

  function buildStoppedListEntry(): AgentSandboxListEntry {
    return {
      devWorkspace: buildStoppedDevWorkspace(),
      status: { status: AgentSandboxStatus.STOPPED },
    };
  }

  function buildSecondStoppedListEntry(): AgentSandboxListEntry {
    return {
      devWorkspace: buildStoppedDevWorkspace(secondAgentName, secondAgentUid),
      status: { status: AgentSandboxStatus.STOPPED },
    };
  }

  function buildStoppedDevWorkspace(
    agentName = 'agent-sandbox-abcd1234',
    agentUid = 'test-uid',
  ): devfileApi.DevWorkspace {
    return {
      ...buildDevWorkspace(agentName, agentUid),
      spec: { started: false, template: { components: [] } },
      status: { phase: 'Stopped', devworkspaceId: 'test-devworkspace-id' },
    } as devfileApi.DevWorkspace;
  }

  function buildWatchedDevWorkspace(started: boolean, phase: string): devfileApi.DevWorkspace {
    return {
      ...buildDevWorkspace(),
      spec: {
        started,
        template: {
          attributes: { [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND },
          components: [],
        },
      },
      status: { phase, devworkspaceId: 'test-devworkspace-id' },
    } as devfileApi.DevWorkspace;
  }

  function buildDevWorkspace(
    agentName = 'agent-sandbox-abcd1234',
    agentUid = 'test-uid',
  ): devfileApi.DevWorkspace {
    return {
      apiVersion: 'workspace.devfile.io/v1alpha2',
      kind: 'DevWorkspace',
      metadata: { name: agentName, namespace, uid: agentUid },
      spec: { started: true, template: { components: [] } },
      status: { phase: 'Running', devworkspaceId: 'test-devworkspace-id' },
    } as devfileApi.DevWorkspace;
  }

  function renderComponent(
    agentSandboxEnabled: boolean,
    navigate: NavigateFunction = navigateMock,
    namespaces: che.KubernetesNamespace[] = defaultNamespaces,
  ): ReturnType<typeof render> {
    const store = new MockStoreBuilder()
      .withClusterConfig({ agentSandboxEnabled })
      .withInfrastructureNamespace(namespaces)
      .build();
    return render(
      <Provider store={store}>
        <AgentSpaceList navigate={navigate} />
      </Provider>,
    );
  }
});
