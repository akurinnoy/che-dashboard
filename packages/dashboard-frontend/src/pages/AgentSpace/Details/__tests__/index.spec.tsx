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

import {
  AGENT_SANDBOX_PROVIDER_ATTRIBUTE,
  AGENT_SANDBOX_WORKLOAD_KIND,
  AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE,
  api,
} from '@eclipse-che/common';
import { CoreV1Event } from '@kubernetes/client-node';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import React from 'react';
import { Provider } from 'react-redux';
import { MemoryRouter, NavigateFunction } from 'react-router-dom';

import AgentSpaceDetails, { DEFAULT_POLICY } from '@/pages/AgentSpace/Details';
import { isSandboxRequestable } from '@/pages/AgentSpace/Details/guards';
import { ROUTE } from '@/Routes';
import { subscribeAgentSandboxWatch } from '@/services/agentSpace/agentSandboxWatch';
import {
  deleteAgentSandbox,
  getAgentSandbox,
  startAgentSandbox,
  stopAgentSandbox,
} from '@/services/backend-client/agentSandboxApi';
import { fetchEvents } from '@/services/backend-client/eventsApi';
import devfileApi from '@/services/devfileApi';
import { getFormattedDate } from '@/services/helpers/dates';
import { che } from '@/services/models';
import { MockStoreBuilder } from '@/store/__mocks__/mockStore';

jest.mock('@/services/backend-client/agentSandboxApi', () => ({
  deleteAgentSandbox: jest.fn(),
  getAgentSandbox: jest.fn(),
  startAgentSandbox: jest.fn(),
  stopAgentSandbox: jest.fn(),
}));

jest.mock('@/services/backend-client/eventsApi', () => ({
  fetchEvents: jest.fn(),
}));

jest.mock('@/pages/AgentSpace/Details/guards', () => ({
  isSandboxRequestable: jest.fn(() => true),
}));

const unsubscribeMock = jest.fn();

jest.mock('@/services/agentSpace/agentSandboxWatch', () => ({
  subscribeAgentSandboxWatch: jest.fn(() => ({ unsubscribe: unsubscribeMock })),
}));

/**
 * Mount / unmount events of the terminal stubs, in order. The details page
 * must open an exec session only while the matching tab is active, so the
 * stub records its lifecycle instead of relying on DOM visibility.
 */
const mockTerminalLifecycle: { phase: 'mount' | 'unmount'; command: string }[] = [];

jest.mock('@/components/AgentSpace/SandboxTerminal', () => {
  const SandboxTerminalStub = (props: {
    command: string;
    namespace: string;
    agentName: string;
  }) => {
    const { command } = props;
    React.useEffect(() => {
      mockTerminalLifecycle.push({ phase: 'mount', command });
      return () => {
        mockTerminalLifecycle.push({ phase: 'unmount', command });
      };
    }, [command]);
    return (
      <div
        data-testid="sandbox-terminal-stub"
        data-command={command}
        data-namespace={props.namespace}
        data-agent-name={props.agentName}
      />
    );
  };
  return {
    __esModule: true,
    default: SandboxTerminalStub,
  };
});

describe('AgentSpaceDetails', () => {
  const namespace = 'user-che';
  const agentName = 'agent-sandbox';
  const creationTimestamp = '2026-12-01T10:00:00.000Z';
  const expectedCreationTime = getFormattedDate(new Date(creationTimestamp).getTime());
  const repositoryUrl = 'https://github.com/example/repo.git';
  const providerName = 'opencode';
  const harnessLabel = 'OpenCode';
  const image = 'quay.io/rh-agent/agent-sandbox@sha256:abc123';
  const defaultNamespaces: che.KubernetesNamespace[] = [
    { name: namespace, attributes: { default: 'true', phase: 'Active' } },
  ];

  const navigateMock = jest.fn();

  beforeEach(() => {
    mockTerminalLifecycle.length = 0;
    navigateMock.mockClear();
    jest.mocked(isSandboxRequestable).mockReturnValue(true);
    jest.mocked(subscribeAgentSandboxWatch).mockClear();
    jest.mocked(subscribeAgentSandboxWatch).mockReturnValue({ unsubscribe: unsubscribeMock });
    unsubscribeMock.mockClear();
    jest.mocked(getAgentSandbox).mockReset();
    jest.mocked(getAgentSandbox).mockResolvedValue(buildDevWorkspace());
    jest.mocked(startAgentSandbox).mockReset();
    jest.mocked(stopAgentSandbox).mockReset();
    jest.mocked(deleteAgentSandbox).mockReset();
    jest.mocked(fetchEvents).mockReset();
    jest.mocked(fetchEvents).mockResolvedValue(buildEventList([buildAgentEvent()]));
  });

  it('should watch and fetch the agent sandbox', async () => {
    renderComponent(true);

    expect(subscribeAgentSandboxWatch).toHaveBeenCalledTimes(1);
    expect(subscribeAgentSandboxWatch).toHaveBeenCalledWith(
      namespace,
      agentName,
      expect.any(Function),
      expect.any(Function),
    );
    expect(getAgentSandbox).toHaveBeenCalledTimes(1);
    expect(getAgentSandbox).toHaveBeenCalledWith(namespace, agentName);
    expect(screen.queryByTestId('agent-details-stale')).toBeNull();
  });

  it('should render the compact header with the mapped status badge after a successful fetch', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(agentName);
    expect(screen.queryByTestId('agent-status-reason')).toBeNull();
  });

  it('should render the status badge inline with the agent name', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    const heading = screen.getByRole('heading', { level: 1 });
    const badge = screen.getByTestId('agent-details-status-badge');
    expect(heading.parentElement).toBe(badge.parentElement);
    expect(heading.parentElement).toHaveClass('headerTitle');
  });

  it('should render the Stopped header badge with the shared purple moon treatment', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStoppedDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Stopped'),
    );

    const badge = screen.getByTestId('agent-details-status-badge');
    expect(badge).toHaveClass('pf-m-purple');
    expect(badge.querySelector('.pf-v6-c-label__icon svg')).toBeTruthy();
  });

  // Source-pin: jsdom does not apply CSS modules, so this asserts the rule
  // text, not layout behavior — accepted as a pin.
  it('should let the inline header row wrap for long agent names', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'index.module.css'), 'utf-8');
    const headerRule = /\.headerTitle\s*\{[^}]*\}/.exec(css)?.[0] ?? '';

    expect(headerRule).toContain('flex-wrap: wrap');
  });

  it('should show the failure reason under the badge when the status has a reason', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildFailedDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Failed'),
    );
    expect(screen.getByTestId('agent-status-reason')).toHaveTextContent(
      'The agent sandbox did not become ready in time and the start timed out. Start the agent again or contact the administrator.',
    );
  });

  it('should render the four tabs with Overview active by default', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Events' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Terminal' })).toHaveAttribute('aria-selected', 'false');
  });

  it('should select the Agent tab when the sandbox is starting on load', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );

    expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'false');
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('should select the Agent tab when a stopped sandbox starts', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStoppedDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Stopped'),
    );
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildStartingDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true'),
    );
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'false');
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('should keep the current tab when a running sandbox reports a transient Starting status', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildStartingDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'false');
  });

  it('should return to Overview and open no terminal when Starting becomes Running without interaction', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true'),
    );

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    );
    expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.queryByTestId('sandbox-terminal-stub')).toBeNull();
    expect(mockTerminalLifecycle).toHaveLength(0);
  });

  it('should return to Overview and open no terminal when Starting becomes Failed without interaction', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true'),
    );

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildFailedDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    );
    expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.queryByTestId('sandbox-terminal-stub')).toBeNull();
    expect(mockTerminalLifecycle).toHaveLength(0);
  });

  it('should evaluate the Starting auto-select against the latest queued status', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStoppedDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Stopped'),
    );

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      // both updates are batched: the second must see Running as the
      // previous status, not the stale Stopped this.state
      watchCallback(buildDevWorkspace());
      watchCallback(buildStartingDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'false');
  });

  it('should not pin the Agent tab when the active tab is re-clicked during Starting', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true'),
    );

    // PF6 Tabs fires onSelect even for the active tab
    fireEvent.click(screen.getByRole('tab', { name: 'Agent' }));
    expect(navigateMock).not.toHaveBeenCalled();

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    );
    expect(screen.queryByTestId('sandbox-terminal-stub')).toBeNull();
  });

  it('should keep a tab the user selects while the sandbox is starting', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true'),
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Events' }));
    expect(screen.getByRole('tab', { name: 'Events' })).toHaveAttribute('aria-selected', 'true');

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildStartingDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );
    expect(screen.getByRole('tab', { name: 'Events' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'false');
  });

  it('should reset tab automation and re-watch when navigating to another agent', async () => {
    const store = buildStore(true, true);
    const view = render(buildComponent(store, navigateMock, namespace, agentName, undefined));

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Events' }));
    expect(screen.getByRole('tab', { name: 'Events' })).toHaveAttribute('aria-selected', 'true');

    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace('agent-b'));
    view.rerender(buildComponent(store, navigateMock, namespace, 'agent-b', undefined));

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true'),
    );
    expect(subscribeAgentSandboxWatch).toHaveBeenLastCalledWith(
      namespace,
      'agent-b',
      expect.any(Function),
      expect.any(Function),
    );

    const watchCalls = jest.mocked(subscribeAgentSandboxWatch).mock.calls;
    const watchCallback = watchCalls[watchCalls.length - 1][2];
    act(() => {
      watchCallback(buildStartingDevWorkspace('agent-b'));
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );
    expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true');
  });

  it('should discard a late response from the previously viewed agent', async () => {
    let resolveAgentA!: (devworkspace: devfileApi.DevWorkspace) => void;
    jest.mocked(getAgentSandbox).mockReturnValueOnce(
      new Promise<devfileApi.DevWorkspace>(resolve => {
        resolveAgentA = resolve;
      }),
    );
    jest.mocked(getAgentSandbox).mockResolvedValueOnce(buildStartingDevWorkspace('agent-b'));

    const store = buildStore(true, true);
    const view = render(buildComponent(store, navigateMock, namespace, agentName, undefined));
    const agentAWatchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];

    view.rerender(buildComponent(store, navigateMock, namespace, 'agent-b', undefined));

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );
    expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('agent-b');

    // the previous agent's fetch resolves late: it must not clobber B
    await act(async () => {
      resolveAgentA(buildDevWorkspace());
    });

    expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting');
    expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('agent-b');

    // the previous agent's watch callback is stale too: it must be ignored
    act(() => {
      agentAWatchCallback(buildDevWorkspace());
    });

    expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting');
    expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('agent-b');
  });

  it('should close the delete confirmation when navigating to another agent', async () => {
    const store = buildStore(true, true);
    const view = render(buildComponent(store, navigateMock, namespace, agentName, undefined));

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('dialog', { name: 'Delete agent?' })).toBeInTheDocument();

    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace('agent-b'));
    view.rerender(buildComponent(store, navigateMock, namespace, 'agent-b', undefined));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('should discard an in-flight start resolution from the previously viewed agent', async () => {
    let resolveStart!: (devworkspace: devfileApi.DevWorkspace) => void;
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStoppedDevWorkspace());
    jest.mocked(startAgentSandbox).mockReturnValue(
      new Promise<devfileApi.DevWorkspace>(resolve => {
        resolveStart = resolve;
      }),
    );

    const store = buildStore(true, true);
    const view = render(buildComponent(store, navigateMock, namespace, agentName, undefined));

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Stopped'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Start agent?' })).getByRole('button', {
        name: 'Confirm',
      }),
    );
    await waitFor(() => expect(startAgentSandbox).toHaveBeenCalledWith(namespace, agentName));

    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace('agent-b'));
    view.rerender(buildComponent(store, navigateMock, namespace, 'agent-b', undefined));
    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );

    await act(async () => {
      resolveStart(buildDevWorkspace());
    });

    expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('agent-b');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('should not navigate away when an in-flight delete resolves after switching agents', async () => {
    let resolveDelete!: () => void;
    jest.mocked(deleteAgentSandbox).mockReturnValue(
      new Promise<void>(resolve => {
        resolveDelete = resolve;
      }),
    );

    const store = buildStore(true, true);
    const view = render(buildComponent(store, navigateMock, namespace, agentName, undefined));

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Delete agent?' })).getByRole('button', {
        name: 'Delete',
      }),
    );
    await waitFor(() =>
      expect(deleteAgentSandbox).toHaveBeenCalledWith(namespace, agentName, false),
    );

    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace('agent-b'));
    view.rerender(buildComponent(store, navigateMock, namespace, 'agent-b', undefined));
    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );

    await act(async () => {
      resolveDelete();
    });

    expect(navigateMock).not.toHaveBeenCalledWith(ROUTE.AGENT_SPACE_LIST);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('agent-b');
  });

  it('should keep a deep-linked tab on a Starting refresh and apply the default precedence on Back', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace());
    const store = buildStore(true, true);
    const view = render(buildComponent(store, navigateMock, namespace, agentName, 'events'));

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );
    expect(screen.getByRole('tab', { name: 'Events' })).toHaveAttribute('aria-selected', 'true');

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildStartingDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Events' })).toHaveAttribute('aria-selected', 'true'),
    );

    // browser Back to the bare route: no routed tab, no user click, so the
    // Starting auto-select applies again
    view.rerender(buildComponent(store, navigateMock, namespace, agentName, undefined));

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true'),
    );
    expect(screen.getByRole('tab', { name: 'Events' })).toHaveAttribute('aria-selected', 'false');
  });

  it('should render the tabs in the approved order', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
      'Agent',
      'Overview',
      'Events',
      'Terminal',
    ]);
  });

  it('should render the breadcrumb with a real agents link and the current agent', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    const breadcrumb = screen.getByTestId('agent-details-breadcrumb');
    const agentsLink = within(breadcrumb).getByRole('link', { name: 'Agents' });
    expect(agentsLink).toHaveAttribute('href', ROUTE.AGENT_SPACE_LIST);

    const current = within(breadcrumb).getByText(agentName);
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current).toHaveClass('pf-m-current');
    expect(current).toHaveClass('currentCrumb');
  });

  // Source-pin: jsdom does not apply CSS modules, so this asserts the rule
  // text, not layout behavior — accepted as a pin.
  it('should render the current breadcrumb item bold', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'index.module.css'), 'utf-8');
    const currentRule = /\.currentCrumb\s*\{[^}]*\}/.exec(css)?.[0] ?? '';

    expect(currentRule).toContain('font-weight: var(--pf-t--global--font--weight--body--bold)');
  });

  it('should style the Delete button as an outlined danger button', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    const deleteButton = screen.getByTestId('agent-details-delete-button');
    // PatternFly v6 renders an outlined danger button as the secondary variant
    // with danger styling: no outline prop exists on Button
    expect(deleteButton.className).toContain('pf-m-secondary');
    expect(deleteButton.className).toContain('pf-m-danger');
    expect(deleteButton.querySelector('svg')).toBeTruthy();
  });

  it('should render the read-only overview entries', async () => {
    renderComponent(true);

    await waitFor(() => expect(screen.getByText(repositoryUrl)).toBeInTheDocument());

    expect(screen.getByText('Repository')).toBeInTheDocument();
    expect(screen.getByText('Harness')).toBeInTheDocument();
    expect(screen.getByText('Sandbox name')).toBeInTheDocument();
    expect(screen.getByText('Image digest')).toBeInTheDocument();
    expect(screen.getByText('Policy')).toBeInTheDocument();
    expect(screen.getByText('Creation time')).toBeInTheDocument();
    expect(screen.getByText(harnessLabel)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(agentName);
    const overviewTab = screen.getByRole('tabpanel', { name: 'Overview' });
    expect(within(overviewTab).getAllByText(agentName)).toHaveLength(1);
    expect(screen.getByText(image)).toBeInTheDocument();
    expect(screen.getByText('Default (not configurable)')).toBeInTheDocument();
    expect(screen.getByText(/admin-owned/)).toBeInTheDocument();
    expect(screen.getByText(expectedCreationTime)).toBeInTheDocument();
  });

  it('should render the image digest as a wrapping code element', async () => {
    renderComponent(true);

    await waitFor(() => expect(screen.getByText(image)).toBeInTheDocument());

    const digest = screen.getByText(image);
    expect(digest.tagName).toBe('CODE');
    expect(digest).toHaveClass('imageDigest');
  });

  it('should render a missing image digest as a plain placeholder', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue({
      ...buildStartingDevWorkspace(),
      spec: { started: false, template: { components: [] } },
    } as devfileApi.DevWorkspace);

    renderComponent(true);

    await waitFor(() => expect(screen.getByText('Image digest')).toBeInTheDocument());

    const group = screen.getByText('Image digest').closest('div');
    expect(group).toBeTruthy();
    const placeholder = within(group as HTMLElement).getByText('—');
    expect(placeholder.tagName).not.toBe('CODE');
  });

  it('should render the honest policy value from the exported constant', async () => {
    renderComponent(true);

    await waitFor(() => expect(screen.getByText('Policy')).toBeInTheDocument());

    expect(DEFAULT_POLICY).toBe('Default (not configurable)');
    expect(screen.getByTestId('agent-policy-value')).toHaveTextContent(
      'Default (not configurable)',
    );
    expect(screen.getByText(/admin-owned/)).toBeInTheDocument();
  });

  it('should render the fallback dash for a missing overview value', async () => {
    // a starting agent renders the creating-sandbox panel instead of the
    // overview, so the dash fallback is exercised on a stopped sandbox
    jest.mocked(getAgentSandbox).mockResolvedValue({
      ...buildStartingDevWorkspace(),
      spec: { started: false, template: { components: [] } },
    } as devfileApi.DevWorkspace);

    renderComponent(true);

    await waitFor(() => expect(screen.getByText(/Sandbox name/)).toBeInTheDocument());

    const descriptionList = screen.getByText('Repository').closest('dl');
    expect(descriptionList).toBeTruthy();
    const list = within(descriptionList as HTMLElement);
    expect(list.getAllByText('—')).toHaveLength(4);
    for (const term of ['Repository', 'Harness', 'Image digest', 'Creation time']) {
      const group = list.getByText(term).closest('div');
      expect(group).toBeTruthy();
      expect(within(group as HTMLElement).getByText('—')).toBeInTheDocument();
    }
  });

  it('should keep the events tab content while the agent is starting', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Events' }));

    const eventsPanel = screen.getByRole('tabpanel', { name: 'Events' });
    await waitFor(() =>
      expect(within(eventsPanel).getByText('The agent sandbox started.')).toBeInTheDocument(),
    );
  });

  it('should show the creating-sandbox panel while the agent is starting', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );

    const panel = screen.getByTestId('agent-starting-panel');
    expect(panel).toBeInTheDocument();
    expect(panel.querySelector('svg')).toBeTruthy();
    expect(screen.getByTestId('agent-starting-headline')).toHaveTextContent(
      'Creating OpenShell sandbox',
    );
    expect(screen.getByTestId('agent-starting-progress')).toHaveTextContent(
      `Creating OpenShell sandbox ${agentName} via gateway...`,
    );
    expect(screen.queryByText('Repository')).toBeNull();
  });

  it('should center the starting panel as a column with the spinner above the copy', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );

    const panel = screen.getByTestId('agent-starting-panel');
    expect(panel).toHaveClass('startingPanel');
    expect(panel).toHaveAttribute('role', 'status');

    const [spinner, headline, progress] = Array.from(panel.children);
    expect(spinner).toHaveClass('pf-v6-c-spinner');
    expect(spinner).toHaveAttribute('aria-hidden', 'true');
    expect(headline).toBe(screen.getByTestId('agent-starting-headline'));
    expect(progress).toBe(screen.getByTestId('agent-starting-progress'));
  });

  // Source-pin: jsdom does not apply CSS modules, so this asserts the rule
  // text, not layout behavior — accepted as a pin.
  it('should center the starting panel content in the stylesheet', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'index.module.css'), 'utf-8');
    const panelRule = /\.startingPanel\s*\{[^}]*\}/.exec(css)?.[0] ?? '';

    expect(panelRule).toContain('display: flex');
    expect(panelRule).toContain('flex-direction: column');
    expect(panelRule).toContain('align-items: center');
    expect(panelRule).toContain('justify-content: center');
    expect(panelRule).toContain('min-height');
  });

  it('should expose the starting panel as a status live region', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );

    const panel = screen.getByTestId('agent-starting-panel');
    expect(panel).toHaveAttribute('role', 'status');
    expect(within(panel).getByTestId('agent-starting-headline')).toHaveTextContent(
      'Creating OpenShell sandbox',
    );
    expect(within(panel).getByTestId('agent-starting-progress')).toHaveTextContent(
      `Creating OpenShell sandbox ${agentName} via gateway...`,
    );
  });

  it('should switch to the tab locations of the Events, Agent, and Terminal tabs without extra api calls', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Events' }));
    expect(navigateMock).toHaveBeenCalledWith(`/agents/${namespace}/${agentName}/events`);
    await waitFor(() => expect(screen.getByText('The agent sandbox started.')).toBeInTheDocument());
    expect(screen.getByRole('tabpanel', { name: 'Events' })).toBeVisible();
    expect(screen.getByText('Repository')).not.toBeVisible();
    expect(jest.mocked(fetchEvents)).toHaveBeenCalledWith(namespace);

    fireEvent.click(screen.getByRole('tab', { name: 'Agent' }));
    expect(navigateMock).toHaveBeenCalledWith(`/agents/${namespace}/${agentName}/agent`);
    const agentPanel = screen.getByRole('tabpanel', { name: 'Agent' });
    expect(agentPanel).toBeVisible();
    expect(within(agentPanel).getByTestId('sandbox-terminal-stub')).toHaveAttribute(
      'data-command',
      'agent',
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Terminal' }));
    expect(navigateMock).toHaveBeenCalledWith(`/agents/${namespace}/${agentName}/terminal`);
    const terminalPanel = screen.getByRole('tabpanel', { name: 'Terminal' });
    expect(terminalPanel).toBeVisible();
    expect(within(terminalPanel).getByTestId('sandbox-terminal-stub')).toHaveAttribute(
      'data-command',
      'shell',
    );

    expect(screen.queryByTestId('agent-tab-placeholder')).toBeNull();
    expect(screen.queryByTestId('terminal-tab-placeholder')).toBeNull();

    expect(getAgentSandbox).toHaveBeenCalledTimes(1);
    // once before the sandbox is loaded, and once more when the devworkspace uid is known
    expect(jest.mocked(fetchEvents)).toHaveBeenCalledTimes(2);
  });

  it('should prefer the route tab id over the default tab', async () => {
    renderComponent(true, navigateMock, namespace, 'terminal');

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Terminal' })).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    );
    const terminalPanel = screen.getByRole('tabpanel', { name: 'Terminal' });
    expect(terminalPanel).toBeVisible();
    const terminalStub = within(terminalPanel).getByTestId('sandbox-terminal-stub');
    expect(terminalStub).toHaveAttribute('data-command', 'shell');
    expect(terminalStub).toHaveAttribute('data-namespace', namespace);
    expect(terminalStub).toHaveAttribute('data-agent-name', agentName);
  });

  it('should show a loading state instead of the terminal while the routed agent tab has no status', async () => {
    let resolveFetch!: (devworkspace: devfileApi.DevWorkspace) => void;
    jest.mocked(getAgentSandbox).mockReturnValue(
      new Promise<devfileApi.DevWorkspace>(resolve => {
        resolveFetch = resolve;
      }),
    );

    renderComponent(true, navigateMock, namespace, 'agent');

    expect(screen.getByTestId('agent-terminal-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('sandbox-terminal-stub')).toBeNull();

    await act(async () => {
      resolveFetch(buildStartingDevWorkspace());
    });

    await waitFor(() => expect(screen.getByTestId('agent-starting-panel')).toBeInTheDocument());
    expect(screen.queryByTestId('agent-terminal-loading')).toBeNull();
    expect(screen.queryByTestId('sandbox-terminal-stub')).toBeNull();
  });

  it.each(['agent', 'terminal'])(
    'should show a load failure instead of the terminal when the routed %s tab fetch fails',
    async tabId => {
      jest
        .mocked(getAgentSandbox)
        .mockRejectedValue(new Error('Failed to fetch the agent sandbox.'));

      renderComponent(true, navigateMock, namespace, tabId);

      await waitFor(() => expect(screen.getByTestId('agent-terminal-error')).toBeInTheDocument());
      expect(screen.queryByTestId('agent-terminal-loading')).toBeNull();
      expect(screen.queryByTestId('sandbox-terminal-stub')).toBeNull();
    },
  );

  it('should mount a terminal only while its tab is active', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    // loading the page on the Overview tab starts no terminal session
    expect(mockTerminalLifecycle).toHaveLength(0);
    expect(screen.queryByTestId('sandbox-terminal-stub')).toBeNull();

    // opening the Agent tab mounts only the agent terminal
    fireEvent.click(screen.getByRole('tab', { name: 'Agent' }));
    expect(mockTerminalLifecycle).toEqual([{ phase: 'mount', command: 'agent' }]);
    const agentPanel = screen.getByRole('tabpanel', { name: 'Agent' });
    const agentStub = within(agentPanel).getByTestId('sandbox-terminal-stub');
    expect(agentStub).toHaveAttribute('data-namespace', namespace);
    expect(agentStub).toHaveAttribute('data-agent-name', agentName);

    // switching to the Terminal tab closes the agent session and starts the shell one
    fireEvent.click(screen.getByRole('tab', { name: 'Terminal' }));
    expect(mockTerminalLifecycle).toEqual([
      { phase: 'mount', command: 'agent' },
      { phase: 'unmount', command: 'agent' },
      { phase: 'mount', command: 'shell' },
    ]);

    // leaving the interactive tabs closes the shell session too
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(mockTerminalLifecycle).toEqual([
      { phase: 'mount', command: 'agent' },
      { phase: 'unmount', command: 'agent' },
      { phase: 'mount', command: 'shell' },
      { phase: 'unmount', command: 'shell' },
    ]);
    expect(screen.queryByTestId('sandbox-terminal-stub')).toBeNull();
  });

  it('should fall back to the Overview tab for an unknown route tab id', async () => {
    renderComponent(true, navigateMock, namespace, 'unknown-tab');

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
        'aria-selected',
        'true',
      ),
    );
  });

  it('should treat an unknown route tab id as the bare route for tab automation', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace());

    renderComponent(true, navigateMock, namespace, 'bogus');

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Starting'),
    );
    expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true');
  });

  it('should keep a routed tab when Starting becomes Running', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStartingDevWorkspace());

    renderComponent(true, navigateMock, namespace, 'events');

    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Events' })).toHaveAttribute('aria-selected', 'true'),
    );

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );
    expect(screen.getByRole('tab', { name: 'Events' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByTestId('sandbox-terminal-stub')).toBeNull();
  });

  it('should show the live status delivered by the watch', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStoppedDevWorkspace());
    renderComponent(true);

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );
  });

  it('should unsubscribe from the watch on unmount', () => {
    const { unmount } = renderComponent(true);

    unmount();

    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
  });

  it('should show an error alert when fetching the agent sandbox fails', async () => {
    jest.mocked(getAgentSandbox).mockRejectedValue(new Error('Failed to fetch the agent sandbox.'));

    renderComponent(true);

    await waitFor(() => expect(screen.getByTestId('agent-details-error')).toBeTruthy());
    expect(screen.getByTestId('agent-details-error')).toHaveTextContent(
      'Failed to fetch the agent sandbox.',
    );
    // the fetch failed, so no DevWorkspace is loaded and every action is an
    // inert no-op: the unknown-state guard disables all three
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
  });

  it('should gate the action buttons on the derived status while the sandbox loads', async () => {
    let resolveFetch: (devworkspace: devfileApi.DevWorkspace) => void = () => undefined;
    jest.mocked(getAgentSandbox).mockReturnValue(
      new Promise<devfileApi.DevWorkspace>(resolve => {
        resolveFetch = resolve;
      }),
    );

    renderComponent(true);

    // without a loaded DevWorkspace every action is an inert no-op, so the
    // unknown-state guard disables all three regardless of the derived status
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();

    await act(async () => {
      resolveFetch(buildDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );
    // a running agent offers Stop + Delete only: Start is absent, not disabled
    expect(screen.queryByTestId('agent-details-start-button')).toBeNull();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
  });

  it.each([
    ['Stopped', buildStoppedDevWorkspace, true, false],
    ['Failed', buildFailedDevWorkspace, true, false],
    ['Starting', buildStartingDevWorkspace, false, true],
    ['Running', buildDevWorkspace, false, true],
  ])(
    'should gate the header actions on the %s status',
    async (_label, buildFixture, startVisible, stopEnabled) => {
      jest.mocked(getAgentSandbox).mockResolvedValue(buildFixture());

      renderComponent(true);

      await waitFor(() =>
        expect(screen.getByTestId('agent-details-status-badge')).toBeInTheDocument(),
      );

      if (startVisible) {
        expect(screen.getByTestId('agent-details-start-button')).toBeEnabled();
      } else {
        expect(screen.queryByTestId('agent-details-start-button')).toBeNull();
      }
      if (stopEnabled) {
        expect(screen.getByTestId('agent-details-stop-button')).toBeEnabled();
      } else {
        expect(screen.getByTestId('agent-details-stop-button')).toBeDisabled();
      }
      expect(screen.getByTestId('agent-details-delete-button')).toBeEnabled();
    },
  );

  it('should not open a confirmation dialog from a disabled header action', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStoppedDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Stopped'),
    );

    const stopButton = screen.getByRole('button', { name: 'Stop' });
    expect(stopButton).toBeDisabled();
    fireEvent.click(stopButton);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('should not open the start/stop dialog when the guard refuses', async () => {
    jest.mocked(isSandboxRequestable).mockReturnValue(false);

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('should not open the delete dialog when the guard refuses', async () => {
    jest.mocked(isSandboxRequestable).mockReturnValue(false);

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('should ignore the fetch result when the watch already delivered an update', async () => {
    let resolveFetch: (devworkspace: devfileApi.DevWorkspace) => void = () => undefined;
    jest.mocked(getAgentSandbox).mockReturnValue(
      new Promise<devfileApi.DevWorkspace>(resolve => {
        resolveFetch = resolve;
      }),
    );

    renderComponent(true);

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    await act(async () => {
      resolveFetch(buildStoppedDevWorkspace());
    });

    expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running');
  });

  it('should replace the fetch error with the status when the watch delivers an update', async () => {
    jest.mocked(getAgentSandbox).mockRejectedValue(new Error('Failed to fetch the agent sandbox.'));

    renderComponent(true);

    await waitFor(() => expect(screen.getByTestId('agent-details-error')).toBeTruthy());

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );
    expect(screen.queryByTestId('agent-details-error')).toBeNull();
  });

  it('should show the tombstone state and stop rendering the details when the watch reports the deletion', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    const watchDeletedCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][3];
    act(() => {
      watchDeletedCallback(buildDevWorkspace());
    });

    await waitFor(() => expect(screen.getByTestId('agent-details-deleted')).toBeInTheDocument());
    expect(screen.getByTestId('agent-details-deleted')).toHaveTextContent(agentName);
    expect(screen.queryByTestId('agent-details-status-badge')).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Overview' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /back to agents/i }));
    expect(navigateMock).toHaveBeenCalledWith(ROUTE.AGENT_SPACE_LIST);
  });

  it('should warn about stale content when the route namespace is not the default one', async () => {
    renderComponent(true, navigateMock, 'other-ns');

    expect(getAgentSandbox).toHaveBeenCalledWith('other-ns', agentName);
    expect(subscribeAgentSandboxWatch).toHaveBeenCalledWith(
      'other-ns',
      agentName,
      expect.any(Function),
      expect.any(Function),
    );

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-stale')).toHaveTextContent(/live updates/i),
    );
  });

  it('should not warn about stale content before the default namespace is known', async () => {
    renderComponent(true, navigateMock, namespace, undefined, false);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );
    expect(screen.queryByTestId('agent-details-stale')).toBeNull();
  });

  it('should stop the agent after confirmation and update the badge without a reload', async () => {
    jest.mocked(stopAgentSandbox).mockResolvedValue(buildStoppedDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    const dialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    expect(within(dialog).getByText(new RegExp(agentName))).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(stopAgentSandbox).toHaveBeenCalledWith(namespace, agentName));
    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Stopped'),
    );
    expect(getAgentSandbox).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('should start the agent after confirmation and update the badge without a reload', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStoppedDevWorkspace());
    jest.mocked(startAgentSandbox).mockResolvedValue(buildDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Stopped'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    const dialog = screen.getByRole('dialog', { name: 'Start agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(startAgentSandbox).toHaveBeenCalledWith(namespace, agentName));
    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );
    expect(getAgentSandbox).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('should select the Agent tab when the start action returns a Starting sandbox', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStoppedDevWorkspace());
    jest.mocked(startAgentSandbox).mockResolvedValue(buildStartingDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Stopped'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    const dialog = screen.getByRole('dialog', { name: 'Start agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(startAgentSandbox).toHaveBeenCalledWith(namespace, agentName));
    await waitFor(() =>
      expect(screen.getByRole('tab', { name: 'Agent' })).toHaveAttribute('aria-selected', 'true'),
    );
  });

  it('should not start when the status flips to Running while the dialog is open', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStoppedDevWorkspace());

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Stopped'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(screen.getByRole('dialog', { name: 'Start agent?' })).toBeInTheDocument();

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Start agent?' })).getByRole('button', {
        name: 'Confirm',
      }),
    );

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(startAgentSandbox).not.toHaveBeenCalled();
  });

  it('should not stop when the status flips to Stopped while the dialog is open', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.getByRole('dialog', { name: 'Stop agent?' })).toBeInTheDocument();

    const watchCallback = jest.mocked(subscribeAgentSandboxWatch).mock.calls[0][2];
    act(() => {
      watchCallback(buildStoppedDevWorkspace());
    });

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Stopped'),
    );

    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Stop agent?' })).getByRole('button', {
        name: 'Confirm',
      }),
    );

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(stopAgentSandbox).not.toHaveBeenCalled();
  });

  it('should not delete when the guard refuses at confirm time', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('dialog', { name: 'Delete agent?' })).toBeInTheDocument();

    jest.mocked(isSandboxRequestable).mockReturnValue(false);
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Delete agent?' })).getByRole('button', {
        name: 'Delete',
      }),
    );

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(deleteAgentSandbox).not.toHaveBeenCalled();
  });

  it('should show the failure in the alert and keep the page when the stop confirmation fails', async () => {
    jest
      .mocked(stopAgentSandbox)
      .mockRejectedValue(new Error(`Failed to stop the agent sandbox '${agentName}'. boom`));

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    const dialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(stopAgentSandbox).toHaveBeenCalledWith(namespace, agentName));
    await waitFor(() => expect(screen.getByTestId('agent-details-error')).toBeInTheDocument());
    expect(screen.getByTestId('agent-details-error')).toHaveTextContent(
      `Failed to stop the agent sandbox '${agentName}'. boom`,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running');
    expect(getAgentSandbox).toHaveBeenCalledTimes(1);
  });

  it('should show the failure in the alert and keep the page when the start confirmation fails', async () => {
    jest.mocked(getAgentSandbox).mockResolvedValue(buildStoppedDevWorkspace());
    jest
      .mocked(startAgentSandbox)
      .mockRejectedValue(new Error(`Failed to start the agent sandbox '${agentName}'. boom`));

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Stopped'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    const dialog = screen.getByRole('dialog', { name: 'Start agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(startAgentSandbox).toHaveBeenCalledWith(namespace, agentName));
    await waitFor(() => expect(screen.getByTestId('agent-details-error')).toBeInTheDocument());
    expect(screen.getByTestId('agent-details-error')).toHaveTextContent(
      `Failed to start the agent sandbox '${agentName}'. boom`,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Stopped');
  });

  it('should close the confirmation modal without calling the api on cancel', async () => {
    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    const dialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(stopAgentSandbox).not.toHaveBeenCalled();
    expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running');
  });

  it('should delete the agent after confirmation and navigate back to the list', async () => {
    jest.mocked(deleteAgentSandbox).mockResolvedValue(undefined);

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    expect(within(dialog).getByTestId('agent-skip-cleanup')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() =>
      expect(deleteAgentSandbox).toHaveBeenCalledWith(namespace, agentName, false),
    );
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(ROUTE.AGENT_SPACE_LIST));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('should delete the agent with the skip-cleanup escape hatch when the checkbox is checked', async () => {
    jest.mocked(deleteAgentSandbox).mockResolvedValue(undefined);

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(dialog).getByTestId('agent-skip-cleanup'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() =>
      expect(deleteAgentSandbox).toHaveBeenCalledWith(namespace, agentName, true),
    );
  });

  it('should keep the modal open with the failure inside it when the delete fails', async () => {
    jest
      .mocked(deleteAgentSandbox)
      .mockRejectedValue(new Error(`Failed to delete the agent sandbox '${agentName}'. boom`));

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() =>
      expect(within(dialog).getByTestId('agent-delete-error')).toBeInTheDocument(),
    );
    expect(within(dialog).getByTestId('agent-delete-error')).toHaveTextContent(/boom/);
    expect(navigateMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running');
  });

  it('should not navigate away when a canceled delete resolves late', async () => {
    let resolveDelete!: () => void;
    jest
      .mocked(deleteAgentSandbox)
      .mockReturnValue(new Promise<void>(resolve => (resolveDelete = resolve)));

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(deleteAgentSandbox).toHaveBeenCalledWith(namespace, agentName, false),
    );

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    await act(async () => {
      resolveDelete();
    });

    expect(navigateMock).not.toHaveBeenCalledWith(ROUTE.AGENT_SPACE_LIST);
    expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running');
  });

  it('should not show the delete error when a canceled delete rejects late', async () => {
    let rejectDelete!: (reason: Error) => void;
    jest
      .mocked(deleteAgentSandbox)
      .mockReturnValue(new Promise<void>((_resolve, reject) => (rejectDelete = reject)));

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(deleteAgentSandbox).toHaveBeenCalledWith(namespace, agentName, false),
    );

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // re-open the delete confirmation without confirming again
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const reopenedDialog = screen.getByRole('dialog', { name: 'Delete agent?' });

    await act(async () => {
      rejectDelete(new Error(`Failed to delete the agent sandbox '${agentName}'. boom`));
    });

    expect(within(reopenedDialog).queryByTestId('agent-delete-error')).toBeNull();
    expect(screen.queryByTestId('agent-details-error')).toBeNull();
    expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running');
  });

  it('should keep a reopened stop confirmation untouched when a canceled stop rejects late', async () => {
    let rejectStop!: (reason: Error) => void;
    jest
      .mocked(stopAgentSandbox)
      .mockReturnValue(
        new Promise<devfileApi.DevWorkspace>((_resolve, reject) => (rejectStop = reject)),
      );

    renderComponent(true);

    await waitFor(() =>
      expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    const dialog = screen.getByRole('dialog', { name: 'Stop agent?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(stopAgentSandbox).toHaveBeenCalledWith(namespace, agentName));

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // re-open the stop confirmation without confirming again
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.getByRole('dialog', { name: 'Stop agent?' })).toBeInTheDocument();

    await act(async () => {
      rejectStop(new Error(`Failed to stop the agent sandbox '${agentName}'. boom`));
    });

    expect(screen.getByRole('dialog', { name: 'Stop agent?' })).toBeInTheDocument();
    expect(screen.queryByTestId('agent-details-error')).toBeNull();
    expect(screen.getByTestId('agent-details-status-badge')).toHaveTextContent('Running');
  });

  function buildDevWorkspace(): devfileApi.DevWorkspace {
    return {
      apiVersion: 'workspace.devfile.io/v1alpha2',
      kind: 'DevWorkspace',
      metadata: {
        name: agentName,
        namespace,
        uid: 'test-uid',
        creationTimestamp: new Date(creationTimestamp),
      },
      spec: {
        started: true,
        template: {
          attributes: {
            [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND,
            [AGENT_SANDBOX_PROVIDER_ATTRIBUTE]: providerName,
          },
          components: [{ name: 'sandbox', container: { image } }],
          projects: [{ name: 'repo', git: { remotes: { origin: repositoryUrl } } }],
        },
      },
      status: { phase: 'Running', devworkspaceId: 'test-devworkspace-id' },
    } as devfileApi.DevWorkspace;
  }

  function buildStoppedDevWorkspace(): devfileApi.DevWorkspace {
    return {
      ...buildDevWorkspace(),
      spec: { started: false, template: { components: [] } },
      status: { phase: 'Stopped', devworkspaceId: 'test-devworkspace-id' },
    } as devfileApi.DevWorkspace;
  }

  function buildFailedDevWorkspace(): devfileApi.DevWorkspace {
    return {
      ...buildDevWorkspace(),
      status: {
        phase: 'Failed',
        devworkspaceId: 'test-devworkspace-id',
        conditions: [
          { type: 'FailedStart', status: 'True', reason: 'ProgressTimeout', message: 'timed out' },
        ],
      },
    } as devfileApi.DevWorkspace;
  }

  function buildStartingDevWorkspace(name: string = agentName): devfileApi.DevWorkspace {
    return {
      apiVersion: 'workspace.devfile.io/v1alpha2',
      kind: 'DevWorkspace',
      metadata: { name, namespace, uid: 'test-uid' },
      spec: {
        started: true,
        template: {
          attributes: { [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND },
          components: [],
        },
      },
      status: { phase: 'Starting', devworkspaceId: 'test-devworkspace-id' },
    } as devfileApi.DevWorkspace;
  }

  function buildAgentEvent(): CoreV1Event {
    return {
      message: 'The agent sandbox started.',
      lastTimestamp: '2026-12-01T10:00:00Z' as unknown as Date,
      involvedObject: { kind: 'DevWorkspace', name: agentName, uid: 'test-uid' },
      metadata: { uid: 'event-uid-1', resourceVersion: '1' },
    };
  }

  function buildEventList(events: CoreV1Event[]): api.IEventList {
    return { items: events, metadata: {} } as api.IEventList;
  }

  function buildStore(agentSandboxEnabled: boolean, seedDefaultNamespace: boolean) {
    const storeBuilder = new MockStoreBuilder().withClusterConfig({ agentSandboxEnabled });
    if (seedDefaultNamespace) {
      storeBuilder.withInfrastructureNamespace(defaultNamespaces);
    }
    return storeBuilder.build();
  }

  function buildComponent(
    store: ReturnType<typeof buildStore>,
    navigate: NavigateFunction,
    componentNamespace: string,
    componentAgentName: string,
    tabId: string | undefined,
  ): React.ReactElement {
    return (
      <Provider store={store}>
        <MemoryRouter>
          <AgentSpaceDetails
            navigate={navigate}
            namespace={componentNamespace}
            agentName={componentAgentName}
            tabId={tabId}
          />
        </MemoryRouter>
      </Provider>
    );
  }

  function renderComponent(
    agentSandboxEnabled: boolean,
    navigate: NavigateFunction = navigateMock,
    componentNamespace: string = namespace,
    tabId: string | undefined = undefined,
    seedDefaultNamespace: boolean = true,
    componentAgentName: string = agentName,
  ): ReturnType<typeof render> {
    const store = buildStore(agentSandboxEnabled, seedDefaultNamespace);
    return render(buildComponent(store, navigate, componentNamespace, componentAgentName, tabId));
  }
});
