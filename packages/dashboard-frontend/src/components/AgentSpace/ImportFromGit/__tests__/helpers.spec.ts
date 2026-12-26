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

import { ValidatedOptions } from '@patternfly/react-core';

import { validatePublicHttpsLocation } from '@/components/AgentSpace/ImportFromGit/helpers';

describe('validatePublicHttpsLocation', () => {
  it.each([
    ['https://github.com/eclipse-che/che-dashboard', ValidatedOptions.success],
    ['http://github.com/org/repo', ValidatedOptions.error],
    ['git@github.com:org/repo.git', ValidatedOptions.error],
    ['ssh://git@github.com/org/repo', ValidatedOptions.error],
    ['https://user:pass@github.com/org/repo', ValidatedOptions.error],
    ['https://user@github.com/org/repo', ValidatedOptions.error],
    ['not a url', ValidatedOptions.error],
    ['', ValidatedOptions.default],
    ['   ', ValidatedOptions.default],
  ])('should validate %j', (location, expected) => {
    expect(validatePublicHttpsLocation(location)).toEqual(expected);
  });
});
