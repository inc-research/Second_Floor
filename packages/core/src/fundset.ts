// SPDX-License-Identifier: MIT

/**
 * Loading one fund into tickers and weights.
 *
 * The pipeline, and every step of it is a module of its own so it can be tested
 * on its own:
 *
 *   grid → vertical-paste recovery → block detection → issuer recognition
 *        → readHoldings → weight basis → non-equity classification
 *        → duplicate folding → renormalisation → resolution floor
 *
 * `readHoldings` in the middle of that is v1's, unchanged. Everything it knows
 * about asset-class vocabularies and exclusion ledgers and INV-3's row identity
 * is knowledge this port keeps rather than rewrites; what v2 adds is a front
 * end that can produce a mapping for a file nobody has written a mapping for,
 * and a back end that does the things a set of funds needs and a single fund
 * did not.
 */

import { detectFormat, type DetectedFormat } from './detect.ts';
import { gridToCsv, toGrid, type Grid } from './grid.ts';
import { recoverVerticalPaste } from './verticalPaste.ts';
import { classifyNonEquity } from './classify.ts';
import { modalDecimals, parseValue, resolutionFloorBp } from './numbers.ts';
import { readHoldings, type Holding, type HoldingsFile } from './holdings.ts';
import { normaliseTicker, isUsableTicker } from './tickers.ts';
import { recogniseFormat, type Recognition } from './recognise.ts';
import { fsum } from './sum.ts';
import { BLOCKERS, WARNINGS, type Blocker } from './diagnostics.ts';
import { SHIPPED_MAPPINGS } from './mappings.generated.ts';
import {
  SCHEMA_VERSION,
  type ExcludedRow,
  type FundSummary,
  type HoldingsMapping,
  type ResolvedBasis,
  type Warning,
  type WeightBasis,
} from './schema/types.ts';

export interface LoadFundOptions {
  /** The fund's own ticker. Used as the key in every output. */
  id: string;
  label?: string;
  source_filename?: string;
  /** Overrides whatever the file says about its own date. */
  as_of?: string;
  weight_basis?: WeightBasis;
  /** Which stacked table to read, by its header row. Omit to take the largest. */
  block?: number;
  /** Skip recognition and use this mapping. */
  mapping?: HoldingsMapping;
}

export interface LoadedFund {
  summary: FundSummary;
  /** Renormalised so the equity rows sum to 100. */
  holdings: Holding[];
  /** Market value divided by shares, per ticker, where the file gave both. */
  implied_prices: Map<string, number>;
  excluded: ExcludedRow[];
  warnings: Warning[];
  blockers: Blocker[];
  /** Kept so a view can show what was detected against the file itself. */
  detection: DetectedFormat | null;
  recognition: Recognition | null;
  file: HoldingsFile | null;
}

/** Cut one block out of a grid: its header row, then its rows, and nothing else. */
function blockCsv(grid: Grid, headerRow: number, end: number): string {
  const rows = [grid.rows[headerRow] as string[], ...grid.rows.slice(headerRow + 1, end)];
  return gridToCsv({ ...grid, rows });
}

/**
 * Merge a recognised issuer's mapping over the detected one.
 *
 * Detection works out where the table is and which columns are which — things
 * it can read off the file. An issuer mapping carries what it cannot: the
 * vocabulary of an asset-class column, the exchange codes one issuer appends to
 * every domestic ticker, whether the shape heuristics apply. So the detected
 * mapping supplies the geometry and the issuer mapping supplies the knowledge,
 * and where both name a column the issuer's wins, because it was written by
 * someone who had the file in front of them.
 */
export function mergeMappings(
  detected: HoldingsMapping,
  issuer: HoldingsMapping,
): HoldingsMapping {
  return {
    ...detected,
    name: issuer.name,
    ...(issuer.delimiter !== undefined ? { delimiter: issuer.delimiter } : {}),
    ...(issuer.account_column !== undefined ? { account_column: issuer.account_column } : {}),
    columns: {
      ...detected.columns,
      ticker: issuer.columns.ticker,
      weight: issuer.columns.weight,
      ...(issuer.columns.name !== undefined ? { name: issuer.columns.name } : {}),
      ...(issuer.columns.asset_class !== undefined
        ? { asset_class: issuer.columns.asset_class }
        : {}),
      ...(issuer.columns.market_value !== undefined
        ? { market_value: issuer.columns.market_value }
        : detected.columns.market_value !== undefined
          ? { market_value: detected.columns.market_value }
          : {}),
    },
    ...(issuer.weight_unit !== undefined ? { weight_unit: issuer.weight_unit } : {}),
    ...(issuer.option_markers !== undefined ? { option_markers: issuer.option_markers } : {}),
    ...(issuer.cash_markers !== undefined ? { cash_markers: issuer.cash_markers } : {}),
    ...(issuer.equity_markers !== undefined ? { equity_markers: issuer.equity_markers } : {}),
    ...(issuer.shape_heuristics !== undefined
      ? { shape_heuristics: issuer.shape_heuristics }
      : {}),
    ...(issuer.ticker_exchange_suffixes !== undefined
      ? { ticker_exchange_suffixes: issuer.ticker_exchange_suffixes }
      : {}),
  };
}

function emptyFund(id: string, blockers: Blocker[], filename?: string): LoadedFund {
  return {
    summary: {
      id,
      label: id,
      ...(filename !== undefined ? { source_filename: filename } : {}),
      as_of: null,
      as_of_source: 'unknown',
      basis: 'disclosed',
      basis_column: '',
      disclosed_decimals: null,
      resolution_floor_bp: 0,
      positions: 0,
      raw_weight_sum: 0,
      rows_read: 0,
      rows_excluded: 0,
      excluded_weight: 0,
      duplicates_folded: 0,
      tickers_shortened: 0,
      mapping_name: '',
      header_row: 0,
      blocks_found: 0,
    },
    holdings: [],
    implied_prices: new Map(),
    excluded: [],
    warnings: [],
    blockers,
    detection: null,
    recognition: null,
    file: null,
  };
}

/**
 * Read one holdings file into a fund.
 *
 * Never throws on a file it cannot read. An unreadable file is an ordinary
 * state of this step — the user picked the wrong download, or the page they
 * saved was a summary — and it comes back as a blocker naming what would fix
 * it, which is the only form of failure this app has (INV-2).
 */
export function loadFund(text: string, options: LoadFundOptions): LoadedFund {
  // Trimmed, and otherwise left as the caller wrote it. This used to be
  // uppercased, from the days when an id was a four-letter ticker; a fund is
  // named for its place in the set now — `Benchmark Fund`, `Check Fund 1` —
  // and shouting it in a report column heading helps nobody.
  const id = options.id.trim();
  const warnings: Warning[] = [];

  const raw = toGrid(text);
  const recovery = recoverVerticalPaste(raw);
  const grid = recovery.grid;

  const detection = detectFormat(grid, SCHEMA_VERSION, options.source_filename);
  if (detection === null) {
    return emptyFund(id, [BLOCKERS.noHeaderRow(options.source_filename)], options.source_filename);
  }

  // Which block. The largest by default; the others are named rather than lost.
  let block = detection.block;
  if (options.block !== undefined) {
    const wanted = detection.blocks.find((b) => b.row === options.block);
    if (wanted) block = wanted;
  }
  if (detection.blocks.length > 1) {
    const others = detection.blocks
      .filter((b) => b.row !== block.row)
      .map((b) => `row ${b.row + 1} (${b.rows} rows)`);
    warnings.push(WARNINGS.extraBlocks(id, block.row, others));
  }

  // The block on its own, as CSV, so the reader cannot walk into the next one.
  const csv = blockCsv(grid, block.row, block.end);

  // Recognition is a refinement, never a requirement. An unrecognised file is
  // the ordinary case in v2 and reads perfectly well on detection alone.
  //
  // Run against the **original** text rather than the extracted block. A
  // shipped mapping states the header row it expects, and that number refers to
  // the file as the issuer wrote it — preamble included. Handing it a block
  // whose header is row 0 points every one of those mappings at the wrong line,
  // and recognition then silently never fires for any file with a title above
  // its table, which is most of them.
  const recognitions = options.mapping
    ? []
    : recogniseFormat(text, SHIPPED_MAPPINGS, options.source_filename);
  const recognition = recognitions[0] ?? null;

  const detected: HoldingsMapping = {
    ...detection.mapping,
    header_row: 0,
    delimiter: ',',
  };
  let mapping = options.mapping ?? detected;
  if (options.mapping === undefined && recognition !== null) {
    mapping = mergeMappings(detected, {
      ...recognition.mapping,
      header_row: 0,
      delimiter: ',',
    });
  }

  // ---- the weight basis -------------------------------------------------
  //
  // Issuers disclose a percentage rounded to about two decimal places, which
  // floors resolution at roughly half a basis point — coarser than many of the
  // differences this is built to find. A market-value column carries full
  // precision, so it is preferred where there is one.
  const requested = options.weight_basis ?? 'auto';
  const valueColumn = mapping.columns.market_value ?? detection.value_column;
  const weightColumn = block.weight_column;

  let basis: ResolvedBasis = 'disclosed';
  let basisColumn = mapping.columns.weight;

  if (requested !== 'disclosed' && valueColumn !== undefined) {
    basis = 'market_value';
    basisColumn = valueColumn;
  } else if (weightColumn === undefined && valueColumn !== undefined) {
    // No percentage at all; the value column is the only weight available.
    basis = 'market_value';
    basisColumn = valueColumn;
  }

  if (requested === 'market_value' && valueColumn === undefined) {
    basis = 'disclosed';
    basisColumn = mapping.columns.weight;
  }

  const reading: HoldingsMapping =
    basis === 'market_value'
      ? {
          ...mapping,
          columns: { ...mapping.columns, weight: basisColumn },
          // A column of dollars is not a percentage and must not be sniffed as
          // one. It is scaled to percent below, where the total is known.
          weight_unit: 'percent',
        }
      : mapping;

  if (reading.columns.ticker === '') {
    return emptyFund(id, [BLOCKERS.noTickerColumn()], options.source_filename);
  }
  if (reading.columns.weight === '') {
    return emptyFund(id, [BLOCKERS.noWeightColumn()], options.source_filename);
  }

  const file = readHoldings(csv, reading);
  if (file.blockers.length > 0) {
    const out = emptyFund(id, file.blockers, options.source_filename);
    out.detection = detection;
    out.file = file;
    return out;
  }

  // ---- the resolution floor ---------------------------------------------
  //
  // Read off the *disclosed* column whether or not the weights came from it:
  // it states the finest difference this issuer chose to publish. A fund
  // measured from market value has no rounding floor at all.
  const headerIndex = file.table.headers.indexOf(weightColumn ?? '');
  const disclosedCells =
    headerIndex >= 0 ? file.table.body.map((r) => r[headerIndex] ?? '') : [];
  const decimals = modalDecimals(disclosedCells);
  const floorBp = basis === 'market_value' ? 0 : decimals === null ? 0 : resolutionFloorBp(decimals);

  // ---- scale a market-value column into percent --------------------------
  let staged: Holding[] = file.holdings;
  if (basis === 'market_value') {
    const positive = staged.map((h) => h.weight_raw).filter((v) => v > 0);
    const total = fsum(positive);
    if (!(total > 0) || !Number.isFinite(total)) {
      const out = emptyFund(id, [BLOCKERS.zeroWeightSum()], options.source_filename);
      out.detection = detection;
      out.file = file;
      return out;
    }
    staged = staged.map((h) => ({ ...h, weight_raw: (h.weight_raw / total) * 100 }));
  }

  // ---- implied prices, for the snapshot-date check ------------------------
  const impliedPrices = new Map<string, number>();
  const sharesColumn = detection.shares_column;
  if (sharesColumn !== undefined && valueColumn !== undefined) {
    const si = file.table.headers.indexOf(sharesColumn);
    const vi = file.table.headers.indexOf(valueColumn);
    const ti = file.table.headers.indexOf(reading.columns.ticker);
    if (si >= 0 && vi >= 0 && ti >= 0) {
      for (const row of file.table.body) {
        const shares = parseValue(row[si]);
        const value = parseValue(row[vi]);
        const ticker = normaliseTicker(row[ti] ?? '');
        if (shares !== null && value !== null && shares > 0 && value > 0 && ticker !== '') {
          if (!impliedPrices.has(ticker)) impliedPrices.set(ticker, value / shares);
        }
      }
    }
  }

  // ---- normalise the key, then classify ----------------------------------
  const excluded: ExcludedRow[] = [...file.excluded, ...file.unreadable];
  const kept: Holding[] = [];

  for (const h of staged) {
    const ticker = normaliseTicker(h.ticker);
    if (!isUsableTicker(ticker)) {
      excluded.push({
        identifier: h.ticker,
        ...(h.name !== undefined ? { name: h.name } : {}),
        reason: 'unusable_ticker',
        weight_raw: h.weight_raw,
      });
      continue;
    }
    const reason = classifyNonEquity(ticker, h.name ?? '');
    if (reason !== null) {
      excluded.push({
        identifier: ticker,
        ...(h.name !== undefined ? { name: h.name } : {}),
        reason,
        weight_raw: h.weight_raw,
      });
      continue;
    }
    kept.push({ ...h, ticker });
  }

  // ---- fold duplicates ---------------------------------------------------
  //
  // A fund can list one name on several rows — two lots, two exchanges, a
  // primary line and a strategy overlay. Summing is right and dropping is not.
  const byTicker = new Map<string, Holding>();
  let duplicates = 0;
  for (const h of kept) {
    const existing = byTicker.get(h.ticker);
    if (existing) {
      existing.weight_raw = fsum([existing.weight_raw, h.weight_raw]);
      duplicates++;
    } else {
      byTicker.set(h.ticker, { ...h });
    }
  }
  const folded = [...byTicker.values()];

  const blockers: Blocker[] = [];
  if (folded.length === 0) blockers.push(BLOCKERS.noEquityRows(excluded.length));

  // ---- renormalise -------------------------------------------------------
  //
  // Over the equity rows only, and after the exclusions, which is the whole
  // reason the exclusions happen first. Both totals are reported: the raw sum
  // is the honest signal that scaling did something.
  const rawSum = fsum(folded.map((h) => h.weight_raw));
  if (folded.length > 0 && rawSum === 0) blockers.push(BLOCKERS.zeroWeightSum());
  const holdings =
    rawSum > 0
      ? folded.map((h) => ({ ...h, weight_raw: (h.weight_raw / rawSum) * 100 }))
      : folded;

  if (folded.length > 0 && (rawSum < 90 || rawSum > 110)) {
    warnings.push(WARNINGS.weightSumOff(id, rawSum));
  }

  const excludedWeight = fsum(excluded.map((e) => e.weight_raw ?? 0));
  if (excluded.length > 0) {
    const tally = new Map<string, number>();
    for (const e of excluded) tally.set(e.reason, (tally.get(e.reason) ?? 0) + 1);
    const byReason = [...tally]
      .sort()
      .map(([reason, n]) => `${reason.replaceAll('_', ' ')}: ${n}`)
      .join(', ');
    warnings.push(WARNINGS.excludedRows(id, excluded.length, excludedWeight, byReason));
  }

  // ---- the date ----------------------------------------------------------
  const asOf = options.as_of ?? detection.as_of.as_of;
  const asOfSource = options.as_of !== undefined ? 'stated' : detection.as_of.source;
  if (asOf === null) warnings.push(WARNINGS.dateUnknown(id));

  return {
    summary: {
      id,
      label: options.label?.trim() || id,
      ...(options.source_filename !== undefined
        ? { source_filename: options.source_filename }
        : {}),
      as_of: asOf,
      as_of_source: asOfSource,
      basis,
      basis_column: basisColumn,
      disclosed_decimals: decimals,
      resolution_floor_bp: floorBp,
      positions: holdings.length,
      raw_weight_sum: rawSum,
      rows_read: file.rows_read,
      rows_excluded: excluded.length,
      excluded_weight: excludedWeight,
      duplicates_folded: duplicates,
      tickers_shortened: file.tickers_shortened,
      mapping_name: mapping.name,
      header_row: block.row,
      blocks_found: detection.blocks.length,
    },
    holdings,
    implied_prices: impliedPrices,
    excluded,
    warnings,
    blockers,
    detection,
    recognition,
    file,
  };
}
