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
import { render, screen, waitFor } from '@testing-library/react';
import { createMemoryHistory } from 'history';
import React from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { Store } from 'redux';

import { PerspectiveProvider } from '@/contexts/Perspective';
import Navigation from '@/Layout/Navigation';
import { listAgentSandboxes } from '@/services/backend-client/agentSandboxApi';
import devfileApi from '@/services/devfileApi';
import { che } from '@/services/models';
import { DevWorkspaceBuilder } from '@/store/__mocks__/devWorkspaceBuilder';
import { MockStoreBuilder } from '@/store/__mocks__/mockStore';

jest.mock('@/services/backend-client/agentSandboxApi', () => ({
  listAgentSandboxes: jest.fn(),
}));

jest.mock('@/services/agentSpace/agentSandboxesWatch', () => ({
  subscribeAgentSandboxesWatch: jest.fn(() => ({ unsubscribe: jest.fn() })),
}));

describe('Navigation perspectives', () => {
  const namespace = 'user-che';
  const namespaces: che.KubernetesNamespace[] = [
    { name: namespace, attributes: { default: 'true', phase: 'Active' } },
  ];

  beforeEach(() => {
    jest.mocked(listAgentSandboxes).mockReset();
    jest.mocked(listAgentSandboxes).mockResolvedValue([]);
  });

  function buildAgent(name: string, uid: string): devfileApi.DevWorkspace {
    return new DevWorkspaceBuilder()
      .withName(name)
      .withUID(uid)
      .withNamespace(namespace)
      .withMetadata({ creationTimestamp: new Date('2026-01-02T10:00:00Z') })
      .withSpec({ started: true })
      .withStatus({ phase: 'Running' })
      .build();
  }

  function buildStore(agentSandboxEnabled = true): Store {
    const workspace = new DevWorkspaceBuilder()
      .withName('workspace-a')
      .withUID('workspace-uid-a')
      .withNamespace(namespace)
      .withStatus({ phase: 'Running' })
      .build();
    return new MockStoreBuilder()
      .withInfrastructureNamespace(namespaces)
      .withClusterConfig({ agentSandboxEnabled })
      .withDevWorkspaces({ workspaces: [workspace] })
      .withWorkspaces({ recentNumber: 5 })
      .build();
  }

  function renderNavigation(initialPath: string, store: Store): void {
    const history = createMemoryHistory({ initialEntries: [initialPath] });
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={[initialPath]}>
          <PerspectiveProvider>
            <Navigation history={history} />
          </PerspectiveProvider>
        </MemoryRouter>
      </Provider>,
    );
  }

  it('renders RECENT AGENTS instead of RECENT WORKSPACES in the Agents perspective', async () => {
    const agent = buildAgent('agent-a', 'uid-a');
    jest.mocked(listAgentSandboxes).mockResolvedValue([
      {
        devWorkspace: agent,
        status: { status: AgentSandboxStatus.RUNNING },
      },
    ]);
    renderNavigation('/agents', buildStore());

    await waitFor(() => expect(screen.getByTestId('recent-agent-item')).toBeInTheDocument());

    expect(screen.getByText('RECENT AGENTS')).toBeInTheDocument();
    expect(screen.queryByText('RECENT WORKSPACES')).not.toBeInTheDocument();
    expect(screen.getByTestId('recent-agent-item')).toHaveTextContent('agent-a');
  });

  it('keeps RECENT WORKSPACES untouched in the Workspaces perspective', async () => {
    renderNavigation('/workspaces', buildStore());

    await waitFor(() => expect(screen.getByTestId('recent-workspace-item')).toBeInTheDocument());

    expect(screen.getByText('RECENT WORKSPACES')).toBeInTheDocument();
    expect(screen.queryByText('RECENT AGENTS')).not.toBeInTheDocument();
    expect(listAgentSandboxes).not.toHaveBeenCalled();
  });

  it('does not fetch agents while the feature flag is off', async () => {
    renderNavigation('/agents', buildStore(false));

    await waitFor(() => expect(screen.getByTestId('recent-workspace-item')).toBeInTheDocument());

    expect(screen.queryByText('RECENT AGENTS')).not.toBeInTheDocument();
    expect(listAgentSandboxes).not.toHaveBeenCalled();
  });

  it('marks the Agents nav item as current on an agent details route', async () => {
    renderNavigation('/agents/user-che/agent-a', buildStore());

    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Agents' })).toHaveAttribute('aria-current', 'page'),
    );
    expect(screen.getByRole('link', { name: 'Create Agent' })).not.toHaveAttribute('aria-current');
  });

  it('marks Create Agent as current on the create route', async () => {
    renderNavigation('/agents/create', buildStore());

    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Create Agent' })).toHaveAttribute(
        'aria-current',
        'page',
      ),
    );
    expect(screen.getByRole('link', { name: 'Agents' })).not.toHaveAttribute('aria-current');
  });
});
