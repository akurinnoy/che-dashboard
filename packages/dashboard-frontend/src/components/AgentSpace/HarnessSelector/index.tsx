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
  FormGroup,
  FormHelperText,
  HelperText,
  HelperTextItem,
  MenuToggle,
  MenuToggleElement,
  Panel,
  PanelHeader,
  PanelMain,
  PanelMainBody,
  Title,
} from '@patternfly/react-core';
import React from 'react';

import { AgentHarness } from '@/services/agentSpace/catalog';

export type Props = {
  harnesses: AgentHarness[];
  selectedHarnessId: string;
  onSelect: (harnessId: string) => void;
};

/**
 * A dumb dropdown listing the harnesses it is given.
 * The caller decides what is offered - only harnesses with a
 * published provider are ever passed in.
 */
const HarnessSelector: React.FunctionComponent<Props> = ({
  harnesses,
  selectedHarnessId,
  onSelect,
}) => {
  const [isOpen, setIsOpen] = React.useState<boolean>(false);

  const selectedHarness = harnesses.find(harness => harness.id === selectedHarnessId);
  const hasHarnesses = harnesses.length > 0;

  const handleSelect = (harnessId: string): void => {
    setIsOpen(false);
    onSelect(harnessId);
  };

  return (
    <Panel>
      <PanelHeader>
        <Title headingLevel="h2" size="lg">
          Select a Harness
        </Title>
      </PanelHeader>
      <PanelMain>
        <PanelMainBody>
          <FormGroup
            fieldId="agent-harness-toggle"
            label={
              <>
                Harness <span className="pf-v6-screen-reader">required</span>
              </>
            }
            isRequired={true}
          >
            <Dropdown
              isOpen={isOpen}
              toggle={(toggleRef: React.Ref<MenuToggleElement>) => (
                <MenuToggle
                  id="agent-harness-toggle"
                  aria-describedby="agent-harness-helper-text"
                  ref={toggleRef}
                  isFullWidth
                  isDisabled={!hasHarnesses}
                  onClick={() => setIsOpen(!isOpen)}
                  isExpanded={isOpen}
                  data-testid="agent-harness-toggle"
                >
                  {selectedHarness?.label || (hasHarnesses ? '' : 'No harnesses available')}
                </MenuToggle>
              )}
              onOpenChange={setIsOpen}
            >
              <DropdownList>
                {harnesses.map(harness => (
                  <DropdownItem
                    key={harness.id}
                    onClick={() => handleSelect(harness.id)}
                    isSelected={harness.id === selectedHarnessId}
                    data-testid="agent-harness-item"
                  >
                    {harness.label}
                  </DropdownItem>
                ))}
              </DropdownList>
            </Dropdown>
            <FormHelperText>
              <HelperText>
                <HelperTextItem id="agent-harness-helper-text">
                  The agent CLI that runs in the sandbox. Its model keys come from an OpenShell
                  provider your administrator manages.
                </HelperTextItem>
              </HelperText>
            </FormHelperText>
          </FormGroup>
        </PanelMainBody>
      </PanelMain>
    </Panel>
  );
};

export default HarnessSelector;
