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

import { render, screen, within } from '@testing-library/react';
import userEvent, { UserEvent } from '@testing-library/user-event';
import { createHashHistory, History } from 'history';
import React from 'react';
import { Provider } from 'react-redux';
import { Store } from 'redux';

import { Perspective, PerspectiveContext, PerspectiveProvider } from '@/contexts/Perspective';
import PerspectiveSwitcher from '@/Layout/Header/PerspectiveSwitcher';
import { buildAgentSpaceListLocation, buildWorkspacesLocation } from '@/services/helpers/location';
import { MockStoreBuilder } from '@/store/__mocks__/mockStore';

describe('PerspectiveSwitcher', () => {
  let history: History;
  let pushMock: jest.SpyInstance;
  let user: UserEvent;

  beforeEach(() => {
    history = createHashHistory();
    pushMock = jest.spyOn(history, 'push');
    user = userEvent.setup();
  });

  test('renders nothing when the agent sandbox is disabled', () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: false }).build();

    render(getComponent(store, history));

    expect(screen.queryByTestId('perspective-switcher-toggle')).toBeNull();
  });

  test('switching to the agent space navigates and updates the perspective', async () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: true }).build();

    render(getComponent(store, history));

    const toggle = screen.getByTestId('perspective-switcher-toggle');
    expect(toggle).toHaveTextContent('Workspaces');

    await user.click(toggle);
    await user.click(
      within(screen.getByTestId('perspective-switcher-item-agentSpace')).getByRole('menuitem'),
    );

    expect(pushMock).toHaveBeenCalledWith(buildAgentSpaceListLocation());
    expect(screen.getByTestId('perspective-probe')).toHaveTextContent('agentSpace');
    expect(screen.getByTestId('perspective-switcher-toggle')).toHaveTextContent('Agents');
  });

  test('switching back to the workspaces navigates and updates the perspective', async () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: true }).build();

    render(getComponent(store, history, 'agentSpace'));

    const toggle = screen.getByTestId('perspective-switcher-toggle');
    expect(toggle).toHaveTextContent('Agents');

    await user.click(toggle);
    await user.click(
      within(screen.getByTestId('perspective-switcher-item-workspaces')).getByRole('menuitem'),
    );

    expect(pushMock).toHaveBeenCalledWith(buildWorkspacesLocation());
    expect(screen.getByTestId('perspective-probe')).toHaveTextContent('workspaces');
    expect(screen.getByTestId('perspective-switcher-toggle')).toHaveTextContent('Workspaces');
  });

  test('selecting the current perspective is a no-op', async () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: true }).build();

    render(getComponent(store, history, 'agentSpace'));

    const toggle = screen.getByTestId('perspective-switcher-toggle');
    expect(toggle).toHaveTextContent('Agents');

    await user.click(toggle);
    await user.click(
      within(screen.getByTestId('perspective-switcher-item-agentSpace')).getByRole('menuitem'),
    );

    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('perspective-probe')).toHaveTextContent('agentSpace');
    expect(screen.getByTestId('perspective-switcher-toggle')).toHaveTextContent('Agents');
  });
});

function getComponent(
  store: Store,
  history: History,
  initialPerspective?: Perspective,
): React.ReactElement {
  return (
    <Provider store={store}>
      <PerspectiveProvider initialPerspective={initialPerspective}>
        <PerspectiveSwitcher history={history} />
        <PerspectiveContext.Consumer>
          {({ perspective }) => <span data-testid="perspective-probe">{perspective}</span>}
        </PerspectiveContext.Consumer>
      </PerspectiveProvider>
    </Provider>
  );
}
