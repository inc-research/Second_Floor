// SPDX-License-Identifier: MIT

/**
 * Reading a holdings file into tickers and weights (AGENTS.md §5.3, §5.4).
 *
 * One generic reader plus saved mapping data — never one reader per issuer
 * (FF D-17). A new issuer is a JSON file in `examples/`, not a code branch.
 *
 * Pure: reads nothing, fetches nothing.
 */

import { parseCsv, parseNumber, type CsvTable } from './adapters/csv.ts';
import { parseOptionName } from './adapters/optionNames.ts';
import { canonicalTicker, isReadableIdentifier, stripExchangeSuffix } from './tickers.ts';
import { fsum } from './sum.ts';
import { BLOCKERS, type Blocker } from './diagnostics.ts';
import type {
  ExcludedRow,
  ExclusionReason,
  HoldingsMapping,
  WeightUnit,
} from './schema/types.ts';

export interface Holding {
  ticker: string;
  name?: string;
  /** As the file stated it, in percent. Not clamped, not absolutised (§5.4). */
  weight_raw: number;
  /** The account this row belongs to, in a file that mixes funds. */
  account: string | null;
}

export interface HoldingsFile {
  table: CsvTable;
  /** Distinct values of the account column, sorted. Empty when the file holds one fund. */
  accounts: string[];
  /** Equity rows, for the selected account. */
  holdings: Holding[];
  /** Non-equity holdings — options, cash, futures. Counted and disclosed (INV-3). */
  excluded: ExcludedRow[];
  /** Rows that should have been holdings but could not be read. */
  unreadable: ExcludedRow[];
  /**
   * Rows that are not holdings at all — footers, disclaimers, spacers.
   *
   * Kept apart from `excluded` on purpose. "This fund holds 13% in things other
   * than shares" is a claim about the fund; a legal disclaimer at the bottom of
   * the export is not part of that 13%, and folding it in would overstate what
   * the fund holds outside the comparison.
   */
  ignored: ExcludedRow[];
  /** Data rows considered, for the selected account. */
  rows_read: number;
  /**
   * Tickers that lost a trailing exchange code, because the mapping named codes
   * to drop (`ticker_exchange_suffixes`).
   *
   * Counted so it can be said out loud. This is the one place the join key is
   * touched by anything other than §5.1, and a page that quietly rewrites the
   * key it joins on is asking to be trusted about something the reader can no
   * longer see.
   */
  tickers_shortened: number;
  /** The unit the weight column was read in, and whether that was detected or stated. */
  weight_unit: WeightUnit;
  weight_unit_detected: boolean;
  blockers: Blocker[];
}

export interface ReadHoldingsOptions {
  /** Which fund to take, in a file that mixes them. Null takes every row. */
  account?: string | null;
}

// ---------------------------------------------------------------------------
// §5.3 — deciding which rows are equity
// ---------------------------------------------------------------------------

/**
 * Defaults, used when a mapping does not override them.
 *
 * The **order** these are checked in is load-bearing and is the reason this is
 * three lists rather than one classifier: JPMorgan's `Security Type` column
 * contains `EQUITY CALL OPTION` and `EQUITY PUT OPTION` alongside
 * `DOMESTIC COMMON STOCK`. A naive "does it contain *equity*" test calls both
 * option types equity, and a hedged fund's entire options overlay walks into
 * the comparison as holdings. Options first, then cash, then equity.
 */
const DEFAULT_OPTION_MARKERS = ['option', 'derivative', 'warrant', 'swaption'];
const DEFAULT_CASH_MARKERS = [
  'cash',
  'money market',
  'cash collateral',
  'cash and/or derivatives',
  'repurchase',
];
const DEFAULT_EQUITY_MARKERS = ['equity', 'common stock', 'stock', 'reit', 'share', 'adr', 'ordinary'];

/** Asset classes that are neither equity nor cash nor an option, with the reason to record. */
const OTHER_CLASS_REASONS: readonly (readonly [string, ExclusionReason])[] = [
  ['future', 'future'],
  ['currenc', 'currency'],
  ['forward', 'currency'],
  ['swap', 'swap'],
  ['bond', 'bond'],
  ['treasury', 'bond'],
  ['note', 'bond'],
  ['bill', 'bond'],
  ['fixed income', 'bond'],
];

type RowKind = { kind: 'equity' } | { kind: 'excluded'; reason: ExclusionReason };

const EQUITY: RowKind = { kind: 'equity' };
const excludedAs = (reason: ExclusionReason): RowKind => ({ kind: 'excluded', reason });

/**
 * Classify from the asset-class column, when the file has one.
 *
 * Returns null when the column holds nothing recognisable, so the caller can
 * fall through to shape heuristics rather than guessing.
 */
function classifyByAssetClass(value: string, mapping: HoldingsMapping): RowKind | null {
  const v = value.trim().toLowerCase();
  if (v === '') return null;

  const has = (markers: readonly string[]): boolean => markers.some((m) => v.includes(m.toLowerCase()));

  // Order is the whole point — see the note on DEFAULT_OPTION_MARKERS.
  if (has(mapping.option_markers ?? DEFAULT_OPTION_MARKERS)) return excludedAs('option');

  for (const [needle, reason] of OTHER_CLASS_REASONS) {
    if (v.includes(needle)) return excludedAs(reason);
  }

  if (has(mapping.cash_markers ?? DEFAULT_CASH_MARKERS)) {
    return excludedAs(v.includes('money market') ? 'money_market' : 'cash');
  }
  if (has(mapping.equity_markers ?? DEFAULT_EQUITY_MARKERS)) return EQUITY;

  return null;
}

/** A 21-character OCC identifier, as the xt export writes them: `2VOO  280331C00645350`. */
function looksLikeOptionIdentifier(identifier: string): boolean {
  if (parseOptionName(identifier, 'occ21') !== null) return true;
  // Some exports pad differently but keep the YYMMDD + C/P + 8-digit strike tail.
  return /\d{6}[CP]\d{8}\s*$/.test(identifier.trim());
}

/**
 * A CUSIP standing in for a ticker: nine alphanumeric characters, no space, at
 * least two digits.
 *
 * `912797TY3` is a Treasury bill and `8AMMF0JA0` is a bank money-market
 * deposit; both appear in the ticker column of `xt_holdings.csv` because the
 * issuer had no symbol to put there. No US listed equity has a nine-character
 * symbol, and the foreign listings that are long — `285A JP`, `22UA GR` —
 * carry a space and are excluded by that alone.
 */
function looksLikeCusip(identifier: string): boolean {
  const t = identifier.trim();
  if (!/^[0-9A-Z]{9}$/.test(t)) return false;
  return (t.match(/\d/g) ?? []).length >= 2;
}

/**
 * Classify from the identifier's shape, for files with no asset-class column.
 *
 * `xt_holdings.csv` is 4,762 rows across 175 funds and has no type column at
 * all. This is a named, optional strategy a mapping switches on
 * (`shape_heuristics`), never a per-issuer branch (FF D-17).
 */
function classifyByShape(identifier: string, name: string, mapping: HoldingsMapping): RowKind {
  const id = identifier.trim();
  const combined = `${id} ${name}`.toLowerCase();

  if (looksLikeOptionIdentifier(id)) return excludedAs('option');
  // Total-return swaps and autocalls: `AAPL TRS 03292029`.
  if (/\bTRS\b/.test(id) || /\bautocall\b/i.test(combined) || /\bswap\b/i.test(combined)) {
    return excludedAs('swap');
  }
  if ((mapping.cash_markers ?? DEFAULT_CASH_MARKERS).some((m) => combined.includes(m.toLowerCase()))) {
    return excludedAs(combined.includes('money market') || combined.includes('mmda') ? 'money_market' : 'cash');
  }
  if (looksLikeCusip(id)) return excludedAs('bond');
  if (/\bfutures?\b/i.test(combined)) return excludedAs('future');

  return EQUITY;
}

// ---------------------------------------------------------------------------
// §5.4 — reading and normalising weights
// ---------------------------------------------------------------------------

/**
 * Decide whether a weight column is written in percent or as a fraction.
 *
 * A holdings file's weights should total near 100 or near 1. Judged on the sum
 * of absolute values, because a fund with short positions has negative weights
 * that would otherwise cancel a percent column down into fraction territory —
 * `xt_holdings.csv` carries a short call at −16.76%.
 *
 * When the total is near neither, percent is assumed and the assumption is
 * recorded on the result rather than hidden (INV-1).
 */
export function detectWeightUnit(weights: readonly number[]): WeightUnit {
  if (weights.length === 0) return 'percent';
  const total = fsum(weights.map(Math.abs));
  return Math.abs(total - 1) < Math.abs(total - 100) ? 'fraction' : 'percent';
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

/** Apply a mapping to CSV text. Pure; reads nothing and fetches nothing. */
export function readHoldings(
  text: string,
  mapping: HoldingsMapping,
  options: ReadHoldingsOptions = {},
): HoldingsFile {
  const table = parseCsv(text, {
    ...(mapping.delimiter !== undefined ? { delimiter: mapping.delimiter } : {}),
    ...(mapping.header_row !== undefined ? { headerRow: mapping.header_row } : {}),
  });

  const index = new Map(table.headers.map((h, i) => [h, i]));
  const cell = (row: string[], column: string | undefined): string =>
    column === undefined ? '' : (row[index.get(column) ?? -1] ?? '');

  // §5.1 with the one qualification a mapping may switch on. Counted, so the
  // reader is told the key was shortened rather than left to notice.
  let tickersShortened = 0;
  const suffixes = mapping.ticker_exchange_suffixes;
  const keyOf = (raw: string): string => {
    if (suffixes === undefined || suffixes.length === 0) return canonicalTicker(raw);
    const shortened = stripExchangeSuffix(raw, suffixes);
    if (shortened !== raw.trim()) tickersShortened++;
    return canonicalTicker(shortened);
  };

  const blockers: Blocker[] = [];
  if (!index.has(mapping.columns.ticker)) blockers.push(BLOCKERS.noTickerColumn());
  if (!index.has(mapping.columns.weight)) blockers.push(BLOCKERS.noWeightColumn());

  const accounts = mapping.account_column
    ? [...new Set(table.body.map((r) => cell(r, mapping.account_column).trim()).filter((a) => a !== ''))].sort()
    : [];

  const wanted = options.account ?? null;
  const selected = table.body.filter(
    (r) => wanted === null || cell(r, mapping.account_column).trim() === wanted,
  );

  if (blockers.length > 0) {
    return {
      table,
      accounts,
      holdings: [],
      excluded: [],
      unreadable: [],
      ignored: [],
      rows_read: selected.length,
      tickers_shortened: 0,
      weight_unit: mapping.weight_unit ?? 'percent',
      weight_unit_detected: mapping.weight_unit === undefined,
      blockers,
    };
  }

  // First pass: classify and read, in the file's own units.
  interface Staged {
    row: RowKind;
    ticker: string;
    name: string;
    weight: number | null;
    account: string | null;
  }
  const staged: Staged[] = selected.map((row) => {
    const rawTicker = cell(row, mapping.columns.ticker);
    const name = cell(row, mapping.columns.name).trim();
    const account = mapping.account_column ? cell(row, mapping.account_column).trim() : null;
    const weight = parseNumber(cell(row, mapping.columns.weight));
    // Once per row: keyOf counts what it shortened, so calling it twice would
    // report the file as twice as rewritten as it is.
    const key = keyOf(rawTicker);

    // A row carrying neither a ticker nor a weight is not a position — it is
    // the footer. Checked before anything else, because an asset-class column
    // is blank on those rows too, and a blank asset class would otherwise send
    // a legal disclaimer into the excluded-holdings ledger as though the fund
    // held it.
    if (!isReadableIdentifier(key) && weight === null) {
      return { row: excludedAs('not_a_holding'), ticker: '', name, weight: null, account };
    }

    const assetClass = cell(row, mapping.columns.asset_class);
    const byClass = mapping.columns.asset_class ? classifyByAssetClass(assetClass, mapping) : null;
    const kind =
      byClass ??
      (mapping.shape_heuristics === true
        ? classifyByShape(rawTicker, name, mapping)
        : // A file with an asset-class column whose value means nothing to us is
          // not silently promoted to equity. It is disclosed (INV-3).
          (mapping.columns.asset_class ? excludedAs('other_non_equity') : EQUITY));

    return { row: kind, ticker: key, name, weight, account };
  });

  // Second pass: the unit, decided across the equity rows only. Cash and option
  // rows are on the same scale but including them would let a fund's 100%-of-NAV
  // options overlay drag the detection around.
  const equityWeights = staged
    .filter((s) => s.row.kind === 'equity' && s.weight !== null)
    .map((s) => s.weight as number);
  const weightUnit = mapping.weight_unit ?? detectWeightUnit(equityWeights);
  const toPercent = (w: number): number => (weightUnit === 'fraction' ? w * 100 : w);

  const holdings: Holding[] = [];
  const excluded: ExcludedRow[] = [];
  const unreadable: ExcludedRow[] = [];
  const ignored: ExcludedRow[] = [];

  for (const s of staged) {
    const rawWeight = s.weight === null ? null : toPercent(s.weight);

    if (s.row.kind === 'excluded' && s.row.reason === 'not_a_holding') {
      ignored.push({
        identifier: s.name === '' ? '(blank row)' : s.name.slice(0, 120),
        reason: 'not_a_holding',
        weight_raw: null,
      });
      continue;
    }

    if (s.row.kind === 'excluded') {
      excluded.push({
        identifier: s.ticker === '' ? s.name : s.ticker,
        ...(s.name !== '' ? { name: s.name } : {}),
        reason: s.row.reason,
        weight_raw: rawWeight,
      });
      continue;
    }

    // INV-4: the join key is the canonical ticker and nothing else. A row with
    // no usable one cannot be compared, and is disclosed rather than dropped.
    if (!isReadableIdentifier(s.ticker)) {
      unreadable.push({
        identifier: s.ticker === '' ? s.name : s.ticker,
        ...(s.name !== '' ? { name: s.name } : {}),
        reason: 'no_ticker',
        weight_raw: rawWeight,
      });
      continue;
    }
    if (rawWeight === null) {
      unreadable.push({
        identifier: s.ticker,
        ...(s.name !== '' ? { name: s.name } : {}),
        reason: 'no_weight',
        weight_raw: null,
      });
      continue;
    }

    holdings.push({
      ticker: s.ticker,
      ...(s.name !== '' ? { name: s.name } : {}),
      weight_raw: rawWeight,
      account: s.account,
    });
  }

  if (holdings.length === 0 && blockers.length === 0) {
    blockers.push(BLOCKERS.noEquityRows(excluded.length + unreadable.length));
  }

  return {
    table,
    accounts,
    holdings,
    excluded,
    unreadable,
    ignored,
    rows_read: selected.length,
    tickers_shortened: tickersShortened,
    weight_unit: weightUnit,
    weight_unit_detected: mapping.weight_unit === undefined,
    blockers,
  };
}

/**
 * INV-3's identity: every row is compared, or counted and disclosed.
 *
 * A test, not a hope. If this is ever false, some row went missing between the
 * file and the report, and the weights the reader is shown are of an unknown
 * subset of a fund.
 */
export function rowsBalance(file: HoldingsFile): boolean {
  return (
    file.rows_read ===
    file.holdings.length + file.excluded.length + file.unreadable.length + file.ignored.length
  );
}

/**
 * Fold duplicate tickers together, summing their weights.
 *
 * A fund can list one name on several rows — two lots, two exchanges, or a
 * multi-account file read whole. Summing is right and dropping is not.
 */
export function foldHoldings(holdings: readonly Holding[]): Holding[] {
  const byTicker = new Map<string, Holding>();
  for (const h of holdings) {
    const existing = byTicker.get(h.ticker);
    if (existing) {
      existing.weight_raw = fsum([existing.weight_raw, h.weight_raw]);
    } else {
      byTicker.set(h.ticker, { ...h });
    }
  }
  return [...byTicker.values()];
}

/** The raw weight total, which is the honest signal that normalising did something (SF-12). */
export function rawWeightSum(holdings: readonly Holding[]): number {
  return fsum(holdings.map((h) => h.weight_raw));
}
