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
import { AGENT_SAMPLES, getOfferedHarnesses } from '@/services/agentSpace/catalog';
import {
  getAgentCreationErrorMessage,
  getGitRepoErrorMessage,
  isGitRepoValidationError,
} from '@/services/agentSpace/errors';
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
  private isUnmounted = false;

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

  private async createAgent(location: string | undefined): Promise<void> {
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
        location !== undefined ? { harness: harness.id, location } : { harness: harness.id },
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

      await startAgentSandbox(defaultNamespace, agentName);

      // Navigate right away — the agent details page tracks the startup progress
      // and never blocks on the image pull.
      navigate(buildAgentSpaceDetailsLocation(defaultNamespace, agentName));
    } catch (e) {
      if (this.isUnmounted) {
        return;
      }
      if (location !== undefined && isGitRepoValidationError(e)) {
        this.setState({ gitRepoError: getGitRepoErrorMessage(e) });
      } else {
        this.setState({ creationError: getAgentCreationErrorMessage(e) });
      }
    } finally {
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
          />

          <Spacer />

          <AgentSamplesList
            samples={AGENT_SAMPLES}
            isCreating={isCreating}
            onSampleClick={() => this.createAgent(undefined)}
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
