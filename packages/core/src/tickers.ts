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

/**
 * Drop a trailing exchange code, for the files whose convention is to add one.
 *
 * §5.1 leaves suffixes alone, and for `100 HK` and `285A JP` that is right: they
 * are foreign listings, and never matching a US benchmark is the correct answer
 * rather than an error. This is the case §5.1 did not have in front of it.
 * Dimensional writes `DG US` for Dollar General and `TRS US` for TriMas — 1,927
 * of DXUV's 2,037 rows — so the code says which file this is, not which market
 * the security trades on. Read literally, that fund overlaps the S&P 500 on five
 * names and 3.12% of its weight, against 406 names and 66.75% once the code is
 * dropped.
 *
 * So this is not a change to §5.1's rule. It runs *before* it, only when a
 * mapping names the codes to drop, and what it did is counted and disclosed.
 *
 * Only a code separated by a space is dropped, so `UHAL/B U` becomes `UHAL/B`
 * and `FCFS` — which the same file writes with no code at all — is untouched.
 * Longest suffix first, so `US` is tried before `U`.
 */
export function stripExchangeSuffix(raw: string, suffixes: readonly string[]): string {
  const trimmed = raw.trim();
  const ordered = [...suffixes].sort((a, b) => b.length - a.length);
  for (const suffix of ordered) {
    if (suffix === '') continue;
    const tail = ` ${suffix}`;
    if (trimmed.length > tail.length && trimmed.toUpperCase().endsWith(tail.toUpperCase())) {
      return trimmed.slice(0, trimmed.length - tail.length).trim();
    }
  }
  return trimmed;
}

/**
 * The longest thing that can still be a symbol.
 *
 * US listed symbols run to five characters. The longest legitimate values seen
 * in any fixture here are foreign listings carrying an exchange code —
 * `285A JP`, `22UA GR`, seven characters with one space — and nine-character
 * CUSIPs standing in where an issuer had no symbol. Twelve leaves room and
 * still excludes prose.
 */
const MAX_TICKER_LENGTH = 12;

/**
 * Whether a canonicalised ticker is usable as a join key at all.
 *
 * The length and space limits are not fussiness. Issuer exports end with footer
 * rows whose first cell is a sentence — the JPMorgan file closes with
 * `Holdings are subject to change.` and a paragraph of brand boilerplate — and
 * that cell lands in the ticker column. Without a limit it is "usable", and a
 * legal disclaimer becomes a holding the benchmark is missing.
 */
export function isUsableTicker(canonical: string): boolean {
  if (canonical === '') return false;
  // A cell holding a placeholder is not a ticker. Issuer exports use these for
  // "not applicable" and they would otherwise join with each other across files.
  if (canonical === '-' || canonical === '--' || canonical === 'N/A' || canonical === 'NA') {
    return false;
  }
  if (canonical.length > MAX_TICKER_LENGTH) return false;
  // One space separates a foreign listing from its exchange code. Two is prose,
  // or an option description like `IVV US FLEX`.
  if ((canonical.match(/ /g) ?? []).length > 1) return false;
  // Must contain at least one letter. A bare number is a row index or a CUSIP
  // fragment, not a symbol.
  return /[A-Z]/.test(canonical);
}
