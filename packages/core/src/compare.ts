// SPDX-License-Identifier: MIT

/**
 * The four questions (AGENTS.md §5.5, SF-01).
 *
 *   1. What is in the fund that is not in the benchmark?
 *   2. What is in the benchmark that is not in the fund?
 *   3. What is in both?
 *   4. For each name in both, how do the weights differ?
 *
 * Pure set arithmetic on two maps from canonical ticker to weight. No market
 * data, no history, no assumptions — which is why these four have exact answers
 * and why the list is frozen at them.
 */

import { fsum } from './sum.ts';
import { BLOCKERS, type Blocker } from './diagnostics.ts';
import { foldHoldings, rawWeightSum, type Holding } from './holdings.ts';
import { benchmarkNames, benchmarkWeights } from './benchmarks.ts';
import type {
  Benchmark,
  Comparison,
  ExclusiveHolding,
  ReportHolding,
  SharedHolding,
} from './schema/types.ts';

export interface CompareInput {
  holdings: readonly Holding[];
  benchmark: Benchmark;
  /** Rows the reader set aside, for the totals. */
  rows_read: number;
  rows_excluded: number;
  rows_unreadable: number;
}

export interface CompareResult {
  comparison: Comparison;
  /** Every compared holding with both weights, for the report document (SF-13). */
  holdings: ReportHolding[];
  blockers: Blocker[];
}

/**
 * Scale weights so the compared rows sum to 1 (SF-12).
 *
 * Both sides are normalised before differencing. Fund weights do not sum to
 * 100: `IVVB` sums past it because one S&P ETF alone is 100.36%, a partial
 * holdings list sums well under it, and a fund with shorts can carry negatives.
 * Differencing raw weights against a benchmark that does sum to 100 reports a
 * difference driven by the discrepancy in totals rather than by composition.
 *
 * Uses `fsum` rather than `+=`: summing 4,700 weights naively is a determinism
 * defect (FF D-33).
 */
export function normaliseWeights(weights: ReadonlyMap<string, number>): Map<string, number> {
  const total = fsum([...weights.values()]);
  const out = new Map<string, number>();
  if (total === 0) return out;
  for (const [ticker, w] of weights) out.set(ticker, w / total);
  return out;
}

/** Sort by weight, largest first, ties broken on ticker so output is deterministic. */
function byWeightThenTicker(a: ExclusiveHolding, b: ExclusiveHolding): number {
  if (b.weight_normalised !== a.weight_normalised) return b.weight_normalised - a.weight_normalised;
  return a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0;
}

/** Sort by absolute difference, largest first — the order that answers question 4. */
function byAbsDifferenceThenTicker(a: SharedHolding, b: SharedHolding): number {
  const d = Math.abs(b.difference) - Math.abs(a.difference);
  if (d !== 0) return d;
  return a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0;
}

/**
 * Compare a fund's holdings against a benchmark.
 *
 * Weights throughout the result are **percentages** — normalised to sum to 100
 * across the compared rows on each side, so `difference` is in percentage
 * points. The copy layer must name that unit explicitly: "1.0 percentage
 * points", never "1.0%", which reads as a relative change (§7).
 */
export function compare(input: CompareInput): CompareResult {
  const blockers: Blocker[] = [];

  const folded = foldHoldings(input.holdings);
  const fundRaw = new Map(folded.map((h) => [h.ticker, h.weight_raw]));
  const fundNames = new Map(
    folded.filter((h) => h.name !== undefined).map((h) => [h.ticker, h.name as string]),
  );

  const benchRaw = benchmarkWeights(input.benchmark);
  const benchNames = benchmarkNames(input.benchmark);

  const fundSumRaw = rawWeightSum(folded);
  const benchSumRaw = fsum([...benchRaw.values()]);

  if (folded.length === 0) {
    blockers.push(BLOCKERS.noEquityRows(input.rows_excluded + input.rows_unreadable));
  } else if (fundSumRaw === 0) {
    blockers.push(BLOCKERS.zeroWeightSum());
  }

  // Scaled to 100 so every figure the reader sees is a percentage.
  const scale = (m: ReadonlyMap<string, number>): Map<string, number> => {
    const n = normaliseWeights(m);
    const out = new Map<string, number>();
    for (const [k, v] of n) out.set(k, v * 100);
    return out;
  };
  const fund = scale(fundRaw);
  const bench = scale(benchRaw);

  const nameOf = (ticker: string): string | undefined => fundNames.get(ticker) ?? benchNames.get(ticker);

  const fundOnly: ExclusiveHolding[] = [];
  const benchmarkOnly: ExclusiveHolding[] = [];
  const shared: SharedHolding[] = [];

  for (const [ticker, weight] of fund) {
    const name = nameOf(ticker);
    if (bench.has(ticker)) {
      shared.push({
        ticker,
        ...(name !== undefined ? { name } : {}),
        weight_fund: weight,
        weight_benchmark: bench.get(ticker) as number,
        difference: weight - (bench.get(ticker) as number),
      });
    } else {
      fundOnly.push({ ticker, ...(name !== undefined ? { name } : {}), weight_normalised: weight });
    }
  }

  for (const [ticker, weight] of bench) {
    if (fund.has(ticker)) continue;
    const name = benchNames.get(ticker);
    benchmarkOnly.push({ ticker, ...(name !== undefined ? { name } : {}), weight_normalised: weight });
  }

  fundOnly.sort(byWeightThenTicker);
  benchmarkOnly.sort(byWeightThenTicker);
  shared.sort(byAbsDifferenceThenTicker);

  const holdings: ReportHolding[] = folded
    .map((h) => {
      const name = h.name;
      return {
        ticker: h.ticker,
        ...(name !== undefined ? { name } : {}),
        weight_raw: h.weight_raw,
        weight_normalised: fund.get(h.ticker) ?? 0,
      };
    })
    .sort((a, b) => b.weight_normalised - a.weight_normalised || (a.ticker < b.ticker ? -1 : 1));

  return {
    comparison: {
      fund_only: fundOnly,
      benchmark_only: benchmarkOnly,
      shared,
      totals: {
        fund_rows_read: input.rows_read,
        fund_rows_compared: folded.length,
        fund_rows_excluded: input.rows_excluded,
        fund_rows_unreadable: input.rows_unreadable,
        fund_weight_sum_raw: fundSumRaw,
        benchmark_weight_sum_raw: benchSumRaw,
        fund_names: fund.size,
        benchmark_names: bench.size,
        shared_names: shared.length,
      },
    },
    holdings,
    blockers,
  };
}

/**
 * How much of the benchmark, by weight, the fund holds nothing of.
 *
 * Not one of the seven questions, and not reported as a headline. It exists
 * because the copy layer needs to say something true about the size of
 * `benchmark_only` — "412 names" means little on its own, and "412 names making
 * up 38% of the index" is the same fact in a form the reader can use.
 */
export function benchmarkOnlyWeight(comparison: Comparison): number {
  return fsum(comparison.benchmark_only.map((h) => h.weight_normalised));
}

/** The same, for the fund's side. */
export function fundOnlyWeight(comparison: Comparison): number {
  return fsum(comparison.fund_only.map((h) => h.weight_normalised));
}

/**
 * How much of the fund sits in names the benchmark also holds.
 *
 * The copy for question 3 says that how much of the fund the overlap accounts
 * for matters more than how many names it is — so the report has to supply the
 * figure, or the sentence is an evasion. Twenty companies can be most of a
 * fund's money and two hundred can be a little of it.
 */
export function sharedWeightInFund(comparison: Comparison): number {
  return fsum(comparison.shared.map((h) => h.weight_fund));
}

/** The same overlap, measured as a share of the benchmark. */
export function sharedWeightInBenchmark(comparison: Comparison): number {
  return fsum(comparison.shared.map((h) => h.weight_benchmark));
}
