// SPDX-License-Identifier: MIT

/**
 * Phases E and F: the report document, the bundle, and the same funds a
 * quarter apart.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildReport } from '../src/consensusReport.ts';
import { loadFund, type LoadedFund } from '../src/fundset.ts';
import { compareReports } from '../src/longitudinal.ts';
import {
  parseConsensusReport,
  schemaCompatible,
  validateConsensusReport,
  validateHoldingsMapping,
} from '../src/schema/validate.ts';
import { bundleFiles, bundleZip, crc32, stamp, toCsv } from '../src/bundle.ts';
import { SHIPPED_MAPPINGS } from '../src/mappings.generated.ts';
import { SCHEMA_VERSION, type ConsensusReport } from '../src/schema/types.ts';
import type { Holding } from '../src/holdings.ts';

const ROOT = join(import.meta.dirname, '../../..');
const FIXTURES = join(ROOT, 'fixtures');
const fixture = (name: string): string => readFileSync(join(FIXTURES, name), 'utf8');

function fund(id: string, weights: Record<string, number>, asOf = '2026-08-20'): LoadedFund {
  const holdings: Holding[] = Object.entries(weights).map(([ticker, weight_raw]) => ({
    ticker,
    weight_raw,
    account: null,
  }));
  const total = holdings.reduce((s, h) => s + h.weight_raw, 0);
  return {
    summary: {
      id, label: id, as_of: asOf, as_of_source: 'stated', basis: 'disclosed',
      basis_column: 'Weight (%)', disclosed_decimals: 2, resolution_floor_bp: 0.5,
      positions: holdings.length, raw_weight_sum: total, rows_read: holdings.length,
      rows_excluded: 0, excluded_weight: 0, duplicates_folded: 0, tickers_shortened: 0,
      mapping_name: 'synthetic', header_row: 0, blocks_found: 1,
    },
    holdings: holdings.map((h) => ({ ...h, weight_raw: (h.weight_raw / total) * 100 })),
    implied_prices: new Map(), excluded: [], warnings: [], blockers: [],
    detection: null, recognition: null, file: null,
  };
}

const REAL = buildReport({
  funds: [
    loadFund(fixture('squash_dotted_style.csv'), { id: 'DOT', source_filename: 'a.csv' }),
    loadFund(fixture('squash_joined_style.csv'), { id: 'JND', source_filename: 'b.csv' }),
    loadFund(fixture('consensus_c_style.csv'), { id: 'CCC', source_filename: 'c.csv' }),
  ],
  generated_at: '2026-08-25T12:00:00.000Z',
});

describe('the document', () => {
  test('a built report validates against its own schema checks', () => {
    const result = validateConsensusReport(REAL.document);
    assert.ok(result.ok, JSON.stringify(result.problems, null, 2));
  });

  test('it round-trips through JSON unchanged', () => {
    const text = JSON.stringify(REAL.document);
    const back = parseConsensusReport(text);
    assert.ok(back.ok, JSON.stringify(back.problems));
    assert.deepEqual(back.document, REAL.document);
  });

  test('the numbers in the document are the numbers the engine produced (INV-5)', () => {
    assert.deepEqual(REAL.document.consensus, REAL.result.consensus);
    assert.deepEqual(REAL.document.membership, REAL.result.membership);
  });

  test('nothing is rounded on the way out', () => {
    // Rounding is a render-boundary concern. A figure that arrives at the page
    // already rounded cannot be rendered to a different precision, and the JSON
    // and the page would then disagree about what was measured.
    const someDelta = REAL.document.consensus
      .flatMap((c) => c.rows)
      .map((r) => r.delta_bp)
      .find((d) => d !== null && d !== 0 && Math.abs(d) < 1e6);
    assert.ok(someDelta !== undefined);
    assert.ok(
      String(someDelta).includes('.') && String(someDelta).split('.')[1]!.length > 4,
      `full precision expected, got ${someDelta}`,
    );
  });

  test('every required field is refused when it is missing', () => {
    for (const field of ['funds', 'totals', 'consensus', 'membership', 'blockers']) {
      const broken = { ...REAL.document } as Record<string, unknown>;
      delete broken[field];
      const result = validateConsensusReport(broken);
      assert.ok(!result.ok, `a report without ${field} must be refused`);
      assert.ok(result.problems.some((p) => p.path.startsWith(field)));
    }
  });

  test('a blocker without a remedy is refused (SF-15)', () => {
    const broken = {
      ...REAL.document,
      blockers: [{ code: 'no_equity_rows', message: 'nothing read' }],
    };
    const result = validateConsensusReport(broken);
    assert.ok(!result.ok);
    assert.ok(result.problems.some((p) => p.path === 'blockers[0].remedy'));
  });

  test('a one-fund report is refused, because the method needs two', () => {
    const result = validateConsensusReport({ ...REAL.document, funds: [REAL.document.funds[0]] });
    assert.ok(!result.ok);
  });

  test('a file that is not JSON is a problem, never an exception', () => {
    const result = parseConsensusReport('not json at all');
    assert.ok(!result.ok);
    assert.match(result.problems[0]!.message, /not JSON/);
  });

  test('the assumption lines travel with the figures (INV-1)', () => {
    const keys = REAL.assumptions.map((a) => a.key);
    assert.ok(keys.includes('reference'), 'what the figures are measured against');
    assert.ok(keys.includes('dates'));
    assert.ok(keys.includes('tolerance'));
    assert.ok(keys.includes('basis'));
    for (const line of REAL.assumptions) assert.ok(line.text.length > 20, line.key);
  });
});

describe('version compatibility', () => {
  test('below 1.0 the minor is the axis, so a v1 report is refused', () => {
    assert.ok(!schemaCompatible('0.1.0', '0.2.0'));
    assert.ok(schemaCompatible('0.2.0', '0.2.0'));
    assert.ok(schemaCompatible('0.2.7', '0.2.0'));
  });

  test('at and above 1.0 the ordinary rule resumes', () => {
    assert.ok(schemaCompatible('1.1.0', '1.2.0'));
    assert.ok(!schemaCompatible('1.3.0', '1.2.0'));
    assert.ok(!schemaCompatible('2.0.0', '1.0.0'));
  });

  test('a saved v1 fund report does not load as a v2 consensus report', () => {
    // The whole reason for the minor bump: a v1 document read as a v2 one would
    // produce nonsense rather than a refusal.
    const v1 = {
      schema_version: '0.1.0',
      generated_at: '2026-08-19T00:00:00Z',
      fund: { as_of: '2026-08-19' },
      benchmark: { id: 'sp500', name: 'S&P 500', as_of: '2026-08-18', source_note: 'x' },
      holdings: [],
      comparison: {},
      excluded: [],
      blockers: [],
    };
    const result = validateConsensusReport(v1);
    assert.ok(!result.ok);
    assert.ok(result.problems.some((p) => p.path === 'schema_version'));
  });
});

describe('the shipped mappings still validate', () => {
  for (const mapping of SHIPPED_MAPPINGS) {
    test(mapping.name, () => {
      const result = validateHoldingsMapping({ ...mapping, schema_version: SCHEMA_VERSION });
      assert.ok(result.ok, JSON.stringify(result.problems));
    });
  }
});

describe('the bundle', () => {
  const files = bundleFiles(REAL.document);
  const names = files.map((f) => f.name.split('__')[1]);

  test('it carries the files the oracle wrote, under the same names', () => {
    for (const expected of [
      'READ_ME_FIRST.txt',
      '01_membership_exceptions.csv',
      '02_fund_summary.csv',
      '03_general_profile.csv',
      '04_weight_matrix.csv',
      '05_delta_bp_matrix.csv',
      '08_load_diagnostics.csv',
    ]) {
      assert.ok(names.includes(expected), `${expected} must be in the bundle`);
    }
  });

  test('it carries the document itself, so the reader can bring it back', () => {
    const json = files.find((f) => f.name.endsWith('report.json'));
    assert.ok(json);
    const back = parseConsensusReport(json.text);
    assert.ok(back.ok, JSON.stringify(back.problems));
    assert.deepEqual(back.document, REAL.document);
  });

  test('the stamp names the dates and the run', () => {
    assert.equal(stamp(REAL.document), 'asof_UNKNOWN_run_2026-08-25');
    const dated: ConsensusReport = {
      ...REAL.document,
      totals: { ...REAL.document.totals, as_of_min: '2026-08-20', as_of_max: '2026-08-20' },
    };
    assert.equal(stamp(dated), 'asof_2026-08-20_run_2026-08-25');
  });

  test('a company name with a comma survives the CSV', () => {
    const csv = toCsv(['A', 'B'], [['Alpha Holdings, Inc.', 1]]);
    assert.match(csv, /"Alpha Holdings, Inc\."/);
    const quoted = toCsv(['A'], [['He said "hello"']]);
    assert.match(quoted, /"He said ""hello"""/);
  });

  test('the readme says what the reference is, and what it is not', () => {
    const readme = files.find((f) => f.name.endsWith('READ_ME_FIRST.txt'))!.text;
    assert.match(readme, /There is no index in here/);
    assert.match(readme, /A hundredth of one per cent/);
    assert.match(readme, /Peer_Delta_bp/);
  });

  test('the zip’s central directory reads back, with every entry', () => {
    const bytes = bundleZip(REAL.document);
    // Find the end-of-central-directory record and walk the directory.
    let eocd = -1;
    for (let i = bytes.length - 22; i >= 0; i--) {
      const view = new DataView(bytes.buffer, bytes.byteOffset + i, 4);
      if (view.getUint32(0, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    assert.ok(eocd >= 0, 'the end record must be findable');
    const end = new DataView(bytes.buffer, bytes.byteOffset + eocd, 22);
    const count = end.getUint16(10, true);
    assert.equal(count, files.length);

    let at = end.getUint32(16, true);
    const found: string[] = [];
    for (let i = 0; i < count; i++) {
      const view = new DataView(bytes.buffer, bytes.byteOffset + at);
      assert.equal(view.getUint32(0, true), 0x02014b50, 'each record has its signature');
      const nameLength = view.getUint16(28, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
      found.push(name);
      at += 46 + nameLength + view.getUint16(30, true) + view.getUint16(32, true);
    }
    assert.deepEqual(found.sort(), files.map((f) => f.name).sort());
  });

  test('building the same report twice produces the same bytes', () => {
    // A fixed timestamp rather than the clock, so a bundle is reproducible.
    assert.deepEqual(bundleZip(REAL.document), bundleZip(REAL.document));
  });

  test('the checksum is the ordinary CRC-32', () => {
    assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  });
});

describe('the same funds, a quarter apart', () => {
  const q1 = buildReport({
    funds: [
      fund('AAA', { ALPHA: 40, BETA: 30, GAMMA: 20, DELTA: 10 }, '2026-05-20'),
      fund('BBB', { ALPHA: 38, BETA: 32, GAMMA: 20, DELTA: 10 }, '2026-05-20'),
    ],
    generated_at: '2026-05-21T00:00:00.000Z',
  }).document;

  const q2 = buildReport({
    funds: [
      fund('AAA', { ALPHA: 45, BETA: 30, GAMMA: 20, EPSILN: 5 }, '2026-08-20'),
      fund('BBB', { ALPHA: 38, BETA: 32, GAMMA: 20, DELTA: 10 }, '2026-08-20'),
    ],
    generated_at: '2026-08-21T00:00:00.000Z',
  }).document;

  test('a report against itself yields nothing changed, for every fund', () => {
    const { comparison, blockers } = compareReports(q1, q1);
    assert.equal(blockers.length, 0);
    assert.ok(comparison);
    for (const f of comparison.funds) {
      assert.deepEqual(f.removed, []);
      assert.deepEqual(f.added, []);
      assert.deepEqual(f.moved, []);
    }
  });

  test('a dropped holding is reported at the weight it had', () => {
    const { comparison } = compareReports(q1, q2);
    const aaa = comparison!.funds.find((f) => f.fund_id === 'AAA')!;
    assert.deepEqual(aaa.removed.map((r) => r.ticker), ['DELTA']);
    assert.equal(aaa.removed[0]!.weight, 10);
  });

  test('an added holding is reported at the weight it now has', () => {
    const { comparison } = compareReports(q1, q2);
    const aaa = comparison!.funds.find((f) => f.fund_id === 'AAA')!;
    assert.deepEqual(aaa.added.map((a) => a.ticker), ['EPSILN']);
    assert.equal(aaa.added[0]!.weight, 5);
  });

  test('a moved weight carries both figures and the change', () => {
    const { comparison } = compareReports(q1, q2);
    const aaa = comparison!.funds.find((f) => f.fund_id === 'AAA')!;
    const alpha = aaa.moved.find((m) => m.ticker === 'ALPHA')!;
    assert.equal(alpha.weight_previous, 40);
    assert.equal(alpha.weight_current, 45);
    assert.equal(alpha.change, 5);
  });

  test('a fund that did not move says so by counting, not by listing', () => {
    const { comparison } = compareReports(q1, q2);
    const bbb = comparison!.funds.find((f) => f.fund_id === 'BBB')!;
    assert.deepEqual(bbb.removed, []);
    assert.deepEqual(bbb.added, []);
    assert.deepEqual(bbb.moved, []);
    assert.equal(bbb.unchanged, 4);
  });

  test('both dates are carried, because the interval is not knowable otherwise', () => {
    const { comparison } = compareReports(q1, q2);
    const aaa = comparison!.funds.find((f) => f.fund_id === 'AAA')!;
    assert.equal(aaa.previous_as_of, '2026-05-20');
    assert.equal(aaa.current_as_of, '2026-08-20');
  });

  test('moves are sorted by how far they moved', () => {
    const { comparison } = compareReports(q1, q2);
    const aaa = comparison!.funds.find((f) => f.fund_id === 'AAA')!;
    for (let i = 1; i < aaa.moved.length; i++) {
      assert.ok(Math.abs(aaa.moved[i - 1]!.change) >= Math.abs(aaa.moved[i]!.change));
    }
  });

  test('a version mismatch is refused with a remedy', () => {
    const old = { ...q1, schema_version: '0.1.0' };
    const { comparison, blockers } = compareReports(old, q2);
    assert.equal(comparison, null);
    assert.equal(blockers[0]?.code, 'report_version_mismatch');
    assert.ok(blockers[0]!.remedy.length > 0);
  });

  test('a different set of funds is refused with a remedy', () => {
    const other = buildReport({
      funds: [
        fund('AAA', { ALPHA: 50, BETA: 50 }),
        fund('ZZZ', { ALPHA: 50, BETA: 50 }),
      ],
      generated_at: '2026-08-21T00:00:00.000Z',
    }).document;
    const { comparison, blockers } = compareReports(q1, other);
    assert.equal(comparison, null);
    assert.equal(blockers[0]?.code, 'fund_set_mismatch');
    assert.ok(blockers[0]!.message.includes('BBB') || blockers[0]!.message.includes('ZZZ'));
  });

  test('what was dropped and added partitions the two reports exactly', () => {
    const { comparison } = compareReports(q1, q2);
    for (const f of comparison!.funds) {
      const before = f.totals.previous_names;
      const after = f.totals.current_names;
      assert.equal(before - f.removed.length, after - f.added.length);
      assert.equal(f.moved.length + f.unchanged + f.removed.length, before);
    }
  });
});
