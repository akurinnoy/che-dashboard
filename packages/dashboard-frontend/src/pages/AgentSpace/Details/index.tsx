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
import { Alert, AlertVariant, PageSection, Title } from '@patternfly/react-core';
import React from 'react';
import { connect, ConnectedProps } from 'react-redux';
import { NavigateFunction } from 'react-router-dom';

import Head from '@/components/Head';
import { ROUTE } from '@/Routes';
import {
  AgentSandboxWatchHandle,
  subscribeAgentSandboxWatch,
} from '@/services/agentSpace/agentSandboxWatch';
import { getAgentSandbox } from '@/services/backend-client/agentSandboxApi';
import devfileApi from '@/services/devfileApi';
import { RootState } from '@/store';
import { selectAgentSandboxEnabled } from '@/store/ClusterConfig/selectors';

type Props = {
  navigate: NavigateFunction;
  namespace: string;
  agentName: string;
} & MappedProps;

type State = {
  devworkspace: devfileApi.DevWorkspace | undefined;
  error: string | undefined;
};

export class AgentSpaceDetails extends React.PureComponent<Props, State> {
  state: State = {
    devworkspace: undefined,
    error: undefined,
  };

  private watchHandle: AgentSandboxWatchHandle | undefined;
  private isUnmounted = false;
  /** Whether the watch already delivered a live update; once true, the initial fetch result is stale and ignored. */
  private watchDeliveredUpdate = false;

  public componentDidMount(): void {
    if (!this.props.agentSandboxEnabled) {
      this.props.navigate(ROUTE.HOME);
      return;
    }

    const { namespace, agentName } = this.props;
    this.watchHandle = subscribeAgentSandboxWatch(namespace, agentName, devworkspace => {
      this.watchDeliveredUpdate = true;
      this.setState({ devworkspace, error: undefined });
    });

    getAgentSandbox(namespace, agentName)
      .then(devworkspace => {
        if (this.isUnmounted || this.watchDeliveredUpdate) {
          return;
        }
        this.setState({ devworkspace });
      })
      .catch(e => {
        if (this.isUnmounted || this.watchDeliveredUpdate) {
          return;
        }
        this.setState({ error: helpers.errors.getMessage(e) });
      });
  }

  public componentWillUnmount(): void {
    this.isUnmounted = true;
    this.watchHandle?.unsubscribe();
  }

  public render(): React.ReactElement {
    const { agentName } = this.props;
    const { devworkspace, error } = this.state;

    return (
      <>
        <Head pageName="Agent Details" />
        <PageSection>
          <Title headingLevel="h1">{agentName}</Title>
          {error !== undefined ? (
            <Alert data-testid="agent-details-error" variant={AlertVariant.danger} title={error} />
          ) : (
            <span data-testid="agent-details-status">
              {devworkspace?.status?.phase || 'Unknown'}
            </span>
          )}
        </PageSection>
      </>
    );
  }
}

const mapStateToProps = (state: RootState) => ({
  agentSandboxEnabled: selectAgentSandboxEnabled(state),
});

const connector = connect(mapStateToProps);

type MappedProps = ConnectedProps<typeof connector>;

export default connector(AgentSpaceDetails);
