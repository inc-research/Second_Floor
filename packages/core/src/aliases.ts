// SPDX-License-Identifier: MIT

/**
 * The column-name vocabularies, and the cash-like identifiers
 * (docs/parsing-heuristics.md §3, §7).
 *
 * Issuers do not agree on what to call a column. iShares writes `Ticker` and
 * `Weight (%)`, JPMorgan writes `% of Net Assets`, First Trust writes
 * `Weightings`, and a Fidelity page copied by hand writes `Symbol` in whatever
 * case the browser gave it. Matching is by substring containment against a
 * normalised cell, never by equality.
 *
 * **These are data, not conditionals.** A new issuer format is an entry in one
 * of these arrays, never a branch (FF D-17, and SF-07's rule applied to
 * formats). The lists are ported verbatim from the oracle at
 * `reference/v2_consensus_oracle.py`; where a term is missing from an issuer
 * this repository has a fixture for, it is added here and nowhere else.
 */

/** Ordered as the oracle has them; order has no meaning, containment does. */
export const TICKER_ALIASES: readonly string[] = [
  'ticker',
  'symbol',
  'holding ticker',
  'ticker symbol',
  'local symbol',
  'issue ticker',
  'sedol ticker',
  // Last on purpose. Several issuers carry *both* a `Ticker` column and an
  // `Identifier` holding a FIGI, a CUSIP or an ISIN, and in those files the
  // ticker is the one wanted. Only a file with no ticker-ish column at all
  // reaches this entry — which is the First Trust case, where `Identifier` is
  // the symbol and there is nothing else to read.
  'identifier',
];

export const WEIGHT_ALIASES: readonly string[] = [
  'weight',
  '% of net assets',
  'percent of net assets',
  'portfolio weight',
  '% of fund',
  'percentage of fund',
  'weighting',
  'fund weight',
  '% of total',
  'net assets %',
  '% net assets',
  'allocation',
];

export const NAME_ALIASES: readonly string[] = [
  'name',
  'security name',
  'company',
  'holding name',
  'holdings',
  'description',
  'security description',
  'issuer name',
  'company name',
];

/**
 * Share counts. Only ever used with a market value, to divide one by the other
 * and get an implied price — which is a snapshot-date check that needs no
 * external data source (§5.8).
 */
export const SHARES_ALIASES: readonly string[] = [
  'shares',
  'shares held',
  'quantity',
  'number of shares',
  'share amount',
  'shares owned',
  'par value',
];

export const VALUE_ALIASES: readonly string[] = [
  'market value',
  'base market value',
  'value',
  'market value ($)',
  'position value',
  'notional value',
];

/**
 * Identifiers that stand in for cash rather than naming a security.
 *
 * Matched against the *lower-cased, untrimmed* identifier, and also used by
 * `parseValue` to refuse a numeric reading of a cell that is really a label.
 */
export const CASH_LIKE: ReadonlySet<string> = new Set([
  '',
  '-',
  '--',
  'n/a',
  'na',
  'cash',
  'usd',
  'us dollar',
  'cash&other',
  'cash and other',
  'cash_usd',
  'xtsla',
  'mtsla',
  'sspxm',
  'blkfds',
  'cash collateral',
  'net other assets',
  'other assets',
]);

/**
 * Cash placeholders that are also real listed symbols.
 *
 * `CASH` is Pathward Financial and `USD` is a leveraged ETF. For these the
 * ticker alone is not evidence — the security name has to corroborate, or the
 * reader deletes a real holding and calls it housekeeping (§5.3).
 */
export const AMBIGUOUS_PLACEHOLDERS: ReadonlySet<string> = new Set([
  'cash',
  'usd',
  'cash_usd',
]);

/**
 * Normalise a header cell before matching.
 *
 * Punctuation collapses to spaces and runs of whitespace collapse to one, so
 * `% of Net Assets`, `%_of_net_assets` and `% Of  Net Assets` are one string.
 * `%` and `&` survive, because they carry meaning in these names.
 */
export function normaliseCell(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9%& ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Whether a cell names one of `aliases`, by containment (§3). */
export function matchesAlias(cell: string, aliases: readonly string[]): boolean {
  const c = normaliseCell(cell);
  if (c === '') return false;
  return aliases.some((a) => c.includes(a));
}

/**
 * Pick the column whose heading names `aliases`.
 *
 * Two passes, and both walk the **aliases** in order rather than the columns.
 * That is the load-bearing detail. Walking the columns would make the answer
 * depend on which heading the issuer happened to put first, so a file laying
 * out `Identifier, Ticker` would read the identifier and a file laying out
 * `Ticker, Identifier` would read the ticker — the same two columns, two
 * different answers. Walking the aliases means the vocabulary's own order is
 * the preference, and the file's column order cannot change it.
 *
 * An exact match wins over a containment match throughout, so a file carrying
 * both `Weight` and `Weight (%)` resolves to the one that *is* the alias.
 */
export function pickColumn(
  columns: readonly string[],
  aliases: readonly string[],
): string | undefined {
  for (const alias of aliases) {
    const hit = columns.find((c) => normaliseCell(c) === alias);
    if (hit !== undefined) return hit;
  }
  for (const alias of aliases) {
    const hit = columns.find((c) => normaliseCell(c).includes(alias));
    if (hit !== undefined) return hit;
  }
  return undefined;
}
