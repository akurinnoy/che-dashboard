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

import { AgentSandboxStatus } from '@eclipse-che/common';
import { Nav } from '@patternfly/react-core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import fs from 'fs';
import { createMemoryHistory, MemoryHistory } from 'history';
import path from 'path';
import React from 'react';

import NavigationRecentAgentsList from '@/Layout/Navigation/RecentAgentsList';
import { subscribeAgentSandboxesWatch } from '@/services/agentSpace/agentSandboxesWatch';
import { listAgentSandboxes } from '@/services/backend-client/agentSandboxApi';
import devfileApi from '@/services/devfileApi';
import { DevWorkspaceBuilder } from '@/store/__mocks__/devWorkspaceBuilder';

jest.mock('@/services/backend-client/agentSandboxApi', () => ({
  listAgentSandboxes: jest.fn(),
}));

jest.mock('@/services/agentSpace/agentSandboxesWatch', () => ({
  subscribeAgentSandboxesWatch: jest.fn(),
}));

type WatchChange = (devworkspace: devfileApi.DevWorkspace) => void;
type WatchDelete = (devworkspace: devfileApi.DevWorkspace) => void;

describe('Navigation Recent Agents List', () => {
  const namespace = 'user-che';
  const unsubscribeMock = jest.fn();
  let onWatchChange: WatchChange = () => undefined;
  let onWatchDelete: WatchDelete = () => undefined;
  let history: MemoryHistory;

  beforeEach(() => {
    jest.mocked(listAgentSandboxes).mockReset();
    jest.mocked(listAgentSandboxes).mockResolvedValue([]);
    jest.mocked(subscribeAgentSandboxesWatch).mockReset();
    unsubscribeMock.mockReset();
    jest.mocked(subscribeAgentSandboxesWatch).mockImplementation((_namespace, change, deleted) => {
      onWatchChange = change;
      onWatchDelete = deleted;
      return { unsubscribe: unsubscribeMock };
    });
    history = createMemoryHistory({ initialEntries: ['/agents'] });
  });

  function buildAgent(options: {
    name: string;
    uid: string;
    creationTimestamp: string;
    status: 'Starting' | 'Running' | 'Stopped' | 'Failed';
  }): devfileApi.DevWorkspace {
    const builder = new DevWorkspaceBuilder()
      .withName(options.name)
      .withUID(options.uid)
      .withNamespace(namespace)
      .withMetadata({ creationTimestamp: new Date(options.creationTimestamp) });

    switch (options.status) {
      case 'Running':
        return builder.withSpec({ started: true }).withStatus({ phase: 'Running' }).build();
      case 'Starting':
        return builder.withSpec({ started: true }).withStatus({ phase: 'Starting' }).build();
      case 'Stopped':
        return builder.withSpec({ started: false }).build();
      case 'Failed':
        return builder
          .withSpec({ started: true })
          .withStatus({
            conditions: [{ type: 'FailedStart', status: 'True', message: 'boom' }],
          })
          .build();
    }
  }

  function mockList(agents: devfileApi.DevWorkspace[]): void {
    jest.mocked(listAgentSandboxes).mockResolvedValue(
      agents.map(devWorkspace => ({
        devWorkspace,
        status: { status: AgentSandboxStatus.RUNNING },
      })),
    );
  }

  function renderComponent(
    agents: devfileApi.DevWorkspace[],
    options: { activePath?: string; recentNumber?: number; namespace?: string } = {},
  ): ReturnType<typeof render> {
    mockList(agents);
    return render(
      <Nav>
        <NavigationRecentAgentsList
          activePath={options.activePath ?? '/agents'}
          history={history}
          namespace={options.namespace ?? namespace}
          recentNumber={options.recentNumber ?? 5}
        />
      </Nav>,
    );
  }

  function getAgentLink(name: string): HTMLElement {
    const link = screen
      .getAllByTestId('recent-agent-item')
      .find(item => within(item).queryByText(name) !== null);
    if (!link) {
      throw new Error(`Recent agent item '${name}' not found`);
    }
    return link;
  }

  it('renders the RECENT AGENTS group with agents most-recent first', async () => {
    const agents = [
      buildAgent({
        name: 'agent-old',
        uid: 'uid-old',
        creationTimestamp: '2026-01-01T10:00:00Z',
        status: 'Running',
      }),
      buildAgent({
        name: 'agent-new',
        uid: 'uid-new',
        creationTimestamp: '2026-01-03T10:00:00Z',
        status: 'Running',
      }),
      buildAgent({
        name: 'agent-mid',
        uid: 'uid-mid',
        creationTimestamp: '2026-01-02T10:00:00Z',
        status: 'Running',
      }),
    ];
    renderComponent(agents);

    await waitFor(() => expect(screen.getAllByTestId('recent-agent-item')).toHaveLength(3));

    expect(screen.getByText('RECENT AGENTS')).toBeInTheDocument();
    const items = screen.getAllByTestId('recent-agent-item');
    expect(items[0]).toHaveTextContent('agent-new');
    expect(items[1]).toHaveTextContent('agent-mid');
    expect(items[2]).toHaveTextContent('agent-old');
  });

  it('renders the name in a left-aligned icon+name row with the full name as title', async () => {
    const fullName = 'agent-sandbox-abcde';
    const agents = [
      buildAgent({
        name: fullName,
        uid: 'uid-long',
        creationTimestamp: '2026-01-01T10:00:00Z',
        status: 'Running',
      }),
    ];
    renderComponent(agents);

    await waitFor(() => expect(screen.getAllByTestId('recent-agent-item')).toHaveLength(1));

    const entry = screen.getByTestId('recent-agent-item');
    expect(entry).toHaveClass('agentNavLink');
    expect(entry).toHaveAttribute('title', fullName);

    const icon = within(entry).getByTestId('recent-agent-status-icon');
    expect(icon).toHaveClass('agentNavLinkIcon');

    const name = within(entry).getByText(fullName);
    expect(name).toHaveClass('agentNavLinkName');

    // The icon and name are siblings in that order: one left-aligned unit.
    expect(icon.nextElementSibling).toBe(name);
  });

  it('removes the fixed-width constraint from the agent entry icon and name', () => {
    const cssPath = path.join(__dirname, '..', 'index.module.css');
    const css = fs.readFileSync(cssPath, 'utf-8');
    const iconRule =
      /\.navItem\s+\.agentNavLink\s*>\s*\.agentNavLinkIcon[^{]*\{[^}]*\}/.exec(css)?.[0] ?? '';
    const nameRule =
      /\.navItem\s+\.agentNavLink\s*>\s*\.agentNavLinkName[^{]*\{[^}]*\}/.exec(css)?.[0] ?? '';

    expect(iconRule).toMatch(/flex:\s*0\s+0\s+auto/);
    expect(iconRule).toMatch(/width:\s*auto/);
    expect(nameRule).toMatch(/flex:\s*1\s+1\s+auto/);
    expect(nameRule).toMatch(/width:\s*auto/);
    expect(nameRule).toMatch(/min-width:\s*0/);
  });

  it('caps the entries at the recent number', async () => {
    const agents = [1, 2, 3].map(i =>
      buildAgent({
        name: `agent-${i}`,
        uid: `uid-${i}`,
        creationTimestamp: `2026-01-0${i}T10:00:00Z`,
        status: 'Running',
      }),
    );
    renderComponent(agents, { recentNumber: 2 });

    await waitFor(() => expect(screen.getAllByTestId('recent-agent-item')).toHaveLength(2));
    expect(screen.getAllByTestId('recent-agent-item')[0]).toHaveTextContent('agent-3');
    expect(screen.getAllByTestId('recent-agent-item')[1]).toHaveTextContent('agent-2');
  });

  it('renders the status icon of every agent status', async () => {
    const agents = [
      buildAgent({
        name: 'agent-starting',
        uid: 'uid-starting',
        creationTimestamp: '2026-01-01T10:00:00Z',
        status: 'Starting',
      }),
      buildAgent({
        name: 'agent-running',
        uid: 'uid-running',
        creationTimestamp: '2026-01-02T10:00:00Z',
        status: 'Running',
      }),
      buildAgent({
        name: 'agent-stopped',
        uid: 'uid-stopped',
        creationTimestamp: '2026-01-03T10:00:00Z',
        status: 'Stopped',
      }),
      buildAgent({
        name: 'agent-failed',
        uid: 'uid-failed',
        creationTimestamp: '2026-01-04T10:00:00Z',
        status: 'Failed',
      }),
    ];
    renderComponent(agents);

    await waitFor(() => expect(screen.getAllByTestId('recent-agent-item')).toHaveLength(4));

    const icons = screen.getAllByTestId('recent-agent-status-icon');
    expect(icons.map(icon => icon.getAttribute('data-status'))).toEqual([
      'Failed',
      'Stopped',
      'Running',
      'Starting',
    ]);
    // Running uses the success treatment, Failed the danger treatment.
    expect(icons[2].querySelector('.pf-m-success')).not.toBeNull();
    expect(icons[0].querySelector('.pf-m-danger')).not.toBeNull();
    // Every entry carries a text alternative for the status.
    expect(screen.getByText('Failed')).toHaveClass('pf-v6-screen-reader');
    expect(screen.getByText('Stopped')).toHaveClass('pf-v6-screen-reader');
    expect(screen.getByText('Running')).toHaveClass('pf-v6-screen-reader');
    expect(screen.getByText('Starting')).toHaveClass('pf-v6-screen-reader');
  });

  it('highlights the currently open agent, including on a details tab route', async () => {
    const agents = [
      buildAgent({
        name: 'agent-a',
        uid: 'uid-a',
        creationTimestamp: '2026-01-01T10:00:00Z',
        status: 'Running',
      }),
      buildAgent({
        name: 'agent-b',
        uid: 'uid-b',
        creationTimestamp: '2026-01-02T10:00:00Z',
        status: 'Running',
      }),
    ];
    renderComponent(agents, { activePath: '/agents/user-che/agent-a/events' });

    await waitFor(() => expect(screen.getAllByTestId('recent-agent-item')).toHaveLength(2));

    expect(getAgentLink('agent-a')).toHaveAttribute('aria-current', 'page');
    expect(getAgentLink('agent-b')).not.toHaveAttribute('aria-current');
  });

  it('navigates to the agent details when an entry is clicked', async () => {
    const agents = [
      buildAgent({
        name: 'agent-a',
        uid: 'uid-a',
        creationTimestamp: '2026-01-01T10:00:00Z',
        status: 'Running',
      }),
    ];
    renderComponent(agents);

    await waitFor(() => expect(screen.getAllByTestId('recent-agent-item')).toHaveLength(1));

    fireEvent.click(getAgentLink('agent-a'));

    expect(history.location.pathname).toBe('/agents/user-che/agent-a');
  });

  it('adds and removes entries from the watch', async () => {
    const agentA = buildAgent({
      name: 'agent-a',
      uid: 'uid-a',
      creationTimestamp: '2026-01-01T10:00:00Z',
      status: 'Starting',
    });
    renderComponent([agentA]);
    await waitFor(() => expect(screen.getAllByTestId('recent-agent-item')).toHaveLength(1));

    const agentB = buildAgent({
      name: 'agent-b',
      uid: 'uid-b',
      creationTimestamp: '2026-01-02T10:00:00Z',
      status: 'Running',
    });
    act(() => onWatchChange(agentB));
    await waitFor(() => expect(screen.getAllByTestId('recent-agent-item')).toHaveLength(2));

    act(() => onWatchDelete(agentA));
    await waitFor(() => expect(screen.getAllByTestId('recent-agent-item')).toHaveLength(1));
    expect(screen.getByTestId('recent-agent-item')).toHaveTextContent('agent-b');
  });

  it('does not fetch or watch without a namespace', () => {
    renderComponent([], { namespace: '' });

    expect(listAgentSandboxes).not.toHaveBeenCalled();
    expect(subscribeAgentSandboxesWatch).not.toHaveBeenCalled();
    expect(screen.getByText('RECENT AGENTS')).toBeInTheDocument();
  });

  it('unsubscribes from the watch on unmount', async () => {
    const agents = [
      buildAgent({
        name: 'agent-a',
        uid: 'uid-a',
        creationTimestamp: '2026-01-01T10:00:00Z',
        status: 'Running',
      }),
    ];
    const { unmount } = renderComponent(agents);
    await waitFor(() => expect(screen.getAllByTestId('recent-agent-item')).toHaveLength(1));

    unmount();

    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
  });
});
