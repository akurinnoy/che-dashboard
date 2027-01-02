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

import { Nav } from '@patternfly/react-core';
import { render, RenderResult, screen } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { Store } from 'redux';

import { PerspectiveProvider } from '@/contexts/Perspective';
import NavigationMainList from '@/Layout/Navigation/MainList';
import { DevWorkspaceBuilder } from '@/store/__mocks__/devWorkspaceBuilder';
import { MockStoreBuilder } from '@/store/__mocks__/mockStore';

describe('Navigation Main List', () => {
  it('should have correct number of main navigation items', () => {
    const store = new MockStoreBuilder().build();
    renderComponent(store);

    const navLinks = screen.getAllByRole('link');
    expect(navLinks.length).toEqual(2);
  });

  it('should have correct navigation item labels', () => {
    const store = new MockStoreBuilder().build();
    renderComponent(store);

    const navLinks = screen.getAllByRole('link');

    expect(navLinks[0]).toHaveTextContent('Create Workspace');
    expect(navLinks[1]).toHaveTextContent('Workspaces (0)');
  });

  it('should have correct navigation item workspaces quantity', () => {
    let workspaces = [0, 1, 2, 3, 4].map(i =>
      new DevWorkspaceBuilder()
        .withId('wksp-' + i)
        .withName('wksp-' + i)
        .build(),
    );
    let store = new MockStoreBuilder().withDevWorkspaces({ workspaces }).build();
    const { rerender } = renderComponent(store);

    expect(screen.queryByRole('link', { name: 'Workspaces (5)' })).toBeInTheDocument();

    workspaces = [0, 1, 2].map(i =>
      new DevWorkspaceBuilder()
        .withId('wksp-' + i)
        .withName('wksp-' + i)
        .build(),
    );
    store = new MockStoreBuilder().withDevWorkspaces({ workspaces }).build();
    rerender(buildElement(store));

    expect(screen.queryByRole('link', { name: 'Workspaces (3)' })).toBeInTheDocument();
  });

  it('should render workspaces items and no agent item in workspaces perspective', () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: true }).build();
    renderComponent(store);

    expect(screen.getByRole('link', { name: 'Create Workspace' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Workspaces \(/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Agents' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Create Agent' })).not.toBeInTheDocument();
  });

  it('should render the agent items in agent space perspective when the feature flag is on', () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: true }).build();
    render(buildElement(store, '/agents/create'));

    const agentsLink = screen.getByRole('link', { name: 'Agents' });
    expect(agentsLink).toBeInTheDocument();
    expect(agentsLink).toHaveAttribute('href', '/agents');

    const createAgentLink = screen.getByRole('link', { name: 'Create Agent' });
    expect(createAgentLink).toBeInTheDocument();
    expect(createAgentLink).toHaveAttribute('href', '/agents/create');

    const navLinks = screen.getAllByRole('link');
    expect(navLinks.length).toEqual(2);
    // create-first order, consistent with the Workspaces perspective
    expect(navLinks[0]).toHaveTextContent('Create Agent');
    expect(navLinks[1]).toHaveTextContent('Agents');
    expect(screen.queryByRole('link', { name: 'Create Workspace' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Workspaces \(/ })).not.toBeInTheDocument();
  });

  it('should render workspaces items in agent space perspective when the feature flag is off', () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: false }).build();
    render(buildElement(store, '/agents/create'));

    expect(screen.getByRole('link', { name: 'Create Workspace' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Workspaces \(/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Agents' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Create Agent' })).not.toBeInTheDocument();
  });
});

function renderComponent(store: Store): RenderResult {
  return render(buildElement(store));
}

function buildElement(store: Store, initialPath: string = '/'): React.ReactElement {
  return (
    <Provider store={store}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Nav onSelect={() => jest.fn()}>
          <PerspectiveProvider>
            <NavigationMainList activePath="" />
          </PerspectiveProvider>
        </Nav>
      </MemoryRouter>
    </Provider>
  );
}
