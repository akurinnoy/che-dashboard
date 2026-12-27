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

import { api } from '@eclipse-che/common';
import { CoreV1Event } from '@kubernetes/client-node';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { format } from 'date-fns';
import React from 'react';

import AgentEvents from '@/components/AgentSpace/AgentEvents';
import { fetchEvents } from '@/services/backend-client/eventsApi';

jest.mock('@/services/backend-client/eventsApi', () => ({
  fetchEvents: jest.fn(),
}));

describe('AgentEvents', () => {
  const namespace = 'user-che';
  const agentName = 'agent-sandbox';
  const devWorkspaceUid = 'test-uid';
  const eventTime = '2026-12-01T10:00:00Z';

  beforeEach(() => {
    jest.mocked(fetchEvents).mockReset();
  });

  it('should fetch the events of the sandbox namespace on mount', async () => {
    jest.mocked(fetchEvents).mockResolvedValue(buildEventList([]));

    renderComponent();

    expect(jest.mocked(fetchEvents)).toHaveBeenCalledWith(namespace);
    await waitFor(() => expect(screen.getByText('No events to show.')).toBeInTheDocument());
  });

  it('should render the events of the agent sandbox with their timestamps', async () => {
    const newerEventTime = '2026-12-01T10:30:00Z';
    const newerEvent: CoreV1Event = {
      ...buildAgentEvent(),
      message: 'The agent sandbox became ready.',
      lastTimestamp: newerEventTime as unknown as Date,
      metadata: { uid: 'event-uid-3', resourceVersion: '3' },
    };
    jest
      .mocked(fetchEvents)
      .mockResolvedValue(buildEventList([buildAgentEvent(), newerEvent, buildForeignEvent()]));

    renderComponent();

    const items = await screen.findAllByRole('listitem');
    expect(items).toHaveLength(2);
    // the newest event comes first
    const newestItem = within(items[0]);
    expect(newestItem.getByText('The agent sandbox became ready.')).toBeInTheDocument();
    expect(newestItem.getByTestId('event-time')).toHaveTextContent(
      format(new Date(newerEventTime), 'HH:mm:ss'),
    );
    const olderItem = within(items[1]);
    expect(olderItem.getByText('The agent sandbox started.')).toBeInTheDocument();
    expect(olderItem.getByTestId('event-time')).toHaveTextContent(
      format(new Date(eventTime), 'HH:mm:ss'),
    );
    expect(screen.queryByText('An unrelated event.')).toBeNull();
  });

  it('should keep the events referenced by the sandbox name when the uid is unknown', async () => {
    const nameKeyedEvent: CoreV1Event = {
      ...buildAgentEvent(),
      involvedObject: { kind: 'DevWorkspace', name: agentName },
    };
    jest.mocked(fetchEvents).mockResolvedValue(buildEventList([nameKeyedEvent]));

    renderComponent(undefined);

    await screen.findAllByRole('listitem');
    expect(screen.getByText('The agent sandbox started.')).toBeInTheDocument();
  });

  it('should show a loading state while the events are being fetched', () => {
    jest.mocked(fetchEvents).mockReturnValue(new Promise(() => undefined));

    renderComponent();

    expect(screen.getByTestId('agent-events-loading')).toBeInTheDocument();
  });

  it('should show an empty state when the sandbox has no events', async () => {
    jest.mocked(fetchEvents).mockResolvedValue(buildEventList([]));

    renderComponent();

    await waitFor(() => expect(screen.getByText('No events to show.')).toBeInTheDocument());
  });

  it('should show an error alert when fetching the events fails', async () => {
    jest.mocked(fetchEvents).mockRejectedValue(new Error('Failed to fetch events. boom'));

    renderComponent();

    await waitFor(() => expect(screen.getByTestId('agent-events-error')).toBeInTheDocument());
    expect(screen.getByTestId('agent-events-error')).toHaveTextContent(
      'Failed to fetch events. boom',
    );
  });

  it('should refetch the events when the devworkspace uid changes', async () => {
    jest.mocked(fetchEvents).mockResolvedValue(buildEventList([]));

    const { rerender } = renderComponent('first-uid');
    await waitFor(() => expect(screen.getByText('No events to show.')).toBeInTheDocument());

    rerender(
      <AgentEvents namespace={namespace} agentName={agentName} devWorkspaceUid="second-uid" />,
    );

    expect(jest.mocked(fetchEvents)).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByText('No events to show.')).toBeInTheDocument());
  });

  it('should keep the newer fetch result when an older fetch resolves after it', async () => {
    let resolveFirst!: (eventList: api.IEventList) => void;
    let resolveSecond!: (eventList: api.IEventList) => void;
    jest
      .mocked(fetchEvents)
      .mockImplementationOnce(
        () => new Promise<api.IEventList>(resolve => (resolveFirst = resolve)),
      )
      .mockImplementationOnce(
        () => new Promise<api.IEventList>(resolve => (resolveSecond = resolve)),
      );

    // the uid-less fetch is in flight when the uid arrives and triggers a second one
    const { rerender } = render(
      <AgentEvents namespace={namespace} agentName={agentName} devWorkspaceUid={undefined} />,
    );
    rerender(
      <AgentEvents namespace={namespace} agentName={agentName} devWorkspaceUid={devWorkspaceUid} />,
    );
    expect(jest.mocked(fetchEvents)).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolveSecond(buildEventList([buildAgentEvent()]));
    });
    await waitFor(() => expect(screen.getByText('The agent sandbox started.')).toBeInTheDocument());

    const staleEvent: CoreV1Event = {
      message: 'A stale update.',
      lastTimestamp: eventTime as unknown as Date,
      involvedObject: { kind: 'DevWorkspace', name: agentName },
      metadata: { uid: 'event-uid-stale', resourceVersion: '4' },
    };
    await act(async () => {
      resolveFirst(buildEventList([staleEvent]));
    });

    expect(screen.getByText('The agent sandbox started.')).toBeInTheDocument();
    expect(screen.queryByText('A stale update.')).toBeNull();
  });

  function buildAgentEvent(): CoreV1Event {
    return {
      message: 'The agent sandbox started.',
      lastTimestamp: eventTime as unknown as Date,
      involvedObject: { kind: 'DevWorkspace', name: agentName, uid: devWorkspaceUid },
      metadata: { uid: 'event-uid-1', resourceVersion: '1' },
    };
  }

  function buildForeignEvent(): CoreV1Event {
    return {
      message: 'An unrelated event.',
      lastTimestamp: eventTime as unknown as Date,
      involvedObject: { kind: 'Pod', name: 'other-workspace-pod', uid: 'other-uid' },
      metadata: { uid: 'event-uid-2', resourceVersion: '2' },
    };
  }

  function buildEventList(events: CoreV1Event[]): api.IEventList {
    return { items: events, metadata: {} } as api.IEventList;
  }

  function renderComponent(uid: string | undefined = devWorkspaceUid): ReturnType<typeof render> {
    return render(
      <AgentEvents namespace={namespace} agentName={agentName} devWorkspaceUid={uid} />,
    );
  }
});
