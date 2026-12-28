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

/**
 * An agent harness the agent space can run.
 */
export interface AgentHarness {
  id: string;
  label: string;
  /**
   * Name of the published AI provider backing the harness;
   * omitted when no provider is published.
   */
  providerName?: string;
}

/**
 * A ready-made starting point for creating an agent space.
 */
export interface AgentSample {
  id: string;
  title: string;
  description: string;
  /**
   * Public HTTPS git location of the sample;
   * omitted for an empty /sandbox with no repository.
   */
  location?: string;
}

export const AGENT_HARNESSES: readonly AgentHarness[] = [
  { id: 'opencode', label: 'OpenCode', providerName: 'opencode' },
  { id: 'claude', label: 'Claude' },
];

export const AGENT_SAMPLES: readonly AgentSample[] = [
  {
    id: 'universal-developer-agent',
    title: 'Universal Developer Agent Image',
    description:
      'An agent on the Universal Developer Image with an empty /sandbox. No repository is cloned.',
  },
];

/**
 * Only harnesses with a published provider, computed once — the catalog is
 * static for the lifetime of the session, and callers re-read the list on
 * every render.
 */
const OFFERED_HARNESSES: (AgentHarness & { providerName: string })[] = AGENT_HARNESSES.filter(
  (harness): harness is AgentHarness & { providerName: string } =>
    harness.providerName !== undefined,
);

/**
 * Returns only harnesses with a published provider.
 */
export function getOfferedHarnesses(): (AgentHarness & { providerName: string })[] {
  return OFFERED_HARNESSES;
}
