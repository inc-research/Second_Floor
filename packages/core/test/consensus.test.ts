// SPDX-License-Identifier: MIT

/**
 * Phase D: the consensus engine.
 *
 * Mostly property tests. A conventional statistic is better checked by algebra
 * than by a frozen number, because the algebra holds for compositions nobody
 * has written down (FF D-40) — and the leave-one-out relation below is an exact
 * identity, so it either holds to floating-point precision or the peer delta is
 * wrong.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildConsensus, largestDeviations, MIN_TOLERANCE_BP } from '../src/consensus.ts';
import { buildAlignment, applyAlignment } from '../src/matching.ts';
import { loadFund, type LoadedFund } from '../src/fundset.ts';
import { fsum } from '../src/sum.ts';
import type { Holding } from '../src/holdings.ts';

const FIXTURES = join(import.meta.dirname, '../../../fixtures');
const fixture = (name: string): string => readFileSync(join(FIXTURES, name), 'utf8');

/** A fund built from weights directly, so a property can be stated exactly. */
function synthetic(id: string, weights: Record<string, number>, floorBp = 0): LoadedFund {
  const holdings: Holding[] = Object.entries(weights).map(([ticker, weight_raw]) => ({
    ticker,
    weight_raw,
    account: null,
  }));
  const total = fsum(holdings.map((h) => h.weight_raw));
  return {
    summary: {
      id,
      label: id,
      as_of: '2026-08-20',
      as_of_source: 'stated',
      basis: 'market_value',
      basis_column: 'Market Value',
      disclosed_decimals: null,
      resolution_floor_bp: floorBp,
      positions: holdings.length,
      raw_weight_sum: total,
      rows_read: holdings.length,
      rows_excluded: 0,
      excluded_weight: 0,
      duplicates_folded: 0,
      tickers_shortened: 0,
      mapping_name: 'synthetic',
      header_row: 0,
      blocks_found: 1,
    },
    holdings: holdings.map((h) => ({ ...h, weight_raw: (h.weight_raw / total) * 100 })),
    implied_prices: new Map(),
    excluded: [],
    warnings: [],
    blockers: [],
    detection: null,
    recognition: null,
    file: null,
  };
}

describe('the three method choices', () => {
  test('the mean is over the funds that hold the ticker, not over all of them', () => {
    // C does not hold GAMMA. Treating that as 0% would drag GAMMA's mean from
    // 20 down to 13.33 and make A and B both look as though they held too much
    // — one membership gap turned into two phantom weight anomalies.
    const result = buildConsensus({
      funds: [
        synthetic('A', { ALPHA: 40, BETA: 40, GAMMA: 20 }),
        synthetic('B', { ALPHA: 40, BETA: 40, GAMMA: 20 }),
        synthetic('C', { ALPHA: 50, BETA: 50 }),
      ],
    });
    const gamma = result.consensus.find((c) => c.ticker === 'GAMMA');
    assert.ok(gamma);
    assert.equal(gamma.mean_weight, 20);
    assert.deepEqual(gamma.held_by, ['A', 'B']);
    assert.deepEqual(gamma.missing_from, ['C']);
    for (const row of gamma.rows) {
      if (row.fund_id === 'C') assert.equal(row.verdict, 'absent');
      else assert.equal(row.verdict, 'in_line');
    }
  });

  test('membership is reported on its own, never folded into the weights', () => {
    const result = buildConsensus({
      funds: [
        synthetic('A', { ALPHA: 40, BETA: 40, GAMMA: 20 }),
        synthetic('B', { ALPHA: 50, BETA: 50 }),
      ],
    });
    assert.equal(result.membership.length, 1);
    assert.equal(result.membership[0]?.ticker, 'GAMMA');
    assert.deepEqual(result.membership[0]?.missing_from, ['B']);
  });

  test('the peer delta leaves the fund out of the mean it is measured against', () => {
    // The identity: peer_delta = delta * n / (n - 1) over the holders. It is
    // exact, which is what makes it worth asserting rather than sampling.
    const result = buildConsensus({
      funds: [
        synthetic('A', { ALPHA: 34, BETA: 33, GAMMA: 33 }),
        synthetic('B', { ALPHA: 33, BETA: 34, GAMMA: 33 }),
        synthetic('C', { ALPHA: 30, BETA: 35, GAMMA: 35 }),
      ],
    });
    for (const ticker of result.consensus) {
      const n = ticker.held_by.length;
      for (const row of ticker.rows) {
        if (row.delta_bp === null || row.peer_delta_bp === null) continue;
        const expected = (row.delta_bp * n) / (n - 1);
        assert.ok(
          Math.abs(row.peer_delta_bp - expected) < 1e-9,
          `${ticker.ticker}/${row.fund_id}: ${row.peer_delta_bp} against ${expected}`,
        );
      }
    }
  });

  test('with three funds a 3bp peer gap shows as 2bp against the all-fund mean', () => {
    // The worked example from the specification, checked as arithmetic.
    const result = buildConsensus({
      funds: [
        synthetic('A', { X: 10.03, Y: 89.97 }),
        synthetic('B', { X: 10.0, Y: 90.0 }),
        synthetic('C', { X: 10.0, Y: 90.0 }),
      ],
      tolerance_bp: 0,
    });
    const x = result.consensus.find((c) => c.ticker === 'X');
    const a = x?.rows.find((r) => r.fund_id === 'A');
    assert.ok(a?.delta_bp !== undefined && a.delta_bp !== null);
    assert.ok(a.peer_delta_bp !== null);
    assert.ok(Math.abs(a.delta_bp - 2) < 1e-6, `all-fund delta ${a.delta_bp}`);
    assert.ok(Math.abs(a.peer_delta_bp - 3) < 1e-6, `peer delta ${a.peer_delta_bp}`);
  });
});

describe('properties that hold for compositions nobody wrote down', () => {
  test('identical funds produce no membership exceptions and no departures', () => {
    const weights = { ALPHA: 31.7, BETA: 22.4, GAMMA: 19.9, DELTA: 15.1, EPSILN: 10.9 };
    const result = buildConsensus({
      funds: [synthetic('A', weights), synthetic('B', weights), synthetic('C', weights)],
    });
    assert.equal(result.membership.length, 0);
    assert.equal(result.totals.held_by_all, 5);
    for (const t of result.consensus) {
      for (const row of t.rows) {
        assert.equal(row.verdict, 'in_line');
        assert.ok(Math.abs(row.delta_bp ?? 1) < 1e-9);
      }
    }
  });

  test('rescaling one fund by a constant changes nothing, because both are normalised', () => {
    const base = { ALPHA: 40, BETA: 35, GAMMA: 25 };
    const scaled = { ALPHA: 400, BETA: 350, GAMMA: 250 };
    const a = buildConsensus({
      funds: [synthetic('A', base), synthetic('B', { ALPHA: 38, BETA: 36, GAMMA: 26 })],
    });
    const b = buildConsensus({
      funds: [synthetic('A', scaled), synthetic('B', { ALPHA: 38, BETA: 36, GAMMA: 26 })],
    });
    assert.deepEqual(
      a.consensus.map((c) => c.rows.map((r) => r.delta_bp)),
      b.consensus.map((c) => c.rows.map((r) => r.delta_bp)),
    );
  });

  test('the order rows arrive in changes nothing', () => {
    const forward = { ALPHA: 40, BETA: 35, GAMMA: 25 };
    const backward = { GAMMA: 25, BETA: 35, ALPHA: 40 };
    const other = { ALPHA: 38, BETA: 36, GAMMA: 26 };
    const a = buildConsensus({ funds: [synthetic('A', forward), synthetic('B', other)] });
    const b = buildConsensus({ funds: [synthetic('A', backward), synthetic('B', other)] });
    assert.deepEqual(a.consensus, b.consensus);
  });

  test('the deltas across the holders of a ticker sum to zero', () => {
    // Because the mean is the mean of exactly those holders.
    const result = buildConsensus({
      funds: [
        synthetic('A', { ALPHA: 41, BETA: 33, GAMMA: 26 }),
        synthetic('B', { ALPHA: 37, BETA: 38, GAMMA: 25 }),
        synthetic('C', { ALPHA: 39, BETA: 34, GAMMA: 27 }),
      ],
    });
    for (const t of result.consensus) {
      const deltas = t.rows.map((r) => r.delta_bp).filter((d): d is number => d !== null);
      assert.ok(Math.abs(fsum(deltas)) < 1e-9, `${t.ticker} summed to ${fsum(deltas)}`);
    }
  });

  test('every fund holds the union or is named as missing it', () => {
    const result = buildConsensus({
      funds: [
        synthetic('A', { ALPHA: 50, BETA: 50 }),
        synthetic('B', { BETA: 50, GAMMA: 50 }),
        synthetic('C', { ALPHA: 50, GAMMA: 50 }),
      ],
    });
    assert.equal(result.totals.union_tickers, 3);
    assert.equal(result.totals.held_by_all, 0);
    for (const t of result.consensus) {
      assert.equal(t.held_by.length + t.missing_from.length, 3);
      assert.equal(t.rows.length, 3);
    }
  });

  test('every fund’s weights still sum to 100 after alignment', () => {
    const result = buildConsensus({
      funds: [
        synthetic('A', { ALPHA: 40, BETA: 35, GAMMA: 25 }),
        synthetic('B', { ALPHA: 38, BETA: 36, GAMMA: 26 }),
      ],
    });
    for (const fund of ['A', 'B']) {
      const total = fsum(
        result.consensus
          .map((c) => c.rows.find((r) => r.fund_id === fund)?.weight ?? 0),
      );
      assert.ok(Math.abs(total - 100) < 1e-9, `${fund} summed to ${total}`);
    }
  });
});

describe('the tolerance band', () => {
  test('it comes from the coarsest fund in the set', () => {
    // A comparison is only as fine as its bluntest instrument.
    const result = buildConsensus({
      funds: [
        synthetic('A', { ALPHA: 50, BETA: 50 }, 0.5),
        synthetic('B', { ALPHA: 50, BETA: 50 }, 5),
      ],
    });
    assert.equal(result.totals.tolerance_bp, 5);
    assert.equal(result.totals.tolerance_source, 'computed');
  });

  test('a difference inside the band is not called a departure', () => {
    const result = buildConsensus({
      funds: [
        synthetic('A', { ALPHA: 50.001, BETA: 49.999 }, 0.5),
        synthetic('B', { ALPHA: 50, BETA: 50 }, 0.5),
      ],
    });
    for (const t of result.consensus) {
      for (const row of t.rows) assert.equal(row.verdict, 'in_line');
    }
  });

  test('an explicit band overrides the computed one and says so', () => {
    const result = buildConsensus({
      funds: [synthetic('A', { ALPHA: 100 }, 5), synthetic('B', { ALPHA: 100 }, 5)],
      tolerance_bp: 1,
    });
    assert.equal(result.totals.tolerance_bp, 1);
    assert.equal(result.totals.tolerance_source, 'explicit');
  });

  test('funds read at full precision still get a floor worth acting on', () => {
    const result = buildConsensus({
      funds: [synthetic('A', { ALPHA: 100 }), synthetic('B', { ALPHA: 100 })],
    });
    assert.equal(result.totals.tolerance_bp, MIN_TOLERANCE_BP);
  });
});

describe('matching one security across issuers', () => {
  test('BRKB meets BRK.B when no fund holds both', () => {
    const dotted = loadFund(fixture('squash_dotted_style.csv'), { id: 'DOT' });
    const joined = loadFund(fixture('squash_joined_style.csv'), { id: 'JND' });
    const result = buildConsensus({ funds: [dotted, joined] });

    // One holding, not two, and the remap is on the record.
    assert.equal(result.consensus.filter((c) => c.ticker.startsWith('OMEGA')).length, 1);
    assert.equal(result.membership.length, 0);
    assert.equal(result.remaps.length, 1);
    assert.deepEqual(result.remaps[0], { fund_id: 'JND', from: 'OMEGAB', to: 'OMEGA.B' });
    assert.ok(result.warnings.some((w) => w.code === 'remapped'));
  });

  test('a fund holding both spellings proves they are different securities', () => {
    // The collision fixture holds OMEGA.B and OMEGAB on separate lines. To that
    // issuer they are two companies, so nothing may be merged.
    const collision = loadFund(fixture('squash_collision_style.csv'), { id: 'COL' });
    const joined = loadFund(fixture('squash_joined_style.csv'), { id: 'JND' });
    const result = buildConsensus({ funds: [collision, joined] });

    const omegas = result.consensus.filter((c) => c.ticker.startsWith('OMEGA'));
    assert.equal(omegas.length, 2, 'both spellings must survive');
    assert.equal(result.remaps.length, 0, 'nothing may be rewritten');
    assert.ok(result.warnings.some((w) => w.code === 'ambiguous_squash'));
  });

  test('a rewrite that collides with an existing row folds rather than overwrites', () => {
    const alignment = buildAlignment([
      { fund_id: 'A', holdings: [{ ticker: 'OMEGA.B', weight_raw: 10, account: null }] },
      {
        fund_id: 'B',
        holdings: [
          { ticker: 'OMEGA.B', weight_raw: 6, account: null },
          { ticker: 'OMEGAB', weight_raw: 4, account: null },
        ],
      },
    ]);
    // B lists both, so this is the ambiguous case and nothing is rewritten.
    assert.equal(alignment.ambiguous.size, 1);
    const applied = applyAlignment(
      [
        { ticker: 'OMEGA.B', weight_raw: 6, account: null },
        { ticker: 'OMEGAB', weight_raw: 4, account: null },
      ],
      alignment,
    );
    assert.equal(applied.length, 2);
  });

  test('an exact match always wins over a squashed one', () => {
    const alignment = buildAlignment([
      { fund_id: 'A', holdings: [{ ticker: 'BRK.B', weight_raw: 10, account: null }] },
      { fund_id: 'B', holdings: [{ ticker: 'BRK.B', weight_raw: 10, account: null }] },
    ]);
    assert.equal(alignment.remaps.length, 0);
  });
});

describe('a hand-checked three-fund set', () => {
  // Worked out by hand from the three fixtures, so the arithmetic is checkable
  // without running it. DOT and C hold four names; JND holds five, and its
  // OMEGAB folds into OMEGA.B.
  const funds = [
    loadFund(fixture('squash_dotted_style.csv'), { id: 'DOT' }),
    loadFund(fixture('squash_joined_style.csv'), { id: 'JND' }),
    loadFund(fixture('consensus_c_style.csv'), { id: 'CCC' }),
  ];
  const result = buildConsensus({ funds, tolerance_bp: 0.5 });

  test('DELTA is the membership exception, because CCC does not hold it', () => {
    assert.equal(result.membership.length, 1);
    assert.equal(result.membership[0]?.ticker, 'DELTA');
    assert.deepEqual(result.membership[0]?.missing_from, ['CCC']);
    assert.deepEqual(result.membership[0]?.held_by, ['DOT', 'JND']);
  });

  test('ALPHA’s mean is the average of the three, and each delta follows', () => {
    const alpha = result.consensus.find((c) => c.ticker === 'ALPHA');
    assert.ok(alpha);
    // DOT 30, JND 29, CCC 31 — all already summing to 100 in their own files.
    const mean = (30 + 29 + 31) / 3;
    assert.ok(Math.abs(alpha.mean_weight - mean) < 1e-9, `${alpha.mean_weight}`);
    const dot = alpha.rows.find((r) => r.fund_id === 'DOT');
    assert.ok(Math.abs((dot?.delta_bp ?? 0) - (30 - mean) * 100) < 1e-9);
    assert.equal(dot?.verdict, 'in_line');
  });

  test('the deviations are ranked on the peer delta, largest first', () => {
    const top = largestDeviations(result, 5);
    for (let i = 1; i < top.length; i++) {
      assert.ok(
        Math.abs(top[i - 1]!.peer_delta_bp) >= Math.abs(top[i]!.peer_delta_bp),
        'must be sorted by absolute peer delta descending',
      );
    }
  });

  test('the mean over holders keeps DELTA’s two holders honest', () => {
    const delta = result.consensus.find((c) => c.ticker === 'DELTA');
    assert.ok(delta);
    assert.equal(delta.held_by.length, 2);
    // Both hold 10, so both are exactly at the mean of the funds that hold it.
    for (const row of delta.rows) {
      if (row.fund_id === 'CCC') assert.equal(row.verdict, 'absent');
      else assert.equal(row.verdict, 'in_line');
    }
  });
});

describe('refusals', () => {
  test('one fund is refused with a remedy, not an error', () => {
    const result = buildConsensus({ funds: [synthetic('A', { ALPHA: 100 })] });
    assert.equal(result.blockers.length, 1);
    assert.equal(result.blockers[0]?.code, 'too_few_funds');
    assert.ok((result.blockers[0]?.remedy ?? '').length > 0);
  });

  test('two funds run, and say what two funds can and cannot show', () => {
    const result = buildConsensus({
      funds: [synthetic('A', { ALPHA: 60, BETA: 40 }), synthetic('B', { ALPHA: 55, BETA: 45 })],
    });
    assert.equal(result.blockers.length, 0);
    assert.ok(result.warnings.some((w) => w.code === 'two_funds_only'));
  });

  test('two funds with the same name are refused', () => {
    const result = buildConsensus({
      funds: [synthetic('A', { ALPHA: 100 }), synthetic('A', { ALPHA: 100 })],
    });
    assert.equal(result.blockers[0]?.code, 'duplicate_fund');
  });

  test('mixing bases warns and still runs', () => {
    const a = synthetic('A', { ALPHA: 100 });
    const b = { ...synthetic('B', { ALPHA: 100 }) };
    b.summary = { ...b.summary, basis: 'disclosed', resolution_floor_bp: 0.5 };
    const result = buildConsensus({ funds: [a, b] });
    assert.equal(result.blockers.length, 0);
    assert.ok(result.warnings.some((w) => w.code === 'mixed_bases'));
  });

  test('snapshots from far apart are called out', () => {
    const a = synthetic('A', { ALPHA: 100 });
    const b = synthetic('B', { ALPHA: 100 });
    b.summary = { ...b.summary, as_of: '2026-09-30' };
    const result = buildConsensus({ funds: [a, b] });
    assert.ok(result.warnings.some((w) => w.code === 'date_spread'));
  });
});

describe('the watchlist', () => {
  test('a watchlist is normalised like any other ticker', () => {
    const result = buildConsensus({
      funds: [
        synthetic('A', { 'BRK.B': 50, ALPHA: 50 }),
        synthetic('B', { 'BRK.B': 50, ALPHA: 50 }),
      ],
      focus_tickers: ['brk-b'],
    });
    assert.deepEqual(result.focus_tickers, ['BRK.B']);
  });

  test('a name no fund holds is left out, and said to be left out', () => {
    const result = buildConsensus({
      funds: [synthetic('A', { ALPHA: 100 }), synthetic('B', { ALPHA: 100 })],
      focus_tickers: ['ALPHA', 'NOSUCH'],
    });
    assert.deepEqual(result.focus_tickers, ['ALPHA']);
    assert.ok(result.warnings.some((w) => w.code === 'focus_unmatched'));
  });
});
