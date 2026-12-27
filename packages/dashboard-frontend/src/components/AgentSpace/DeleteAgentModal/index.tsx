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

import { AGENT_SANDBOX_SKIP_CLEANUP_ANNOTATION } from '@eclipse-che/common';
import {
  Alert,
  AlertVariant,
  Button,
  ButtonVariant,
  Checkbox,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalVariant,
} from '@patternfly/react-core';
import React from 'react';

import { getAgentStatus } from '@/services/agentSpace/status';
import devfileApi from '@/services/devfileApi';

export type Props = {
  devworkspace: devfileApi.DevWorkspace | undefined;
  isPending: boolean;
  error: string | undefined;
  onCancel: () => void;
  onDelete: (skipCleanup: boolean) => void;
};

/**
 * The delete confirmation of the agent list. The caller owns the state: the
 * `devworkspace` names the agent to delete, `isPending` marks the request in
 * flight, and `error` carries the failure of the last attempt — the modal then
 * stays open so the user can retry, optionally through the skip-cleanup
 * escape hatch. The checkbox is never set silently: it is off by default and
 * only the user's click turns it on.
 */
const DeleteAgentModal: React.FunctionComponent<Props> = ({
  devworkspace,
  isPending,
  error,
  onCancel,
  onDelete,
}) => {
  const [skipCleanup, setSkipCleanup] = React.useState(false);

  React.useEffect(() => {
    setSkipCleanup(false);
  }, [devworkspace]);

  if (devworkspace === undefined) {
    return null;
  }

  const agentName = devworkspace.metadata.name;
  const isRunning = getAgentStatus(devworkspace, undefined).status === 'Running';
  const title = 'Delete agent?';

  return (
    <Modal
      aria-label={title}
      variant={ModalVariant.small}
      isOpen
      onClose={onCancel}
      elementToFocus="[data-pf-initial-focus]"
    >
      <ModalHeader title={title} titleIconVariant="warning" />
      <ModalBody>
        <p data-pf-initial-focus tabIndex={-1} style={{ outline: 'none' }}>
          {isRunning
            ? `The agent '${agentName}' is running. It will be stopped and deleted.`
            : `Are you sure you want to delete the agent '${agentName}'?`}
        </p>
        <Checkbox
          id="agent-skip-cleanup"
          data-testid="agent-skip-cleanup"
          isChecked={skipCleanup}
          label={`Skip the gateway cleanup (${AGENT_SANDBOX_SKIP_CLEANUP_ANNOTATION}): the Kubernetes resources behind the gateway are left in place. Use it only when the gateway is unreachable and the delete keeps failing.`}
          onChange={(_event, checked: boolean) => setSkipCleanup(checked)}
        />
        {error !== undefined ? (
          <Alert
            data-testid="agent-delete-error"
            isInline
            variant={AlertVariant.danger}
            title={error}
          />
        ) : null}
      </ModalBody>
      <ModalFooter>
        <Button
          variant={ButtonVariant.danger}
          isDisabled={isPending}
          onClick={() => onDelete(skipCleanup)}
        >
          Delete
        </Button>
        <Button variant="link" onClick={onCancel}>
          Cancel
        </Button>
      </ModalFooter>
    </Modal>
  );
};

export default DeleteAgentModal;
