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

import { formatAbsoluteDate, formatAgentAge } from '@/components/AgentSpace/AgentsTable/age';
import { formatDate, getFormattedDate } from '@/services/helpers/dates';

const NOW = new Date('2026-12-28T12:00:00Z').getTime();
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

describe('formatAgentAge', () => {
  test('renders "Just now" for an age under one minute', () => {
    expect(formatAgentAge(NOW - 10_000, NOW)).toBe('Just now');
  });

  test('renders minutes ago within the first hour', () => {
    expect(formatAgentAge(NOW - 30 * MS_PER_MINUTE, NOW)).toBe('30 minutes ago');
    expect(formatAgentAge(NOW - MS_PER_MINUTE, NOW)).toBe('1 minute ago');
  });

  test('renders hours ago within the first day', () => {
    expect(formatAgentAge(NOW - 4 * MS_PER_HOUR, NOW)).toBe('4 hours ago');
    expect(formatAgentAge(NOW - MS_PER_HOUR, NOW)).toBe('1 hour ago');
  });

  test('renders days ago within the first seven days', () => {
    expect(formatAgentAge(NOW - MS_PER_DAY, NOW)).toBe('1 day ago');
    expect(formatAgentAge(NOW - 2 * MS_PER_DAY, NOW)).toBe('2 days ago');
    expect(formatAgentAge(NOW - 7 * MS_PER_DAY, NOW)).toBe('7 days ago');
  });

  test('falls back to the shared absolute format beyond the first seven days', () => {
    expect(formatAgentAge(NOW - 8 * MS_PER_DAY, NOW)).toBe(getFormattedDate(NOW - 8 * MS_PER_DAY));
  });

  test('renders the absolute format for a future timestamp', () => {
    const future = NOW + MS_PER_MINUTE;
    // clock skew must not read as a relative age ("in 1 minute")
    expect(formatAgentAge(future, NOW)).toBe(formatDate(future));
    expect(formatAgentAge(future, NOW)).not.toMatch(/^in /);
  });
});

describe('formatAbsoluteDate', () => {
  test('renders a year-bearing absolute timestamp', () => {
    expect(formatAbsoluteDate(new Date(2026, 11, 28, 11, 30).getTime())).toBe(
      'Dec 28, 2026, 11:30 a.m.',
    );
  });
});
