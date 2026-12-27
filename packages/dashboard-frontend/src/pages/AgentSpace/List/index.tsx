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
import {
  Alert,
  AlertVariant,
  Button,
  EmptyState,
  PageSection,
  Spinner,
  Title,
} from '@patternfly/react-core';
import React from 'react';
import { connect, ConnectedProps } from 'react-redux';
import { NavigateFunction } from 'react-router-dom';

import AgentActionModals from '@/components/AgentSpace/AgentActionModals';
import AgentsTable, { AgentsTableRowActions } from '@/components/AgentSpace/AgentsTable';
import Head from '@/components/Head';
import { ROUTE } from '@/Routes';
import {
  AgentSandboxesWatchHandle,
  subscribeAgentSandboxesWatch,
} from '@/services/agentSpace/agentSandboxesWatch';
import { getAgentStatus } from '@/services/agentSpace/status';
import {
  listAgentSandboxes,
  startAgentSandbox,
  stopAgentSandbox,
} from '@/services/backend-client/agentSandboxApi';
import devfileApi from '@/services/devfileApi';
import {
  buildAgentSpaceCreateLocation,
  buildAgentSpaceDetailsLocation,
} from '@/services/helpers/location';
import { RootState } from '@/store';
import { selectAgentSandboxEnabled } from '@/store/ClusterConfig/selectors';
import { selectDefaultNamespace } from '@/store/InfrastructureNamespaces/selectors';

type Props = {
  navigate: NavigateFunction;
} & MappedProps;

type PendingAction = 'start' | 'stop';

type State = {
  agents: devfileApi.DevWorkspace[];
  isLoading: boolean;
  error: string | undefined;
  pendingAction: PendingAction | undefined;
  pendingDevworkspace: devfileApi.DevWorkspace | undefined;
  isActionPending: boolean;
  openingAgentName: string | undefined;
};

export class AgentSpaceList extends React.PureComponent<Props, State> {
  state: State = {
    agents: [],
    isLoading: false,
    error: undefined,
    pendingAction: undefined,
    pendingDevworkspace: undefined,
    isActionPending: false,
    openingAgentName: undefined,
  };

  private watchHandle: AgentSandboxesWatchHandle | undefined;
  private isUnmounted = false;
  /**
   * Whether a watch event delivered a live update while the current fetch was in
   * flight; the fetch result is then stale and ignored. Reset at the start of
   * every fetch so a user-triggered retry always applies its own result.
   */
  private watchDeliveredUpdate = false;
  /**
   * Placeholder delete: the delete confirmation is wired in a follow-up
   * change; the stub keeps the kebab renderable meanwhile.
   */
  private readonly actions: AgentsTableRowActions = {
    onStart: devworkspace => this.requestAction('start', devworkspace),
    onStop: devworkspace => this.requestAction('stop', devworkspace),
    onDelete: () => undefined,
    onOpen: devworkspace => this.openAgent(devworkspace),
  };

  public componentDidMount(): void {
    if (!this.props.agentSandboxEnabled) {
      this.props.navigate(ROUTE.HOME);
      return;
    }

    const { defaultNamespace } = this.props;
    this.watchHandle = subscribeAgentSandboxesWatch(
      defaultNamespace,
      devworkspace => this.upsertAgent(devworkspace),
      devworkspace => this.removeAgent(devworkspace),
    );

    this.fetchAgents();
  }

  public componentWillUnmount(): void {
    this.isUnmounted = true;
    this.watchHandle?.unsubscribe();
  }

  private fetchAgents(): void {
    const { defaultNamespace } = this.props;
    this.watchDeliveredUpdate = false;
    this.setState({ isLoading: true, error: undefined });

    listAgentSandboxes(defaultNamespace)
      .then(entries => {
        if (this.isUnmounted || this.watchDeliveredUpdate) {
          return;
        }
        this.setState({
          agents: entries.map(entry => entry.devWorkspace),
          isLoading: false,
        });
      })
      .catch(e => {
        if (this.isUnmounted || this.watchDeliveredUpdate) {
          return;
        }
        this.setState({ error: helpers.errors.getMessage(e), isLoading: false });
      });
  }

  private upsertAgent(devworkspace: devfileApi.DevWorkspace): void {
    this.watchDeliveredUpdate = true;
    this.setState(prevState => {
      const uid = devworkspace.metadata.uid;
      const agents = prevState.agents.some(agent => agent.metadata.uid === uid)
        ? prevState.agents.map(agent => (agent.metadata.uid === uid ? devworkspace : agent))
        : [...prevState.agents, devworkspace];
      return { agents, isLoading: false, error: undefined };
    });
  }

  private removeAgent(devworkspace: devfileApi.DevWorkspace): void {
    this.watchDeliveredUpdate = true;
    this.setState(prevState => ({
      agents: prevState.agents.filter(agent => agent.metadata.uid !== devworkspace.metadata.uid),
      isLoading: false,
      error: undefined,
    }));
  }

  private openAgent(devworkspace: devfileApi.DevWorkspace): void {
    const { defaultNamespace } = this.props;
    const agentName = devworkspace.metadata.name;
    const detailsLocation = buildAgentSpaceDetailsLocation(defaultNamespace, agentName);

    if (getAgentStatus(devworkspace, undefined).status !== 'Stopped') {
      this.props.navigate(detailsLocation);
      return;
    }

    this.setState({ openingAgentName: agentName, error: undefined });
    startAgentSandbox(defaultNamespace, agentName)
      .then(() => {
        if (this.isUnmounted) {
          return;
        }
        this.setState({ openingAgentName: undefined });
        this.props.navigate(detailsLocation);
      })
      .catch(e => {
        if (this.isUnmounted) {
          return;
        }
        this.setState({ openingAgentName: undefined, error: helpers.errors.getMessage(e) });
      });
  }

  private requestAction(action: PendingAction, devworkspace: devfileApi.DevWorkspace): void {
    this.setState({ pendingAction: action, pendingDevworkspace: devworkspace });
  }

  private cancelAction(): void {
    this.setState({
      pendingAction: undefined,
      pendingDevworkspace: undefined,
      isActionPending: false,
    });
  }

  private confirmAction(): void {
    const { defaultNamespace } = this.props;
    const { pendingAction, pendingDevworkspace } = this.state;
    if (pendingAction === undefined || pendingDevworkspace === undefined) {
      return;
    }

    const agentName = pendingDevworkspace.metadata.name;
    this.setState({ isActionPending: true });
    const request =
      pendingAction === 'start'
        ? startAgentSandbox(defaultNamespace, agentName)
        : stopAgentSandbox(defaultNamespace, agentName);
    request
      .then(updated => {
        if (this.isUnmounted) {
          return;
        }
        this.setState(prevState => ({
          agents: prevState.agents.map(agent =>
            agent.metadata.name === updated.metadata.name ? updated : agent,
          ),
          pendingAction: undefined,
          pendingDevworkspace: undefined,
          isActionPending: false,
          error: undefined,
        }));
      })
      .catch(e => {
        if (this.isUnmounted) {
          return;
        }
        this.setState({
          pendingAction: undefined,
          pendingDevworkspace: undefined,
          isActionPending: false,
          error: helpers.errors.getMessage(e),
        });
      });
  }

  public render(): React.ReactElement {
    const {
      agents,
      isLoading,
      error,
      pendingAction,
      pendingDevworkspace,
      isActionPending,
      openingAgentName,
    } = this.state;

    return (
      <>
        <Head pageName="Agents" />
        <PageSection>
          <Title headingLevel="h1">Agents</Title>
          {error !== undefined ? (
            <Alert
              data-testid="agents-list-error"
              variant={AlertVariant.danger}
              title={error}
              actionLinks={
                <Button variant="link" onClick={() => this.fetchAgents()}>
                  Retry
                </Button>
              }
            />
          ) : null}
          {openingAgentName !== undefined ? (
            <Alert
              data-testid="agent-opening"
              variant={AlertVariant.info}
              title={`Starting the agent '${openingAgentName}'`}
              isInline
            />
          ) : null}
          {error === undefined && isLoading ? (
            <Spinner data-testid="agents-list-loading" aria-label="Loading agents" />
          ) : null}
          {error === undefined && !isLoading && agents.length === 0 ? (
            <EmptyState titleText="No agents">
              <Button
                variant="link"
                onClick={() => this.props.navigate(buildAgentSpaceCreateLocation())}
              >
                Create Agent
              </Button>
            </EmptyState>
          ) : null}
          {agents.length > 0 ? <AgentsTable devworkspaces={agents} actions={this.actions} /> : null}
        </PageSection>
        <AgentActionModals
          action={pendingAction}
          devworkspace={pendingDevworkspace}
          isPending={isActionPending}
          onCancel={() => this.cancelAction()}
          onConfirm={() => this.confirmAction()}
        />
      </>
    );
  }
}

const mapStateToProps = (state: RootState) => ({
  agentSandboxEnabled: selectAgentSandboxEnabled(state),
  defaultNamespace: selectDefaultNamespace(state).name,
});

const connector = connect(mapStateToProps);

type MappedProps = ConnectedProps<typeof connector>;

export default connector(AgentSpaceList);
