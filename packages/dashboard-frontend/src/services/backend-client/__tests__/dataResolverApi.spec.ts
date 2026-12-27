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

import { getAxiosInstance } from '@/services/axios-wrapper/getAxiosInstance';
import { dashboardBackendPrefix } from '@/services/backend-client/const';
import { getDataResolver } from '@/services/backend-client/dataResolverApi';

describe('getDataResolver', () => {
  const location = 'https://github.com/org/repo';

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('posts the location to the resolver through the shared axios instance', async () => {
    const postSpy = jest
      .spyOn(getAxiosInstance(), 'post')
      .mockResolvedValue({ data: { resolved: true } });

    await getDataResolver(location);

    expect(postSpy).toHaveBeenCalledWith(
      `${dashboardBackendPrefix}/data/resolver`,
      { url: location },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('rejects with the wrapped message when the request fails', async () => {
    jest.spyOn(getAxiosInstance(), 'post').mockRejectedValue(new Error('boom'));

    await expect(getDataResolver(location)).rejects.toThrow('Failed to resolve data. boom');
  });

  it('rejects within the timeout when the resolver never answers', async () => {
    jest.useFakeTimers();
    const instance = getAxiosInstance();
    const originalAdapter = instance.defaults.adapter;
    // An adapter that hangs forever: it only settles when the request's
    // abort signal fires, so the timeout must come from the caller.
    instance.defaults.adapter = config =>
      new Promise((_resolve, reject) => {
        const signal = config.signal as unknown as AbortSignal | undefined;
        if (signal) {
          signal.addEventListener('abort', () => reject(new Error('canceled')));
        }
      });

    const assertion = expect(getDataResolver(location)).rejects.toThrow('Failed to resolve data.');

    await jest.advanceTimersByTimeAsync(15000);

    await assertion;
    instance.defaults.adapter = originalAdapter;
  });
});
