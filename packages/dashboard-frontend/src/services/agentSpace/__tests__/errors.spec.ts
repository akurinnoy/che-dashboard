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
  isGitRepoValidationError,
} from '@/services/agentSpace/errors';

/**
 * Builds an error shaped like an axios error carrying an HTTP response,
 * the shape `helpers.errors.includesAxiosResponse` detects.
 */
function axiosError(status: number, message: string): unknown {
  return {
    isAxiosError: true,
    config: { url: '/dashboard/api/data/resolver' },
    response: {
      status,
      statusText: status === 403 ? 'Forbidden' : 'Not Found',
      headers: {},
      config: { url: '/dashboard/api/data/resolver' },
      data: { message },
    },
  };
}

describe('agent space errors', () => {
  describe('getGitRepoErrorMessage', () => {
    it('should report a private repository when the resolver rejects private addresses', () => {
      const error = axiosError(403, 'Requests to private addresses are not allowed');

      expect(getGitRepoErrorMessage(error)).toBe(GIT_REPO_PRIVATE_MESSAGE);
    });

    it('should report a private repository when the source is not in the allowed sources list', () => {
      const error = axiosError(403, 'URL is not in the allowed sources list');

      expect(getGitRepoErrorMessage(error)).toBe(GIT_REPO_PRIVATE_MESSAGE);
    });

    it('should report an unreachable repository for other failures', () => {
      const error = axiosError(404, 'Not Found');

      expect(getGitRepoErrorMessage(error)).toBe(GIT_REPO_UNREACHABLE_MESSAGE);
    });

    it('should report a private repository for a resolver-wrapped rejection of private addresses', () => {
      const error = new Error(
        'Failed to resolve data. Requests to private addresses are not allowed',
      );

      expect(getGitRepoErrorMessage(error)).toBe(GIT_REPO_PRIVATE_MESSAGE);
    });

    it('should report an unreachable repository for a resolver-wrapped 404', () => {
      const error = new Error('Failed to resolve data. Not Found');

      expect(getGitRepoErrorMessage(error)).toBe(GIT_REPO_UNREACHABLE_MESSAGE);
    });
  });

  describe('isGitRepoValidationError', () => {
    it('should recognize axios-shaped errors', () => {
      expect(
        isGitRepoValidationError(axiosError(403, 'Requests to private addresses are not allowed')),
      ).toBe(true);
    });

    it('should recognize resolver-wrapped errors', () => {
      expect(
        isGitRepoValidationError(
          new Error('Failed to resolve data. Requests to private addresses are not allowed'),
        ),
      ).toBe(true);
    });

    it('should not recognize axios errors with an unrelated status', () => {
      expect(isGitRepoValidationError(axiosError(401, 'Unauthorized'))).toBe(false);
    });

    it('should not recognize plain errors', () => {
      expect(isGitRepoValidationError(new Error('boom'))).toBe(false);
    });
  });

  describe('getAgentCreationErrorMessage', () => {
    it('should extract the message from a plain error', () => {
      expect(getAgentCreationErrorMessage(new Error('boom'))).toBe('boom');
    });
  });
});
