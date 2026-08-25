// SPDX-License-Identifier: MIT

/**
 * Finding the table inside a holdings file
 * (docs/parsing-heuristics.md §4, §5, §10).
 *
 * v1 recognised a file by matching it against eleven saved issuer mappings. It
 * is good at what it does and it is kept (`recognise.ts`), but it can only
 * recognise an issuer somebody has already written down. v2 takes an arbitrary
 * file from any issuer, so the primary path has to be generic: score every row
 * on whether it looks like a header, take the best one, and read the columns by
 * the names they actually carry.
 *
 * The output is a synthesized `HoldingsMapping` — the same shape a hand-written
 * issuer mapping has. That is the hinge of the whole port: everything
 * downstream of it, `readHoldings` included, is v1's and is unchanged.
 */

import {
  matchesAlias,
  NAME_ALIASES,
  normaliseCell,
  pickColumn,
  SHARES_ALIASES,
  TICKER_ALIASES,
  VALUE_ALIASES,
  WEIGHT_ALIASES,
} from './aliases.ts';
import { populatedCells, type Grid } from './grid.ts';
import { parseValue } from './numbers.ts';
import { isUsableTicker, normaliseTicker } from './tickers.ts';
import type { HoldingsMapping } from './schema/types.ts';

/** Rows scanned when looking for a single best header. */
export const MAX_HEADER_SCAN = 30;

export interface HeaderCandidate {
  row: number;
  score: number;
  ticker_column: string;
  weight_column?: string;
  value_column?: string;
  name_column?: string;
  shares_column?: string;
  headers: string[];
}

export interface TableBlock extends HeaderCandidate {
  /** First row after this block's header. */
  start: number;
  /** One past this block's last row — the next header, or the end of file. */
  end: number;
  /** Rows between `start` and `end` that hold anything. */
  rows: number;
}

/**
 * Score one row on whether it is the header.
 *
 * A ticker alias and a weight alias are worth two each; a market-value alias is
 * worth one, because a value column is usable but a weight column is what the
 * file was asked for. The width bonus is capped at six cells and divided by a
 * hundred, so it only ever breaks a tie — an unusually wide row must not win on
 * width alone.
 *
 * A row qualifies only if it carries a ticker alias **and** either a weight or
 * a value alias. A name column on its own is not a header; plenty of preamble
 * lines contain the word "holdings".
 */
export function scoreHeaderRow(row: readonly string[]): number | null {
  const cells = populatedCells(row);
  if (cells.length === 0) return null;

  const hasTicker = cells.some((c) => matchesAlias(c, TICKER_ALIASES));
  const hasWeight = cells.some((c) => matchesAlias(c, WEIGHT_ALIASES));
  const hasValue = cells.some((c) => matchesAlias(c, VALUE_ALIASES));

  if (!hasTicker || !(hasWeight || hasValue)) return null;

  return (
    2 * Number(hasTicker) +
    2 * Number(hasWeight) +
    Number(hasValue) +
    Math.min(cells.length, 6) / 100
  );
}

/** Turn a grid row into column names, filling blanks so every position has one. */
function headersOf(row: readonly string[]): string[] {
  return row.map((c, i) => (c === '' ? `col_${i}` : c));
}

function describe(grid: Grid, row: number, score: number): HeaderCandidate {
  const headers = headersOf(grid.rows[row] as string[]);
  const ticker = pickColumn(headers, TICKER_ALIASES);
  return {
    row,
    score,
    ticker_column: ticker ?? '',
    ...(pickColumn(headers, WEIGHT_ALIASES) !== undefined
      ? { weight_column: pickColumn(headers, WEIGHT_ALIASES) as string }
      : {}),
    ...(pickColumn(headers, VALUE_ALIASES) !== undefined
      ? { value_column: pickColumn(headers, VALUE_ALIASES) as string }
      : {}),
    ...(pickColumn(headers, NAME_ALIASES) !== undefined
      ? { name_column: pickColumn(headers, NAME_ALIASES) as string }
      : {}),
    ...(pickColumn(headers, SHARES_ALIASES) !== undefined
      ? { shares_column: pickColumn(headers, SHARES_ALIASES) as string }
      : {}),
    headers,
  };
}

/**
 * The single best header row, scanning the first `MAX_HEADER_SCAN` rows.
 *
 * Returns null rather than guessing. A file with no header row is an ordinary
 * outcome — it may be a PDF saved with the wrong extension, or a summary page
 * rather than a holdings export — and it is reported with a remedy, not with a
 * plausible wrong answer.
 */
export function locateHeader(grid: Grid): HeaderCandidate | null {
  let best: HeaderCandidate | null = null;
  const limit = Math.min(MAX_HEADER_SCAN, grid.rows.length);

  for (let i = 0; i < limit; i++) {
    const score = scoreHeaderRow(grid.rows[i] as string[]);
    if (score === null) continue;
    if (best === null || score > best.score) best = describe(grid, i, score);
  }
  return best;
}

/**
 * Every header row in the file, and the blocks they bound
 * (docs/parsing-heuristics.md §5).
 *
 * Some issuer files stack several tables in one download: a small feeder block
 * naming the fund itself and its cash, then the header repeated for the real
 * holdings. Reading from the first header to the end of the file concatenates
 * both, weights sum to about 200%, and renormalisation halves every position —
 * a wrong answer that looks entirely reasonable.
 *
 * Unlike `locateHeader` this scans the whole file, because the second table can
 * begin anywhere.
 */
export function findBlocks(grid: Grid): TableBlock[] {
  const headerRows: HeaderCandidate[] = [];
  for (let i = 0; i < grid.rows.length; i++) {
    const score = scoreHeaderRow(grid.rows[i] as string[]);
    if (score !== null) headerRows.push(describe(grid, i, score));
  }

  return headerRows.map((h, i) => {
    const start = h.row + 1;
    const end = i + 1 < headerRows.length ? (headerRows[i + 1] as HeaderCandidate).row : grid.rows.length;
    // Counted as rows this block would actually contribute: a usable symbol in
    // the ticker column and a number in the weight-or-value column. Any looser
    // test — a populated cell anywhere, or a populated ticker cell — counts the
    // label line that sits between two stacked tables (`Look-through holdings`
    // on its own) as a row of the block above it, and the two blocks are then
    // compared for size on figures neither of them has.
    const tickerAt = h.headers.indexOf(h.ticker_column);
    const measureAt = h.headers.indexOf(
      (h.weight_column ?? h.value_column ?? '') as string,
    );
    let rows = 0;
    for (let r = start; r < end; r++) {
      const row = grid.rows[r] as string[];
      if (populatedCells(row).length === 0) continue;
      if (tickerAt < 0) {
        rows++;
        continue;
      }
      const ticker = normaliseTicker(row[tickerAt] ?? '');
      if (!isUsableTicker(ticker)) continue;
      if (measureAt >= 0 && parseValue(row[measureAt]) === null) continue;
      rows++;
    }
    return { ...h, start, end, rows };
  });
}

// ---------------------------------------------------------------------------
// §10 — the as-of date
// ---------------------------------------------------------------------------

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const DATE_PATTERNS: readonly RegExp[] = [
  /(\d{4}-\d{2}-\d{2})/,
  /(\d{1,2}\/\d{1,2}\/\d{4})/,
  /([A-Z][a-z]{2,8}\s+\d{1,2},?\s+\d{4})/,
  /(\d{1,2}-[A-Z][a-z]{2}-\d{4})/,
];

function iso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Parse the first date in a line, as an ISO day.
 *
 * `MM/DD/YYYY` is read American-first, which is what every issuer file in this
 * repository uses. A day above twelve in the first position settles it the
 * other way; anything genuinely ambiguous takes the American reading and the
 * caller records where the date came from so a reader can check it.
 */
export function parseDateText(text: string): string | null {
  for (const pattern of DATE_PATTERNS) {
    const m = pattern.exec(text);
    if (!m) continue;
    const raw = m[1] as string;

    let hit = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (hit) return iso(+(hit[1] as string), +(hit[2] as string), +(hit[3] as string));

    hit = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
    if (hit) {
      const a = +(hit[1] as string);
      const b = +(hit[2] as string);
      const year = +(hit[3] as string);
      return a > 12 ? iso(year, b, a) : iso(year, a, b);
    }

    hit = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(raw);
    if (hit) {
      const month = MONTHS[(hit[1] as string).slice(0, 3).toLowerCase()];
      if (month) return iso(+(hit[3] as string), month, +(hit[2] as string));
    }

    hit = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(raw);
    if (hit) {
      const month = MONTHS[(hit[2] as string).toLowerCase()];
      if (month) return iso(+(hit[3] as string), month, +(hit[1] as string));
    }
  }
  return null;
}

export type AsOfSource = 'labelled' | 'preamble' | 'filename' | 'stated' | 'unknown';

export interface AsOfDetection {
  as_of: string | null;
  source: AsOfSource;
}

const AS_OF_LABEL = /as of|as at|holdings date|effective date|report date/i;

/**
 * Find the file's own as-of date in the rows above the table.
 *
 * A labelled date wins outright, because a file carrying both a holdings date
 * and a print date should be read on the first. Only if nothing is labelled is
 * any date in the preamble taken, and the caller is told which happened — a
 * date read off an unlabelled line is a guess, and a comparison across an
 * unknown interval is not interpretable.
 */
export function detectAsOf(preamble: readonly (readonly string[])[]): AsOfDetection {
  for (const row of preamble) {
    const joined = row.join(' ');
    if (!AS_OF_LABEL.test(joined)) continue;
    const found = parseDateText(joined);
    if (found) return { as_of: found, source: 'labelled' };
  }
  for (const row of preamble) {
    const found = parseDateText(row.join(' '));
    if (found) return { as_of: found, source: 'preamble' };
  }
  return { as_of: null, source: 'unknown' };
}

/**
 * A date in the file name.
 *
 * Files exported by hand often carry no date inside but are saved with one.
 * Only consulted when the preamble gave nothing up, and recorded as a weaker
 * source than either — a file name is the easiest thing about a download to
 * change by accident.
 */
export function dateFromFilename(filename: string): string | null {
  const m = /(20\d{2})[-_]?(\d{2})[-_]?(\d{2})/.exec(filename);
  if (!m) return null;
  return iso(+(m[1] as string), +(m[2] as string), +(m[3] as string));
}

// ---------------------------------------------------------------------------
// The synthesized mapping
// ---------------------------------------------------------------------------

export interface DetectedFormat {
  /** The mapping to hand to `readHoldings`. */
  mapping: HoldingsMapping;
  block: TableBlock;
  /** Every block found, so the ones not used can be named. */
  blocks: TableBlock[];
  as_of: AsOfDetection;
  /** The value column, when the file has one. Drives the weight basis. */
  value_column?: string;
  shares_column?: string;
}

export const DETECTED_MAPPING_NAME = 'Detected from the file’s own column headings';

/**
 * Build a `HoldingsMapping` from what detection found.
 *
 * `weight_unit` is deliberately left off. A file can arrive in either unit —
 * one issuer stores `0.1097` in a cell formatted as a percentage, so the
 * workbook holds a fraction and a Save As writes `10.97%` — and stating the
 * unit would make the mapping right for one route and wrong for the other.
 * Detection from the values is right for both.
 */
export function mappingFor(
  block: TableBlock,
  schemaVersion: string,
  delimiter: string,
): HoldingsMapping {
  return {
    schema_version: schemaVersion,
    name: DETECTED_MAPPING_NAME,
    delimiter,
    header_row: block.row,
    columns: {
      ticker: block.ticker_column,
      ...(block.name_column !== undefined ? { name: block.name_column } : {}),
      // A block with no weight column still has a value column — that is what
      // made it qualify — and the caller repoints this at the value column when
      // the basis resolves that way.
      weight: block.weight_column ?? block.value_column ?? '',
      ...(block.value_column !== undefined ? { market_value: block.value_column } : {}),
    },
  };
}

/**
 * Read a grid's shape: which block is the holdings table, and what the file
 * says about itself.
 *
 * The block policy is the largest one, and the others are *named* rather than
 * discarded quietly — the caller turns them into a warning. Losing a table
 * silently is how a fund ends up reported at half its real weights.
 */
export function detectFormat(
  grid: Grid,
  schemaVersion: string,
  filename?: string,
): DetectedFormat | null {
  const blocks = findBlocks(grid);
  if (blocks.length === 0) return null;

  let chosen = blocks[0] as TableBlock;
  for (const b of blocks) {
    if (b.rows > chosen.rows || (b.rows === chosen.rows && b.score > chosen.score)) chosen = b;
  }

  const firstHeader = Math.min(...blocks.map((b) => b.row));
  const preamble = grid.rows.slice(0, firstHeader);
  let asOf = detectAsOf(preamble);
  if (asOf.as_of === null && filename !== undefined) {
    const fromName = dateFromFilename(filename);
    if (fromName !== null) asOf = { as_of: fromName, source: 'filename' };
  }

  return {
    mapping: mappingFor(chosen, schemaVersion, grid.delimiter),
    block: chosen,
    blocks,
    as_of: asOf,
    ...(chosen.value_column !== undefined ? { value_column: chosen.value_column } : {}),
    ...(chosen.shares_column !== undefined ? { shares_column: chosen.shares_column } : {}),
  };
}
