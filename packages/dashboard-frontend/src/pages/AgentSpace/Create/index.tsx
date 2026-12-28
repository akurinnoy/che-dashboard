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
  Alert,
  AlertVariant,
  Divider,
  Flex,
  FlexItem,
  PageSection,
  PageSectionVariants,
  Title,
} from '@patternfly/react-core';
import React from 'react';
import { connect } from 'react-redux';
import { NavigateFunction } from 'react-router-dom';

import HarnessSelector from '@/components/AgentSpace/HarnessSelector';
import AgentImportFromGit from '@/components/AgentSpace/ImportFromGit';
import AgentSamplesList from '@/components/AgentSpace/SamplesList';
import Head from '@/components/Head';
import { Spacer } from '@/components/Spacer';
import { lazyInject } from '@/inversify.config';
import { AGENT_SAMPLES, getOfferedHarnesses } from '@/services/agentSpace/catalog';
import { getAgentCreationErrorMessage, getGitRepoErrorMessage } from '@/services/agentSpace/errors';
import { AppAlerts } from '@/services/alerts/appAlerts';
import { createAgentSandbox, startAgentSandbox } from '@/services/backend-client/agentSandboxApi';
import { getDataResolver } from '@/services/backend-client/dataResolverApi';
import { buildAgentSpaceDetailsLocation } from '@/services/helpers/location';
import { RootState } from '@/store';
import { selectDefaultNamespace } from '@/store/InfrastructureNamespaces/selectors';

type MappedProps = {
  defaultNamespace: string | undefined;
};

type Props = {
  navigate: NavigateFunction;
} & MappedProps;

type State = {
  selectedHarnessId: string;
  isCreating: boolean;
  creationError: string | undefined;
  gitRepoError: string | undefined;
};

export class CreateAgentPage extends React.PureComponent<Props, State> {
  @lazyInject(AppAlerts)
  private readonly appAlerts: AppAlerts;

  private isUnmounted = false;
  /**
   * Synchronous re-entrancy guard: the child panels only disable their
   * controls after a re-render, so a double click in the same tick would
   * otherwise create two sandboxes.
   */
  private createInProgress = false;

  constructor(props: Props) {
    super(props);

    this.state = {
      selectedHarnessId: getOfferedHarnesses()[0]?.id ?? '',
      isCreating: false,
      creationError: undefined,
      gitRepoError: undefined,
    };
  }

  public componentWillUnmount(): void {
    this.isUnmounted = true;
  }

  private handleHarnessSelect(harnessId: string): void {
    this.setState({ selectedHarnessId: harnessId });
  }

  private handleLocationChange(): void {
    // The user is editing the URL — a stale repo error no longer applies.
    this.setState({ gitRepoError: undefined });
  }

  private async createAgent(location: string | undefined): Promise<void> {
    if (this.createInProgress) {
      return;
    }

    const { defaultNamespace, navigate } = this.props;

    const harness = getOfferedHarnesses().find(h => h.id === this.state.selectedHarnessId);
    if (!harness) {
      this.setState({ creationError: 'Select a harness to create an agent.' });
      return;
    }

    if (!defaultNamespace) {
      this.setState({ creationError: 'No default namespace is available.' });
      return;
    }

    this.createInProgress = true;
    this.setState({
      isCreating: true,
      creationError: undefined,
      gitRepoError: undefined,
    });

    try {
      if (location !== undefined) {
        try {
          await getDataResolver(location);
        } catch (e) {
          if (!this.isUnmounted) {
            this.setState({ gitRepoError: getGitRepoErrorMessage(e) });
          }
          return;
        }
      }

      const created = await createAgentSandbox(
        defaultNamespace,
        location !== undefined
          ? { harness: harness.providerName, location }
          : { harness: harness.providerName },
      );

      const agentName = created.metadata?.name;
      if (!agentName) {
        if (!this.isUnmounted) {
          this.setState({
            creationError: 'Failed to create an agent sandbox. The created sandbox has no name.',
          });
        }
        return;
      }

      // From here the sandbox exists: even when starting fails, never fall
      // back to a creation error — a retry would create a duplicate. The
      // failure is surfaced as a warning toast while navigating to the
      // details page, which tracks the startup progress.
      let startError: unknown;
      try {
        await startAgentSandbox(defaultNamespace, agentName);
      } catch (e) {
        startError = e;
      }

      if (startError !== undefined) {
        this.appAlerts.showAlert({
          key: `agent-sandbox-start-error-${agentName}`,
          title: getAgentCreationErrorMessage(startError),
          variant: AlertVariant.warning,
        });
      }

      // Navigate right away — the agent details page tracks the startup progress
      // and never blocks on the image pull.
      navigate(buildAgentSpaceDetailsLocation(defaultNamespace, agentName));
    } catch (e) {
      if (this.isUnmounted) {
        return;
      }
      this.setState({ creationError: getAgentCreationErrorMessage(e) });
    } finally {
      this.createInProgress = false;
      if (!this.isUnmounted) {
        this.setState({ isCreating: false });
      }
    }
  }

  render(): React.ReactNode {
    const { isCreating, creationError, gitRepoError, selectedHarnessId } = this.state;

    return (
      <React.Fragment>
        <Head pageName="Create Agent" />

        <PageSection variant={PageSectionVariants.default}>
          <Title headingLevel={'h1'}>Create Agent</Title>
        </PageSection>

        <Divider />

        <PageSection variant={PageSectionVariants.default}>
          <HarnessSelector
            harnesses={getOfferedHarnesses()}
            selectedHarnessId={selectedHarnessId}
            onSelect={harnessId => this.handleHarnessSelect(harnessId)}
          />

          <Spacer />

          <AgentImportFromGit
            isCreating={isCreating}
            errorMessage={gitRepoError}
            onCreate={location => this.createAgent(location)}
            onLocationChange={() => this.handleLocationChange()}
          />

          <Flex
            alignItems={{ default: 'alignItemsCenter' }}
            justifyContent={{ default: 'justifyContentCenter' }}
            data-testid="agent-create-or-divider"
          >
            <FlexItem grow={{ default: 'grow' }}>
              <Divider />
            </FlexItem>
            <FlexItem>OR</FlexItem>
            <FlexItem grow={{ default: 'grow' }}>
              <Divider />
            </FlexItem>
          </Flex>

          <AgentSamplesList
            samples={AGENT_SAMPLES}
            isCreating={isCreating}
            onSampleClick={sample => this.createAgent(sample.location)}
          />

          {creationError !== undefined && (
            <React.Fragment>
              <Spacer />

              <Alert
                data-testid="agent-creation-error"
                variant={AlertVariant.danger}
                title={creationError}
              />
            </React.Fragment>
          )}
        </PageSection>
      </React.Fragment>
    );
  }
}

const mapStateToProps = (state: RootState): MappedProps => ({
  defaultNamespace: selectDefaultNamespace(state).name,
});

export default connect(mapStateToProps)(CreateAgentPage);
