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

import devfileApi from '@/services/devfileApi';

/**
 * Fail-closed guard for lifecycle actions: a request may only be issued once
 * the sandbox DevWorkspace is loaded.
 *
 * The action buttons are disabled in this state; this guard is
 * defense-in-depth so a handler cannot act on an unknown state.
 */
export function isSandboxRequestable(devworkspace: devfileApi.DevWorkspace | undefined): boolean {
  return devworkspace !== undefined;
}
