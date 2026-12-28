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

import { format, formatDistanceToNow } from 'date-fns';

import { formatDate, formatRelativeDate, getFormattedDate } from '@/services/helpers/dates';

jest.mock('date-fns', () => {
  return {
    format: jest.fn(),
    formatDistanceToNow: jest.fn(),
  };
});

describe('dates', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('formatDate', () => {
    const date = new Date('2000-11-01T00:00:00.000Z');
    formatDate(date);
    expect(format).toHaveBeenCalledWith(date, 'MMM dd, h:mm aaaa');
  });

  test('formatRelativeDate', () => {
    const date = new Date('2000-11-01T00:00:00.000Z');
    formatRelativeDate(date);
    expect(formatDistanceToNow).toHaveBeenCalledWith(date, { addSuffix: true });
  });

  describe('getFormattedDate', () => {
    it('should call `formatDistanceToNow` (5 seconds ago)', () => {
      const date = new Date(Date.now() - 5_000);
      getFormattedDate(date);
      expect(formatDistanceToNow).toHaveBeenCalled();
      expect(format).not.toHaveBeenCalled();
    });

    it('should return non-relative date', () => {
      const date = new Date('2000-11-01T00:00:00.000Z');
      getFormattedDate(date);
      expect(formatDistanceToNow).not.toHaveBeenCalled();
      expect(format).toHaveBeenCalled();
    });

    it('should be unchanged for existing consumers: a four-hour-old date renders absolutely, not relatively', () => {
      // The agents list renders its own relative ages; the shared helper
      // keeps its within-one-hour relative window so no other consumer
      // changes behavior. A four-hour-old date must route to the absolute
      // formatter: if the shared window were ever widened to cover it, the
      // call would route to formatDistanceToNow instead and this goes red.
      jest.mocked(format).mockReturnValue('absolute-format');
      const date = Date.now() - 4 * 3_600_000;
      expect(getFormattedDate(date)).toBe('absolute-format');
      expect(format).toHaveBeenCalledWith(date, 'MMM dd, h:mm aaaa');
      expect(formatDistanceToNow).not.toHaveBeenCalled();
    });
  });
});
