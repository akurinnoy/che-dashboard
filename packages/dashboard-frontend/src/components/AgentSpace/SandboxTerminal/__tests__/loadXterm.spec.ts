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

import { loadXterm } from '@/components/AgentSpace/SandboxTerminal/loadXterm';

describe('loadXterm', () => {
  it('should resolve the terminal and fit addon constructors', async () => {
    const bundle = await loadXterm();

    expect(typeof bundle.Terminal).toBe('function');
    expect(typeof bundle.FitAddon).toBe('function');
  });

  it('should construct a terminal exposing the expected terminal API', async () => {
    const bundle = await loadXterm();
    const terminal = new bundle.Terminal({});

    expect(typeof terminal.open).toBe('function');
    expect(typeof terminal.write).toBe('function');
    expect(typeof terminal.loadAddon).toBe('function');
    expect(typeof terminal.dispose).toBe('function');
    expect(typeof terminal.focus).toBe('function');

    terminal.dispose();
  });

  it('should construct a fit addon exposing the expected addon API', async () => {
    const bundle = await loadXterm();
    const fitAddon = new bundle.FitAddon();

    expect(typeof fitAddon.fit).toBe('function');
    expect(typeof fitAddon.dispose).toBe('function');
  });
});
