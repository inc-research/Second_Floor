// SPDX-License-Identifier: MIT

/**
 * Deciding which rows are equity, from the identifier and the name
 * (docs/parsing-heuristics.md §7).
 *
 * A holdings file is not a list of shares. It carries cash sleeves, futures
 * overlays, collateral lines, accruals and "net other assets", and those must
 * come out before the weights are scaled to 100%. Left in, they inflate the
 * base every real position is divided by, so a fund that simply holds more cash
 * reads as uniformly below the group on every single name — a false signal that
 * is worse than no filter at all, because it is systematic and looks like a
 * finding.
 *
 * Every rejection records its reason and its weight (INV-3). A filter that
 * quietly drops a real holding is the failure this whole module is arranged to
 * avoid, which is why the ambiguous cases below need corroboration rather than
 * being taken on the ticker alone.
 *
 * This runs on **every** file. Where a mapping also names an asset-class column
 * — an issuer that says `EQUITY CALL OPTION` outright — `holdings.ts` applies
 * that too, and the two together are stricter than either alone.
 */

import { AMBIGUOUS_PLACEHOLDERS, CASH_LIKE } from './aliases.ts';
import type { ExclusionReason } from './schema/types.ts';

/**
 * Names that are not equity positions, each with the reason to record.
 *
 * Matched with word boundaries against the security name. That is deliberate
 * and it is the loosest of the three tests below, so it needs the strictest
 * matching: `CASH` as a standalone word, never any name that happens to contain
 * those four letters.
 */
export const NON_EQUITY_PATTERNS: readonly (readonly [RegExp, ExclusionReason])[] = [
  [/\bCASH\s+COLLATERAL\b/, 'cash_collateral'],
  [/\bCOLLATERAL\b/, 'cash_collateral'],
  [/\bNET\s+OTHER\s+ASSETS\b/, 'net_other_assets'],
  [/\bOTHER\s+(ASSETS|PAYABLE|RECEIVABLE)\b/, 'net_other_assets'],
  [/\bE[-\s]?MINI\b/, 'future'],
  [/\bFUT(URE|URES)?\b/, 'future'],
  [/\bCONTRA\b/, 'contra_line'],
  [/\bMONEY\s?MARKET\b/, 'cash_fund'],
  [/\b(CSH|CASH)\s?(FND|FUND)\b/, 'cash_fund'],
  [/\bLIQUIDITY\s+(FUND|PORTFOLIO)\b/, 'cash_fund'],
  [/\bTREASURY\s+BILL\b/, 'cash_equivalent'],
  [/\bREPURCHASE\s+AGREEMENT\b|\bREPO\b/, 'cash_equivalent'],
  [/\b(SWAP|FORWARD\s+CONTRACT)\b/, 'derivative'],
  [/\b(ACCRUED|RECEIVABLE|PAYABLE)\b/, 'accrual'],
  [/\bMARGIN\b/, 'margin'],
  [/^\s*(USD|U\.S\. DOLLAR|US DOLLAR)\s*$/, 'cash'],
];

/**
 * Why this row is not an equity position, or null if it is one.
 *
 * Three kinds of evidence, in order of how much they can be trusted:
 *
 * 1. The ticker is a known cash placeholder.
 * 2. The ticker starts with a digit. No US equity symbol does; identifiers that
 *    do are internal bookkeeping — a contra line's `2602335D`, a Treasury
 *    bill's `912797TY3`, a foreign listing's local code.
 * 3. The security name matches a non-equity phrase.
 *
 * The first test has an exception that matters. Some cash placeholders are also
 * real listed symbols: `CASH` is Pathward Financial and `USD` is a leveraged
 * ETF. For those the ticker alone is not evidence — the name has to corroborate
 * — or the app deletes a real holding and calls it housekeeping.
 */
export function classifyNonEquity(ticker: string, name: string): ExclusionReason | null {
  const t = ticker.trim();
  const lower = t.toLowerCase();
  const n = name.trim().toUpperCase();

  if (AMBIGUOUS_PLACEHOLDERS.has(lower)) {
    if (n === '' || CASH_LIKE.has(n.toLowerCase())) return 'cash_placeholder_ticker';
    if (NON_EQUITY_PATTERNS.some(([pattern]) => pattern.test(n))) return 'cash_placeholder_ticker';
    return null;
  }

  if (CASH_LIKE.has(lower)) return 'cash_placeholder_ticker';
  if (t !== '' && /^\d/.test(t)) return 'non_symbol_identifier';

  for (const [pattern, reason] of NON_EQUITY_PATTERNS) {
    if (pattern.test(n)) return reason;
  }
  return null;
}
