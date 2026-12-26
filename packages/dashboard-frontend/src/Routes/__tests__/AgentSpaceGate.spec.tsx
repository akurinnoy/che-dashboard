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

import { render, screen } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';

import AgentSpaceGate from '@/Routes/AgentSpaceGate';
import { MockStoreBuilder } from '@/store/__mocks__/mockStore';

describe('AgentSpaceGate', () => {
  it('should render the gated children when agent sandbox is enabled', () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: true }).build();

    render(getComponent(store));

    expect(screen.getByText('gated child')).toBeTruthy();
  });

  it('should not render the gated children when agent sandbox is disabled', () => {
    const store = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled: false }).build();

    render(getComponent(store));

    expect(screen.queryByText('gated child')).toBeNull();
  });
});

function getComponent(store: ReturnType<typeof MockStoreBuilder.prototype.build>): React.ReactElement {
  return (
    <Provider store={store}>
      <MemoryRouter>
        <AgentSpaceGate>
          <div>gated child</div>
        </AgentSpaceGate>
      </MemoryRouter>
    </Provider>
  );
}
