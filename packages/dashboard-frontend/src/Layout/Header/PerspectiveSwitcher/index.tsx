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
  Dropdown,
  DropdownItem,
  DropdownList,
  MenuToggle,
  MenuToggleElement,
} from '@patternfly/react-core';
import { History } from 'history';
import React, { useContext, useState } from 'react';
import { connect, ConnectedProps } from 'react-redux';

import { Perspective, PERSPECTIVE_LABELS, PerspectiveContext } from '@/contexts/Perspective';
import { buildAgentSpaceListLocation, buildWorkspacesLocation } from '@/services/helpers/location';
import { RootState } from '@/store';
import { selectAgentSandboxEnabled } from '@/store/ClusterConfig/selectors';

const PERSPECTIVES: Perspective[] = ['workspaces', 'agentSpace'];

type Props = MappedProps & {
  history: History;
};

export const PerspectiveSwitcherComponent: React.FC<Props> = ({ agentSandboxEnabled, history }) => {
  const [isOpen, setIsOpen] = useState(false);
  const currentLabelId = React.useId();
  const { perspective, setPerspective } = useContext(PerspectiveContext);

  if (!agentSandboxEnabled) {
    return null;
  }

  const handleSelect = (nextPerspective: Perspective): void => {
    setIsOpen(false);
    if (nextPerspective === perspective) {
      return;
    }

    setPerspective(nextPerspective);
    history.push(
      nextPerspective === 'agentSpace' ? buildAgentSpaceListLocation() : buildWorkspacesLocation(),
    );
  };

  return (
    <Dropdown
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      toggle={(toggleRef: React.Ref<MenuToggleElement>) => (
        <MenuToggle
          id="perspective-switcher-toggle"
          ref={toggleRef}
          aria-labelledby={currentLabelId}
          isExpanded={isOpen}
          onClick={() => setIsOpen(!isOpen)}
          data-testid="perspective-switcher-toggle"
        >
          <span id={currentLabelId}>{PERSPECTIVE_LABELS[perspective]}</span>
        </MenuToggle>
      )}
    >
      <DropdownList>
        {PERSPECTIVES.map(nextPerspective => (
          <DropdownItem
            key={nextPerspective}
            isSelected={nextPerspective === perspective}
            onClick={() => handleSelect(nextPerspective)}
            data-testid={`perspective-switcher-item-${nextPerspective}`}
          >
            {PERSPECTIVE_LABELS[nextPerspective]}
          </DropdownItem>
        ))}
      </DropdownList>
    </Dropdown>
  );
};

const mapStateToProps = (state: RootState) => ({
  agentSandboxEnabled: selectAgentSandboxEnabled(state),
});

const connector = connect(mapStateToProps);

type MappedProps = ConnectedProps<typeof connector>;

export default connector(PerspectiveSwitcherComponent);
