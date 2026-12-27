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
  getAgentCreationErrorMessage,
  getGitRepoErrorMessage,
  GIT_REPO_PRIVATE_MESSAGE,
  GIT_REPO_UNREACHABLE_MESSAGE,
} from '@/services/agentSpace/errors';

describe('agent space errors', () => {
  describe('getGitRepoErrorMessage', () => {
    it('should report a private repository when the resolver rejects private addresses', () => {
      const error = new Error(
        'Failed to resolve data. Requests to private addresses are not allowed',
      );

      expect(getGitRepoErrorMessage(error)).toBe(GIT_REPO_PRIVATE_MESSAGE);
    });

    it('should report a private repository when the source is not in the allowed sources list', () => {
      const error = new Error('Failed to resolve data. URL is not in the allowed sources list');

      expect(getGitRepoErrorMessage(error)).toBe(GIT_REPO_PRIVATE_MESSAGE);
    });

    it('should report an unreachable repository for other failures', () => {
      const error = new Error('Failed to resolve data. Request failed with status code 404');

      expect(getGitRepoErrorMessage(error)).toBe(GIT_REPO_UNREACHABLE_MESSAGE);
    });
  });

  describe('getAgentCreationErrorMessage', () => {
    it('should extract the message from a plain error', () => {
      expect(getAgentCreationErrorMessage(new Error('boom'))).toBe('boom');
    });
  });
});
