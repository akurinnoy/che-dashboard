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
  Flex,
  FlexItem,
  PageSection,
  Spinner,
  Title,
} from '@patternfly/react-core';
import { PlusIcon } from '@patternfly/react-icons';
import React from 'react';
import { connect } from 'react-redux';
import { NavigateFunction } from 'react-router-dom';

import AgentActionModals from '@/components/AgentSpace/AgentActionModals';
import AgentsTable, { AgentsTableRowActions } from '@/components/AgentSpace/AgentsTable';
import DeleteAgentModal from '@/components/AgentSpace/DeleteAgentModal';
import Head from '@/components/Head';
import {
  AgentSandboxesWatchHandle,
  subscribeAgentSandboxesWatch,
} from '@/services/agentSpace/agentSandboxesWatch';
import { getAgentStatus } from '@/services/agentSpace/status';
import {
  deleteAgentSandbox,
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
import { selectDefaultNamespace } from '@/store/InfrastructureNamespaces/selectors';

const NO_DEFAULT_NAMESPACE_ERROR = 'No default namespace is available.';

type MappedProps = {
  defaultNamespace: string | undefined;
};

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
  pendingDeleteDevworkspace: devfileApi.DevWorkspace | undefined;
  isDeletePending: boolean;
  deleteError: string | undefined;
  openingAgentName: string | undefined;
};

/**
 * The flag-off gate lives on the route (AgentSpaceGate), which unmounts this
 * page when the feature is turned off — including on mid-session flips.
 */
export class AgentSpaceList extends React.PureComponent<Props, State> {
  state: State = {
    agents: [],
    isLoading: true,
    error: undefined,
    pendingAction: undefined,
    pendingDevworkspace: undefined,
    isActionPending: false,
    pendingDeleteDevworkspace: undefined,
    isDeletePending: false,
    deleteError: undefined,
    openingAgentName: undefined,
  };

  private watchHandle: AgentSandboxesWatchHandle | undefined;
  private isUnmounted = false;
  /**
   * Request tokens of the in-flight lifecycle requests. Each confirmation
   * captures the current value; a resolution is only allowed to touch the
   * modal state while the captured token is still the latest one, so a
   * promise settling after a newer attempt of the same agent started cannot
   * corrupt the newer attempt's pending state.
   */
  private deleteRequestToken = 0;
  private actionRequestToken = 0;
  /**
   * Whether a watch event delivered a live update while the current fetch was in
   * flight; the fetch result is then stale and ignored. Reset at the start of
   * every fetch so a user-triggered retry always applies its own result.
   */
  private watchDeliveredUpdate = false;
  private readonly actions: AgentsTableRowActions = {
    onStart: devworkspace => this.requestAction('start', devworkspace),
    onStop: devworkspace => this.requestAction('stop', devworkspace),
    onDelete: devworkspace => this.requestDelete(devworkspace),
    onOpen: devworkspace => this.openAgent(devworkspace),
  };

  public componentDidMount(): void {
    const { defaultNamespace } = this.props;
    if (!defaultNamespace) {
      return;
    }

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
    if (!defaultNamespace) {
      this.setState({ error: NO_DEFAULT_NAMESPACE_ERROR, isLoading: false });
      return;
    }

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
    if (!defaultNamespace) {
      this.setState({ error: NO_DEFAULT_NAMESPACE_ERROR });
      return;
    }

    const agentName = devworkspace.metadata.name;
    const detailsLocation = buildAgentSpaceDetailsLocation(defaultNamespace, agentName);

    // A non-stopped row — running, starting, or failed — navigates
    // without auto-starting: a failure needs explicit inspection, and
    // Start stays available on the details page.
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
    this.actionRequestToken++;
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
    if (!defaultNamespace) {
      this.setState({ error: NO_DEFAULT_NAMESPACE_ERROR });
      return;
    }

    const agentName = pendingDevworkspace.metadata.name;
    const agentUid = pendingDevworkspace.metadata.uid;
    const requestToken = ++this.actionRequestToken;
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
        this.setState(prevState => {
          const agents = prevState.agents.map(agent =>
            agent.metadata.name === updated.metadata.name ? updated : agent,
          );
          if (
            this.actionRequestToken !== requestToken ||
            prevState.pendingDevworkspace?.metadata.uid !== agentUid
          ) {
            return { ...prevState, agents };
          }
          return {
            ...prevState,
            agents,
            pendingAction: undefined,
            pendingDevworkspace: undefined,
            isActionPending: false,
            error: undefined,
          };
        });
      })
      .catch(e => {
        if (this.isUnmounted) {
          return;
        }
        this.setState(prevState => {
          if (
            this.actionRequestToken !== requestToken ||
            prevState.pendingDevworkspace?.metadata.uid !== agentUid
          ) {
            return prevState;
          }
          return {
            ...prevState,
            pendingAction: undefined,
            pendingDevworkspace: undefined,
            isActionPending: false,
            error: helpers.errors.getMessage(e),
          };
        });
      });
  }

  private requestDelete(devworkspace: devfileApi.DevWorkspace): void {
    this.setState({ pendingDeleteDevworkspace: devworkspace, deleteError: undefined });
  }

  private cancelDelete(): void {
    this.deleteRequestToken++;
    this.setState({
      pendingDeleteDevworkspace: undefined,
      isDeletePending: false,
      deleteError: undefined,
    });
  }

  /**
   * Deletes the pending agent. Only the user's explicit confirmation reaches
   * this method, so the skip-cleanup escape hatch is never set silently. On
   * success the row is dropped from the local state — the removal is
   * idempotent, so a watch DELETED event landing afterwards is harmless. On
   * failure the row stays and the modal stays open with the error, ready for
   * another user-driven confirmation. The resolution handlers patch the modal
   * state only while the pending devworkspace uid is unchanged, so a promise
   * settling after a cancel cannot close or fail another agent's modal.
   */
  private confirmDelete(skipCleanup: boolean): void {
    const { defaultNamespace } = this.props;
    const { pendingDeleteDevworkspace } = this.state;
    if (pendingDeleteDevworkspace === undefined) {
      return;
    }
    if (!defaultNamespace) {
      this.setState({ error: NO_DEFAULT_NAMESPACE_ERROR });
      return;
    }

    const agentName = pendingDeleteDevworkspace.metadata.name;
    const agentUid = pendingDeleteDevworkspace.metadata.uid;
    const requestToken = ++this.deleteRequestToken;
    this.setState({ isDeletePending: true, deleteError: undefined });
    deleteAgentSandbox(defaultNamespace, agentName, skipCleanup)
      .then(() => {
        if (this.isUnmounted) {
          return;
        }
        this.setState(prevState => {
          const agents = prevState.agents.filter(agent => agent.metadata.uid !== agentUid);
          if (
            this.deleteRequestToken !== requestToken ||
            prevState.pendingDeleteDevworkspace?.metadata.uid !== agentUid
          ) {
            return { ...prevState, agents };
          }
          return {
            ...prevState,
            agents,
            pendingDeleteDevworkspace: undefined,
            isDeletePending: false,
            deleteError: undefined,
          };
        });
      })
      .catch(e => {
        if (this.isUnmounted) {
          return;
        }
        this.setState(prevState => {
          if (
            this.deleteRequestToken !== requestToken ||
            prevState.pendingDeleteDevworkspace?.metadata.uid !== agentUid
          ) {
            return prevState;
          }
          return {
            ...prevState,
            isDeletePending: false,
            deleteError: helpers.errors.getMessage(e),
          };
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
      pendingDeleteDevworkspace,
      isDeletePending,
      deleteError,
      openingAgentName,
    } = this.state;

    return (
      <>
        <Head pageName="Agents" />
        <PageSection>
          <Flex
            justifyContent={{ default: 'justifyContentSpaceBetween' }}
            alignItems={{ default: 'alignItemsCenter' }}
          >
            <FlexItem>
              <Title headingLevel="h1">Agents</Title>
            </FlexItem>
            {!isLoading && error === undefined && agents.length > 0 ? (
              <FlexItem>
                <Button
                  data-testid="agents-create-button"
                  variant="primary"
                  icon={<PlusIcon aria-hidden="true" />}
                  onClick={() => this.props.navigate(buildAgentSpaceCreateLocation())}
                >
                  Create Agent
                </Button>
              </FlexItem>
            ) : null}
          </Flex>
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
        <DeleteAgentModal
          devworkspace={pendingDeleteDevworkspace}
          isPending={isDeletePending}
          error={deleteError}
          onCancel={() => this.cancelDelete()}
          onDelete={skipCleanup => this.confirmDelete(skipCleanup)}
        />
      </>
    );
  }
}

const mapStateToProps = (state: RootState): MappedProps => ({
  defaultNamespace: selectDefaultNamespace(state).name,
});

export default connect(mapStateToProps)(AgentSpaceList);
