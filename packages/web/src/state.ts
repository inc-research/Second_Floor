// SPDX-License-Identifier: MIT

/**
 * App state. Everything lives here in memory and nowhere else — no storage, no
 * account, no upload (SF-03).
 */

import {
  BENCHMARK_CHOICES,
  SHIPPED_MAPPINGS,
  benchmarkById,
  buildReport,
  compareReports,
  parseFundReport,
  readHoldings,
  recogniseFormat,
  type AssumptionLine,
  type Blocker,
  type FundReport,
  type HoldingsFile,
  type HoldingsMapping,
  type LongitudinalComparison,
  type Recognition,
} from '@second-floor/core';

export type View = 'start' | 'mapper' | 'report' | 'changes' | 'guide';

export interface AppState {
  view: View;
  /** The uploaded file's text and name. Read here; never sent anywhere. */
  csvText: string | null;
  filename: string | null;
  recognitions: Recognition[];
  mapping: HoldingsMapping | null;
  account: string | null;
  file: HoldingsFile | null;
  benchmarkId: string;
  asOf: string;
  label: string;
  report: FundReport | null;
  assumptions: AssumptionLine[];
  /** A previously downloaded report, for questions 5-7. */
  previous: FundReport | null;
  changes: LongitudinalComparison | null;
  /** Problems worth showing the reader, from any step. */
  blockers: Blocker[];
  notice: string | null;
}

export function initialState(): AppState {
  return {
    view: 'start',
    csvText: null,
    filename: null,
    recognitions: [],
    mapping: null,
    account: null,
    file: null,
    benchmarkId: BENCHMARK_CHOICES[0]?.id ?? 'sp500',
    asOf: today(),
    label: '',
    report: null,
    assumptions: [],
    previous: null,
    changes: null,
    blockers: [],
    notice: null,
  };
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Take a holdings file and see which shipped mapping fits it.
 *
 * Recognition states its evidence, so a page that fills a form in is not asking
 * to be trusted about something the reader can no longer see (FF D-41).
 */
export function ingestCsv(state: AppState, text: string, filename: string): void {
  state.csvText = text;
  state.filename = filename;
  state.recognitions = recogniseFormat(text, SHIPPED_MAPPINGS, filename);
  state.mapping = state.recognitions[0]?.mapping ?? null;
  state.account = null;
  state.notice = null;
  reread(state);
}

/** Re-read the file under the current mapping and account. */
export function reread(state: AppState): void {
  if (!state.csvText || !state.mapping) {
    state.file = null;
    return;
  }
  state.file = readHoldings(state.csvText, state.mapping, { account: state.account });
  // A multi-fund file with no account chosen yet reads every row at once, which
  // is not a fund. Default to the first, and say so in the mapper.
  if (state.account === null && state.file.accounts.length > 1) {
    state.account = state.file.accounts[0] ?? null;
    state.file = readHoldings(state.csvText, state.mapping, { account: state.account });
  }
}

/** Build the report from what has been read. */
export function computeReport(state: AppState): void {
  const benchmark = benchmarkById(state.benchmarkId);
  if (!state.file || !benchmark) return;

  const built = buildReport({
    file: state.file,
    benchmark,
    as_of: state.asOf,
    ...(state.label.trim() !== '' ? { label: state.label.trim() } : {}),
    ...(state.filename !== null ? { source_filename: state.filename } : {}),
    ...(state.mapping !== null ? { mapping_name: state.mapping.name } : {}),
  });
  state.report = built.document;
  state.assumptions = built.assumptions;
  state.blockers = built.document.blockers;
  refreshChanges(state);
}

/**
 * Load a report the reader downloaded earlier.
 *
 * A malformed file is an ordinary state of this step, not an error condition —
 * which is exactly why the step surfaces it here rather than downstream as a
 * plausible-looking wrong answer.
 */
export function loadPrevious(state: AppState, text: string): string | null {
  const result = parseFundReport(text);
  if (!result.ok) {
    state.previous = null;
    state.changes = null;
    return result.problems.map((p) => p.message).join(' ');
  }
  state.previous = result.document;
  refreshChanges(state);
  return null;
}

function refreshChanges(state: AppState): void {
  if (!state.previous || !state.report) {
    state.changes = null;
    return;
  }
  const { comparison, blockers } = compareReports(state.previous, state.report);
  state.changes = comparison;
  if (blockers.length > 0) state.blockers = [...state.blockers, ...blockers];
}

/** A filename for the downloaded report, dated so a folder of them sorts. */
export function reportFilename(state: AppState): string {
  const label = (state.label.trim() || 'fund').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase();
  return `second-floor-${label}-${state.asOf}.json`;
}
