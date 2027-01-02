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
import { formatAbsoluteDate } from '@/components/AgentSpace/AgentsTable/age';
import getComponentRenderer, {
  fireEvent,
  screen,
  within,
} from '@/services/__mocks__/getComponentRenderer';
import devfileApi from '@/services/devfileApi';
import { getFormattedDate } from '@/services/helpers/dates';

jest.mock('@/services/helpers/dates', () => ({
  ...jest.requireActual('@/services/helpers/dates'),
  getFormattedDate: jest.fn((timestamp: number) => new Date(timestamp).toISOString()),
}));

const { renderComponent } = getComponentRenderer(getComponent);

const mockOnStart = jest.fn();
const mockOnStop = jest.fn();
const mockOnDelete = jest.fn();
const mockOnOpen = jest.fn();

let runningAgent: devfileApi.DevWorkspace;
let stoppedAgent: devfileApi.DevWorkspace;
let failedAgent: devfileApi.DevWorkspace;
let startingAgent: devfileApi.DevWorkspace;
let stoppedAfterFailureAgent: devfileApi.DevWorkspace;

describe('AgentsTable', () => {
  beforeEach(() => {
    runningAgent = buildRunningAgent();
    stoppedAgent = buildStoppedAgent();
    failedAgent = buildFailedAgent();
    startingAgent = buildStartingAgent();
    stoppedAfterFailureAgent = buildStoppedAfterFailureAgent();
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  test('renders the column headers in the binding order without an Open column', () => {
    renderComponent();

    const headers = screen.getAllByRole('columnheader').map(header => header.textContent);
    expect(headers).toEqual(['Status', 'Name', 'Repository', 'Harness', 'Age', 'Actions']);
    expect(screen.getAllByRole('columnheader').map(header => header.getAttribute('scope'))).toEqual(
      ['col', 'col', 'col', 'col', 'col', 'col'],
    );
    expect(screen.queryByRole('button', { name: /^Open$/ })).toBeNull();
  });

  test('labels the row cells in the same order as the column headers', () => {
    renderComponent();

    const firstDataRow = screen.getAllByRole('row')[1];
    const dataLabels = within(firstDataRow)
      .getAllByRole('cell')
      .map(cell => cell.getAttribute('data-label'));
    expect(dataLabels).toEqual(['Status', 'Name', 'Repository', 'Harness', 'Age', null]);
  });

  test('renders the agent name as the open affordance of every row', () => {
    renderComponent();

    for (const agent of [
      runningAgent,
      stoppedAgent,
      failedAgent,
      startingAgent,
      stoppedAfterFailureAgent,
    ]) {
      const name = agent.metadata.name;
      const row = screen.getByRole('row', { name: new RegExp(name) });
      const nameLink = within(row).getByRole('button', { name });
      fireEvent.click(nameLink);
      expect(mockOnOpen).toHaveBeenCalledWith(agent);
    }
    expect(mockOnOpen).toHaveBeenCalledTimes(5);
  });

  test('renders the status badge of every status', () => {
    renderComponent();

    expect(screen.getByText('Running').closest('.pf-m-success')).toBeInTheDocument();
    expect(screen.getByText('Starting').closest('.pf-m-info')).toBeInTheDocument();
    expect(screen.getByText('Failed').closest('.pf-m-danger')).toBeInTheDocument();
    const stoppedBadge = within(screen.getByRole('row', { name: /agent-empty/ }))
      .getByText('Stopped')
      .closest('.pf-v6-c-label');
    expect(stoppedBadge).toHaveClass('pf-m-purple');
    const failedRow = screen.getByRole('row', { name: /agent-failed/ });
    expect(within(failedRow).getByTestId('agent-status-reason')).toHaveTextContent(
      'The sandbox image could not be pulled',
    );
  });

  test.each([
    ['Running', /agent-git/, 'pf-m-success'],
    ['Starting', /agent-starting/, 'pf-m-info'],
    ['Stopped', /agent-empty/, 'pf-m-purple'],
    ['Failed', /agent-failed/, 'pf-m-danger'],
  ])(
    'renders the %s status badge with its color class, icon, and text',
    (label, rowName, colorClass) => {
      renderComponent();

      const row = screen.getByRole('row', { name: rowName });
      const badge = within(row).getByText(label).closest('.pf-v6-c-label');
      expect(badge).toHaveClass(colorClass);
      expect(badge?.querySelector('.pf-v6-c-label__icon svg')).toBeTruthy();
      expect(badge?.querySelector('.pf-v6-c-label__icon svg')).toHaveAttribute(
        'aria-hidden',
        'true',
      );
      expect(badge).toHaveTextContent(label);
    },
  );

  test('renders the reason of a sandbox stopped after a failure', () => {
    renderComponent();

    const row = screen.getByRole('row', { name: /agent-stopped-after-failure/ });
    // the badge stays the purple Stopped one: the stop must not look like a failure
    const badge = within(row).getByText('Stopped').closest('.pf-v6-c-label');
    expect(badge).toHaveClass('pf-m-purple');
    expect(badge?.querySelector('.pf-v6-c-label__icon svg')).toBeTruthy();
    expect(within(row).getByTestId('agent-status-reason')).toHaveTextContent(
      'The build failed unexpectedly',
    );
  });

  test('renders the repository, harness, and age of every agent', () => {
    // the clock is pinned so the relative age windows are deterministic
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-28T12:00:00Z'));

    renderComponent();

    const runningRow = screen.getByRole('row', { name: /agent-git/ });
    expect(
      within(runningRow).getByText('https://git.example.com/agent/repo.git'),
    ).toBeInTheDocument();
    expect(within(runningRow).getByText('OpenCode')).toBeInTheDocument();
    // a day-old agent renders its relative age: 26 hours fall in the days window
    expect(within(runningRow).getByText('1 day ago')).toBeInTheDocument();

    // an agent older than the relative window of the agents list falls back
    // to the shared absolute formatter
    const oldRow = screen.getByRole('row', { name: /agent-stopped-after-failure/ });
    expect(within(oldRow).getByText('2026-12-15T09:30:00.000Z')).toBeInTheDocument();
    expect(getFormattedDate).toHaveBeenCalledWith(new Date('2026-12-15T09:30:00.000Z').getTime());

    // an empty /sandbox agent carries no repository, provider, or creation
    // timestamp
    const stoppedRow = screen.getByRole('row', { name: /agent-empty/ });
    expect(within(stoppedRow).getAllByText('—')).toHaveLength(3);

    // an unparsable creation timestamp falls back to the empty value instead
    // of reaching the formatter: only the absolute-age agent reaches it
    const startingRow = screen.getByRole('row', { name: /agent-starting/ });
    expect(within(startingRow).getByText('—')).toBeInTheDocument();
    // only the old agent's absolute age text goes through getFormattedDate;
    // the titles use the always-absolute formatDate
    expect(getFormattedDate).toHaveBeenCalledTimes(1);
    expect(getFormattedDate).not.toHaveBeenCalledWith(NaN);
  });

  test('renders a relative age for a recently created agent', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-28T12:00:00Z'));
    runningAgent = {
      ...runningAgent,
      metadata: { ...runningAgent.metadata, creationTimestamp: new Date('2026-12-28T08:00:00Z') },
    };

    renderComponent();

    const runningRow = screen.getByRole('row', { name: /agent-git/ });
    expect(within(runningRow).getByText('4 hours ago')).toBeInTheDocument();
  });

  test('exposes the relative and absolute age to assistive tech', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-28T12:00:00Z'));
    // a fresh agent: its visible age is relative, so the title and the
    // visually-hidden text must carry the always-absolute rendering instead
    // of duplicating "ago" text
    const freshTimestamp = new Date('2026-12-28T11:30:00Z');
    runningAgent = {
      ...runningAgent,
      metadata: { ...runningAgent.metadata, creationTimestamp: freshTimestamp },
    };

    renderComponent();

    const runningRow = screen.getByRole('row', { name: /agent-git/ });
    const age = within(runningRow).getByRole('time');
    expect(age).toHaveAttribute('datetime', freshTimestamp.toISOString());
    expect(age).toHaveAttribute('title', formatAbsoluteDate(freshTimestamp.getTime()));
    expect(age.getAttribute('title')).not.toContain('ago');
    // the accessible content carries both the relative text and the
    // year-bearing absolute from the visually-hidden span
    expect(age).toHaveTextContent('30 minutes ago');
    expect(age).toHaveTextContent(formatAbsoluteDate(freshTimestamp.getTime()));
    const srAbsolute = within(age).getByText(formatAbsoluteDate(freshTimestamp.getTime()));
    expect(srAbsolute).toHaveClass('visuallyHidden');
    expect(srAbsolute).not.toHaveAttribute('aria-hidden');
  });

  test('renders an old absolute age once without a screen-reader duplicate', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-28T12:00:00Z'));

    renderComponent();

    const oldRow = screen.getByRole('row', { name: /agent-stopped-after-failure/ });
    const age = within(oldRow).getByRole('time');
    expect(age.textContent).toBe('2026-12-15T09:30:00.000Z');
    expect(age.querySelector('.visuallyHidden')).toBeNull();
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

    // the running agent can only be stopped or deleted: its Start item is
    // gated off, so Start is clicked on the stopped agent's kebab below.
    // The menu is still open here, so Stop is clicked without reopening it.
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
    fireEvent.click(screen.getByRole('menuitem', { name: 'Start' }));
    expect(mockOnStart).toHaveBeenCalledWith(stoppedAgent);

    fireEvent.click(stoppedKebab());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(mockOnDelete).toHaveBeenCalledWith(stoppedAgent);
  });

  test('disables Start and keeps Stop and Delete available for a running agent in the kebab', () => {
    renderComponent();

    const runningKebab = () =>
      within(screen.getByRole('row', { name: /agent-git/ })).getByRole('button', {
        name: 'Actions for agent-git',
      });
    fireEvent.click(runningKebab());

    expect(screen.getByRole('menuitem', { name: 'Start' })).toBeDisabled();
    expect(screen.getByRole('menuitem', { name: 'Stop' })).toBeEnabled();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeEnabled();
  });

  test('keeps Start and Delete available and disables Stop for a stopped agent in the kebab', () => {
    renderComponent();

    const stoppedKebab = () =>
      within(screen.getByRole('row', { name: /agent-empty/ })).getByRole('button', {
        name: 'Actions for agent-empty',
      });
    fireEvent.click(stoppedKebab());

    expect(screen.getByRole('menuitem', { name: 'Start' })).toBeEnabled();
    expect(screen.getByRole('menuitem', { name: 'Stop' })).toBeDisabled();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeEnabled();
  });

  test('maps the raw provider attribute to the harness display label', () => {
    renderComponent();

    const runningRow = screen.getByRole('row', { name: /agent-git/ });
    expect(within(runningRow).getByText('OpenCode')).toBeInTheDocument();
    expect(within(runningRow).queryByText('opencode')).toBeNull();
  });

  test('renders an unknown provider verbatim in the harness cell', () => {
    runningAgent = {
      ...runningAgent,
      spec: {
        ...runningAgent.spec,
        template: {
          ...runningAgent.spec.template,
          attributes: { [AGENT_SANDBOX_PROVIDER_ATTRIBUTE]: 'some-unknown-provider' },
        },
      },
    } as devfileApi.DevWorkspace;

    renderComponent();

    const runningRow = screen.getByRole('row', { name: /agent-git/ });
    expect(within(runningRow).getByText('some-unknown-provider')).toBeInTheDocument();
  });

  test('widens the Repository column', () => {
    renderComponent();

    const repositoryHeader = screen.getByText('Repository').closest('th');
    expect(repositoryHeader).toBeTruthy();
    // PatternFly carries the Th width prop as a modifier class, not a style
    expect(repositoryHeader?.className).toContain('pf-m-width-25');
  });
});

function getComponent(): React.ReactElement {
  return (
    <AgentsTable
      devworkspaces={[
        runningAgent,
        stoppedAgent,
        failedAgent,
        startingAgent,
        stoppedAfterFailureAgent,
      ]}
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
          [AGENT_SANDBOX_PROVIDER_ATTRIBUTE]: 'opencode',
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

function buildStartingAgent(): devfileApi.DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: {
      name: 'agent-starting',
      namespace: 'user-che',
      uid: 'uid-agent-starting',
      creationTimestamp: new Date('not-a-timestamp'),
    },
    spec: {
      started: true,
      template: {
        attributes: {
          [AGENT_SANDBOX_PROVIDER_ATTRIBUTE]: 'opencode',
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
    status: { phase: 'Starting', devworkspaceId: 'devworkspace-id-agent-starting' },
  } as devfileApi.DevWorkspace;
}

function buildStoppedAfterFailureAgent(): devfileApi.DevWorkspace {
  return {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: {
      name: 'agent-stopped-after-failure',
      namespace: 'user-che',
      uid: 'uid-agent-stopped-after-failure',
      creationTimestamp: new Date('2026-12-15T09:30:00.000Z'),
    },
    spec: {
      started: false,
      template: { components: [] },
    },
    status: {
      phase: 'Stopped',
      devworkspaceId: 'devworkspace-id-agent-stopped-after-failure',
      conditions: [
        {
          type: 'FailedStart',
          status: 'True',
          reason: 'UnknownReason',
          message: 'The build failed unexpectedly',
        },
      ],
    },
  } as devfileApi.DevWorkspace;
}
