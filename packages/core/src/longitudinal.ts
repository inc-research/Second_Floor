// SPDX-License-Identifier: MIT

/**
 * The same funds, a quarter apart.
 *
 * Three questions, answered from two report documents and nothing else:
 *
 *   5. What has each fund dropped since the saved report?
 *   6. What has each fund added?
 *   7. For what is in both, how has the weight moved?
 *
 * v1 asked these of one fund against one benchmark. v2 asks them of a set, so
 * they are answered per fund and the set has to match — comparing a run of
 * three funds against a saved run of a different three would measure each fund
 * against a different group and call the difference drift.
 *
 * No storage, no account, no history. The saved file is the memory.
 */

import { schemaCompatible } from './schema/validate.ts';
import { BLOCKERS, type Blocker } from './diagnostics.ts';
import { fsum } from './sum.ts';
import { SCHEMA_VERSION, type ConsensusReport } from './schema/types.ts';

export interface WeightAt {
  ticker: string;
  name?: string;
  weight: number;
}

export interface WeightMove {
  ticker: string;
  name?: string;
  weight_previous: number;
  weight_current: number;
  /** `weight_current − weight_previous`, in percentage points. */
  change: number;
}

export interface FundChanges {
  fund_id: string;
  label: string;
  previous_as_of: string | null;
  current_as_of: string | null;
  removed: WeightAt[];
  added: WeightAt[];
  moved: WeightMove[];
  /** Held at exactly the same share. Counted, not listed. */
  unchanged: number;
  totals: {
    previous_names: number;
    current_names: number;
    removed_weight: number;
    added_weight: number;
  };
}

export interface LongitudinalComparison {
  previous_generated_at: string;
  current_generated_at: string;
  funds: FundChanges[];
}

export interface LongitudinalResult {
  comparison: LongitudinalComparison | null;
  blockers: Blocker[];
}

/** Per-fund weights out of a report, keyed on ticker. */
function weightsOf(report: ConsensusReport, fundId: string): Map<string, { w: number; name?: string }> {
  const out = new Map<string, { w: number; name?: string }>();
  for (const t of report.consensus) {
    const row = t.rows.find((r) => r.fund_id === fundId);
    if (!row || row.weight === null) continue;
    out.set(t.ticker, { w: row.weight, ...(t.name !== undefined ? { name: t.name } : {}) });
  }
  return out;
}

/**
 * Difference a saved report against a fresh one.
 *
 * Refuses, with a remedy rather than an error, when the two cannot be lined up.
 * Both refusals are far more likely to be a mis-picked file than an intention,
 * and coercing either would put wrong numbers beside right ones.
 */
export function compareReports(
  previous: ConsensusReport,
  current: ConsensusReport,
): LongitudinalResult {
  const blockers: Blocker[] = [];

  if (!schemaCompatible(previous.schema_version, SCHEMA_VERSION)) {
    blockers.push(BLOCKERS.reportVersionMismatch(previous.schema_version, SCHEMA_VERSION));
  }

  const before = new Set(previous.funds.map((f) => f.id));
  const now = new Set(current.funds.map((f) => f.id));
  const missing = [
    ...[...before].filter((id) => !now.has(id)),
    ...[...now].filter((id) => !before.has(id)),
  ].sort();
  if (missing.length > 0) blockers.push(BLOCKERS.fundSetMismatch(missing));

  if (blockers.length > 0) return { comparison: null, blockers };

  const funds: FundChanges[] = current.funds.map((fund) => {
    const previousFund = previous.funds.find((f) => f.id === fund.id);
    const was = weightsOf(previous, fund.id);
    const is = weightsOf(current, fund.id);

    const removed: WeightAt[] = [];
    const added: WeightAt[] = [];
    const moved: WeightMove[] = [];
    let unchanged = 0;

    for (const [ticker, entry] of was) {
      const nowHeld = is.get(ticker);
      if (nowHeld === undefined) {
        // Q5 reports the weight it *had*, which is the only weight there is.
        removed.push({ ticker, ...(entry.name !== undefined ? { name: entry.name } : {}), weight: entry.w });
        continue;
      }
      const change = nowHeld.w - entry.w;
      if (change === 0) {
        unchanged++;
        continue;
      }
      const name = nowHeld.name ?? entry.name;
      moved.push({
        ticker,
        ...(name !== undefined ? { name } : {}),
        weight_previous: entry.w,
        weight_current: nowHeld.w,
        change,
      });
    }

    for (const [ticker, entry] of is) {
      if (was.has(ticker)) continue;
      added.push({ ticker, ...(entry.name !== undefined ? { name: entry.name } : {}), weight: entry.w });
    }

    removed.sort((a, b) => (b.weight !== a.weight ? b.weight - a.weight : a.ticker.localeCompare(b.ticker)));
    added.sort((a, b) => (b.weight !== a.weight ? b.weight - a.weight : a.ticker.localeCompare(b.ticker)));
    moved.sort((a, b) => {
      const d = Math.abs(b.change) - Math.abs(a.change);
      return d !== 0 ? d : a.ticker.localeCompare(b.ticker);
    });

    return {
      fund_id: fund.id,
      label: fund.label,
      previous_as_of: previousFund?.as_of ?? null,
      current_as_of: fund.as_of,
      removed,
      added,
      moved,
      unchanged,
      totals: {
        previous_names: was.size,
        current_names: is.size,
        removed_weight: fsum(removed.map((r) => r.weight)),
        added_weight: fsum(added.map((a) => a.weight)),
      },
    };
  });

  return {
    comparison: {
      previous_generated_at: previous.generated_at,
      current_generated_at: current.generated_at,
      funds,
    },
    blockers: [],
  };
}

/** Days between two ISO days. NaN when either will not parse. */
export function daysBetween(earlier: string, later: string): number {
  const a = Date.parse(`${earlier}T00:00:00Z`);
  const b = Date.parse(`${later}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.NaN;
  return Math.round((b - a) / 86_400_000);
}
