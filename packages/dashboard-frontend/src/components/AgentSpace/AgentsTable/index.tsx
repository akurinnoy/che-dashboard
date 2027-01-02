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

import { Button, Icon, Label, LabelProps, MenuToggle, Spinner } from '@patternfly/react-core';
import {
  BullseyeIcon,
  EllipsisVIcon,
  ExclamationCircleIcon,
  MoonIcon,
} from '@patternfly/react-icons';
import { ActionsColumn, IAction, Table, Tbody, Td, Th, Thead, Tr } from '@patternfly/react-table';
import React from 'react';

import {
  formatAbsoluteDate,
  formatAgentAge,
  isRelativeAge,
} from '@/components/AgentSpace/AgentsTable/age';
import styles from '@/components/AgentSpace/AgentsTable/age.module.css';
import {
  AgentStatus,
  canStartAgent,
  canStopAgent,
  EMPTY_VALUE,
  getAgentStatus,
  getHarnessDisplayName,
} from '@/services/agentSpace/status';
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

const COLUMNS = ['Status', 'Name', 'Repository', 'Harness', 'Age'];

export function getStatusLabelProps(
  status: AgentStatus,
): Pick<LabelProps, 'status' | 'color' | 'icon'> {
  // PF's status prop drives color + icon for the semantic states; Stopped has
  // no status equivalent, so it sets color and icon explicitly.
  switch (status) {
    case 'Running':
      return { status: 'success' };
    case 'Starting':
      return { status: 'info' };
    case 'Failed':
      return { status: 'danger' };
    case 'Stopped':
      return { color: 'purple', icon: <MoonIcon /> };
  }
}

/**
 * The status icon used by the sidebar's recent agent entries. Running and
 * Failed reuse the semantic success/danger treatments of the status badge,
 * Stopped reuses its purple moon, and Starting is the spinner arc shown while
 * the sandbox is being created.
 */
export function getAgentStatusIcon(status: AgentStatus): React.ReactElement {
  switch (status) {
    case 'Running':
      return (
        <Icon status="success">
          <BullseyeIcon />
        </Icon>
      );
    case 'Starting':
      return <Spinner size="sm" aria-hidden="true" />;
    case 'Failed':
      return (
        <Icon status="danger">
          <ExclamationCircleIcon />
        </Icon>
      );
    case 'Stopped':
      return (
        <Icon>
          <MoonIcon color="var(--pf-t--global--color--nonstatus--purple--default)" />
        </Icon>
      );
  }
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

interface AgentAge {
  text: string;
  dateTime: string | undefined;
  absolute: string | undefined;
  isRelative: boolean;
}

function getAge(devworkspace: devfileApi.DevWorkspace): AgentAge {
  const created = devworkspace.metadata.creationTimestamp;
  if (!created) {
    return { text: EMPTY_VALUE, dateTime: undefined, absolute: undefined, isRelative: false };
  }
  const createdMs = new Date(created).getTime();
  if (Number.isNaN(createdMs)) {
    return { text: EMPTY_VALUE, dateTime: undefined, absolute: undefined, isRelative: false };
  }
  return {
    text: formatAgentAge(createdMs),
    dateTime: new Date(createdMs).toISOString(),
    absolute: formatAbsoluteDate(createdMs),
    isRelative: isRelativeAge(createdMs),
  };
}

function renderAge(devworkspace: devfileApi.DevWorkspace): React.ReactNode {
  const { text, dateTime, absolute, isRelative } = getAge(devworkspace);
  if (dateTime === undefined || absolute === undefined) {
    return text;
  }
  return (
    <time dateTime={dateTime} title={absolute}>
      {text}
      {isRelative ? (
        <>
          {' '}
          <span className={styles.visuallyHidden}>{absolute}</span>
        </>
      ) : null}
    </time>
  );
}

/**
 * A dumb table listing the agent sandboxes: their name as the single open
 * affordance, the derived status, and the repository, harness, and age read
 * back from the DevWorkspace. The caller owns the start, stop, delete, and
 * open behavior through the action callbacks.
 */
const AgentsTable: React.FunctionComponent<Props> = ({ devworkspaces, actions }) => {
  const buildActionItems = (
    devworkspace: devfileApi.DevWorkspace,
    status: AgentStatus,
  ): IAction[] => {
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
              <Td dataLabel="Status">
                <Label {...getStatusLabelProps(status.status)}>{status.label}</Label>
                {status.reason ? (
                  <div data-testid="agent-status-reason">{status.reason}</div>
                ) : null}
              </Td>
              <Td dataLabel="Name">
                <Button variant="link" isInline onClick={() => actions.onOpen(devworkspace)}>
                  {devworkspace.metadata.name}
                </Button>
              </Td>
              <Td dataLabel="Repository">{getRepositoryUrl(devworkspace)}</Td>
              <Td dataLabel="Harness">{getHarnessDisplayName(devworkspace)}</Td>
              <Td dataLabel="Age">{renderAge(devworkspace)}</Td>
              <Td isActionCell>
                <ActionsColumn
                  items={buildActionItems(devworkspace, status.status)}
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
