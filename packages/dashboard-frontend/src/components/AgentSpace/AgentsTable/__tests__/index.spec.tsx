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

import { AGENT_SANDBOX_PROVIDER_ATTRIBUTE } from '@eclipse-che/common';
import React from 'react';

import AgentsTable, { AgentsTableRowActions } from '@/components/AgentSpace/AgentsTable';
import getComponentRenderer, {
  fireEvent,
  screen,
  within,
} from '@/services/__mocks__/getComponentRenderer';
import devfileApi from '@/services/devfileApi';

jest.mock('@/services/helpers/dates', () => ({
  getFormattedDate: jest.fn(() => '3 minutes ago'),
}));

const { renderComponent } = getComponentRenderer(getComponent);

const mockOnStart = jest.fn();
const mockOnStop = jest.fn();
const mockOnDelete = jest.fn();
const mockOnOpen = jest.fn();

let runningAgent: devfileApi.DevWorkspace;
let stoppedAgent: devfileApi.DevWorkspace;
let failedAgent: devfileApi.DevWorkspace;

describe('AgentsTable', () => {
  beforeEach(() => {
    runningAgent = buildRunningAgent();
    stoppedAgent = buildStoppedAgent();
    failedAgent = buildFailedAgent();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('renders the column headers in order without an Open column', () => {
    renderComponent();

    const headers = screen.getAllByRole('columnheader').map(header => header.textContent);
    expect(headers).toEqual(['Agent', 'Status', 'Repository', 'Harness', 'Age', 'Actions']);
    expect(screen.queryByRole('button', { name: /^Open$/ })).toBeNull();
  });

  test('renders the agent name as the open affordance of every row', () => {
    renderComponent();

    for (const agent of [runningAgent, stoppedAgent, failedAgent]) {
      const name = agent.metadata.name;
      const row = screen.getByRole('row', { name: new RegExp(name) });
      const nameLink = within(row).getByRole('button', { name });
      fireEvent.click(nameLink);
      expect(mockOnOpen).toHaveBeenCalledWith(agent);
    }
    expect(mockOnOpen).toHaveBeenCalledTimes(3);
  });

  test('renders the status badge of every status', () => {
    renderComponent();

    expect(screen.getByText('Running').closest('.pf-m-success')).toBeInTheDocument();
    // the grey label is the PatternFly default: it carries no modifier class
    const stoppedBadge = screen.getByText('Stopped').closest('.pf-v6-c-label');
    expect(stoppedBadge).toBeInTheDocument();
    expect(stoppedBadge?.className).not.toMatch(/pf-m-(success|info|danger)/);
    expect(screen.getByText('Failed').closest('.pf-m-danger')).toBeInTheDocument();
    expect(screen.getByTestId('agent-status-reason')).toHaveTextContent(
      'The sandbox image could not be pulled',
    );
  });

  test('renders the repository, harness, and age of every agent', () => {
    renderComponent();

    const runningRow = screen.getByRole('row', { name: /agent-git/ });
    expect(
      within(runningRow).getByText('https://git.example.com/agent/repo.git'),
    ).toBeInTheDocument();
    expect(within(runningRow).getByText('OpenCode')).toBeInTheDocument();
    expect(within(runningRow).getByText('3 minutes ago')).toBeInTheDocument();

    // an empty /sandbox agent carries no repository, provider, or creation
    // timestamp
    const stoppedRow = screen.getByRole('row', { name: /agent-empty/ });
    expect(within(stoppedRow).getAllByText('—')).toHaveLength(3);
  });

  test('renders exactly the Start, Stop, Delete kebab actions per row', () => {
    renderComponent();

    // the kebab is re-queried before every click: PatternFly remounts the
    // toggle when its menu opens, so a held reference goes stale. The menu
    // items are queried synchronously: awaiting after the menu opens breaks
    // its close-on-select behavior under jsdom.
    const runningKebab = () =>
      within(screen.getByRole('row', { name: /agent-git/ })).getByRole('button', {
        name: 'Actions for agent-git',
      });
    fireEvent.click(runningKebab());

    const items = screen.getAllByRole('menuitem');
    expect(items.map(item => item.textContent)).toEqual(['Start', 'Stop', 'Delete']);

    fireEvent.click(screen.getByRole('menuitem', { name: 'Start' }));
    expect(mockOnStart).toHaveBeenCalledWith(runningAgent);

    fireEvent.click(runningKebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stop' }));
    expect(mockOnStop).toHaveBeenCalledWith(runningAgent);

    fireEvent.click(runningKebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(mockOnDelete).toHaveBeenCalledWith(runningAgent);

    const stoppedKebab = () =>
      within(screen.getByRole('row', { name: /agent-empty/ })).getByRole('button', {
        name: 'Actions for agent-empty',
      });
    fireEvent.click(stoppedKebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(mockOnDelete).toHaveBeenCalledWith(stoppedAgent);
  });
});

function getComponent(): React.ReactElement {
  return (
    <AgentsTable
      devworkspaces={[runningAgent, stoppedAgent, failedAgent]}
      actions={buildActions()}
    />
  );
}

function buildActions(): AgentsTableRowActions {
  return {
    onStart: mockOnStart,
    onStop: mockOnStop,
    onDelete: mockOnDelete,
    onOpen: mockOnOpen,
  };
}

function buildRunningAgent(): devfileApi.DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: {
      name: 'agent-git',
      namespace: 'user-che',
      uid: 'uid-agent-git',
      creationTimestamp: new Date('2026-12-27T10:00:00.000Z'),
    },
    spec: {
      started: true,
      template: {
        attributes: {
          [AGENT_SANDBOX_PROVIDER_ATTRIBUTE]: 'OpenCode',
        },
        components: [],
        projects: [
          {
            name: 'repo',
            git: { remotes: { origin: 'https://git.example.com/agent/repo.git' } },
          },
        ],
      },
    },
    status: { phase: 'Running', devworkspaceId: 'devworkspace-id-agent-git' },
  } as devfileApi.DevWorkspace;
}

function buildStoppedAgent(): devfileApi.DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: {
      name: 'agent-empty',
      namespace: 'user-che',
      uid: 'uid-agent-empty',
    },
    spec: {
      started: false,
      template: { components: [] },
    },
    status: { phase: 'Stopped', devworkspaceId: 'devworkspace-id-agent-empty' },
  } as devfileApi.DevWorkspace;
}

function buildFailedAgent(): devfileApi.DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: {
      name: 'agent-failed',
      namespace: 'user-che',
      uid: 'uid-agent-failed',
    },
    spec: {
      started: true,
      template: { components: [] },
    },
    status: {
      phase: 'Failed',
      devworkspaceId: 'devworkspace-id-agent-failed',
      conditions: [
        {
          type: 'FailedStart',
          status: 'True',
          reason: 'UnknownReason',
          message: 'The sandbox image could not be pulled',
        },
      ],
    },
  } as devfileApi.DevWorkspace;
}
