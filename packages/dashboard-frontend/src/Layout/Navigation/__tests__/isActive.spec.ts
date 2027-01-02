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

import isActive from '@/Layout/Navigation/isActive';
import { ROUTE } from '@/Routes';

describe('Active navigation item', () => {
  it('should match equal paths', () => {
    const itemPath = ROUTE.GET_STARTED;
    const activePath = ROUTE.GET_STARTED;

    expect(isActive(itemPath, activePath)).toEqual(true);
  });

  it('should match the "workspaces list" to the "workspace details" path', () => {
    const itemPath = ROUTE.WORKSPACES;
    const activePath = '/workspace/namespace/workspaceName';

    expect(isActive(itemPath, activePath)).toEqual(true);
  });

  it('should not match to not defined path', () => {
    const itemPath = ROUTE.WORKSPACES;
    expect(isActive(itemPath, undefined)).toEqual(false);
  });

  it('should not match different paths', () => {
    const itemPath = ROUTE.WORKSPACES;
    const activePath = ROUTE.GET_STARTED;
    expect(isActive(itemPath, activePath)).toEqual(false);
  });

  it('should match the "agents list" to an agent details path', () => {
    const itemPath = ROUTE.AGENT_SPACE_LIST;
    const activePath = '/agents/user-che/agent-a';
    expect(isActive(itemPath, activePath)).toEqual(true);
  });

  it('should match the "agents list" to an agent details tab path', () => {
    const itemPath = ROUTE.AGENT_SPACE_LIST;
    const activePath = '/agents/user-che/agent-a/events';
    expect(isActive(itemPath, activePath)).toEqual(true);
  });

  it('should not match the "agents list" to the create agent path', () => {
    const itemPath = ROUTE.AGENT_SPACE_LIST;
    const activePath = ROUTE.AGENT_SPACE_CREATE;
    expect(isActive(itemPath, activePath)).toEqual(false);
  });

  it('should match the "create agent" item only on the create path', () => {
    const itemPath = ROUTE.AGENT_SPACE_CREATE;
    expect(isActive(itemPath, ROUTE.AGENT_SPACE_CREATE)).toEqual(true);
    expect(isActive(itemPath, ROUTE.AGENT_SPACE_LIST)).toEqual(false);
    expect(isActive(itemPath, '/agents/user-che/agent-a')).toEqual(false);
  });
});
