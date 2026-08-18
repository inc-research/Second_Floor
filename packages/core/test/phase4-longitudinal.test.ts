// SPDX-License-Identifier: MIT
//
// Phase 4 gate (AGENTS.md §6).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { compareReports, schemaCompatible, daysBetween } from '../src/longitudinal.ts';
import { SCHEMA_VERSION, type FundReport, type ReportHolding } from '../src/schema/types.ts';

function report(
  as_of: string,
  holdings: [string, number][],
  overrides: Partial<FundReport> = {},
): FundReport {
  const rows: ReportHolding[] = holdings.map(([ticker, w]) => ({
    ticker,
    weight_raw: w,
    weight_normalised: w,
  }));
  return {
    schema_version: SCHEMA_VERSION,
    generated_at: '2026-08-18T00:00:00.000Z',
    fund: { as_of },
    benchmark: {
      id: 'sp500',
      name: 'S&P 500',
      as_of: '2026-08-18',
      source_note: 'Invented for a test.',
    },
    holdings: rows,
    comparison: {
      fund_only: [],
      benchmark_only: [],
      shared: [],
      totals: {
        fund_rows_read: rows.length,
        fund_rows_compared: rows.length,
        fund_rows_excluded: 0,
        fund_rows_unreadable: 0,
        fund_weight_sum_raw: 100,
        benchmark_weight_sum_raw: 100,
        fund_names: rows.length,
        benchmark_names: 0,
        shared_names: 0,
      },
    },
    excluded: [],
    blockers: [],
    ...overrides,
  };
}

test('a report compared against itself yields three empty lists', () => {
  const r = report('2026-05-01', [['AAPL', 40], ['MSFT', 35], ['NVDA', 25]]);
  const { comparison, blockers } = compareReports(r, r);
  assert.deepEqual(blockers, []);
  assert.ok(comparison);
  assert.deepEqual(comparison.removed, []);
  assert.deepEqual(comparison.added, []);
  assert.deepEqual(comparison.moved, []);
  assert.equal(comparison.unchanged_names, 3);
});

test('a dropped holding is reported at the weight it had', () => {
  // Q5, per the directive: "which tickers and what were their weights".
  const previous = report('2026-05-01', [['AAPL', 40], ['TSLA', 30], ['MSFT', 30]]);
  const current = report('2026-08-01', [['AAPL', 50], ['MSFT', 50]]);
  const { comparison } = compareReports(previous, current);

  assert.equal(comparison!.removed.length, 1);
  assert.equal(comparison!.removed[0]!.ticker, 'TSLA');
  assert.equal(comparison!.removed[0]!.weight, 30, 'the weight it had, not zero');
});

test('an added holding is reported at the weight it now has', () => {
  const previous = report('2026-05-01', [['AAPL', 50], ['MSFT', 50]]);
  const current = report('2026-08-01', [['AAPL', 40], ['MSFT', 30], ['NVDA', 30]]);
  const { comparison } = compareReports(previous, current);

  assert.equal(comparison!.added.length, 1);
  assert.equal(comparison!.added[0]!.ticker, 'NVDA');
  assert.equal(comparison!.added[0]!.weight, 30);
});

test('a moved weight carries both figures and the change', () => {
  const previous = report('2026-05-01', [['AAPL', 40], ['MSFT', 60]]);
  const current = report('2026-08-01', [['AAPL', 55], ['MSFT', 45]]);
  const { comparison } = compareReports(previous, current);

  assert.equal(comparison!.moved.length, 2);
  const aapl = comparison!.moved.find((m) => m.ticker === 'AAPL')!;
  assert.equal(aapl.weight_previous, 40);
  assert.equal(aapl.weight_current, 55);
  assert.equal(aapl.change, 15);
  const msft = comparison!.moved.find((m) => m.ticker === 'MSFT')!;
  assert.equal(msft.change, -15);
});

test('moves are sorted by absolute change, largest first', () => {
  const previous = report('2026-05-01', [['A', 10], ['B', 40], ['C', 50]]);
  const current = report('2026-08-01', [['A', 12], ['B', 18], ['C', 70]]);
  const { comparison } = compareReports(previous, current);
  assert.deepEqual(comparison!.moved.map((m) => m.ticker), ['B', 'C', 'A']);
});

test('a name held at an unchanged weight is counted, not listed as a move', () => {
  const previous = report('2026-05-01', [['AAPL', 40], ['MSFT', 60]]);
  const current = report('2026-08-01', [['AAPL', 40], ['MSFT', 60]]);
  const { comparison } = compareReports(previous, current);
  assert.equal(comparison!.moved.length, 0);
  assert.equal(comparison!.unchanged_names, 2);
});

test('both dates are carried, because an interval nobody stated is not interpretable', () => {
  const { comparison } = compareReports(
    report('2026-05-01', [['AAPL', 100]]),
    report('2026-08-01', [['AAPL', 100]]),
  );
  assert.equal(comparison!.previous_as_of, '2026-05-01');
  assert.equal(comparison!.current_as_of, '2026-08-01');
  assert.equal(daysBetween('2026-05-01', '2026-08-01'), 92);
});

test('a version mismatch is refused with a remedy, not coerced', () => {
  const previous = report('2026-05-01', [['AAPL', 100]], { schema_version: '0.9.0' });
  const current = report('2026-08-01', [['AAPL', 100]]);
  const { comparison, blockers } = compareReports(previous, current);

  assert.equal(comparison, null);
  assert.equal(blockers.length, 1);
  assert.equal(blockers[0]!.code, 'report_version_mismatch');
  assert.ok(blockers[0]!.remedy.length > 0, 'SF-15: a blocker with no remedy is a dead end');
});

test('a benchmark mismatch is refused with a remedy', () => {
  const previous = report('2026-05-01', [['AAPL', 100]], {
    benchmark: { id: 'nasdaq100', name: 'NASDAQ-100', as_of: '2026-08-18', source_note: 'x' },
  });
  const current = report('2026-08-01', [['AAPL', 100]]);
  const { comparison, blockers } = compareReports(previous, current);

  assert.equal(comparison, null);
  assert.equal(blockers[0]!.code, 'benchmark_mismatch');
  assert.ok(blockers[0]!.message.includes('NASDAQ-100'));
  assert.ok(blockers[0]!.remedy.includes('NASDAQ-100'), 'the remedy names which one to re-run against');
});

test('schema compatibility is checked on the minor below 1.0 (SF-14)', () => {
  assert.equal(schemaCompatible('0.1.0', '0.1.0'), true);
  assert.equal(schemaCompatible('0.1.5', '0.1.0'), true, 'patch does not matter');
  assert.equal(schemaCompatible('0.2.0', '0.1.0'), false, 'a 0.1 reader refuses 0.2');
  assert.equal(schemaCompatible('0.1.0', '0.2.0'), false, 'and a 0.2 reader refuses 0.1');
  assert.equal(schemaCompatible('1.0.0', '0.1.0'), false);
  // At and above 1.0 the ordinary rule resumes.
  assert.equal(schemaCompatible('1.1.0', '1.2.0'), true, 'an older minor is accepted');
  assert.equal(schemaCompatible('1.3.0', '1.2.0'), false, 'a newer minor is refused');
});

test('the three answers partition the two reports between them', () => {
  // Every ticker in either report appears exactly once across removed, added,
  // moved and unchanged. The same identity INV-3 enforces on rows.
  const previous = report('2026-05-01', [['A', 10], ['B', 20], ['C', 30], ['D', 40]]);
  const current = report('2026-08-01', [['B', 25], ['C', 30], ['E', 45]]);
  const { comparison } = compareReports(previous, current);

  const all = new Set([...previous.holdings, ...current.holdings].map((h) => h.ticker));
  const accounted =
    comparison!.removed.length +
    comparison!.added.length +
    comparison!.moved.length +
    comparison!.unchanged_names;
  assert.equal(accounted, all.size);

  assert.deepEqual(comparison!.removed.map((r) => r.ticker), ['D', 'A']);
  assert.deepEqual(comparison!.added.map((a) => a.ticker), ['E']);
  assert.deepEqual(comparison!.moved.map((m) => m.ticker), ['B']);
  assert.equal(comparison!.unchanged_names, 1); // C
});
