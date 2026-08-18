// SPDX-License-Identifier: MIT
//
// Phase 3 gate (AGENTS.md §6).
//
// Mostly property tests, following FF D-40: the four comparisons are set
// arithmetic with checkable algebra, and the algebra holds for compositions
// nobody has written down, which a frozen number does not. The golden vectors
// are here to catch a whole-pipeline mistake the properties would not see —
// reading the wrong column, for instance, is perfectly self-consistent.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { compare, normaliseWeights, benchmarkOnlyWeight, fundOnlyWeight } from '../src/compare.ts';
import { buildReport } from '../src/report.ts';
import { readHoldings } from '../src/holdings.ts';
import { benchmarkById } from '../src/benchmarks.generated.ts';
import { SHIPPED_MAPPINGS } from '../src/mappings.generated.ts';
import { fsum } from '../src/sum.ts';
import type { Benchmark, HoldingsMapping } from '../src/schema/types.ts';
import type { Holding } from '../src/holdings.ts';

const FIXTURES = join(import.meta.dirname, '../../../export_fund_profiler/template_input_csv_set');
const VECTORS = join(import.meta.dirname, '../../../vectors');
const haveFixtures = existsSync(FIXTURES);

const holding = (ticker: string, weight_raw: number): Holding => ({ ticker, weight_raw, account: null });

const bench = (entries: [string, number][]): Benchmark => ({
  schema_version: '0.1.0',
  id: 'test',
  name: 'Test Index',
  as_of: '2026-08-18',
  source_note: 'Invented for a test. Not a real index.',
  constituents: entries.map(([ticker, weight]) => ({ ticker, weight })),
});

const run = (holdings: Holding[], benchmark: Benchmark) =>
  compare({
    holdings,
    benchmark,
    rows_read: holdings.length,
    rows_excluded: 0,
    rows_unreadable: 0,
  });

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

test('identical compositions produce no differences at all', () => {
  const entries: [string, number][] = [['AAPL', 40], ['MSFT', 35], ['NVDA', 25]];
  const r = run(entries.map(([t, w]) => holding(t, w)), bench(entries));

  assert.deepEqual(r.comparison.fund_only, []);
  assert.deepEqual(r.comparison.benchmark_only, []);
  assert.equal(r.comparison.shared.length, 3);
  for (const s of r.comparison.shared) {
    assert.ok(Math.abs(s.difference) < 1e-12, `${s.ticker} differs by ${s.difference}`);
  }
});

test('disjoint compositions share nothing and list everything', () => {
  const r = run(
    [holding('AAPL', 50), holding('MSFT', 50)],
    bench([['XOM', 60], ['CVX', 40]]),
  );
  assert.equal(r.comparison.shared.length, 0);
  assert.equal(r.comparison.fund_only.length, 2);
  assert.equal(r.comparison.benchmark_only.length, 2);
  assert.ok(Math.abs(fundOnlyWeight(r.comparison) - 100) < 1e-12);
  assert.ok(Math.abs(benchmarkOnlyWeight(r.comparison) - 100) < 1e-12);
});

test('rescaling either side changes no normalised difference', () => {
  // SF-12's point: a fund listing weights that sum to 64% and one listing the
  // same composition summing to 100% are the same composition.
  const entries: [string, number][] = [['AAPL', 40], ['MSFT', 35], ['NVDA', 25]];
  const base = run([holding('AAPL', 30), holding('MSFT', 50), holding('NVDA', 20)], bench(entries));
  const scaled = run(
    [holding('AAPL', 3), holding('MSFT', 5), holding('NVDA', 2)],
    bench(entries.map(([t, w]) => [t, w * 7] as [string, number])),
  );

  assert.equal(base.comparison.shared.length, scaled.comparison.shared.length);
  for (let i = 0; i < base.comparison.shared.length; i++) {
    const a = base.comparison.shared[i]!;
    const b = scaled.comparison.shared[i]!;
    assert.equal(a.ticker, b.ticker);
    assert.ok(Math.abs(a.difference - b.difference) < 1e-12, `${a.ticker}: ${a.difference} vs ${b.difference}`);
  }
});

test('row order does not change the answer', () => {
  const entries: [string, number][] = [['AAPL', 40], ['MSFT', 35], ['NVDA', 25]];
  const forward = run([holding('AAPL', 10), holding('MSFT', 60), holding('NVDA', 30)], bench(entries));
  const reversed = run([holding('NVDA', 30), holding('MSFT', 60), holding('AAPL', 10)], bench(entries));
  assert.deepEqual(forward.comparison, reversed.comparison);
});

test('the weights identity closes', () => {
  // Both sides sum to 100 after normalising, so:
  //   sum(shared fund) + sum(fund only) == 100
  //   sum(shared benchmark) + sum(benchmark only) == 100
  // and therefore sum(differences) + fund_only - benchmark_only == 0.
  const r = run(
    [holding('AAPL', 30), holding('MSFT', 20), holding('TSLA', 50)],
    bench([['AAPL', 25], ['MSFT', 25], ['XOM', 50]]),
  );
  const diffs = fsum(r.comparison.shared.map((s) => s.difference));
  const identity = diffs + fundOnlyWeight(r.comparison) - benchmarkOnlyWeight(r.comparison);
  assert.ok(Math.abs(identity) < 1e-9, `identity is ${identity}, expected 0`);
});

test('normalised weights sum to 1', () => {
  const n = normaliseWeights(new Map([['A', 3], ['B', 5], ['C', 2]]));
  assert.ok(Math.abs(fsum([...n.values()]) - 1) < 1e-15);
});

test('a zero weight total is blocked, not divided by', () => {
  const r = run([holding('AAPL', 0), holding('MSFT', 0)], bench([['AAPL', 100]]));
  assert.ok(r.blockers.some((b) => b.code === 'zero_weight_sum'));
  for (const b of r.blockers) assert.ok(b.remedy.length > 0, 'every blocker carries a remedy (SF-15)');
});

test('an empty fund is blocked, not reported as holding nothing in common', () => {
  const r = run([], bench([['AAPL', 100]]));
  assert.ok(r.blockers.some((b) => b.code === 'no_equity_rows'));
});

test('shared holdings are sorted by absolute difference, largest first', () => {
  const r = run(
    [holding('AAPL', 50), holding('MSFT', 30), holding('NVDA', 20)],
    bench([['AAPL', 20], ['MSFT', 30], ['NVDA', 50]]),
  );
  const diffs = r.comparison.shared.map((s) => Math.abs(s.difference));
  for (let i = 1; i < diffs.length; i++) {
    assert.ok(diffs[i - 1]! >= diffs[i]!, 'sorted by absolute difference');
  }
  assert.equal(r.comparison.shared[0]!.ticker, 'AAPL');
  // MSFT is held at exactly the index weight; that is a real answer, not an absence.
  assert.ok(Math.abs(r.comparison.shared.find((s) => s.ticker === 'MSFT')!.difference) < 1e-12);
});

test('a ticker spelled two ways joins after canonicalisation', () => {
  // BRK/B from a holdings file, BRK.B from a benchmark snapshot.
  const r = run([holding('BRK.B', 100)], bench([['BRK.B', 100]]));
  assert.equal(r.comparison.shared.length, 1);
  assert.equal(r.comparison.fund_only.length, 0);
});

test('share classes stay separate', () => {
  const r = run([holding('GOOG', 100)], bench([['GOOG', 50], ['GOOGL', 50]]));
  assert.equal(r.comparison.shared.length, 1);
  assert.equal(r.comparison.benchmark_only.length, 1);
  assert.equal(r.comparison.benchmark_only[0]!.ticker, 'GOOGL');
});

// ---------------------------------------------------------------------------
// The golden vectors, against the independent Python oracle
// ---------------------------------------------------------------------------

describe('golden vectors', { skip: haveFixtures ? false : 'fixture tree absent' }, () => {
  const cases = [
    {
      vector: 'jpm_hedged_vs_sp500.json',
      file: 'JPMorgan-Hedged-Equity-Laddered-Overlay-ETF-ETF-Shares-Holdings-08-14-2026.xlsx - Holdings.csv',
      mapping: 'JPMorgan ETF holdings export',
      benchmark: 'sp500',
    },
    {
      vector: 'jpm_nasdaq_vs_nasdaq100.json',
      file: 'JPMorgan-Nasdaq-Hedged-Equity-Laddered-Overlay-ETF-ETF-Shares-Holdings-08-14-2026.csv',
      mapping: 'JPMorgan ETF holdings export (with Security Id)',
      benchmark: 'nasdaq100',
    },
  ];

  for (const c of cases) {
    test(`${c.vector} reproduces the oracle`, { skip: existsSync(join(VECTORS, c.vector)) ? false : 'vector absent' }, () => {
      const expected = JSON.parse(readFileSync(join(VECTORS, c.vector), 'utf8'));
      const mapping = SHIPPED_MAPPINGS.find((m) => m.name === c.mapping) as HoldingsMapping;
      const file = readHoldings(readFileSync(join(FIXTURES, c.file), 'utf8'), mapping);
      const r = compare({
        holdings: file.holdings,
        benchmark: benchmarkById(c.benchmark)!,
        rows_read: file.rows_read,
        rows_excluded: file.excluded.length,
        rows_unreadable: file.unreadable.length,
      });

      assert.equal(r.comparison.totals.fund_names, expected.totals.fund_names);
      assert.equal(r.comparison.totals.benchmark_names, expected.totals.benchmark_names);
      assert.equal(r.comparison.totals.shared_names, expected.totals.shared_names);
      assert.equal(r.comparison.fund_only.length, expected.fund_only.length);
      assert.equal(r.comparison.benchmark_only.length, expected.benchmark_only.length);

      // Sets, not just counts.
      assert.deepEqual(
        r.comparison.fund_only.map((h) => h.ticker).sort(),
        expected.fund_only.map((h: { ticker: string }) => h.ticker).sort(),
      );
      assert.deepEqual(
        r.comparison.benchmark_only.map((h) => h.ticker).sort(),
        expected.benchmark_only.map((h: { ticker: string }) => h.ticker).sort(),
      );

      // Every shared difference, to the last few bits. `fsum` is exactly
      // rounded on both sides (FF D-33), so this is tight on purpose.
      const byTicker = new Map(r.comparison.shared.map((s) => [s.ticker, s]));
      for (const e of expected.shared) {
        const got = byTicker.get(e.ticker);
        assert.ok(got, `${e.ticker} is shared in both implementations`);
        assert.ok(
          Math.abs(got.difference - e.difference) < 1e-12,
          `${e.ticker}: TypeScript ${got.difference} vs Python ${e.difference}`,
        );
        assert.ok(Math.abs(got.weight_fund - e.weight_fund) < 1e-12, `${e.ticker} fund weight`);
        assert.ok(Math.abs(got.weight_benchmark - e.weight_benchmark) < 1e-12, `${e.ticker} index weight`);
      }

      // And the ordering, which is part of the spec rather than a preference.
      assert.deepEqual(
        r.comparison.shared.map((s) => s.ticker),
        expected.shared.map((s: { ticker: string }) => s.ticker),
      );
    });
  }
});

// ---------------------------------------------------------------------------
// Report assembly
// ---------------------------------------------------------------------------

describe('report assembly', { skip: haveFixtures ? false : 'fixture tree absent' }, () => {
  test('the report carries every holding, so questions 5-7 remain answerable', () => {
    const mapping = SHIPPED_MAPPINGS.find((m) => m.name === 'JPMorgan ETF holdings export')!;
    const file = readHoldings(
      readFileSync(join(FIXTURES, 'JPMorgan-Hedged-Equity-Laddered-Overlay-ETF-ETF-Shares-Holdings-08-14-2026.xlsx - Holdings.csv'), 'utf8'),
      mapping,
    );
    const { document } = buildReport({
      file,
      benchmark: benchmarkById('sp500')!,
      as_of: '2026-08-14',
      generated_at: '2026-08-18T00:00:00.000Z',
    });

    assert.equal(document.holdings.length, file.holdings.length, 'SF-13: every compared holding is in the document');
    assert.ok(document.holdings.every((h) => typeof h.weight_normalised === 'number'));
    assert.equal(document.benchmark.as_of, '2026-08-18');
    assert.ok(document.benchmark.source_note.length > 0);
  });

  test('the assumptions name the dates, the source and the excluded rows', () => {
    const mapping = SHIPPED_MAPPINGS.find((m) => m.name === 'iShares fund holdings export')!;
    const file = readHoldings(readFileSync(join(FIXTURES, 'IVVB_holdings.csv'), 'utf8'), mapping);
    const { assumptions } = buildReport({
      file,
      benchmark: benchmarkById('sp500')!,
      as_of: '2026-08-13',
      generated_at: '2026-08-18T00:00:00.000Z',
    });

    const keys = assumptions.map((a) => a.key);
    assert.ok(keys.includes('dates'), 'INV-1: the two dates travel with the figures');
    assert.ok(keys.includes('benchmark_source'));
    assert.ok(keys.includes('excluded'));
    // SF-10: the look-through case says so in the reader's own terms.
    assert.ok(keys.includes('single_holding'));
  });

  test('the excluded ledger holds the non-share rows and no footers', () => {
    const mapping = SHIPPED_MAPPINGS.find((m) => m.name === 'JPMorgan ETF holdings export')!;
    const file = readHoldings(
      readFileSync(join(FIXTURES, 'JPMorgan-Hedged-Equity-Laddered-Overlay-ETF-ETF-Shares-Holdings-08-14-2026.xlsx - Holdings.csv'), 'utf8'),
      mapping,
    );
    const { document } = buildReport({
      file,
      benchmark: benchmarkById('sp500')!,
      as_of: '2026-08-14',
      generated_at: '2026-08-18T00:00:00.000Z',
    });
    assert.equal(document.excluded.length, 11);
    assert.ok(!document.excluded.some((e) => e.reason === 'not_a_holding'));
  });
});
