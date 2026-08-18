// SPDX-License-Identifier: MIT
//
// The Definition of Done (AGENTS.md §10), as a test.
//
// The whole path: a real-shaped issuer CSV in, all seven questions out, the
// report downloaded as JSON, re-opened next quarter, and the three across-time
// answers computed from it.
//
// These run against the synthetic fixtures in `fixtures/` (FF D-31, §9), not
// against the reference tree, so a fresh clone is fully covered rather than
// skipping most of its suite.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  buildReport,
  compareReports,
  parseFundReport,
  readHoldings,
  recogniseFormat,
  rowsBalance,
  benchmarkById,
  SHIPPED_MAPPINGS,
  type FundReport,
  type HoldingsMapping,
} from '../src/index.ts';

const FIXTURES = join(import.meta.dirname, '../../../fixtures');
const read = (name: string) => readFileSync(join(FIXTURES, name), 'utf8');
const mappingNamed = (name: string): HoldingsMapping =>
  SHIPPED_MAPPINGS.find((m) => m.name === name)!;

/** The whole pipeline, as the page runs it. */
function pipeline(fixture: string, mappingName: string, asOf: string, account: string | null = null) {
  const text = read(fixture);
  const file = readHoldings(text, mappingNamed(mappingName), { account });
  const built = buildReport({
    file,
    benchmark: benchmarkById('sp500')!,
    as_of: asOf,
    label: 'An invented fund',
    source_filename: fixture,
    mapping_name: mappingName,
    generated_at: `${asOf}T00:00:00.000Z`,
  });
  return { file, ...built };
}

describe('synthetic fixtures cover every shape the real files have', () => {
  test('the iShares-style file reads, and every row is accounted for', () => {
    const { file } = pipeline('ishares_style_q1.csv', 'iShares fund holdings export', '2026-03-31');
    assert.ok(rowsBalance(file), 'INV-3');
    assert.equal(file.holdings.length, 5);
    assert.deepEqual(
      file.holdings.map((h) => h.ticker).sort(),
      ['AAPL', 'BRK.B', 'MSFT', 'XOM', 'ZZTOP'],
    );
    // BRK/B in the file joins as BRK.B (§5.1).
    assert.ok(file.holdings.some((h) => h.ticker === 'BRK.B'));
    const reasons = new Set(file.excluded.map((e) => e.reason));
    assert.deepEqual([...reasons].sort(), ['cash', 'future', 'money_market', 'option']);
    // A short call keeps its negative weight (§5.4).
    assert.ok(file.excluded.some((e) => (e.weight_raw ?? 0) < 0));
  });

  test('the JPMorgan-style file keeps options out and REITs in, and drops the footer', () => {
    const { file } = pipeline('jpmorgan_style.csv', 'JPMorgan ETF holdings export', '2026-06-30');
    assert.ok(rowsBalance(file), 'INV-3');
    assert.deepEqual(file.holdings.map((h) => h.ticker).sort(), ['AAPL', 'BRK.B', 'MSFT', 'VTR', 'ZZINV']);
    // VTR is a REIT and is equity; the two SPX options are not, despite their
    // Security Type containing the word EQUITY (§5.3's ordering trap).
    assert.equal(file.excluded.filter((e) => e.reason === 'option').length, 2);
    // The two trailing prose rows are not holdings at all.
    assert.equal(file.ignored.length, 2);
    assert.ok(!file.excluded.some((e) => /subject to change/i.test(e.identifier)));
  });

  test('the multi-fund file splits by account and classifies from shape alone', () => {
    const { file } = pipeline('multi_fund_style.csv', 'Multi-fund daily holdings export', '2026-06-30', 'AAAA');
    assert.ok(rowsBalance(file), 'INV-3');
    assert.deepEqual(file.accounts, ['AAAA', 'BBBB']);
    // AAPL, BRK/B and the Hong Kong listing survive; the OCC contracts, the
    // CUSIP-keyed money market and Cash&Other do not.
    assert.deepEqual(file.holdings.map((h) => h.ticker).sort(), ['100 HK', 'AAPL', 'BRK.B']);
    assert.equal(file.excluded.filter((e) => e.reason === 'option').length, 3);

    const other = readHoldings(read('multi_fund_style.csv'), mappingNamed('Multi-fund daily holdings export'), {
      account: 'BBBB',
    });
    assert.deepEqual(other.holdings.map((h) => h.ticker), ['MSFT']);
    assert.ok(other.excluded.some((e) => e.reason === 'bond'), 'the Treasury bill is a bond');
    assert.ok(other.excluded.some((e) => e.reason === 'swap'), 'the autocall is a swap');
  });

  test('every fixture is recognised from its contents', () => {
    for (const [fixture, expected] of [
      ['ishares_style_q1.csv', 'iShares fund holdings export'],
      ['jpmorgan_style.csv', 'JPMorgan ETF holdings export'],
      ['multi_fund_style.csv', 'Multi-fund daily holdings export'],
    ] as [string, string][]) {
      const found = recogniseFormat(read(fixture), SHIPPED_MAPPINGS, fixture);
      assert.ok(found.length > 0, `${fixture} is recognised`);
      assert.equal(found[0]!.mapping.name, expected);
    }
  });
});

describe('the seven questions, end to end', () => {
  test('questions 1 to 4 come out of a real-shaped CSV', () => {
    const { document } = pipeline('ishares_style_q1.csv', 'iShares fund holdings export', '2026-03-31');
    const c = document.comparison;

    // ZZTOP is invented and is in no index.
    assert.ok(c.fund_only.some((h) => h.ticker === 'ZZTOP'), 'Q1');
    // The S&P 500 has 503 names and this fund holds four of them.
    assert.ok(c.benchmark_only.length > 400, 'Q2');
    assert.equal(c.shared.length, 4, 'Q3');
    assert.deepEqual(c.shared.map((h) => h.ticker).sort(), ['AAPL', 'BRK.B', 'MSFT', 'XOM']);
    // Q4: AAPL at 30% of this fund against ~6.5% of the index is the largest gap.
    assert.equal(c.shared[0]!.ticker, 'AAPL');
    assert.ok(c.shared[0]!.difference > 20);

    // Both sides normalised, so each sums to 100 across its compared names.
    const fundTotal = c.shared.reduce((s, h) => s + h.weight_fund, 0) +
      c.fund_only.reduce((s, h) => s + h.weight_normalised, 0);
    assert.ok(Math.abs(fundTotal - 100) < 1e-9, `fund side sums to ${fundTotal}`);
  });

  test('the raw sum is disclosed, so the reader can see scaling happened', () => {
    const { document } = pipeline('ishares_style_q1.csv', 'iShares fund holdings export', '2026-03-31');
    // The equity rows sum to 98%; the rest is options, cash and futures.
    assert.equal(Math.round(document.comparison.totals.fund_weight_sum_raw), 98);
    assert.equal(document.comparison.totals.fund_rows_excluded, 5);
  });

  test('questions 5 to 7 come out of a downloaded report re-opened next quarter', () => {
    // Q1 report → JSON on disk → back in → compared against Q2. This is the
    // whole mechanism: no storage, no account, no server (SF-13).
    const q1 = pipeline('ishares_style_q1.csv', 'iShares fund holdings export', '2026-03-31');
    const q2 = pipeline('ishares_style_q2.csv', 'iShares fund holdings export', '2026-06-30');

    const onDisk = JSON.stringify(q1.document, null, 2);
    const reopened = parseFundReport(onDisk);
    assert.ok(reopened.ok, reopened.problems.map((p) => p.message).join('; '));
    assert.deepEqual(reopened.document, q1.document, 'the file survives the round trip exactly');

    const { comparison, blockers } = compareReports(reopened.document, q2.document);
    assert.deepEqual(blockers, []);
    assert.ok(comparison);

    // Q5: ZZTOP was sold, and is reported at the weight it had.
    assert.equal(comparison.removed.length, 1);
    assert.equal(comparison.removed[0]!.ticker, 'ZZTOP');
    assert.ok(Math.abs(comparison.removed[0]!.weight - (8 / 98) * 100) < 1e-9);

    // Q6: NVDA was bought, at the weight it now has.
    assert.equal(comparison.added.length, 1);
    assert.equal(comparison.added[0]!.ticker, 'NVDA');

    // Q7. AAPL and XOM were trimmed. MSFT and BRK.B were not touched — their
    // holdings are identical in both files — and their share of the fund still
    // rises, because the fund got smaller around them. That is the case the
    // copy for this question exists to explain, so it is the one worth pinning.
    const moved = new Map(comparison.moved.map((m) => [m.ticker, m]));
    assert.ok(moved.get('AAPL')!.change < 0, 'AAPL was trimmed');
    assert.ok(moved.get('XOM')!.change < 0, 'XOM was trimmed');
    assert.equal(q1.file.holdings.find((h) => h.ticker === 'MSFT')!.weight_raw, 25);
    assert.equal(q2.file.holdings.find((h) => h.ticker === 'MSFT')!.weight_raw, 25);
    assert.ok(moved.get('MSFT')!.change > 0, 'MSFT rose as a share without being bought');
    assert.ok(moved.get('BRK.B')!.change > 0);

    // Both dates travel with the answer.
    assert.equal(comparison.previous_as_of, '2026-03-31');
    assert.equal(comparison.current_as_of, '2026-06-30');

    // Every ticker in either report is accounted for exactly once.
    const all = new Set([...q1.document.holdings, ...q2.document.holdings].map((h) => h.ticker));
    assert.equal(
      comparison.removed.length + comparison.added.length + comparison.moved.length +
        comparison.unchanged_names,
      all.size,
    );
  });

  test('a report saved from a different benchmark is refused, not silently mixed', () => {
    const q1 = pipeline('ishares_style_q1.csv', 'iShares fund holdings export', '2026-03-31');
    const other: FundReport = {
      ...q1.document,
      benchmark: { id: 'nasdaq100', name: 'NASDAQ-100', as_of: '2026-08-18', source_note: 'x' },
    };
    const { comparison, blockers } = compareReports(other, q1.document);
    assert.equal(comparison, null);
    assert.equal(blockers[0]!.code, 'benchmark_mismatch');
    assert.ok(blockers[0]!.remedy.length > 0);
  });

  test('every assumption a reader needs travels with the report', () => {
    const { assumptions } = pipeline('ishares_style_q1.csv', 'iShares fund holdings export', '2026-03-31');
    const keys = assumptions.map((a) => a.key);
    assert.ok(keys.includes('dates'));
    assert.ok(keys.includes('benchmark_source'));
    assert.ok(keys.includes('excluded'));
    for (const a of assumptions) assert.ok(a.text.length > 20, `${a.key} says something`);
  });
});
