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

import { AGENT_SANDBOX_SKIP_CLEANUP_ANNOTATION } from '@eclipse-che/common';
import React from 'react';

import DeleteAgentModal from '@/components/AgentSpace/DeleteAgentModal';
import getComponentRenderer, {
  fireEvent,
  screen,
  within,
} from '@/services/__mocks__/getComponentRenderer';
import devfileApi from '@/services/devfileApi';

const { renderComponent } = getComponentRenderer(getComponent);

const mockOnCancel = jest.fn();
const mockOnDelete = jest.fn();

const ANNOTATION_REGEX = new RegExp(
  AGENT_SANDBOX_SKIP_CLEANUP_ANNOTATION.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
);

describe('DeleteAgentModal', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('renders nothing without a devworkspace', () => {
    renderComponent(undefined, false, undefined);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('shows a dialog with an accessible name naming the agent', () => {
    renderComponent(buildStoppedDevWorkspace(), false, undefined);

    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    expect(within(dialog).getByText(/agent-sandbox-abcd1234/)).toBeInTheDocument();
  });

  test('states plainly that a running agent is stopped and deleted', () => {
    renderComponent(buildRunningDevWorkspace(), false, undefined);

    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    expect(within(dialog).getByText(/stopped and deleted/i)).toBeInTheDocument();
  });

  test('renders the warning icon next to the delete title', () => {
    renderComponent(buildStoppedDevWorkspace(), false, undefined);

    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    expect(dialog.querySelector('.pf-v6-c-modal-box__title-icon')).toBeInTheDocument();
  });

  test('shows the skip-cleanup checkbox unchecked by default with the annotation in its label', () => {
    renderComponent(buildStoppedDevWorkspace(), false, undefined);

    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    const checkbox = within(dialog).getByTestId('agent-skip-cleanup');
    expect(checkbox).not.toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: ANNOTATION_REGEX })).toBeInTheDocument();
  });

  test('calls onDelete(true) when the skip-cleanup checkbox is checked and Delete is clicked', () => {
    renderComponent(buildStoppedDevWorkspace(), false, undefined);

    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(dialog).getByTestId('agent-skip-cleanup'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(mockOnDelete).toHaveBeenCalledWith(true);
  });

  test('calls onDelete(false) while the skip-cleanup checkbox stays unchecked', () => {
    renderComponent(buildStoppedDevWorkspace(), false, undefined);

    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(mockOnDelete).toHaveBeenCalledWith(false);
  });

  test('renders the Delete button with the danger variant like the other destructive confirmations', () => {
    renderComponent(buildStoppedDevWorkspace(), false, undefined);

    expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass('pf-m-danger');
  });

  test('disables the Delete button while the delete is pending', () => {
    renderComponent(buildStoppedDevWorkspace(), true, undefined);

    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  test('shows the delete failure inside the modal', () => {
    renderComponent(
      buildStoppedDevWorkspace(),
      false,
      "Failed to delete the agent sandbox 'agent-sandbox-abcd1234'. The gateway is unreachable.",
    );

    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    expect(within(dialog).getByTestId('agent-delete-error')).toHaveTextContent(
      /gateway is unreachable/,
    );
  });

  test('closes through the cancel callback without deleting', () => {
    renderComponent(buildStoppedDevWorkspace(), false, undefined);

    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(mockOnCancel).toHaveBeenCalledTimes(1);
    expect(mockOnDelete).not.toHaveBeenCalled();
  });
});

function getComponent(
  devworkspace: devfileApi.DevWorkspace | undefined,
  isPending: boolean,
  error: string | undefined,
): React.ReactElement {
  return (
    <DeleteAgentModal
      devworkspace={devworkspace}
      isPending={isPending}
      error={error}
      onCancel={mockOnCancel}
      onDelete={mockOnDelete}
    />
  );
}

function buildRunningDevWorkspace(): devfileApi.DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: { name: 'agent-sandbox-abcd1234', namespace: 'user-che', uid: 'test-uid' },
    spec: { started: true, template: { components: [] } },
    status: { phase: 'Running', devworkspaceId: 'test-devworkspace-id' },
  } as devfileApi.DevWorkspace;
}

function buildStoppedDevWorkspace(): devfileApi.DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: { name: 'agent-sandbox-abcd1234', namespace: 'user-che', uid: 'test-uid' },
    spec: { started: false, template: { components: [] } },
    status: { phase: 'Stopped', devworkspaceId: 'test-devworkspace-id' },
  } as devfileApi.DevWorkspace;
}
