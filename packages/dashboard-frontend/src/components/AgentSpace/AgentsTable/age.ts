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

import { format } from 'date-fns';

import { formatDate, getFormattedDate } from '@/services/helpers/dates';

/**
 * The always-absolute, year-bearing rendering of an age timestamp, used for
 * the age cell's title and screen-reader text.
 *
 * Local to the agents list on purpose: the shared `formatDate` omits the year,
 * and `getFormattedDate` renders relative text within one hour — the trap that
 * made fresh-agent titles duplicate the visible relative age.
 */
export function formatAbsoluteDate(timestampMs: number): string {
  return format(timestampMs, 'MMM dd, yyyy, h:mm aaaa');
}

// The relative-age window of the agents list: within it an age renders as
// "N minutes/hours/days ago", beyond it the shared absolute format returns.
const RELATIVE_AGE_LIMIT_DAYS = 7;

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

/**
 * Whether an age renders as relative text ("Just now", "N ... ago") in the
 * agents list. Future timestamps and ages beyond the seven-day window render
 * absolute, so they must not get the relative-only screen-reader duplicate.
 */
export function isRelativeAge(timestampMs: number, nowMs: number = Date.now()): boolean {
  const ageMs = nowMs - timestampMs;
  return ageMs >= 0 && ageMs <= RELATIVE_AGE_LIMIT_DAYS * MS_PER_DAY;
}

/**
 * Formats the age of an agent sandbox row: relative ("Just now",
 * "N minutes/hours/days ago") within the first seven days, and the shared
 * absolute rendering beyond that. A future timestamp (clock skew) renders
 * the absolute format directly: `getFormattedDate` would route it to
 * formatDistanceToNow and render an "in N minutes" string that reads as
 * an age. Local to the agents list so no other `getFormattedDate`
 * consumer changes behavior.
 */
export function formatAgentAge(timestampMs: number, nowMs: number = Date.now()): string {
  const ageMs = nowMs - timestampMs;
  if (ageMs < 0) {
    return formatDate(timestampMs);
  }
  if (!isRelativeAge(timestampMs, nowMs)) {
    return getFormattedDate(timestampMs);
  }
  if (ageMs < MS_PER_MINUTE) {
    return 'Just now';
  }
  if (ageMs < MS_PER_HOUR) {
    const minutes = Math.floor(ageMs / MS_PER_MINUTE);
    return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  }
  if (ageMs < MS_PER_DAY) {
    const hours = Math.floor(ageMs / MS_PER_HOUR);
    return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  }
  const days = Math.floor(ageMs / MS_PER_DAY);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}
