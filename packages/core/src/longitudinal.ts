// SPDX-License-Identifier: MIT

/**
 * Questions 5, 6 and 7 (AGENTS.md §5.6, SF-01).
 *
 *   5. What has been dropped since the previous report?
 *   6. What has been added?
 *   7. For what is in both, how has the weight moved?
 *
 * Input is a report document the user downloaded earlier plus the one just
 * computed. That is the whole mechanism: no storage, no account, no history, no
 * server (SF-13). It is also why `holdings[]` is required on the report document
 * — this reads the *previous* report's per-ticker weights, and a report carrying
 * only its comparison cannot answer any of these.
 */

import { fsum } from './sum.ts';
import { BLOCKERS, type Blocker } from './diagnostics.ts';
import { SCHEMA_VERSION, type FundReport } from './schema/types.ts';

export interface WeightAt {
  ticker: string;
  name?: string;
  /** Normalised percentage, on the scale the report used. */
  weight: number;
}

export interface WeightMove {
  ticker: string;
  name?: string;
  weight_previous: number;
  weight_current: number;
  /** `current − previous`, in percentage points. */
  change: number;
}

export interface LongitudinalComparison {
  /** Both dates, carried together. A comparison across an unknown interval is not interpretable. */
  previous_as_of: string;
  current_as_of: string;
  benchmark_name: string;
  /** Q5: in the previous report, gone from this one — at the weight it had. */
  removed: WeightAt[];
  /** Q6: in this report, absent from the previous — at the weight it now has. */
  added: WeightAt[];
  /** Q7: in both, with the move. Sorted by absolute change. */
  moved: WeightMove[];
  /** Names in both reports whose weight did not move at all. Counted, not listed. */
  unchanged_names: number;
  totals: {
    previous_names: number;
    current_names: number;
    removed_weight: number;
    added_weight: number;
  };
}

export interface LongitudinalResult {
  comparison: LongitudinalComparison | null;
  blockers: Blocker[];
}

/** Compatibility is checked on the MINOR below 1.0 (SF-14, FF D-34). */
export function schemaCompatible(found: string, expected: string = SCHEMA_VERSION): boolean {
  const [fMajor, fMinor] = found.split('.');
  const [eMajor, eMinor] = expected.split('.');
  if (fMajor !== eMajor) return false;
  // Below 1.0 every document shares major 0, so a major-only check would accept
  // every future breaking change and the invariant would be vacuous.
  if (eMajor === '0') return fMinor === eMinor;
  // At and above 1.0 the ordinary rule resumes: an older minor is accepted
  // because minors may only add optional fields.
  return Number(fMinor) <= Number(eMinor);
}

/**
 * Compare a saved report against the current one.
 *
 * Refuses — with a remedy, never an error — to compare across schema versions
 * or across benchmarks. Both are far more likely a mis-picked file than an
 * intention, and quietly proceeding would produce a plausible-looking answer to
 * a question the user did not ask (INV-2).
 */
export function compareReports(previous: FundReport, current: FundReport): LongitudinalResult {
  const blockers: Blocker[] = [];

  if (!schemaCompatible(previous.schema_version, current.schema_version)) {
    blockers.push(BLOCKERS.reportVersionMismatch(previous.schema_version, current.schema_version));
  }
  if (previous.benchmark.id !== current.benchmark.id) {
    blockers.push(BLOCKERS.benchmarkMismatch(previous.benchmark.name, current.benchmark.name));
  }
  if (blockers.length > 0) return { comparison: null, blockers };

  const prev = new Map(previous.holdings.map((h) => [h.ticker, h]));
  const curr = new Map(current.holdings.map((h) => [h.ticker, h]));

  const removed: WeightAt[] = [];
  const added: WeightAt[] = [];
  const moved: WeightMove[] = [];
  let unchanged = 0;

  for (const [ticker, h] of prev) {
    const now = curr.get(ticker);
    if (now === undefined) {
      removed.push({
        ticker,
        ...(h.name !== undefined ? { name: h.name } : {}),
        weight: h.weight_normalised,
      });
      continue;
    }
    const change = now.weight_normalised - h.weight_normalised;
    if (change === 0) {
      unchanged++;
      continue;
    }
    // The current report's name wins; the previous one stands in when this
    // file omitted it. Display only either way (§5.1).
    const name = now.name ?? h.name;
    moved.push({
      ticker,
      ...(name !== undefined ? { name } : {}),
      weight_previous: h.weight_normalised,
      weight_current: now.weight_normalised,
      change,
    });
  }

  for (const [ticker, h] of curr) {
    if (prev.has(ticker)) continue;
    added.push({
      ticker,
      ...(h.name !== undefined ? { name: h.name } : {}),
      weight: h.weight_normalised,
    });
  }

  const byWeight = (a: WeightAt, b: WeightAt): number =>
    b.weight - a.weight || (a.ticker < b.ticker ? -1 : 1);
  removed.sort(byWeight);
  added.sort(byWeight);
  moved.sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || (a.ticker < b.ticker ? -1 : 1));

  return {
    comparison: {
      previous_as_of: previous.fund.as_of,
      current_as_of: current.fund.as_of,
      benchmark_name: current.benchmark.name,
      removed,
      added,
      moved,
      unchanged_names: unchanged,
      totals: {
        previous_names: prev.size,
        current_names: curr.size,
        removed_weight: fsum(removed.map((r) => r.weight)),
        added_weight: fsum(added.map((a) => a.weight)),
      },
    },
    blockers: [],
  };
}

/**
 * Days between two ISO dates, so the copy can say how long the interval was.
 *
 * The user is the only one who knows whether three months or three years is the
 * interval they meant, so this is reported rather than judged (SF-06's reasoning
 * applied to the fund's own dates).
 */
export function daysBetween(earlier: string, later: string): number {
  const a = Date.parse(`${earlier}T00:00:00Z`);
  const b = Date.parse(`${later}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.NaN;
  return Math.round((b - a) / 86_400_000);
}
