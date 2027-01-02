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

import { ROUTE } from '@/Routes';

export default function isActive(itemPath: string, activePath: string | undefined): boolean {
  if (itemPath === activePath) {
    return true;
  } else if (activePath && itemPath === ROUTE.WORKSPACES) {
    return /\/workspace\//.test(activePath);
  } else if (activePath && itemPath === ROUTE.AGENT_SPACE_LIST) {
    // The Agents item stays current on the details routes (including the
    // starting view and routed tabs), but the create route has its own item.
    return activePath.startsWith('/agents/') && activePath !== ROUTE.AGENT_SPACE_CREATE;
  }
  return false;
}
