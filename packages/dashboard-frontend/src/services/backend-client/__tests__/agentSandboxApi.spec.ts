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

import mockAxios from 'axios';

import {
  createAgentSandbox,
  deleteAgentSandbox,
  getAgentSandbox,
  listAgentSandboxes,
  startAgentSandbox,
  stopAgentSandbox,
} from '@/services/backend-client/agentSandboxApi';
import devfileApi from '@/services/devfileApi';

describe('Agent sandbox API', () => {
  const mockGet = mockAxios.get as jest.Mock;
  const mockPost = mockAxios.post as jest.Mock;
  const mockDelete = mockAxios.delete as jest.Mock;

  afterEach(() => {
    jest.resetAllMocks();
  });

  const devWorkspace = {
    apiVersion: 'workspace.devfile.io/v1alpha2',
    kind: 'DevWorkspace',
    metadata: {
      name: 'agent-sandbox-abcd1234',
      namespace: 'user-che',
    },
    spec: {
      started: true,
      template: {},
    },
  } as devfileApi.DevWorkspace;

  const mockSandboxResponse = {
    data: { devWorkspace, status: { status: 'Running' } },
  };

  describe('createAgentSandbox', () => {
    it('should create an agent sandbox from a git repository location', async () => {
      mockPost.mockResolvedValueOnce(mockSandboxResponse);

      const result = await createAgentSandbox('ns', {
        harness: 'opencode',
        location: 'https://github.com/org/repo',
      });

      expect(mockPost).toHaveBeenCalled();
      expect(mockPost.mock.calls[0][0]).toBe('/dashboard/api/namespace/ns/agent-sandboxes');
      expect(mockPost.mock.calls[0][1]).toEqual({
        providerName: 'opencode',
        project: { repositoryUrl: 'https://github.com/org/repo' },
      });

      expect(result).toEqual(devWorkspace);
    });

    it('should create an empty sandbox without the project field', async () => {
      mockPost.mockResolvedValueOnce(mockSandboxResponse);

      const result = await createAgentSandbox('ns', { harness: 'opencode' });

      expect(mockPost.mock.calls[0][0]).toBe('/dashboard/api/namespace/ns/agent-sandboxes');
      const requestBody = mockPost.mock.calls[0][1];
      expect(requestBody).toEqual({ providerName: 'opencode' });
      expect(requestBody).not.toHaveProperty('project');

      expect(result).toEqual(devWorkspace);
    });

    it('should wrap a creation failure with a descriptive message', async () => {
      mockPost.mockRejectedValueOnce(new Error('boom'));

      await expect(createAgentSandbox('ns', { harness: 'opencode' })).rejects.toThrow(
        'Failed to create an agent sandbox. boom',
      );
    });
  });

  describe('getAgentSandbox', () => {
    it('should fetch the agent sandbox by name', async () => {
      mockGet.mockResolvedValueOnce(mockSandboxResponse);

      const result = await getAgentSandbox('ns', 'agent-sandbox-abcd1234');

      expect(mockGet).toHaveBeenCalled();
      expect(mockGet.mock.calls[0][0]).toBe(
        '/dashboard/api/namespace/ns/agent-sandboxes/agent-sandbox-abcd1234',
      );

      expect(result).toEqual(devWorkspace);
    });

    it('should wrap a fetch failure with a descriptive message', async () => {
      mockGet.mockRejectedValueOnce(new Error('boom'));

      await expect(getAgentSandbox('ns', 'agent-sandbox-abcd1234')).rejects.toThrow(
        "Failed to fetch the agent sandbox 'agent-sandbox-abcd1234'. boom",
      );
    });
  });

  describe('startAgentSandbox', () => {
    it('should start the agent sandbox', async () => {
      mockPost.mockResolvedValueOnce(mockSandboxResponse);

      const result = await startAgentSandbox('ns', 'agent-sandbox-abcd1234');

      expect(mockPost.mock.calls[0][0]).toBe(
        '/dashboard/api/namespace/ns/agent-sandboxes/agent-sandbox-abcd1234/start',
      );

      expect(result).toEqual(devWorkspace);
    });

    it('should wrap a start failure with a descriptive message', async () => {
      mockPost.mockRejectedValueOnce(new Error('boom'));

      await expect(startAgentSandbox('ns', 'agent-sandbox-abcd1234')).rejects.toThrow(
        "Failed to start the agent sandbox 'agent-sandbox-abcd1234'. boom",
      );
    });
  });

  describe('listAgentSandboxes', () => {
    it('should list the agent sandboxes of the namespace', async () => {
      const items = [{ devWorkspace, status: { status: 'Running' } }];
      mockGet.mockResolvedValueOnce({ data: { items } });

      const result = await listAgentSandboxes('ns');

      expect(mockGet).toHaveBeenCalled();
      expect(mockGet.mock.calls[0][0]).toBe('/dashboard/api/namespace/ns/agent-sandboxes');
      expect(result).toEqual(items);
    });

    it('should return an empty list when the response carries no items', async () => {
      mockGet.mockResolvedValueOnce({ data: {} });

      const result = await listAgentSandboxes('ns');

      expect(result).toEqual([]);
    });

    it('should wrap a list failure with a descriptive message', async () => {
      mockGet.mockRejectedValueOnce(new Error('boom'));

      await expect(listAgentSandboxes('ns')).rejects.toThrow(
        'Failed to list agent sandboxes. boom',
      );
    });
  });

  describe('stopAgentSandbox', () => {
    it('should stop the agent sandbox', async () => {
      mockPost.mockResolvedValueOnce(mockSandboxResponse);

      const result = await stopAgentSandbox('ns', 'agent-sandbox-abcd1234');

      expect(mockPost.mock.calls[0][0]).toBe(
        '/dashboard/api/namespace/ns/agent-sandboxes/agent-sandbox-abcd1234/stop',
      );

      expect(result).toEqual(devWorkspace);
    });

    it('should wrap a stop failure with a descriptive message', async () => {
      mockPost.mockRejectedValueOnce(new Error('boom'));

      await expect(stopAgentSandbox('ns', 'agent-sandbox-abcd1234')).rejects.toThrow(
        "Failed to stop the agent sandbox 'agent-sandbox-abcd1234'. boom",
      );
    });
  });

  describe('deleteAgentSandbox', () => {
    it('should delete the agent sandbox without a query string by default', async () => {
      mockDelete.mockResolvedValueOnce({ data: undefined });

      await deleteAgentSandbox('ns', 'agent-sandbox-abcd1234');

      expect(mockDelete).toHaveBeenCalled();
      expect(mockDelete.mock.calls[0][0]).toBe(
        '/dashboard/api/namespace/ns/agent-sandboxes/agent-sandbox-abcd1234',
      );
    });

    it('should pass the skipCleanup query string when requested', async () => {
      mockDelete.mockResolvedValueOnce({ data: undefined });

      await deleteAgentSandbox('ns', 'agent-sandbox-abcd1234', true);

      expect(mockDelete.mock.calls[0][0]).toBe(
        '/dashboard/api/namespace/ns/agent-sandboxes/agent-sandbox-abcd1234?skipCleanup=true',
      );
    });

    it('should wrap a delete failure with a descriptive message', async () => {
      mockDelete.mockRejectedValueOnce(new Error('boom'));

      await expect(deleteAgentSandbox('ns', 'agent-sandbox-abcd1234')).rejects.toThrow(
        "Failed to delete the agent sandbox 'agent-sandbox-abcd1234'. boom",
      );
    });
  });
});
