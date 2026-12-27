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

import { helpers } from '@eclipse-che/common';

import { getAxiosInstance } from '@/services/axios-wrapper/getAxiosInstance';
import { dashboardBackendPrefix } from '@/services/backend-client/const';

/**
 * The resolver pre-flight must never wedge the page that awaits it: a host
 * that accepts the connection but never answers is cut off after this
 * window, matching the shared axios instance default.
 */
const RESOLVER_TIMEOUT_MS = 15000;

export async function getDataResolver<T>(location: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RESOLVER_TIMEOUT_MS);
  try {
    const response = await getAxiosInstance().post<T>(
      `${dashboardBackendPrefix}/data/resolver`,
      {
        url: location,
      },
      { signal: controller.signal },
    );

    return response?.data;
  } catch (e) {
    throw new Error(`Failed to resolve data. ${helpers.errors.getMessage(e)}`);
  } finally {
    clearTimeout(timer);
  }
}
