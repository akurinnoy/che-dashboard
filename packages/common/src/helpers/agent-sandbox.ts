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

import { AgentSandboxFailureReason } from '../constants';

// The fallback patterns require reachability or progress context so that
// unrelated free text — a registry "bad gateway" during an image pull, a
// plain "request timed out" — does not misclassify the failure. Messages
// like "timed out waiting for the deployment" without the ProgressTimeout
// reason code now fall back to a generic failure: the reason code is the
// primary signal and the fallback only catches explicit progress wording.
const GATEWAY_UNREACHABLE_PATTERN =
  /gateway[^\n]{0,40}(unreachable|unavailable)|unreachable[^\n]{0,40}gateway/i;
const PROGRESS_TIMEOUT_PATTERN = /progress[\s-]*(timeout|deadline)/i;

/**
 * Classifies the failure reason of a `FailedStart: True` condition from its
 * raw reason code and message. This is the single source of truth shared by
 * the backend status mapping and the frontend status mirror, so a full fetch
 * and a DevWorkspace-only live watch update classify the same condition
 * identically.
 *
 * Known condition reason codes are matched first, case-insensitively: the
 * operator's `GatewayUnavailable` and `GatewayUnreachable` codes map to the
 * contract's `GatewayUnreachable` reason, and `ProgressTimeout` maps to
 * `ProgressTimeout`. When no known code matches, the regex fallback inspects
 * the free-text reason and message. The operator's reason vocabulary is not
 * fully verified yet, so the fallback is deliberately kept for conditions
 * that carry no known code.
 */
export function classifyAgentSandboxFailureReason(
  reason: string | undefined,
  message: string | undefined,
): AgentSandboxFailureReason | undefined {
  switch (reason?.toLowerCase()) {
    case 'gatewayunavailable':
    case 'gatewayunreachable':
      return AgentSandboxFailureReason.GATEWAY_UNREACHABLE;
    case 'progresstimeout':
      return AgentSandboxFailureReason.PROGRESS_TIMEOUT;
  }
  const text = `${reason ?? ''} ${message ?? ''}`;
  if (GATEWAY_UNREACHABLE_PATTERN.test(text)) {
    return AgentSandboxFailureReason.GATEWAY_UNREACHABLE;
  }
  if (PROGRESS_TIMEOUT_PATTERN.test(text)) {
    return AgentSandboxFailureReason.PROGRESS_TIMEOUT;
  }
  return undefined;
}
