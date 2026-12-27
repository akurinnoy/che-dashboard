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
  AGENT_SANDBOX_WORKLOAD_KIND,
  AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE,
  api,
} from '@eclipse-che/common';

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
 * Only a DevWorkspace whose template carries the agent sandbox workload kind
 * is forwarded: a regular workspace DevWorkspace colliding on the name must
 * not stream into the details view, mirroring how the by-name routes reject
 * non-sandbox DevWorkspaces.
 *
 * Deletions are forwarded to `onDevWorkspaceDeleted` so the details view can
 * show a terminal state instead of a stale phase rendered forever; every
 * other update of the watched sandbox is forwarded to `onDevWorkspaceChange`.
 *
 * Limitation: the DEV_WORKSPACE websocket subscription is bootstrap-scoped
 * to the user's default namespace. Events only ever arrive for that
 * namespace, so watching any other namespace receives no live updates;
 * this is unsupported for now and the subscription manager is not
 * redesigned here.
 */
export function subscribeAgentSandboxWatch(
  namespace: string,
  agentName: string,
  onDevWorkspaceChange: (devworkspace: devfileApi.DevWorkspace) => void,
  onDevWorkspaceDeleted: (devworkspace: devfileApi.DevWorkspace) => void,
): AgentSandboxWatchHandle {
  const websocketClient = container.get(WebsocketClient);

  const listener: ChannelListener = message => {
    if (api.webSocket.isDevWorkspaceMessage(message) === false) {
      return;
    }

    const { eventPhase, devWorkspace } = message;

    if (isDevWorkspace(devWorkspace) === false) {
      return;
    }

    const { name, namespace: devWorkspaceNamespace } = devWorkspace.metadata;
    if (name !== agentName || devWorkspaceNamespace !== namespace) {
      return;
    }

    const workloadKind =
      devWorkspace.spec?.template?.attributes?.[AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE];
    if (workloadKind !== AGENT_SANDBOX_WORKLOAD_KIND) {
      return;
    }

    if (eventPhase === api.webSocket.EventPhase.DELETED) {
      onDevWorkspaceDeleted(devWorkspace);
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
