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

import { AGENT_SANDBOX_PROVIDER_ATTRIBUTE } from '@eclipse-che/common';
import { Button, Label, LabelProps, MenuToggle } from '@patternfly/react-core';
import { EllipsisVIcon } from '@patternfly/react-icons';
import { ActionsColumn, IAction, Table, Tbody, Td, Th, Thead, Tr } from '@patternfly/react-table';
import React from 'react';

import { formatAgentAge } from '@/components/AgentSpace/AgentsTable/age';
import { AGENT_HARNESSES } from '@/services/agentSpace/catalog';
import { AgentStatus, getAgentStatus } from '@/services/agentSpace/status';
import devfileApi from '@/services/devfileApi';

export interface AgentsTableRowActions {
  onStart: (devworkspace: devfileApi.DevWorkspace) => void;
  onStop: (devworkspace: devfileApi.DevWorkspace) => void;
  onDelete: (devworkspace: devfileApi.DevWorkspace) => void;
  onOpen: (devworkspace: devfileApi.DevWorkspace) => void;
}

export type Props = {
  devworkspaces: devfileApi.DevWorkspace[];
  actions: AgentsTableRowActions;
};

export const EMPTY_VALUE = '—';

const COLUMNS = ['Agent', 'Status', 'Repository', 'Harness', 'Age'];

export function getStatusLabelProps(status: AgentStatus): Pick<LabelProps, 'status' | 'color'> {
  switch (status) {
    case 'Running':
      return { status: 'success' };
    case 'Starting':
      return { status: 'info' };
    case 'Failed':
      return { status: 'danger' };
    case 'Stopped':
      return { color: 'grey' };
  }
}

/** A stopped or failed agent can be started; a starting or running one cannot. */
export function canStartAgent(status: AgentStatus): boolean {
  return status === 'Stopped' || status === 'Failed';
}

/** A starting or running agent can be stopped; a stopped or failed one cannot. */
export function canStopAgent(status: AgentStatus): boolean {
  return status === 'Starting' || status === 'Running';
}

/**
 * Reads the git repository URL the agent was created from — the origin
 * remote of the first template project, mirroring how the backend builder
 * stores it. An empty /sandbox agent has no projects.
 */
export function getRepositoryUrl(devworkspace: devfileApi.DevWorkspace): string {
  const project = devworkspace.spec?.template.projects?.[0];
  const repositoryUrl = project?.git?.remotes?.origin;
  return typeof repositoryUrl === 'string' && repositoryUrl !== '' ? repositoryUrl : EMPTY_VALUE;
}

/**
 * Reads the provider name of the harness the agent runs, stored by the
 * backend builder in the template attributes. Anything but a non-blank
 * string — including a missing attribute — renders as an empty value.
 */
export function getProviderName(devworkspace: devfileApi.DevWorkspace): string {
  const provider = devworkspace.spec?.template.attributes?.[AGENT_SANDBOX_PROVIDER_ATTRIBUTE];
  return typeof provider === 'string' && provider !== '' ? provider : EMPTY_VALUE;
}

/**
 * Maps the raw provider attribute of a DevWorkspace to the catalog's harness
 * display label (e.g. `opencode` renders as `OpenCode`). An unknown provider
 * renders verbatim and a missing attribute as an empty value.
 */
export function getHarnessDisplayName(devworkspace: devfileApi.DevWorkspace): string {
  const provider = getProviderName(devworkspace);
  if (provider === EMPTY_VALUE) {
    return EMPTY_VALUE;
  }
  const harness = AGENT_HARNESSES.find(
    candidate => candidate.providerName === provider || candidate.id === provider,
  );
  return harness ? harness.label : provider;
}

function getAge(devworkspace: devfileApi.DevWorkspace): string {
  const created = devworkspace.metadata.creationTimestamp;
  if (!created) {
    return EMPTY_VALUE;
  }
  const createdMs = new Date(created).getTime();
  if (Number.isNaN(createdMs)) {
    return EMPTY_VALUE;
  }
  return formatAgentAge(createdMs);
}

/**
 * A dumb table listing the agent sandboxes: their name as the single open
 * affordance, the derived status, and the repository, harness, and age read
 * back from the DevWorkspace. The caller owns the start, stop, delete, and
 * open behavior through the action callbacks.
 */
const AgentsTable: React.FunctionComponent<Props> = ({ devworkspaces, actions }) => {
  const buildActionItems = (devworkspace: devfileApi.DevWorkspace): IAction[] => {
    const { status } = getAgentStatus(devworkspace, undefined);
    return [
      {
        title: 'Start',
        isDisabled: !canStartAgent(status),
        onClick: () => actions.onStart(devworkspace),
      },
      {
        title: 'Stop',
        isDisabled: !canStopAgent(status),
        onClick: () => actions.onStop(devworkspace),
      },
      { title: 'Delete', onClick: () => actions.onDelete(devworkspace) },
    ];
  };

  return (
    <Table aria-label="Agents" variant="compact">
      <Thead>
        <Tr>
          {COLUMNS.map(title => (
            <Th key={title} width={title === 'Repository' ? 25 : undefined}>
              {title}
            </Th>
          ))}
          <Th screenReaderText="Actions" />
        </Tr>
      </Thead>
      <Tbody>
        {devworkspaces.map(devworkspace => {
          const status = getAgentStatus(devworkspace, undefined);
          return (
            <Tr key={devworkspace.metadata.uid}>
              <Td dataLabel="Agent">
                <Button variant="link" isInline onClick={() => actions.onOpen(devworkspace)}>
                  {devworkspace.metadata.name}
                </Button>
              </Td>
              <Td dataLabel="Status">
                <Label {...getStatusLabelProps(status.status)}>{status.label}</Label>
                {status.reason ? (
                  <div data-testid="agent-status-reason">{status.reason}</div>
                ) : null}
              </Td>
              <Td dataLabel="Repository">{getRepositoryUrl(devworkspace)}</Td>
              <Td dataLabel="Harness">{getHarnessDisplayName(devworkspace)}</Td>
              <Td dataLabel="Age">{getAge(devworkspace)}</Td>
              <Td isActionCell>
                <ActionsColumn
                  items={buildActionItems(devworkspace)}
                  actionsToggle={({ isOpen, onToggle, toggleRef }) => (
                    <MenuToggle
                      ref={toggleRef}
                      aria-label={`Actions for ${devworkspace.metadata.name}`}
                      onClick={onToggle}
                      isExpanded={isOpen}
                      variant="plain"
                    >
                      <EllipsisVIcon />
                    </MenuToggle>
                  )}
                />
              </Td>
            </Tr>
          );
        })}
      </Tbody>
    </Table>
  );
};

export default AgentsTable;
