// SPDX-License-Identifier: MIT

/**
 * Permissive number parsing (docs/parsing-heuristics.md §6).
 *
 * Values arrive as `7.24%`, `1,234.00`, `$1,234`, `(0.55)` for an accounting
 * negative, and as plain junk. The rule that matters is the last one: anything
 * unparseable fails to **null**, never to zero. A zero weight and an unknown
 * weight are opposite claims, and a row that failed to parse is excluded
 * downstream with its reason recorded (INV-3) rather than quietly held at 0%.
 *
 * The vendored `parseNumber` in `adapters/csv.ts` already does almost all of
 * this. This module adds the one thing it cannot: refusing a cell whose text is
 * a cash label rather than a number. `parseNumber('-')` is already null, but a
 * ticker column holding `Cash&Other` needs the same answer from the *value*
 * side, and the vendored file is not edited in place (SF-17).
 */

import { parseNumber } from './adapters/csv.ts';
import { CASH_LIKE } from './aliases.ts';

/**
 * Parse a cell that should hold a number.
 *
 * Returns null for an empty cell, a dash, a cash label, or anything that does
 * not resolve to a finite number.
 */
export function parseValue(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const trimmed = raw.trim();
  if (CASH_LIKE.has(trimmed.toLowerCase())) return null;
  const value = parseNumber(trimmed);
  return value !== null && Number.isFinite(value) ? value : null;
}

/** Whether a cell reads as a number at all. Used to score candidate tables. */
export function looksNumeric(raw: string): boolean {
  return parseValue(raw) !== null;
}

/**
 * The number of decimal places an issuer actually published
 * (docs/parsing-heuristics.md §11).
 *
 * The modal count over a sample, not the maximum: one value written to six
 * places in a file of two-place values is a stray, and taking the maximum would
 * credit the whole fund with a precision it does not have. Per fund, because
 * funds are not assumed to share a precision.
 *
 * This is what sets the fund's resolution floor, and through it the tolerance
 * band in `consensus.ts`. A fund publishing two decimal places cannot express a
 * difference finer than half of one hundredth of a percentage point, so calling
 * a smaller difference a departure from the group is reading the rounding.
 */
export const DECIMALS_SAMPLE = 400;

export function modalDecimals(values: readonly string[]): number | null {
  const counts: number[] = [];
  for (const raw of values.slice(0, DECIMALS_SAMPLE)) {
    const v = raw.trim().replaceAll('%', '').replaceAll(' ', '');
    if (v === '') continue;
    if (v.includes('.')) {
      counts.push((v.split('.').pop() as string).length);
    } else if (/^\d+$/.test(v.replace(/^-/, ''))) {
      counts.push(0);
    }
  }
  if (counts.length === 0) return null;

  const tally = new Map<number, number>();
  for (const d of counts) tally.set(d, (tally.get(d) ?? 0) + 1);

  let modal = counts[0] as number;
  let best = 0;
  for (const [d, n] of [...tally].sort((a, b) => a[0] - b[0])) {
    if (n > best) {
      best = n;
      modal = d;
    }
  }
  return modal;
}

/**
 * The finest difference a fund publishing `decimals` places could express, in
 * basis points.
 *
 * A percentage published to `d` places rounds to a half-ulp of
 * `0.5 × 10^−d` percentage points, and one percentage point is 100 basis
 * points, so the floor is `50 × 10^−d` bp. Two places gives 0.5 bp, which is
 * the number the specification quotes.
 */
export function resolutionFloorBp(decimals: number): number {
  return 0.5 * 10 ** (2 - decimals);
}
