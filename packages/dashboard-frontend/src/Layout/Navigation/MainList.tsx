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

import { NavList } from '@patternfly/react-core';
import React from 'react';
import { connect, ConnectedProps } from 'react-redux';

import { Perspective, PerspectiveContext } from '@/contexts/Perspective';
import NavigationMainItem from '@/Layout/Navigation/MainItem';
import { ROUTE } from '@/Routes';
import { RootState } from '@/store';
import { selectAgentSandboxEnabled } from '@/store/ClusterConfig/selectors';
import { selectAllWorkspaces } from '@/store/Workspaces/selectors';

import { NavigationItemObject } from '.';

type Props = MappedProps & {
  activePath: string;
};

export class NavigationMainList extends React.PureComponent<Props> {
  private buildItems(perspective: Perspective): NavigationItemObject[] {
    const { agentSandboxEnabled, allWorkspaces } = this.props;

    if (perspective === 'agentSpace' && agentSandboxEnabled) {
      return [
        { to: ROUTE.AGENT_SPACE_LIST, label: 'Agents' },
        { to: ROUTE.AGENT_SPACE_CREATE, label: 'Create Agent' },
      ];
    }

    const allWorkspacesNumber = allWorkspaces.length;

    return [
      { to: ROUTE.GET_STARTED, label: 'Create Workspace' },
      { to: ROUTE.WORKSPACES, label: `Workspaces (${allWorkspacesNumber})` },
    ];
  }

  public render(): React.ReactElement {
    const { activePath } = this.props;

    return (
      <PerspectiveContext.Consumer>
        {({ perspective }: { perspective: Perspective }) => {
          const navItems = this.buildItems(perspective).map(item => {
            return <NavigationMainItem key={item.label} item={item} activePath={activePath} />;
          });

          return <NavList>{navItems}</NavList>;
        }}
      </PerspectiveContext.Consumer>
    );
  }
}

const mapStateToProps = (state: RootState) => ({
  allWorkspaces: selectAllWorkspaces(state),
  agentSandboxEnabled: selectAgentSandboxEnabled(state),
});

const connector = connect(mapStateToProps);

type MappedProps = ConnectedProps<typeof connector>;
export default connector(NavigationMainList);
