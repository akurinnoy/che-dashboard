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
import React from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { ROUTE } from '@/Routes';
import AgentSpaceGate from '@/Routes/AgentSpaceGate';
import { MockStoreBuilder } from '@/store/__mocks__/mockStore';

describe('AgentSpaceGate', () => {
  it('should render the gated children when agent sandbox is enabled', () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: true }).build();

    render(getComponent(store));

    expect(screen.getByText('gated child')).toBeTruthy();
  });

  it('should redirect home instead of the gated children when agent sandbox is disabled', async () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: false }).build();

    render(getComponent(store));

    await waitFor(() => expect(screen.getByText('Create Workspace')).toBeTruthy());
    expect(screen.queryByText('gated child')).toBeNull();
  });
});

function getComponent(
  store: ReturnType<typeof MockStoreBuilder.prototype.build>,
): React.ReactElement {
  return (
    <Provider store={store}>
      <MemoryRouter>
        <Routes>
          {/* test result of the gate redirect */}
          <Route path={ROUTE.GET_STARTED} element={<span>Create Workspace</span>} />
          <Route path={ROUTE.WORKSPACES} element={<span>Workspaces List</span>} />
          <Route
            path="*"
            element={
              <AgentSpaceGate>
                <div>gated child</div>
              </AgentSpaceGate>
            }
          />
        </Routes>
      </MemoryRouter>
    </Provider>
  );
}
