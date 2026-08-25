// SPDX-License-Identifier: MIT

/**
 * The port against its oracle.
 *
 * `reference/v2_consensus_oracle.py` is the Python this port was made from.
 * `reference/generate_vectors.py` runs it over three fixture sets and freezes
 * the numbers into `vectors/consensus_oracle.json`; this checks the TypeScript
 * reproduces them. FF D-14's pattern: run once, freeze, port against them,
 * retire the oracle rather than maintaining a second implementation.
 *
 * Two of the three sets must agree exactly. The third must **disagree**, in one
 * specific, documented way, and that is asserted too — a divergence nobody
 * checked is indistinguishable from a defect.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadFund } from '../src/fundset.ts';
import { buildConsensus, type ConsensusResult } from '../src/consensus.ts';

const ROOT = join(import.meta.dirname, '../../..');
const FIXTURES = join(ROOT, 'fixtures');

interface OracleRow {
  ticker: string;
  fund: string;
  weight: number;
  mean: number;
  delta_bp: number;
  peer_delta_bp: number | null;
  classification: string;
}
interface OracleCase {
  funds: string[];
  tolerance_bp: number;
  union_tickers: number;
  held_by_all: number;
  membership: { ticker: string; missing_from: string[]; mean_among_holders: number }[];
  by_fund: { fund: string; positions: number; basis: string; resolution_floor_bp: number | null }[];
  rows: OracleRow[];
}

const VECTORS = JSON.parse(
  readFileSync(join(ROOT, 'vectors/consensus_oracle.json'), 'utf8'),
) as Record<string, OracleCase>;

const CASES: Record<string, [string, string][]> = {
  three_fund: [
    ['DOT', 'squash_dotted_style.csv'],
    ['JND', 'squash_joined_style.csv'],
    ['CCC', 'consensus_c_style.csv'],
  ],
  clean_pair: [
    ['CLN', 'clean_style.csv'],
    ['STK', 'stacked_tables_style.csv'],
  ],
  issuer_pair: [
    ['ISHQ1', 'ishares_style_q1.csv'],
    ['ISHQ2', 'ishares_style_q2.csv'],
  ],
};

function run(name: string): ConsensusResult {
  const funds = CASES[name]!.map(([id, file]) =>
    loadFund(readFileSync(join(FIXTURES, file), 'utf8'), { id, source_filename: file }),
  );
  return buildConsensus({ funds });
}

/**
 * Floating point, not slack.
 *
 * The oracle accumulates in numpy and this accumulates with Shewchuk exact
 * summation, so the last bit or two can differ. Anything beyond that is a
 * disagreement about the method, not about arithmetic.
 */
const EPSILON = 1e-6;

describe('the numbers agree with the oracle', () => {
  for (const name of ['three_fund', 'clean_pair']) {
    describe(name, () => {
      const want = VECTORS[name]!;
      const got = run(name);

      test('the same tolerance band, from the same coarsest fund', () => {
        assert.ok(Math.abs(got.totals.tolerance_bp - want.tolerance_bp) < EPSILON);
      });

      test('the same union, and the same names held by everybody', () => {
        assert.equal(got.totals.union_tickers, want.union_tickers);
        assert.equal(got.totals.held_by_all, want.held_by_all);
      });

      test('the same membership exceptions, in the same order', () => {
        assert.deepEqual(
          got.membership.map((m) => m.ticker),
          want.membership.map((m) => m.ticker),
        );
        for (const m of want.membership) {
          const mine = got.membership.find((x) => x.ticker === m.ticker);
          assert.deepEqual(mine?.missing_from, m.missing_from);
          assert.ok(
            Math.abs((mine?.mean_weight_among_holders ?? 0) - m.mean_among_holders) < EPSILON,
          );
        }
      });

      test('the same weight basis and resolution floor per fund', () => {
        for (const f of want.by_fund) {
          const mine = got.funds.find((x) => x.id === f.fund);
          assert.equal(mine?.positions, f.positions, `${f.fund} positions`);
          assert.equal(mine?.basis, f.basis, `${f.fund} basis`);
          assert.ok(
            Math.abs((mine?.resolution_floor_bp ?? 0) - (f.resolution_floor_bp ?? 0)) < EPSILON,
            `${f.fund} floor`,
          );
        }
      });

      test('every weight, delta and peer delta reproduces', () => {
        for (const r of want.rows) {
          const ticker = got.consensus.find((c) => c.ticker === r.ticker);
          assert.ok(ticker, `${r.ticker} must be present`);
          const row = ticker.rows.find((x) => x.fund_id === r.fund);
          assert.ok(row && row.weight !== null, `${r.ticker}/${r.fund} must be held`);
          assert.ok(Math.abs(row.weight - r.weight) < EPSILON, `${r.ticker}/${r.fund} weight`);
          assert.ok(Math.abs(ticker.mean_weight - r.mean) < EPSILON, `${r.ticker} mean`);
          assert.ok(
            Math.abs((row.delta_bp ?? 0) - r.delta_bp) < EPSILON,
            `${r.ticker}/${r.fund} delta ${row.delta_bp} against ${r.delta_bp}`,
          );
          if (r.peer_delta_bp !== null) {
            assert.ok(
              Math.abs((row.peer_delta_bp ?? 0) - r.peer_delta_bp) < EPSILON,
              `${r.ticker}/${r.fund} peer delta`,
            );
          }
        }
      });

      test('the verdicts line up with the oracle’s classifications', () => {
        const asVerdict: Record<string, string> = {
          OVER: 'above',
          UNDER: 'below',
          TRUE: 'in_line',
          ABSENT: 'absent',
        };
        for (const r of want.rows) {
          const row = got.consensus
            .find((c) => c.ticker === r.ticker)
            ?.rows.find((x) => x.fund_id === r.fund);
          assert.equal(row?.verdict, asVerdict[r.classification], `${r.ticker}/${r.fund}`);
        }
      });
    });
  }
});

describe('where the port deliberately disagrees with the oracle', () => {
  const want = VECTORS['issuer_pair']!;
  const got = run('issuer_pair');

  /**
   * The oracle reads a ticker and a name and nothing else. Second Floor also
   * reads the asset-class column when the issuer publishes one and a shipped
   * mapping names it, so it knows `IVV US FLEX` is an option contract —
   * `JUN26 IVV US P @ 500.00`, asset class `Other Derivatives` — and the oracle
   * does not.
   *
   * Two option contracts walking into a comparison as holdings is the failure
   * SF-09 exists to prevent, and it is not harmless: they inflate the base every
   * real position is divided by, which is why AAPL's delta moves by about 2bp
   * between the two. The port is right here and the oracle is wrong, and the
   * divergence is asserted so it cannot quietly become something else.
   */
  test('the oracle counted an option contract as a holding', () => {
    assert.ok(
      want.rows.some((r) => r.ticker === 'IVVUSFLEX'),
      'the frozen vectors must still show the oracle holding it',
    );
    assert.equal(want.union_tickers, 7);
  });

  test('Second Floor sets it aside, with its reason', () => {
    assert.ok(!got.consensus.some((c) => c.ticker.includes('FLEX')));
    assert.equal(got.totals.union_tickers, 6);
    const optioned = got.excluded.filter((e) => e.reason === 'option');
    assert.ok(optioned.length >= 2, 'both option contracts must be disclosed, not dropped');
  });

  test('the membership answer is the same either way', () => {
    assert.deepEqual(
      got.membership.map((m) => m.ticker),
      want.membership.map((m) => m.ticker),
    );
  });

  test('every ticker the oracle and the port agree is a holding is present in both', () => {
    for (const r of want.rows) {
      if (r.ticker === 'IVVUSFLEX') continue;
      const row = got.consensus
        .find((c) => c.ticker === r.ticker)
        ?.rows.find((x) => x.fund_id === r.fund);
      assert.ok(row && row.weight !== null, `${r.ticker}/${r.fund} must still be held`);
    }
  });
});
