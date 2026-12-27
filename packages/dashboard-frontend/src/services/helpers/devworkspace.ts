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
} from '@eclipse-che/common';

import * as devfileApi from '@/services/devfileApi/devfileApi';

/**
 * Check to see if the workspace is a web terminal
 * @param workspace The workspace you want to check
 */
export function isWebTerminal(workspace: devfileApi.DevWorkspace): boolean {
  const labels = workspace?.metadata?.labels;
  return labels?.['console.openshift.io/terminal'] !== undefined;
}

/**
 * Check to see if the workspace is an agent sandbox: its devfile carries
 * the agent sandbox workload-kind attribute. Agent sandboxes are managed
 * through their own flow — they must not enter the workspaces store and
 * its sidebar counts.
 * @param workspace The workspace you want to check
 */
export function isAgentSandboxWorkspace(workspace: devfileApi.DevWorkspace): boolean {
  const attributes = workspace?.spec?.template?.attributes;
  return attributes?.[AGENT_SANDBOX_WORKLOAD_KIND_ATTRIBUTE] === AGENT_SANDBOX_WORKLOAD_KIND;
}
