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

import { helpers } from '@eclipse-che/common';
import { CoreV1Event } from '@kubernetes/client-node';
import {
  Alert,
  AlertVariant,
  EmptyState,
  EmptyStateBody,
  Spinner,
  Stack,
  StackItem,
} from '@patternfly/react-core';
import { FileIcon } from '@patternfly/react-icons';
import React from 'react';

import compareEventTime from '@/components/Workspaces/Events/compareEventTime';
import { WorkspaceEventsItem } from '@/components/Workspaces/Events/Item';
import { fetchEvents } from '@/services/backend-client/eventsApi';

export type Props = {
  namespace: string;
  agentName: string;
  devWorkspaceUid: string | undefined;
};

type State = {
  events: CoreV1Event[];
  error: string | undefined;
  isEventsPending: boolean;
};

export class AgentEvents extends React.PureComponent<Props, State> {
  state: State = {
    events: [],
    error: undefined,
    isEventsPending: false,
  };

  private isUnmounted = false;
  /**
   * Token of the latest events request. Each request captures the current
   * value; a resolution is only applied while the captured token is still the
   * latest one, so an older response settling after a newer one cannot
   * overwrite the newer snapshot.
   */
  private requestToken = 0;

  public componentDidMount(): void {
    this.loadEvents();
  }

  public componentDidUpdate(prevProps: Props): void {
    const { namespace, agentName, devWorkspaceUid } = this.props;
    if (
      prevProps.namespace !== namespace ||
      prevProps.agentName !== agentName ||
      prevProps.devWorkspaceUid !== devWorkspaceUid
    ) {
      this.loadEvents();
    }
  }

  public componentWillUnmount(): void {
    this.isUnmounted = true;
  }

  private loadEvents(): void {
    const { namespace } = this.props;
    const requestToken = ++this.requestToken;
    this.setState({ isEventsPending: true, error: undefined });
    fetchEvents(namespace)
      .then(eventList => {
        if (this.isUnmounted || this.requestToken !== requestToken) {
          return;
        }
        const events = eventList.items
          .filter(event => event.message)
          .filter(event => this.isEventForAgent(event))
          .sort(compareEventTime);
        this.setState({ events, isEventsPending: false, error: undefined });
      })
      .catch(e => {
        if (this.isUnmounted || this.requestToken !== requestToken) {
          return;
        }
        this.setState({ isEventsPending: false, error: helpers.errors.getMessage(e) });
      });
  }

  /**
   * An event belongs to the agent sandbox when its involved object is the
   * backing DevWorkspace: matched by the DevWorkspace UID, or by the sandbox
   * name while the UID is not known yet.
   */
  private isEventForAgent(event: CoreV1Event): boolean {
    const { agentName, devWorkspaceUid } = this.props;
    const involvedObject = event.involvedObject;
    if (devWorkspaceUid !== undefined && involvedObject?.uid === devWorkspaceUid) {
      return true;
    }
    return involvedObject?.name === agentName;
  }

  public render(): React.ReactElement {
    const { events, error, isEventsPending } = this.state;

    if (error !== undefined) {
      return <Alert data-testid="agent-events-error" variant={AlertVariant.danger} title={error} />;
    }

    if (isEventsPending) {
      return (
        <Spinner size="lg" data-testid="agent-events-loading" aria-label="Loading agent events" />
      );
    }

    if (events.length === 0) {
      return (
        <EmptyState icon={FileIcon} titleText="No events to show.">
          <EmptyStateBody>Events will appear for a starting agent sandbox.</EmptyStateBody>
        </EmptyState>
      );
    }

    return (
      <Stack hasGutter>
        {events.map((event, index) => (
          <StackItem key={event.metadata.uid ?? `${event.message}-${index}`} role="listitem">
            <WorkspaceEventsItem event={event} />
          </StackItem>
        ))}
      </Stack>
    );
  }
}

export default AgentEvents;
