// SPDX-License-Identifier: MIT

/**
 * Raw file ingestion, assuming nothing about shape
 * (docs/parsing-heuristics.md §1).
 *
 * Issuer files are ragged. A preamble line like `Fund Holdings as of, Aug 19
 * 2026` is two cells wide; the table under it is nine. A reader that locks the
 * column count from the first row truncates the real holdings table, or
 * discards it outright — which is a silent, total data loss dressed as a
 * successful parse.
 *
 * So: read every row as raw string cells with no header assumption, and pad
 * every row out to the width of the widest row in the file *before* anything
 * downstream goes looking for a header.
 *
 * The vendored `adapters/csv.ts` already returns exactly this on `CsvTable.rows`
 * — every row as read, untruncated — so this module is built on top of it and
 * does not touch it (SF-17). What it adds is the delimiter sniff, which the
 * vendored reader deliberately does not do because in First Floor the delimiter
 * was a mapping option.
 */

import { parseCsv } from './adapters/csv.ts';

/** The delimiters worth trying. A European export is semicolon-separated. */
export const CANDIDATE_DELIMITERS: readonly string[] = [',', ';', '\t', '|'];

export interface Grid {
  /** Every row, padded to `width`. Blank cells are the empty string. */
  rows: string[][];
  /** The widest row in the file. */
  width: number;
  /** The delimiter used, whether sniffed or stated. */
  delimiter: string;
  /** False when the caller named the delimiter. */
  delimiter_detected: boolean;
}

/**
 * Sniff the delimiter.
 *
 * Scored on how *consistently* a delimiter splits the file, not on how many
 * fields it produces. A comma appears inside quoted company names in a
 * semicolon-separated file and would win a raw count; it will not win a
 * consistency test, because splitting on it gives a different width on almost
 * every row.
 *
 * The score is the share of rows landing on the modal width, weighted by that
 * width so a delimiter that finds one column everywhere — which is what a
 * delimiter absent from the file does — cannot beat one that finds nine columns
 * on nine rows in ten. Ties go to the earlier candidate, so a comma wins a file
 * that is genuinely ambiguous.
 */
export function detectDelimiter(text: string): string {
  let best = CANDIDATE_DELIMITERS[0] as string;
  let bestScore = -1;

  for (const delimiter of CANDIDATE_DELIMITERS) {
    const rows = parseCsv(text, { delimiter, headerRow: 0 }).rows.slice(0, 50);
    const populated = rows.filter((r) => r.some((c) => c.trim() !== ''));
    if (populated.length === 0) continue;

    const widths = new Map<number, number>();
    for (const r of populated) widths.set(r.length, (widths.get(r.length) ?? 0) + 1);

    let modalWidth = 1;
    let modalCount = 0;
    for (const [w, count] of widths) {
      if (count > modalCount || (count === modalCount && w > modalWidth)) {
        modalWidth = w;
        modalCount = count;
      }
    }
    // A delimiter that is not in the file splits nothing: every row is one
    // cell wide, and consistency alone would score it perfectly.
    if (modalWidth < 2) continue;

    const score = (modalCount / populated.length) * modalWidth;
    if (score > bestScore) {
      bestScore = score;
      best = delimiter;
    }
  }
  return best;
}

/**
 * Read text into a padded grid of raw string cells.
 *
 * No header is looked for and no row is dropped — a blank row inside a preamble
 * is load-bearing, because closing the gap moves every row index below it.
 */
export function toGrid(text: string, delimiter?: string): Grid {
  const chosen = delimiter ?? detectDelimiter(text);
  const raw = parseCsv(text, { delimiter: chosen, headerRow: 0 }).rows;
  const width = raw.reduce((max, r) => Math.max(max, r.length), 0);

  const rows = raw.map((r) => {
    const padded = r.map((c) => c.trim());
    while (padded.length < width) padded.push('');
    return padded;
  });

  return {
    rows,
    width,
    delimiter: chosen,
    delimiter_detected: delimiter === undefined,
  };
}

/** Cells in a row that hold something. */
export function populatedCells(row: readonly string[]): string[] {
  return row.filter((c) => c !== '');
}

/** Render a grid back to CSV text, for handing a recovered table to the reader. */
export function gridToCsv(grid: Grid): string {
  const quote = (c: string): string =>
    /[",\r\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c;
  return grid.rows.map((r) => r.map(quote).join(',')).join('\n');
}
