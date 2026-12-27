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
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalVariant,
} from '@patternfly/react-core';
import React from 'react';

import devfileApi from '@/services/devfileApi';

export type Props = {
  action: 'start' | 'stop' | undefined;
  devworkspace: devfileApi.DevWorkspace | undefined;
  isPending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

/**
 * The start and stop confirmation dialogs of the agent list. The caller owns
 * the state: `action` and `devworkspace` name the pending operation, and the
 * modal is not rendered while either is missing.
 */
const AgentActionModals: React.FunctionComponent<Props> = ({
  action,
  devworkspace,
  isPending,
  onCancel,
  onConfirm,
}) => {
  if (action === undefined || devworkspace === undefined) {
    return null;
  }

  const agentName = devworkspace.metadata.name;
  const title = `${action === 'start' ? 'Start' : 'Stop'} agent?`;

  return (
    <Modal
      aria-label={title}
      variant={ModalVariant.small}
      isOpen
      onClose={onCancel}
      elementToFocus="[data-pf-initial-focus]"
    >
      <ModalHeader title={title} />
      <ModalBody>
        <p data-pf-initial-focus tabIndex={-1} style={{ outline: 'none' }}>
          {`Are you sure you want to ${action} the agent '${agentName}'?`}
        </p>
      </ModalBody>
      <ModalFooter>
        <Button isDisabled={isPending} onClick={onConfirm}>
          Confirm
        </Button>
        <Button variant="link" onClick={onCancel}>
          Cancel
        </Button>
      </ModalFooter>
    </Modal>
  );
};

export default AgentActionModals;
