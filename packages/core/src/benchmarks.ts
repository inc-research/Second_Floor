// SPDX-License-Identifier: MIT

/**
 * Parsing a Slickcharts markdown snapshot into a Benchmark (AGENTS.md §5.2).
 *
 * Runs at build time, in `scripts/build-benchmarks.mjs`, which emits
 * `benchmarks.generated.ts`. The core stays pure and reads no files — a browser
 * bundle cannot open a `.txt` off disk (FF D-36).
 */

import { canonicalTicker, isUsableTicker } from './tickers.ts';
import { fsum } from './sum.ts';
import type { Benchmark, BenchmarkConstituent } from './schema/types.ts';

export interface ParseBenchmarkResult {
  constituents: BenchmarkConstituent[];
  /** Rows that looked like data but whose weight would not parse. Counted, never dropped silently. */
  skipped: { line: number; text: string }[];
  /** Sum of the published weights, in percent. Near 100 on a healthy snapshot. */
  weight_sum: number;
}

/** Column positions in the Slickcharts table, after splitting on `|`. */
const COL_RANK = 0;
const COL_COMPANY = 1;
const COL_SYMBOL = 2;
const COL_WEIGHT = 3;

/**
 * Split one markdown table row into cells.
 *
 * This is the function the prototype gets wrong, and it is worth being explicit
 * about how. `fundprofiler_beta_foundation.py` does:
 *
 *     parts = [p.strip() for p in line.split('|') if p.strip()]
 *
 * — dropping *every* empty cell before indexing `parts[3]` for the weight. That
 * works on rows where no cell is blank and silently reads the price column as
 * the weight on any row where one is. Here the leading and trailing empties
 * created by the row's own delimiters are removed by position, and interior
 * cells keep their index however blank they are.
 */
function splitRow(line: string): string[] {
  const cells = line.split('|');
  if (cells.length > 0 && cells[0]!.trim() === '') cells.shift();
  if (cells.length > 0 && cells[cells.length - 1]!.trim() === '') cells.pop();
  return cells.map((c) => c.trim());
}

/** Markdown escapes a good deal of punctuation: `\#`, `\-4.90`, `\_`. */
function unescapeMarkdown(cell: string): string {
  return cell.replace(/\\(.)/g, '$1');
}

/** `[NVDA](https://…)` → `NVDA`. An unlinked cell is returned as-is. */
function textOfLink(cell: string): string {
  const m = /\[([^\]]*)\]\([^)]*\)/.exec(cell);
  return m ? m[1]!.trim() : cell.trim();
}

/** A table separator row: every cell is dashes, optionally colon-anchored. */
function isAlignmentRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

/** Weight cell → percent. `7.62%` → 7.62. Returns null when it is not a number. */
function parseWeight(cell: string): number | null {
  const cleaned = unescapeMarkdown(cell).replace('%', '').replace(/,/g, '').trim();
  if (cleaned === '') return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/**
 * Parse a Slickcharts markdown table.
 *
 * Tolerates the leading blank lines the NASDAQ-100 snapshot opens with, the
 * escaped `| \# |` header, the alignment row, escaped minus signs, and markdown
 * links in both the Company and Symbol columns.
 *
 * A row whose weight will not parse is recorded in `skipped` rather than
 * discarded, so a snapshot that half-parsed cannot look like one that parsed
 * (INV-3).
 */
export function parseSlickchartsTable(text: string): ParseBenchmarkResult {
  const constituents: BenchmarkConstituent[] = [];
  const skipped: { line: number; text: string }[] = [];

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() === '' || !line.includes('|')) continue;

    const cells = splitRow(line);
    if (cells.length <= COL_WEIGHT) continue;
    if (isAlignmentRow(cells)) continue;

    // The header row's rank cell is `\#`, which is not a number, so the rank
    // check skips it without needing to know it is a header.
    const rank = Number(unescapeMarkdown(cells[COL_RANK]!));
    if (!Number.isInteger(rank)) continue;

    const weight = parseWeight(cells[COL_WEIGHT]!);
    if (weight === null) {
      skipped.push({ line: i + 1, text: line.trim() });
      continue;
    }

    const ticker = canonicalTicker(textOfLink(unescapeMarkdown(cells[COL_SYMBOL]!)));
    if (!isUsableTicker(ticker)) {
      skipped.push({ line: i + 1, text: line.trim() });
      continue;
    }

    const name = textOfLink(unescapeMarkdown(cells[COL_COMPANY]!));
    constituents.push({
      ticker,
      ...(name !== '' ? { name } : {}),
      weight,
      rank,
    });
  }

  return {
    constituents,
    skipped,
    weight_sum: fsum(constituents.map((c) => c.weight)),
  };
}

export interface BenchmarkManifestEntry {
  id: string;
  name: string;
  file: string;
  as_of: string;
  source_note: string;
  parser: 'slickcharts_markdown';
  /** Sanity check run at build time: the constituent count this snapshot should yield. */
  expect_constituents?: number;
}

/** Assemble a Benchmark from a manifest entry and the parsed snapshot. */
export function buildBenchmark(
  entry: BenchmarkManifestEntry,
  parsed: ParseBenchmarkResult,
  schemaVersion: string,
): Benchmark {
  return {
    schema_version: schemaVersion,
    id: entry.id,
    name: entry.name,
    as_of: entry.as_of,
    source_note: entry.source_note,
    constituents: parsed.constituents,
  };
}

/** Index a benchmark's constituents by canonical ticker. Duplicate tickers are summed. */
export function benchmarkWeights(benchmark: Benchmark): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of benchmark.constituents) {
    out.set(c.ticker, (out.get(c.ticker) ?? 0) + c.weight);
  }
  return out;
}

/** Display names by canonical ticker, for rendering only (§5.1). */
export function benchmarkNames(benchmark: Benchmark): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of benchmark.constituents) {
    if (c.name !== undefined && !out.has(c.ticker)) out.set(c.ticker, c.name);
  }
  return out;
}
