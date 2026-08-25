// SPDX-License-Identifier: MIT

/**
 * Recovering a table that was pasted one cell per line
 * (docs/parsing-heuristics.md §2).
 *
 * Copying a rendered web table out of a browser — an issuer's holdings tab, an
 * index listing page — often yields a single tall column: every header cell on
 * its own line, then every record's cells in order. No single line contains
 * both a ticker and a weight, so header detection has nothing to find. It is
 * looking for a row, and the file is a stream.
 *
 * The recovery is to work out the row width from the header block and re-chunk.
 * The important half is the refusal: if no width validates, the grid is
 * returned untouched and fails downstream with an ordinary "no header row"
 * message. A narrow file that is genuinely narrow must not be silently mangled
 * into a wide one.
 */

import { matchesAlias, TICKER_ALIASES, VALUE_ALIASES, WEIGHT_ALIASES } from './aliases.ts';
import { looksNumeric } from './numbers.ts';
import type { Grid } from './grid.ts';

/**
 * Below this many rows, a one-column file is a one-column file.
 *
 * The oracle's threshold. A header block plus a handful of records is the
 * smallest thing worth trying to rebuild, and anything shorter is more likely a
 * list than a mangled table.
 */
export const MIN_VERTICAL_ROWS = 14;

/** Row widths worth trying. Wider than sixteen is not a holdings table. */
export const MIN_WIDTH = 2;
export const MAX_WIDTH = 16;

export interface VerticalRecovery {
  grid: Grid;
  /** The width recovered, or null when the grid was left alone. */
  recovered_width: number | null;
  /** Records rebuilt, excluding the header row. */
  recovered_rows: number;
}

/**
 * Rebuild a vertically pasted table, or return the grid unchanged.
 *
 * Detection is deliberately narrow: the file must have a nontrivial number of
 * rows, and **at most one populated cell per row across the whole file**. That
 * second test is on populated cells rather than on the grid's width, because a
 * leading tab or an indent splits the paste into an empty column and a value
 * column, and testing width alone would miss every indented paste.
 */
export function recoverVerticalPaste(grid: Grid): VerticalRecovery {
  const unchanged: VerticalRecovery = {
    grid,
    recovered_width: null,
    recovered_rows: 0,
  };

  if (grid.rows.length < MIN_VERTICAL_ROWS) return unchanged;

  let maxPopulated = 0;
  for (const row of grid.rows) {
    let n = 0;
    for (const c of row) if (c !== '') n++;
    if (n > maxPopulated) maxPopulated = n;
    if (maxPopulated > 1) return unchanged;
  }

  const cells: string[] = [];
  for (const row of grid.rows) {
    for (const c of row) if (c !== '') cells.push(c);
  }
  if (cells.length < MIN_VERTICAL_ROWS) return unchanged;

  /**
   * Does a row width of `k` produce a coherent table?
   *
   * Three tests, and all three must pass. The cell count has to divide evenly
   * once the header is taken off; the presumed header has to name a ticker
   * column **and** a weight-or-value column; and — the test that does the real
   * work — the column that heading claims is the weight has to actually hold
   * numbers, in at least four records in five. A width that lines up
   * arithmetically but puts company names under the weight heading fails here.
   */
  const validate = (k: number): boolean => {
    if (k < MIN_WIDTH || k > MAX_WIDTH) return false;
    if (cells.length <= k) return false;
    if ((cells.length - k) % k !== 0) return false;

    const header = cells.slice(0, k);
    if (!header.some((h) => matchesAlias(h, TICKER_ALIASES))) return false;

    const weightPos = header.findIndex(
      (h) => matchesAlias(h, WEIGHT_ALIASES) || matchesAlias(h, VALUE_ALIASES),
    );
    if (weightPos === -1) return false;

    const body = cells.slice(k);
    const column: string[] = [];
    for (let i = weightPos; i < body.length; i += k) column.push(body[i] as string);
    if (column.length === 0) return false;

    const numeric = column.filter(looksNumeric).length;
    return numeric / column.length >= 0.8;
  };

  // The header block usually ends where the first numeric cell begins — a rank
  // column, or the first data value. Try that first, then sweep.
  const candidates: number[] = [];
  const firstNumeric = cells.findIndex(looksNumeric);
  if (firstNumeric > 0) candidates.push(firstNumeric);
  for (let k = MIN_WIDTH; k <= MAX_WIDTH; k++) candidates.push(k);

  for (const k of candidates) {
    if (!validate(k)) continue;

    const header = cells.slice(0, k);
    const body = cells.slice(k);
    const rows: string[][] = [header];
    for (let i = 0; i < body.length; i += k) rows.push(body.slice(i, i + k));

    return {
      grid: { ...grid, rows, width: k },
      recovered_width: k,
      recovered_rows: rows.length - 1,
    };
  }

  return unchanged;
}
