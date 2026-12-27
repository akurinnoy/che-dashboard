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
import { subscribeAgentSandboxesWatch } from '@/services/agentSpace/agentSandboxesWatch';
import { WebsocketClient } from '@/services/backend-client/websocketClient';
import { ChannelListener } from '@/services/backend-client/websocketClient/messageHandler';
import devfileApi from '@/services/devfileApi';

jest.mock('@/inversify.config', () => ({
  container: { get: jest.fn() },
}));

jest.mock('@/services/backend-client/websocketClient', () => ({
  WebsocketClient: jest.fn(),
}));

describe('subscribeAgentSandboxesWatch', () => {
  const namespace = 'user-che';

  let addChannelMessageListener: jest.Mock;
  let removeChannelMessageListener: jest.Mock;
  let onDevWorkspaceChange: jest.Mock;
  let onDevWorkspaceDeleted: jest.Mock;

  beforeEach(() => {
    addChannelMessageListener = jest.fn();
    removeChannelMessageListener = jest.fn();
    (container.get as unknown as jest.Mock).mockReturnValue({
      addChannelMessageListener,
      removeChannelMessageListener,
    });
    onDevWorkspaceChange = jest.fn();
    onDevWorkspaceDeleted = jest.fn();
  });

  function buildSandboxDevWorkspace(name: string, ns: string): devfileApi.DevWorkspace {
    return {
      apiVersion: 'workspace.devfile.io/v1alpha2',
      kind: 'DevWorkspace',
      metadata: { name, namespace: ns, uid: 'test-uid' },
      spec: {
        started: true,
        template: {
          components: [],
          attributes: {
            [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: AGENT_SANDBOX_WORKLOAD_KIND,
          },
        },
      },
      status: { phase: 'Running', devworkspaceId: 'test-devworkspace-id' },
    } as devfileApi.DevWorkspace;
  }

  function buildDevWorkspace(name: string, ns: string): devfileApi.DevWorkspace {
    return {
      apiVersion: 'workspace.devfile.io/v1alpha2',
      kind: 'DevWorkspace',
      metadata: { name, namespace: ns, uid: 'test-uid' },
      spec: { started: true, template: { components: [] } },
      status: { phase: 'Running', devworkspaceId: 'test-devworkspace-id' },
    } as devfileApi.DevWorkspace;
  }

  function buildMessage(
    eventPhase: api.webSocket.EventPhase,
    devWorkspace: devfileApi.DevWorkspace,
  ): api.webSocket.NotificationMessage {
    return {
      eventPhase,
      devWorkspace,
    } as api.webSocket.DevWorkspaceMessage;
  }

  function getRegisteredListener(): ChannelListener {
    expect(addChannelMessageListener).toHaveBeenCalledTimes(1);
    const [channel, listener] = addChannelMessageListener.mock.calls[0];
    expect(channel).toBe(api.webSocket.Channel.DEV_WORKSPACE);
    return listener;
  }

  function subscribe(): ReturnType<typeof subscribeAgentSandboxesWatch> {
    return subscribeAgentSandboxesWatch(namespace, onDevWorkspaceChange, onDevWorkspaceDeleted);
  }

  it('should register a DEV_WORKSPACE channel message listener once', () => {
    subscribe();

    expect(container.get).toHaveBeenCalledWith(WebsocketClient);
    expect(addChannelMessageListener).toHaveBeenCalledTimes(1);
    expect(addChannelMessageListener).toHaveBeenCalledWith(
      api.webSocket.Channel.DEV_WORKSPACE,
      expect.any(Function),
    );
    expect(removeChannelMessageListener).not.toHaveBeenCalled();
  });

  it('should forward a sandbox devworkspace to the change callback', () => {
    subscribe();
    const listener = getRegisteredListener();

    const devWorkspace = buildSandboxDevWorkspace('agent-sandbox', namespace);
    listener(buildMessage(api.webSocket.EventPhase.MODIFIED, devWorkspace));

    expect(onDevWorkspaceChange).toHaveBeenCalledTimes(1);
    expect(onDevWorkspaceChange).toHaveBeenCalledWith(devWorkspace);
    expect(onDevWorkspaceDeleted).not.toHaveBeenCalled();
  });

  it('should forward a just added sandbox devworkspace to the change callback', () => {
    subscribe();
    const listener = getRegisteredListener();

    const devWorkspace = buildSandboxDevWorkspace('agent-sandbox', namespace);
    listener(buildMessage(api.webSocket.EventPhase.ADDED, devWorkspace));

    expect(onDevWorkspaceChange).toHaveBeenCalledWith(devWorkspace);
    expect(onDevWorkspaceDeleted).not.toHaveBeenCalled();
  });

  it('should forward a deleted sandbox devworkspace to the delete callback only', () => {
    subscribe();
    const listener = getRegisteredListener();

    const devWorkspace = buildSandboxDevWorkspace('agent-sandbox', namespace);
    listener(buildMessage(api.webSocket.EventPhase.DELETED, devWorkspace));

    expect(onDevWorkspaceDeleted).toHaveBeenCalledTimes(1);
    expect(onDevWorkspaceDeleted).toHaveBeenCalledWith(devWorkspace);
    expect(onDevWorkspaceChange).not.toHaveBeenCalled();
  });

  it('should not forward a sandbox devworkspace from a different namespace', () => {
    subscribe();
    const listener = getRegisteredListener();

    listener(
      buildMessage(
        api.webSocket.EventPhase.MODIFIED,
        buildSandboxDevWorkspace('agent-sandbox', 'other-ns'),
      ),
    );

    expect(onDevWorkspaceChange).not.toHaveBeenCalled();
    expect(onDevWorkspaceDeleted).not.toHaveBeenCalled();
  });

  it('should not forward a deleted sandbox devworkspace from a different namespace', () => {
    subscribe();
    const listener = getRegisteredListener();

    listener(
      buildMessage(
        api.webSocket.EventPhase.DELETED,
        buildSandboxDevWorkspace('agent-sandbox', 'other-ns'),
      ),
    );

    expect(onDevWorkspaceChange).not.toHaveBeenCalled();
    expect(onDevWorkspaceDeleted).not.toHaveBeenCalled();
  });

  it('should not forward a regular devworkspace without the workload-kind attribute', () => {
    subscribe();
    const listener = getRegisteredListener();

    listener(
      buildMessage(api.webSocket.EventPhase.MODIFIED, buildDevWorkspace('workspace', namespace)),
    );

    expect(onDevWorkspaceChange).not.toHaveBeenCalled();
    expect(onDevWorkspaceDeleted).not.toHaveBeenCalled();
  });

  it('should not forward a devworkspace with a different workload-kind attribute value', () => {
    subscribe();
    const listener = getRegisteredListener();

    const devWorkspace = {
      ...buildDevWorkspace('workspace', namespace),
      spec: {
        started: true,
        template: {
          components: [],
          attributes: { [AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE]: 'other-kind' },
        },
      },
    } as devfileApi.DevWorkspace;
    listener(buildMessage(api.webSocket.EventPhase.MODIFIED, devWorkspace));

    expect(onDevWorkspaceChange).not.toHaveBeenCalled();
    expect(onDevWorkspaceDeleted).not.toHaveBeenCalled();
  });

  it('should not forward a non-DevWorkspace message', () => {
    subscribe();
    const listener = getRegisteredListener();

    listener({ eventPhase: api.webSocket.EventPhase.MODIFIED, devWorkspace: {} });

    expect(onDevWorkspaceChange).not.toHaveBeenCalled();
    expect(onDevWorkspaceDeleted).not.toHaveBeenCalled();
  });

  it('should not forward a message that is not a devworkspace message', () => {
    subscribe();
    const listener = getRegisteredListener();

    listener({
      eventPhase: api.webSocket.EventPhase.ERROR,
      status: {},
    } as api.webSocket.NotificationMessage);

    expect(onDevWorkspaceChange).not.toHaveBeenCalled();
    expect(onDevWorkspaceDeleted).not.toHaveBeenCalled();
  });

  it('should remove the registered listener exactly once on unsubscribe', () => {
    const handle = subscribe();
    const listener = getRegisteredListener();

    handle.unsubscribe();

    expect(removeChannelMessageListener).toHaveBeenCalledTimes(1);
    expect(removeChannelMessageListener).toHaveBeenCalledWith(
      api.webSocket.Channel.DEV_WORKSPACE,
      listener,
    );
  });
});
