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

import { AGENT_HARNESSES, AGENT_SAMPLES, getOfferedHarnesses } from '@/services/agentSpace/catalog';

describe('agent space catalog', () => {
  test('should offer only harnesses backed by a published provider', () => {
    const offered = getOfferedHarnesses();

    expect(offered).toHaveLength(1);
    expect(offered[0]).toMatchObject({ id: 'opencode', label: 'OpenCode' });
  });

  test('should compute the offered harnesses once', () => {
    // the catalog is static for the session - callers render against the
    // same array on every call instead of re-running the filter
    expect(getOfferedHarnesses()).toBe(getOfferedHarnesses());
  });

  test('should keep unpublished harnesses in the catalog but not offer them', () => {
    expect(AGENT_HARNESSES.map(harness => harness.id)).toContain('claude');
    expect(getOfferedHarnesses().map(harness => harness.id)).not.toContain('claude');
  });

  test('should hold a single empty-sandbox sample without a location', () => {
    expect(AGENT_SAMPLES).toHaveLength(1);

    const [sample] = AGENT_SAMPLES;
    expect(sample).toMatchObject({
      id: 'universal-developer-agent',
      title: 'Universal Developer Agent Image',
      description:
        'An agent on the Universal Developer Image with an empty /sandbox. No repository is cloned.',
    });
    expect(sample.location).toBeUndefined();
  });
});
