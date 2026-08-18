// SPDX-License-Identifier: MIT

/**
 * The join key, and the only join key (INV-4, SF-08, AGENTS.md §5.1).
 *
 * This is `clean_ticker` from the pandas prototype, unchanged, because it was
 * already right.
 */

/**
 * Trim, uppercase, and settle the class-share separator on `.`.
 *
 * The whole rule. Two publishers spell the same security differently — the xt
 * export writes `BRK/B`, the Slickcharts S&P snapshot writes `BRK.B` — and the
 * dot is the form the benchmark sources use, so the dot wins. `BF.B` is the
 * other S&P name this affects.
 *
 * What it deliberately does not do:
 *
 * - It does not merge share classes. `GOOG` and `GOOGL` appear in both
 *   benchmark snapshots at different weights, and folding them together would
 *   silently answer a question nobody asked.
 * - It does not touch exchange suffixes. `100 HK`, `22UA GR` and `285A JP` are
 *   real foreign listings in `xt_holdings.csv`; they pass through and simply
 *   never match a US benchmark, which is the correct answer rather than an
 *   error.
 * - It does not strip anything it does not recognise. A ticker this function
 *   cannot make sense of is still a ticker; a row with no ticker at all is
 *   unreadable and is disclosed as such (INV-3).
 */
export function canonicalTicker(raw: string): string {
  return raw.trim().toUpperCase().replaceAll('-', '.').replaceAll('/', '.');
}

/** Whether a canonicalised ticker is usable as a join key at all. */
export function isUsableTicker(canonical: string): boolean {
  if (canonical === '') return false;
  // A cell holding a placeholder is not a ticker. Issuer exports use these for
  // "not applicable" and they would otherwise join with each other across files.
  if (canonical === '-' || canonical === '--' || canonical === 'N/A' || canonical === 'NA') {
    return false;
  }
  // Must contain at least one letter. A bare number is a row index or a CUSIP
  // fragment, not a symbol.
  return /[A-Z]/.test(canonical);
}
