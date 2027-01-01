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

import { isSandboxRequestable } from '@/pages/AgentSpace/Details/guards';
import devfileApi from '@/services/devfileApi';

describe('isSandboxRequestable', () => {
  it('refuses an unknown sandbox', () => {
    expect(isSandboxRequestable(undefined)).toBe(false);
  });

  it('accepts a loaded sandbox', () => {
    const devworkspace = { metadata: { name: 'sandbox' } } as devfileApi.DevWorkspace;

    expect(isSandboxRequestable(devworkspace)).toBe(true);
  });
});
