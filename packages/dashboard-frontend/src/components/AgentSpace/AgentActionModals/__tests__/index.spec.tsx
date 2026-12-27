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

import React from 'react';

import AgentActionModals from '@/components/AgentSpace/AgentActionModals';
import getComponentRenderer, {
  fireEvent,
  screen,
  within,
} from '@/services/__mocks__/getComponentRenderer';
import devfileApi from '@/services/devfileApi';

const { renderComponent } = getComponentRenderer(getComponent);

const mockOnCancel = jest.fn();
const mockOnConfirm = jest.fn();

describe('AgentActionModals', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('renders nothing without an action', () => {
    renderComponent(undefined, buildDevWorkspace(), false);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('renders nothing without a devworkspace', () => {
    renderComponent('stop', undefined, false);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('shows the stop confirmation naming the agent and calls the callbacks', () => {
    renderComponent('stop', buildDevWorkspace(), false);

    const dialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    expect(within(dialog).getByText(/agent-sandbox-abcd1234/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    expect(mockOnConfirm).toHaveBeenCalledTimes(1);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(mockOnCancel).toHaveBeenCalledTimes(1);
  });

  test('shows the start confirmation naming the agent', () => {
    renderComponent('start', buildDevWorkspace(), false);

    const dialog = screen.getByRole('dialog', { name: 'Start agent?' });
    expect(within(dialog).getByText(/agent-sandbox-abcd1234/)).toBeInTheDocument();
  });

  test('disables the confirm button while the action is pending', () => {
    renderComponent('stop', buildDevWorkspace(), true);

    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  test('calls only the cancel callback when Escape closes the dialog', () => {
    renderComponent('stop', buildDevWorkspace(), false);

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(mockOnCancel).toHaveBeenCalledTimes(1);
    expect(mockOnConfirm).not.toHaveBeenCalled();
  });
});

function getComponent(
  action: 'start' | 'stop' | undefined,
  devworkspace: devfileApi.DevWorkspace | undefined,
  isPending: boolean,
): React.ReactElement {
  return (
    <AgentActionModals
      action={action}
      devworkspace={devworkspace}
      isPending={isPending}
      onCancel={mockOnCancel}
      onConfirm={mockOnConfirm}
    />
  );
}

function buildDevWorkspace(): devfileApi.DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: { name: 'agent-sandbox-abcd1234', namespace: 'user-che', uid: 'test-uid' },
    spec: { started: true, template: { components: [] } },
    status: { phase: 'Running', devworkspaceId: 'test-devworkspace-id' },
  } as devfileApi.DevWorkspace;
}
