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

import React from 'react';
import { connect, ConnectedProps } from 'react-redux';

import NavigateHome from '@/Routes/NavigateHome';
import { RootState } from '@/store';
import { selectAgentSandboxEnabled } from '@/store/ClusterConfig/selectors';

type Props = {
  children: React.ReactNode;
} & MappedProps;

class AgentSpaceGate extends React.PureComponent<Props> {
  public render(): React.ReactElement {
    if (this.props.agentSandboxEnabled) {
      return <>{this.props.children}</>;
    }
    return <NavigateHome />;
  }
}

const mapStateToProps = (state: RootState) => ({
  agentSandboxEnabled: selectAgentSandboxEnabled(state),
});
const connector = connect(mapStateToProps);

type MappedProps = ConnectedProps<typeof connector>;

export default connector(AgentSpaceGate);
