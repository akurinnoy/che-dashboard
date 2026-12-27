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

import { render, screen, waitFor } from '@testing-library/react';
import React, { Suspense } from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';

import Fallback from '@/components/Fallback';
import { AppRoutes } from '@/Routes';
import { MockStoreBuilder } from '@/store/__mocks__/mockStore';

jest.mock('@/pages/Workspaces/GetStarted', () => {
  return function GetStarted() {
    return <span>Create Workspace</span>;
  };
});
jest.mock('@/containers/AgentSpace/Create', () => ({
  __esModule: true,
  default: () => <div data-testid="create-agent-container" />,
}));
jest.mock('@/containers/AgentSpace/Details', () => ({
  __esModule: true,
  default: () => <div data-testid="agent-details-container" />,
}));

describe('Agent Space routing', () => {
  describe('agent sandbox enabled', () => {
    it('should route "/agents/create" to the Create Agent page', async () => {
      const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: true }).build();
      render(getComponent('/agents/create', store));

      await waitFor(() => expect(screen.getByTestId('create-agent-container')).toBeTruthy());

      expect(screen.queryByTestId('fallback-spinner')).not.toBeInTheDocument();
    });

    it('should route "/agents/:namespace/:agentName" to the Agent Details page', async () => {
      const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: true }).build();
      render(getComponent('/agents/user-namespace/agent-sandbox-abcd1234', store));

      await waitFor(() => expect(screen.getByTestId('agent-details-container')).toBeTruthy());

      expect(screen.queryByTestId('fallback-spinner')).not.toBeInTheDocument();
    });

    it('should route "/agents/:namespace/:agentName/:tabId" to the Agent Details page', async () => {
      const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: true }).build();
      render(getComponent('/agents/user-namespace/agent-sandbox-abcd1234/overview', store));

      await waitFor(() => expect(screen.getByTestId('agent-details-container')).toBeTruthy());

      expect(screen.queryByTestId('fallback-spinner')).not.toBeInTheDocument();
    });
  });

  describe('agent sandbox disabled', () => {
    it('should not render the Create Agent page for "/agents/create"', async () => {
      const store = new MockStoreBuilder()
        .withClusterConfig({ agentSandboxEnabled: false })
        .build();
      render(getComponent('/agents/create', store));

      // the gate redirects home; with no workspaces the user lands on Get Started
      await waitFor(() => expect(screen.getByText('Create Workspace')).toBeTruthy());

      expect(screen.queryByTestId('create-agent-container')).toBeNull();
    });

    it('should not render the Agent Details page for "/agents/:namespace/:agentName"', async () => {
      const store = new MockStoreBuilder()
        .withClusterConfig({ agentSandboxEnabled: false })
        .build();
      render(getComponent('/agents/user-namespace/agent-sandbox-abcd1234', store));

      // the gate redirects home; with no workspaces the user lands on Get Started
      await waitFor(() => expect(screen.getByText('Create Workspace')).toBeTruthy());

      expect(screen.queryByTestId('agent-details-container')).toBeNull();
    });
  });
});

function getComponent(
  initialEntry: string,
  store: ReturnType<typeof MockStoreBuilder.prototype.build>,
): React.ReactElement {
  return (
    <Provider store={store}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Suspense fallback={Fallback}>
          <AppRoutes />
        </Suspense>
      </MemoryRouter>
    </Provider>
  );
}
