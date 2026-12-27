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

import { ValidatedOptions } from '@patternfly/react-core';

/**
 * Validates that a location is a public HTTPS Git repository URL.
 *
 * An empty or whitespace-only location is left unvalidated (`default`) so the
 * create button is simply disabled, while anything non-empty that is not a
 * parseable `https://` URL — including `http://`, `ssh://` and `git@host:`
 * forms — is rejected. A URL carrying userinfo (`https://user@host` or
 * `https://user:pass@host`) is rejected too: credentials in the URL would be
 * embedded verbatim into the sandbox devfile's git remote, where anyone able
 * to read the DevWorkspace could extract them.
 */
export function validatePublicHttpsLocation(location: string): ValidatedOptions {
  const trimmed = location.trim();
  if (trimmed.length === 0) {
    return ValidatedOptions.default;
  }

  try {
    const url = new URL(trimmed);
    if (url.protocol === 'https:' && url.username === '' && url.password === '') {
      return ValidatedOptions.success;
    }
  } catch {
    // not a parseable URL — fall through to the error below
  }

  return ValidatedOptions.error;
}
