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

import { api } from '@eclipse-che/common';

import { container } from '@/inversify.config';
import { WebsocketClient } from '@/services/backend-client/websocketClient';
import { ChannelListener } from '@/services/backend-client/websocketClient/messageHandler';
import devfileApi, { isDevWorkspace } from '@/services/devfileApi';

/**
 * A handle to stop watching the agent sandbox.
 */
export interface AgentSandboxWatchHandle {
  unsubscribe: () => void;
}

/**
 * Watches a single agent sandbox over the DEV_WORKSPACE websocket channel.
 *
 * The bootstrap already subscribes the DEV_WORKSPACE channel for the user's
 * namespace, so this only registers a channel message listener and filters
 * it for the sandbox — calling `subscribeToChannel` here would overwrite the
 * bootstrap's subscription entry.
 *
 * Deletions are not forwarded: once the sandbox is gone there is no
 * DevWorkspace left to show.
 */
export function subscribeAgentSandboxWatch(
  namespace: string,
  agentName: string,
  onDevWorkspaceChange: (devworkspace: devfileApi.DevWorkspace) => void,
): AgentSandboxWatchHandle {
  const websocketClient = container.get(WebsocketClient);

  const listener: ChannelListener = message => {
    if (api.webSocket.isDevWorkspaceMessage(message) === false) {
      return;
    }

    const { eventPhase, devWorkspace } = message;

    if (eventPhase === api.webSocket.EventPhase.DELETED) {
      return;
    }

    if (isDevWorkspace(devWorkspace) === false) {
      return;
    }

    const { name, namespace: devWorkspaceNamespace } = devWorkspace.metadata;
    if (name !== agentName || devWorkspaceNamespace !== namespace) {
      return;
    }

    onDevWorkspaceChange(devWorkspace);
  };

  websocketClient.addChannelMessageListener(api.webSocket.Channel.DEV_WORKSPACE, listener);

  return {
    unsubscribe: () =>
      websocketClient.removeChannelMessageListener(api.webSocket.Channel.DEV_WORKSPACE, listener),
  };
}
