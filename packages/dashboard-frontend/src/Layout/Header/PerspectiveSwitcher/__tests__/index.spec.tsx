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

import { fireEvent, render, screen, within } from '@testing-library/react';
import { History } from 'history';
import React from 'react';
import { Provider } from 'react-redux';
import { Store } from 'redux';

import { Perspective, PerspectiveContext, PerspectiveProvider } from '@/contexts/Perspective';
import PerspectiveSwitcher from '@/Layout/Header/PerspectiveSwitcher';
import { MockStoreBuilder } from '@/store/__mocks__/mockStore';

describe('PerspectiveSwitcher', () => {
  let history: History;

  beforeEach(() => {
    history = {
      push: jest.fn(),
      replace: jest.fn(),
      listen: jest.fn(),
    } as unknown as History;
  });

  test('renders nothing when the agent sandbox is disabled', () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: false }).build();

    render(getComponent(store, history));

    expect(screen.queryByTestId('perspective-switcher-toggle')).toBeNull();
  });

  test('switching to the agent space navigates and updates the perspective', () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: true }).build();

    render(getComponent(store, history));

    const toggle = screen.getByTestId('perspective-switcher-toggle');
    expect(toggle).toHaveTextContent('Workspaces');

    fireEvent.click(toggle);
    fireEvent.click(
      within(screen.getByTestId('perspective-switcher-item-agentSpace')).getByRole('menuitem'),
    );

    expect(history.push).toHaveBeenCalledWith('/agents/create');
    expect(screen.getByTestId('perspective-probe')).toHaveTextContent('agentSpace');
  });

  test('selecting the current perspective is a no-op', () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: true }).build();

    render(getComponent(store, history, 'agentSpace'));

    fireEvent.click(screen.getByTestId('perspective-switcher-toggle'));
    fireEvent.click(
      within(screen.getByTestId('perspective-switcher-item-agentSpace')).getByRole('menuitem'),
    );

    expect(history.push).not.toHaveBeenCalled();
    expect(screen.getByTestId('perspective-probe')).toHaveTextContent('agentSpace');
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
