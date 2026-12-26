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

import { AgentSandboxErrorCode } from '@eclipse-che/common';

/** Request validation failure that must surface as a 4xx field error, never a 500. */
export class AgentSandboxValidationError extends Error {
  readonly code: AgentSandboxErrorCode;

  constructor(code: AgentSandboxErrorCode, message: string) {
    super(message);
    this.name = 'AgentSandboxValidationError';
    this.code = code;
  }
}

export function isAgentSandboxValidationError(
  error: unknown,
): error is AgentSandboxValidationError {
  return error instanceof AgentSandboxValidationError;
}

/**
 * Makes a user-supplied value safe to interpolate into an error message:
 * removes control characters and truncates it to 64 characters, so a hostile
 * or oversized input cannot inject line breaks or flood the response.
 */
export function sanitizeForErrorMessage(value: string): string {
  // Control characters are removed deliberately — this is the sanitizer's
  // purpose, so the lint rule does not apply here.
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 64);
}

/**
 * Narrow structural check for a DevWorkspace name-collision error: the
 * Kubernetes API rejects a create whose metadata.name already exists with a
 * 409 status code, which the devworkspace client wraps preserving the code
 * on `statusCode` (the wrapper's `name` is a caller-supplied API label, not
 * a stable class name). The only 409 reachable from the sandbox create call
 * is a name collision, so a statusCode-based check cannot misclassify.
 */
export function isDevWorkspaceNameCollisionError(
  error: unknown,
): error is Error & { statusCode: number } {
  return error instanceof Error && (error as { statusCode?: unknown }).statusCode === 409;
}
