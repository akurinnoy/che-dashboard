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

import { NavGroup } from '@patternfly/react-core';
import { History } from 'history';
import React from 'react';

import NavigationRecentAgentItem from '@/Layout/Navigation/RecentAgentItem';
import {
  AgentSandboxesWatchHandle,
  subscribeAgentSandboxesWatch,
} from '@/services/agentSpace/agentSandboxesWatch';
import { listAgentSandboxes } from '@/services/backend-client/agentSandboxApi';
import devfileApi from '@/services/devfileApi';

export type Props = {
  activePath: string;
  history: History;
  namespace: string | undefined;
  recentNumber: number;
};

type State = {
  agents: devfileApi.DevWorkspace[];
};

function getCreationTime(devworkspace: devfileApi.DevWorkspace): number {
  const created = devworkspace.metadata.creationTimestamp;
  if (!created) {
    return 0;
  }
  const createdMs = new Date(created).getTime();
  return Number.isNaN(createdMs) ? 0 : createdMs;
}

/** Most-recent first, mirroring the recency order of the workspaces block. */
export function sortByMostRecent(
  first: devfileApi.DevWorkspace,
  second: devfileApi.DevWorkspace,
): number {
  return getCreationTime(second) - getCreationTime(first);
}

/**
 * The Agents perspective counterpart of the recent workspaces block. The
 * entries are the agents themselves, most recent first, capped by the same
 * recent-number preference and kept live by the agent sandboxes watch.
 */
export class NavigationRecentAgentsList extends React.PureComponent<Props, State> {
  state: State = {
    agents: [],
  };

  private watchHandle: AgentSandboxesWatchHandle | undefined;
  private isUnmounted = false;
  private watchDeliveredUpdate = false;

  public componentDidMount(): void {
    this.start();
  }

  public componentDidUpdate(prevProps: Props): void {
    if (prevProps.namespace !== this.props.namespace) {
      this.stop();
      this.setState({ agents: [] });
      this.start();
    }
  }

  public componentWillUnmount(): void {
    this.isUnmounted = true;
    this.stop();
  }

  private start(): void {
    const { namespace } = this.props;
    if (!namespace) {
      return;
    }

    this.watchDeliveredUpdate = false;
    this.watchHandle = subscribeAgentSandboxesWatch(
      namespace,
      devworkspace => this.upsertAgent(devworkspace),
      devworkspace => this.removeAgent(devworkspace),
    );

    listAgentSandboxes(namespace)
      .then(entries => {
        if (this.isUnmounted || this.watchDeliveredUpdate) {
          return;
        }
        this.setState({ agents: entries.map(entry => entry.devWorkspace) });
      })
      .catch(() => {
        if (this.isUnmounted || this.watchDeliveredUpdate) {
          return;
        }
        this.setState({ agents: [] });
      });
  }

  private stop(): void {
    this.watchHandle?.unsubscribe();
    this.watchHandle = undefined;
  }

  private upsertAgent(devworkspace: devfileApi.DevWorkspace): void {
    this.watchDeliveredUpdate = true;
    this.setState(prevState => {
      const uid = devworkspace.metadata.uid;
      const agents = prevState.agents.some(agent => agent.metadata.uid === uid)
        ? prevState.agents.map(agent => (agent.metadata.uid === uid ? devworkspace : agent))
        : [...prevState.agents, devworkspace];
      return { agents };
    });
  }

  private removeAgent(devworkspace: devfileApi.DevWorkspace): void {
    this.watchDeliveredUpdate = true;
    this.setState(prevState => ({
      agents: prevState.agents.filter(agent => agent.metadata.uid !== devworkspace.metadata.uid),
    }));
  }

  public render(): React.ReactElement {
    const { activePath, history, namespace, recentNumber } = this.props;
    const recentAgents = [...this.state.agents].sort(sortByMostRecent).slice(0, recentNumber);

    return (
      <NavGroup title="RECENT AGENTS" style={{ marginTop: '25px' }}>
        {recentAgents.map(agent => (
          <NavigationRecentAgentItem
            key={agent.metadata.uid}
            agent={agent}
            activePath={activePath}
            history={history}
            namespace={namespace ?? ''}
          />
        ))}
      </NavGroup>
    );
  }
}

export default NavigationRecentAgentsList;
