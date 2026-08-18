// SPDX-License-Identifier: MIT
//
// Phase 2 gate (AGENTS.md §6).
//
// These run against the real issuer exports in
// `export_fund_profiler/template_input_csv_set/`, which are development targets
// and are not committed here (FF D-31, §9). When that tree is absent the file
// tests skip and the synthetic ones still run, so a fresh clone is not broken by
// the absence of data it was never given.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { readHoldings, foldHoldings, rawWeightSum, rowsBalance, detectWeightUnit } from '../src/holdings.ts';
import { SHIPPED_MAPPINGS } from '../src/mappings.generated.ts';
import { recogniseFormat } from '../src/recognise.ts';
import type { HoldingsMapping } from '../src/schema/types.ts';

const FIXTURES = join(import.meta.dirname, '../../../export_fund_profiler/template_input_csv_set');
const haveFixtures = existsSync(FIXTURES);

const mappingNamed = (name: string): HoldingsMapping => {
  const m = SHIPPED_MAPPINGS.find((x) => x.name === name);
  assert.ok(m, `mapping "${name}" is shipped`);
  return m;
};

const read = (file: string, mappingName: string, account: string | null = null) =>
  readHoldings(readFileSync(join(FIXTURES, file), 'utf8'), mappingNamed(mappingName), { account });

const IVVB = 'IVVB_holdings.csv';
const TEND = 'TEND_holdings.csv';
const JPM = 'JPMorgan-Hedged-Equity-Laddered-Overlay-ETF-ETF-Shares-Holdings-08-14-2026.xlsx - Holdings.csv';
const JPM_NQ = 'JPMorgan-Nasdaq-Hedged-Equity-Laddered-Overlay-ETF-ETF-Shares-Holdings-08-14-2026.csv';
const XT = 'xt_holdings.csv';

const ISHARES = 'iShares fund holdings export';
const JPMORGAN = 'JPMorgan ETF holdings export';
const JPMORGAN_ID = 'JPMorgan ETF holdings export (with Security Id)';
const MULTI = 'Multi-fund daily holdings export';

// ---------------------------------------------------------------------------
// §5.4 — unit detection, on synthetic input so it runs everywhere
// ---------------------------------------------------------------------------

test('weight unit is detected from the total', () => {
  assert.equal(detectWeightUnit([50, 30, 20]), 'percent');
  assert.equal(detectWeightUnit([0.5, 0.3, 0.2]), 'fraction');
});

test('unit detection is not fooled by a short position', () => {
  // Judged on absolute values. A percent column carrying a -16.76% short would
  // otherwise net down toward 1 and be read as a fraction, dividing every
  // weight in the fund by a hundred.
  assert.equal(detectWeightUnit([111.65, -16.76, 3.75, 0.92, 0.53]), 'percent');
});

test('duplicate tickers are folded by summing, never dropped', () => {
  const folded = foldHoldings([
    { ticker: 'AAPL', weight_raw: 3, account: null },
    { ticker: 'MSFT', weight_raw: 2, account: null },
    { ticker: 'AAPL', weight_raw: 1.5, account: null },
  ]);
  assert.equal(folded.length, 2);
  assert.equal(folded.find((h) => h.ticker === 'AAPL')!.weight_raw, 4.5);
});

// ---------------------------------------------------------------------------
// The gate proper
// ---------------------------------------------------------------------------

describe('the five development fixtures', { skip: haveFixtures ? false : 'fixture tree absent' }, () => {
  test('INV-3: every row is compared, or counted and disclosed', () => {
    const all = [
      read(IVVB, ISHARES),
      read(TEND, ISHARES),
      read(JPM, JPMORGAN),
      read(JPM_NQ, JPMORGAN_ID),
      read(XT, MULTI, 'AAPR'),
      read(XT, MULTI, 'ACEI'),
    ];
    for (const f of all) {
      assert.ok(
        rowsBalance(f),
        `rows_read ${f.rows_read} != ${f.holdings.length} + ${f.excluded.length} + ${f.unreadable.length} + ${f.ignored.length}`,
      );
    }
  });

  test('IVVB holds exactly one share holding, and it is another fund', () => {
    // SF-10: no look-through. This is the case that makes the rule concrete —
    // an S&P 500 buffer fund whose entire equity sleeve is one S&P 500 ETF.
    const f = read(IVVB, ISHARES);
    assert.equal(f.holdings.length, 1);
    assert.equal(f.holdings[0]!.ticker, 'IVV');
    assert.equal(f.holdings[0]!.weight_raw, 100.36, 'a weight above 100% is preserved, not clamped');
  });

  test('IVVB excludes its options, futures, money market and cash collateral with reasons', () => {
    const f = read(IVVB, ISHARES);
    const reasons = new Set(f.excluded.map((e) => e.reason));
    assert.ok(reasons.has('option'));
    assert.ok(reasons.has('money_market'));
    assert.ok(reasons.has('cash'));
    assert.ok(reasons.has('future'));
    assert.equal(f.excluded.length, 13);
  });

  test('TEND reads the same way', () => {
    const f = read(TEND, ISHARES);
    assert.equal(f.holdings.length, 1);
    assert.equal(f.holdings[0]!.ticker, 'IVV');
    assert.equal(f.holdings[0]!.weight_raw, 101.69);
    assert.equal(f.excluded.length, 7);
  });

  test('JPMorgan: EQUITY CALL OPTION is not classified as equity', () => {
    // §5.3's ordering trap. The Security Type column contains both
    // `DOMESTIC COMMON STOCK` and `EQUITY CALL OPTION`; a "contains equity"
    // test walks the whole options overlay into the comparison as holdings.
    const f = read(JPM, JPMORGAN);
    for (const h of f.holdings) {
      assert.ok(!/option/i.test(h.name ?? ''), `${h.ticker} is not an option`);
    }
    assert.equal(f.excluded.filter((e) => e.reason === 'option').length, 9);
    assert.equal(f.holdings.length, 152);
  });

  test('JPMorgan: REIT rows are equity, CURRENCIES rows are not', () => {
    const f = read(JPM, JPMORGAN);
    assert.equal(f.excluded.filter((e) => e.reason === 'currency').length, 1);
    // 152 equity rows out of a 165-row body means the REITs came through; if
    // they had been excluded the count would be short.
    assert.ok(f.holdings.length > 150);
  });

  test('JPMorgan: the footer is not counted as a holding', () => {
    // The file ends with "Holdings are subject to change." and a paragraph of
    // brand boilerplate. Both land in the ticker column. Counting them as
    // excluded holdings would overstate what the fund holds outside the
    // comparison; they are not positions at all.
    const f = read(JPM, JPMORGAN);
    assert.equal(f.ignored.length, 2);
    assert.equal(f.ignored.every((r) => r.reason === 'not_a_holding'), true);
    for (const e of f.excluded) {
      assert.ok(!/subject to change|asset management/i.test(e.identifier));
    }
  });

  test('JPMorgan Nasdaq variant reads through its own mapping', () => {
    const f = read(JPM_NQ, JPMORGAN_ID);
    assert.equal(f.holdings.length, 97);
    assert.equal(f.holdings[0]!.ticker, 'NVDA');
    assert.equal(f.holdings[0]!.weight_raw, 9.21);
    // GOOG, not GOOGL, in this one — the share classes must not have merged.
    assert.ok(f.holdings.some((h) => h.ticker === 'GOOG'));
  });

  test('xt: the multi-fund file splits into its accounts', () => {
    const f = read(XT, MULTI, 'AAPR');
    assert.equal(f.accounts.length, 179);
    assert.ok(f.accounts.includes('AAPR'));
    assert.equal(f.rows_read, 7, 'only the selected fund’s rows are read');
    assert.equal(f.holdings.length, 1);
    assert.equal(f.holdings[0]!.ticker, 'VOO');
    assert.equal(f.holdings[0]!.weight_raw, 111.65);
  });

  test('xt: non-equity rows are recognised from shape, with no asset-class column', () => {
    const f = read(XT, MULTI, 'AAPR');
    const reasons = f.excluded.map((e) => e.reason);
    // Four OCC contracts: `2VOO  280331C00645350` and friends.
    assert.equal(reasons.filter((r) => r === 'option').length, 4);
    // `US BANK MMDA - USBGFS 9 09/01/2037`, keyed on a CUSIP.
    assert.ok(reasons.includes('money_market'));
    // `Cash&Other`.
    assert.ok(reasons.includes('cash'));
  });

  test('xt: a Treasury bill keyed on a CUSIP is excluded, not treated as a symbol', () => {
    const f = read(XT, MULTI, 'ACEI');
    const cusipRows = f.excluded.filter((e) => /^[0-9A-Z]{9}$/.test(e.identifier));
    assert.ok(cusipRows.length > 0, 'CUSIP-keyed rows are excluded');
    assert.ok(!f.holdings.some((h) => /^[0-9A-Z]{9}$/.test(h.ticker)));
  });

  test('xt: total-return swaps are excluded', () => {
    const f = read(XT, MULTI, 'ACEI');
    assert.ok(f.excluded.some((e) => e.reason === 'swap'), 'AAPL TRS 03292029 and friends');
    assert.ok(!f.holdings.some((h) => h.ticker.includes('TRS')));
  });

  test('a short position keeps its negative weight', () => {
    // §5.4: weights are preserved as the file states them. The AAPR sleeve
    // carries a short call at −16.76%, which is excluded as an option here —
    // but the excluded ledger must still carry the negative, or the disclosed
    // total is wrong.
    const f = read(XT, MULTI, 'AAPR');
    assert.ok(f.excluded.some((e) => (e.weight_raw ?? 0) < 0));
  });

  test('every fixture is recognised from its contents, and the ticker hint is read', () => {
    const cases: [string, string][] = [
      [IVVB, ISHARES],
      [TEND, ISHARES],
      [JPM, JPMORGAN],
      [JPM_NQ, JPMORGAN_ID],
      [XT, MULTI],
    ];
    for (const [file, expected] of cases) {
      const text = readFileSync(join(FIXTURES, file), 'utf8');
      const found = recogniseFormat(text, SHIPPED_MAPPINGS, file);
      assert.ok(found.length > 0, `${file} is recognised`);
      assert.equal(found[0]!.mapping.name, expected, `${file} picks the right mapping`);
      assert.ok(found[0]!.evidence.length > 0, 'recognition states its evidence');
    }
    const ivvb = recogniseFormat(readFileSync(join(FIXTURES, IVVB), 'utf8'), SHIPPED_MAPPINGS, IVVB);
    assert.equal(ivvb[0]!.ticker_hint, 'IVVB');
  });

  test('a renamed file is still recognised from its columns alone', () => {
    // FF D-41: the file name may only ever add confidence. Renaming a download
    // is the likelier accident.
    const text = readFileSync(join(FIXTURES, IVVB), 'utf8');
    const found = recogniseFormat(text, SHIPPED_MAPPINGS, 'download (3).csv');
    assert.ok(found.length > 0);
    assert.equal(found[0]!.mapping.name, ISHARES);
    assert.equal(found[0]!.ticker_hint, undefined);
  });

  test('raw weight sums are reported and are not tidy', () => {
    // SF-12: the raw sum is the honest signal that normalising did something.
    assert.equal(Math.round(rawWeightSum(read(IVVB, ISHARES).holdings) * 100) / 100, 100.36);
    assert.ok(rawWeightSum(read(JPM, JPMORGAN).holdings) < 100, 'the options sleeve is not in the equity total');
  });
});

test('a file no shipped mapping reads is not recognised, and that is ordinary', () => {
  const nonsense = 'alpha,beta,gamma\n1,2,3\n4,5,6\n';
  assert.deepEqual(recogniseFormat(nonsense, SHIPPED_MAPPINGS, 'x.csv'), []);
});
