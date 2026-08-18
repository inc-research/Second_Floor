// SPDX-License-Identifier: MIT
//
// Phase 1 gate (AGENTS.md §6).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { canonicalTicker, isUsableTicker } from '../src/tickers.ts';
import { parseSlickchartsTable, benchmarkWeights } from '../src/benchmarks.ts';
import { BENCHMARKS, benchmarkById } from '../src/benchmarks.generated.ts';
import { fsum } from '../src/sum.ts';

// ---------------------------------------------------------------------------
// §5.1 — the join key
// ---------------------------------------------------------------------------

test('canonicalTicker settles the class-share separator on a dot', () => {
  // The case that actually occurs: xt writes BRK/B, Slickcharts writes BRK.B.
  assert.equal(canonicalTicker('BRK/B'), 'BRK.B');
  assert.equal(canonicalTicker('BRK-B'), 'BRK.B');
  assert.equal(canonicalTicker('BRK.B'), 'BRK.B');
  assert.equal(canonicalTicker(' brk/b '), 'BRK.B');
});

test('canonicalTicker keeps share classes distinct', () => {
  // Both are in both snapshots, at different weights. Merging them would
  // silently answer a question nobody asked (SF-08).
  assert.notEqual(canonicalTicker('GOOG'), canonicalTicker('GOOGL'));
});

test('canonicalTicker leaves exchange-suffixed foreign listings alone', () => {
  // Real rows in xt_holdings.csv. They are genuine equities that will never
  // match a US benchmark, which is a correct answer and not an error.
  assert.equal(canonicalTicker('100 HK'), '100 HK');
  assert.equal(canonicalTicker('285A JP'), '285A JP');
  assert.equal(canonicalTicker('22UA GR'), '22UA GR');
});

test('isUsableTicker rejects placeholders and bare numbers', () => {
  assert.equal(isUsableTicker(''), false);
  assert.equal(isUsableTicker('-'), false);
  assert.equal(isUsableTicker('N/A'), false);
  assert.equal(isUsableTicker('912797'), false);
  assert.equal(isUsableTicker('NVDA'), true);
  assert.equal(isUsableTicker('BRK.B'), true);
  assert.equal(isUsableTicker('100 HK'), true);
});

// ---------------------------------------------------------------------------
// §5.2 — the parser, and the prototype's bug
// ---------------------------------------------------------------------------

test('a blank interior cell does not shift the weight column', () => {
  // This is the defect in fundprofiler_beta_foundation.py's parse_markdown_table:
  // it drops every empty cell before indexing parts[3], so a row with one blank
  // cell reads the price as the weight. Here the Company cell is empty and the
  // weight must still be 7.62, not 220.11.
  const table = [
    '| \\# | Company | Symbol | Weight | Price | Chg | % Chg |',
    '| ----- | ----- | ----- | ----- | ----- | ----: | ----: |',
    '| 1 |  | [NVDA](https://www.slickcharts.com/symbol/NVDA) | 7.62% | 220.11 | \\-4.90 | \\-2.18% |',
  ].join('\n');

  const parsed = parseSlickchartsTable(table);
  assert.equal(parsed.constituents.length, 1);
  assert.equal(parsed.constituents[0]!.ticker, 'NVDA');
  assert.equal(parsed.constituents[0]!.weight, 7.62);
});

test('the parser tolerates leading blank lines, escapes and the alignment row', () => {
  const table = [
    '',
    '',
    '| \\# | Company | Symbol | Weight | Price | Chg | % Chg |',
    '| ----- | ----- | ----- | ----- | ----- | ----: | ----: |',
    '| 1 | [Apple Inc](https://x/AAPL) | [AAPL](https://x/AAPL) | 6.48% | 310.70 | 5.11 | 1.67% |',
    '| 2 | [Berkshire Hathaway Inc](https://x/BRK.B) | [BRK.B](https://x/BRK.B) | 1.54% | 502.83 | \\-4.60 | \\-0.92% |',
  ].join('\n');

  const parsed = parseSlickchartsTable(table);
  assert.equal(parsed.constituents.length, 2);
  assert.equal(parsed.skipped.length, 0);
  assert.equal(parsed.constituents[0]!.name, 'Apple Inc');
  assert.equal(parsed.constituents[1]!.ticker, 'BRK.B');
  assert.equal(parsed.constituents[1]!.rank, 2);
});

test('a row whose weight will not parse is recorded, never dropped silently', () => {
  const table = [
    '| \\# | Company | Symbol | Weight | Price |',
    '| ----- | ----- | ----- | ----- | ----- |',
    '| 1 | [Apple Inc](https://x/AAPL) | [AAPL](https://x/AAPL) | 6.48% | 310.70 |',
    '| 2 | [Broken Co](https://x/BRK) | [BRKN](https://x/BRKN) | n/a | 12.00 |',
  ].join('\n');

  const parsed = parseSlickchartsTable(table);
  assert.equal(parsed.constituents.length, 1);
  assert.equal(parsed.skipped.length, 1, 'the unparseable row is disclosed (INV-3)');
});

// ---------------------------------------------------------------------------
// The gate proper — the real snapshots, via the generated module
// ---------------------------------------------------------------------------

test('both bundled benchmarks are present and dated', () => {
  assert.equal(BENCHMARKS.length, 2);
  for (const b of BENCHMARKS) {
    assert.match(b.as_of, /^\d{4}-\d{2}-\d{2}$/, `${b.id} carries an asserted date (SF-23)`);
    assert.ok(b.source_note.length > 0, `${b.id} carries a source note (SF-05)`);
  }
});

test('the S&P 500 snapshot yields 503 constituents', () => {
  const sp = benchmarkById('sp500');
  assert.ok(sp, 'sp500 is bundled');
  assert.equal(sp.constituents.length, 503);
});

test('the NASDAQ-100 snapshot yields 102 constituents', () => {
  const nq = benchmarkById('nasdaq100');
  assert.ok(nq, 'nasdaq100 is bundled');
  assert.equal(nq.constituents.length, 102);
});

test('the dotted S&P tickers survive canonicalisation', () => {
  const weights = benchmarkWeights(benchmarkById('sp500')!);
  assert.ok(weights.has('BRK.B'), 'BRK.B is present');
  assert.ok(weights.has('BF.B'), 'BF.B is present');
  // And BRK/B from a holdings file joins with it.
  assert.ok(weights.has(canonicalTicker('BRK/B')));
});

test('GOOG and GOOGL are both present and distinct in both snapshots', () => {
  for (const id of ['sp500', 'nasdaq100']) {
    const weights = benchmarkWeights(benchmarkById(id)!);
    assert.ok(weights.has('GOOG'), `${id} has GOOG`);
    assert.ok(weights.has('GOOGL'), `${id} has GOOGL`);
    assert.notEqual(weights.get('GOOG'), weights.get('GOOGL'), `${id} keeps them separate`);
  }
});

test('published weights sum close to 100 on both snapshots', () => {
  for (const b of BENCHMARKS) {
    const total = fsum(b.constituents.map((c) => c.weight));
    // Not exact: the S&P tail is quantised at 0.01% across a hundred-odd names.
    assert.ok(
      Math.abs(total - 100) < 0.5,
      `${b.id} weights sum to ${total.toFixed(2)}%, expected within 0.5 of 100`,
    );
  }
});

test('no benchmark lists a ticker twice', () => {
  for (const b of BENCHMARKS) {
    const seen = new Set<string>();
    for (const c of b.constituents) {
      assert.ok(!seen.has(c.ticker), `${b.id} lists ${c.ticker} twice`);
      seen.add(c.ticker);
    }
  }
});

test('every constituent ticker is canonical and usable', () => {
  for (const b of BENCHMARKS) {
    for (const c of b.constituents) {
      assert.equal(c.ticker, canonicalTicker(c.ticker), `${b.id}: ${c.ticker} is already canonical`);
      assert.ok(isUsableTicker(c.ticker), `${b.id}: ${c.ticker} is usable`);
    }
  }
});
