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

import { helpers } from '@eclipse-che/common';

export const GIT_REPO_UNREACHABLE_MESSAGE =
  'The repository could not be reached. Make sure the URL is correct and points to a public repository.';

export const GIT_REPO_PRIVATE_MESSAGE =
  'Private or internal repository hosts cannot be imported. Only public HTTPS repositories are supported.';

/**
 * The message `getDataResolver` wraps every resolver failure with.
 * A plain `Error` starting with it is a repo validation failure that
 * lost its axios response shape while being rethrown.
 */
const GIT_RESOLVER_FAILURE_PREFIX = 'Failed to resolve data.';

/**
 * Recognizes an error produced by the git repository validation,
 * either a raw axios error carrying an HTTP response or the plain
 * `Error` the data resolver rethrows.
 *
 * Only the statuses the resolver validation produces count:
 * an axios failure of an unrelated call (e.g. a 401 from another
 * endpoint) must not be misclassified as a repository problem.
 */
export function isGitRepoValidationError(error: unknown): boolean {
  if (helpers.errors.includesAxiosResponse(error)) {
    const status = error.response.status;
    return status === 403 || status === 404 || status >= 500;
  }
  if (helpers.errors.isErrorLike(error)) {
    return error.message.startsWith(GIT_RESOLVER_FAILURE_PREFIX);
  }
  return false;
}

/**
 * Maps a git repository validation failure onto a user-facing message:
 * a private or disallowed repository host is explained distinctly,
 * every other failure is reported as an unreachable repository.
 */
export function getGitRepoErrorMessage(error: unknown): string {
  const message = helpers.errors.getMessage(error);
  if (message.includes('private addresses') || message.includes('not in the allowed sources')) {
    return GIT_REPO_PRIVATE_MESSAGE;
  }
  return GIT_REPO_UNREACHABLE_MESSAGE;
}

/**
 * Extracts a user-facing message from an agent sandbox creation failure.
 */
export function getAgentCreationErrorMessage(error: unknown): string {
  return helpers.errors.getMessage(error);
}
