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
  Button,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  CardTitle,
  Content,
  Panel,
  PanelHeader,
  PanelMain,
  PanelMainBody,
  Title,
} from '@patternfly/react-core';
import { CubeIcon } from '@patternfly/react-icons';
import React from 'react';

import styles from '@/components/AgentSpace/SamplesList/index.module.css';
import { AgentSample } from '@/services/agentSpace/catalog';

export type Props = {
  samples: readonly AgentSample[];
  isCreating: boolean;
  onSampleClick: (sample: AgentSample) => void;
};

export class AgentSamplesList extends React.PureComponent<Props> {
  private getCardId(sample: AgentSample): string {
    return `agent-sample-card-${sample.id}`;
  }

  private getCardTitleId(sample: AgentSample): string {
    return `agent-sample-card-${sample.id}-title`;
  }

  private getCardDescriptionId(sample: AgentSample): string {
    return `agent-sample-card-${sample.id}-description`;
  }

  private handleSampleClick(sample: AgentSample): void {
    if (this.props.isCreating) {
      return;
    }

    this.props.onSampleClick(sample);
  }

  private handleKeyDown(event: React.KeyboardEvent, sample: AgentSample): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.handleSampleClick(sample);
    }
  }

  private buildCardsList(): React.ReactElement[] {
    return this.props.samples.map(sample => (
      <Card
        key={sample.id}
        id={this.getCardId(sample)}
        isCompact
        isClickable
        isDisabled={this.props.isCreating}
        onClick={() => this.handleSampleClick(sample)}
        onKeyDown={event => this.handleKeyDown(event, sample)}
        tabIndex={0}
        role="button"
        aria-labelledby={this.getCardTitleId(sample)}
        aria-describedby={this.getCardDescriptionId(sample)}
        aria-disabled={this.props.isCreating}
        className={styles.sampleCard}
        data-testid="agent-sample-card"
      >
        {/* PF v6: clickable-only cards require selectableActions with an aria label
            and must not use CardHeader.actions (use CardTitle for badges instead).
            The hidden input is labelled by the title so its accessible name is
            the sample title rather than the whole card text. */}
        <CardHeader
          selectableActions={{
            selectableActionAriaLabelledby: this.getCardTitleId(sample),
            name: 'agent-sample-cards',
            isHidden: true,
            selectableActionProps: { tabIndex: -1, 'aria-hidden': true },
          }}
        >
          <CardTitle component="h3" id={this.getCardTitleId(sample)}>
            <CubeIcon aria-hidden="true" /> {sample.title}
          </CardTitle>
        </CardHeader>
        <CardBody id={this.getCardDescriptionId(sample)}>{sample.description}</CardBody>
        <CardFooter>
          {/* The card itself is the accessible control (selectable action +
              Enter/Space); this visible CTA is a mouse affordance only. The
              Button renders as a non-interactive span so there is no focusable
              aria-hidden control, and clicks bubble up to the card. */}
          <Button
            variant="secondary"
            component="span"
            aria-hidden="true"
            className={`${styles.sampleCta}${this.props.isCreating ? ' pf-m-disabled' : ''}`}
            data-testid="agent-sample-card-cta"
          >
            Create agent
          </Button>
        </CardFooter>
      </Card>
    ));
  }

  render(): React.ReactElement {
    return (
      <Panel>
        <PanelHeader>
          <Title headingLevel="h2" size="lg">
            Select a Sample
          </Title>
          <Content>
            <Content component="small">Select a sample to create an agent.</Content>
          </Content>
        </PanelHeader>
        <PanelMain>
          <PanelMainBody>{this.buildCardsList()}</PanelMainBody>
        </PanelMain>
      </Panel>
    );
  }
}

export default AgentSamplesList;
