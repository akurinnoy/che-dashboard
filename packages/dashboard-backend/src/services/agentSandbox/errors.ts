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
