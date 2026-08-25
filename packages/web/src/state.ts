// SPDX-License-Identifier: MIT

/**
 * App state. Everything lives here in memory and nowhere else — no storage, no
 * account, no upload.
 *
 * v1 held one fund and a chosen benchmark. v2 holds a set, so the shape that
 * changed most is that adding a fund is repeatable and removing one has to
 * recompute everything: the reference every figure is measured against is made
 * out of exactly the funds in this list.
 */

import {
  buildReport,
  compareReports,
  loadFund,
  parseConsensusReport,
  type AssumptionLine,
  type Blocker,
  type ConsensusReport,
  type ConsensusResult,
  type LoadedFund,
  type LongitudinalComparison,
  type WeightBasis,
} from './shim.ts';

export type View = 'start' | 'funds' | 'report' | 'changes' | 'guide' | 'tutorial';

/** One fund the reader has added, with the text it came from. */
export interface FundEntry {
  /** Stable across re-reads, so a re-order does not lose which is which. */
  key: number;
  /** The file's text. Read here; never sent anywhere. */
  text: string;
  filename: string;
  /** What the reader called it. Defaults to a guess from the file name. */
  id: string;
  basis: WeightBasis;
  loaded: LoadedFund;
}

export interface AppState {
  view: View;
  funds: FundEntry[];
  nextKey: number;
  /** A watchlist, as typed. Split and normalised at compare time. */
  focus: string;
  report: ConsensusReport | null;
  result: ConsensusResult | null;
  assumptions: AssumptionLine[];
  /** A previously downloaded report, for the across-time questions. */
  previous: ConsensusReport | null;
  changes: LongitudinalComparison | null;
  blockers: Blocker[];
  notice: string | null;
}

export function initialState(): AppState {
  return {
    view: 'start',
    funds: [],
    nextKey: 1,
    focus: '',
    report: null,
    result: null,
    assumptions: [],
    previous: null,
    changes: null,
    blockers: [],
    notice: null,
  };
}

/**
 * A first guess at what to call a fund, from its file name.
 *
 * Issuer downloads are named after the fund often enough to be worth trying —
 * `SMH_asof_20260818.csv`, `IVV_holdings.csv` — and the reader can always
 * change it. It never enters a computation; it is only ever a label.
 */
export function idFromFilename(filename: string, taken: readonly string[]): string {
  const base = filename.replace(/\.[^.]+$/, '');
  const first = /^([A-Za-z]{1,6})(?:[^A-Za-z0-9]|$)/.exec(base);
  const stem = first?.[1] ?? base.slice(0, 6);
  const guess = (stem === '' ? 'FUND' : stem).toUpperCase();
  if (!taken.includes(guess)) return guess;
  let n = 2;
  while (taken.includes(`${guess}${n}`)) n++;
  return `${guess}${n}`;
}

/** Read a file into the set. Never throws; an unreadable file says why. */
export function addFund(state: AppState, text: string, filename: string): FundEntry {
  const id = idFromFilename(filename, state.funds.map((f) => f.id));
  const entry: FundEntry = {
    key: state.nextKey++,
    text,
    filename,
    id,
    basis: 'auto',
    loaded: loadFund(text, { id, source_filename: filename }),
  };
  state.funds.push(entry);
  state.notice = null;
  return entry;
}

/** Re-read one fund after the reader changed its name or its weight basis. */
export function rereadFund(state: AppState, key: number): void {
  const entry = state.funds.find((f) => f.key === key);
  if (!entry) return;
  entry.loaded = loadFund(entry.text, {
    id: entry.id,
    source_filename: entry.filename,
    weight_basis: entry.basis,
  });
}

export function removeFund(state: AppState, key: number): void {
  state.funds = state.funds.filter((f) => f.key !== key);
  // Every figure was measured against a group that no longer exists.
  state.report = null;
  state.result = null;
  state.changes = null;
}

/** Whether the set is ready to be compared. */
export function canCompare(state: AppState): boolean {
  return state.funds.length >= 2 && state.funds.every((f) => f.loaded.blockers.length === 0);
}

/** The watchlist as typed, split on anything that is not part of a symbol. */
export function focusTickers(state: AppState): string[] {
  return state.focus.split(/[^A-Za-z0-9./-]+/).filter((t) => t !== '');
}

export function computeReport(state: AppState): void {
  if (state.funds.length < 2) return;
  const built = buildReport({
    funds: state.funds.map((f) => f.loaded),
    focus_tickers: focusTickers(state),
  });
  state.report = built.document;
  state.result = built.result;
  state.assumptions = built.assumptions;
  state.blockers = built.document.blockers;
  refreshChanges(state);
}

/**
 * Load a report the reader saved earlier.
 *
 * A malformed file is an ordinary state of this step rather than an error
 * condition — which is exactly why it surfaces here, as a sentence, instead of
 * downstream as a plausible-looking wrong answer.
 */
export function loadPrevious(state: AppState, text: string): string | null {
  const result = parseConsensusReport(text);
  if (!result.ok) {
    state.previous = null;
    state.changes = null;
    return result.problems.map((p) => `${p.path ? `${p.path}: ` : ''}${p.message}`).join(' ');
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

/** A filename for the downloaded bundle, dated so a folder of them sorts. */
export function reportFilename(state: AppState): string {
  return state.report ? bundleName(state.report) : 'second-floor-report.zip';
}

function bundleName(report: ConsensusReport): string {
  const ids = report.funds.map((f) => f.id.toLowerCase()).join('-');
  const day = report.generated_at.slice(0, 10);
  return `second-floor-${ids}-${day}.zip`.replace(/[^a-z0-9.-]+/g, '-');
}
