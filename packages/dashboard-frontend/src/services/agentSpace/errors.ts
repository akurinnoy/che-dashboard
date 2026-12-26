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
 * Maps a git repository validation failure — always the plain `Error` the
 * data resolver rethrows prefixed with its failure message — onto a
 * user-facing message: a private or disallowed repository host is explained
 * distinctly, every other failure is reported as an unreachable repository.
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
