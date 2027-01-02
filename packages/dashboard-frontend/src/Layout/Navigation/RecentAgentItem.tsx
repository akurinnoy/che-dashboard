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

import { NavItem } from '@patternfly/react-core';
import { History } from 'history';
import React from 'react';

import { getAgentStatusIcon } from '@/components/AgentSpace/AgentsTable';
import styles from '@/Layout/Navigation/index.module.css';
import { getAgentStatus } from '@/services/agentSpace/status';
import devfileApi from '@/services/devfileApi';
import { buildAgentSpaceDetailsLocation } from '@/services/helpers/location';

export type Props = {
  agent: devfileApi.DevWorkspace;
  activePath: string;
  history: History;
  namespace: string;
};

/**
 * A recent agent entry of the Agents perspective sidebar. The whole row opens
 * the agent details, and the entry of the currently open agent is marked as
 * the active navigation item.
 */
export class NavigationRecentAgentItem extends React.PureComponent<Props> {
  private getTarget(): string {
    const { agent, namespace } = this.props;
    return buildAgentSpaceDetailsLocation(
      agent.metadata.namespace || namespace,
      agent.metadata.name,
    );
  }

  private isActive(): boolean {
    const target = this.getTarget();
    const { activePath } = this.props;
    return activePath === target || activePath.startsWith(`${target}/`);
  }

  private openAgent(): void {
    this.props.history.push(this.getTarget());
  }

  private handleKeyDown(event: React.KeyboardEvent): void {
    // Ignore events bubbled up from child elements.
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.openAgent();
    }
  }

  public render(): React.ReactElement {
    const { agent } = this.props;
    const status = getAgentStatus(agent, undefined);
    const target = this.getTarget();
    const isActive = this.isActive();
    const titleClassName = `${styles.titleHover} ${isActive ? styles.active : ''}`.trim();

    return (
      <NavItem
        id={target}
        data-testid={target}
        itemId={target}
        isActive={isActive}
        className={styles.navItem}
        preventDefault={true}
        tabIndex={0}
        onClick={() => this.openAgent()}
        onKeyDown={(event: React.KeyboardEvent) => this.handleKeyDown(event)}
      >
        <span
          data-testid="recent-agent-item"
          className={styles.agentNavLink}
          title={agent.metadata.name}
        >
          <span
            data-testid="recent-agent-status-icon"
            data-status={status.status}
            className={styles.agentNavLinkIcon}
          >
            {getAgentStatusIcon(status.status)}
          </span>
          <span className={`${titleClassName} ${styles.agentNavLinkName}`}>
            {agent.metadata.name}
          </span>
          <span className="pf-v6-screen-reader">{status.label}</span>
        </span>
      </NavItem>
    );
  }
}

export default NavigationRecentAgentItem;
