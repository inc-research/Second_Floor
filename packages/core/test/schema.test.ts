// SPDX-License-Identifier: MIT
//
// The JSON Schemas in `schemas/` are the published contract — what a
// third-party reimplementation reads. The hand-written validators (SF-16) check
// the same thing at runtime. These tests keep the two honest about each other,
// so drift is caught rather than remembered.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  validateBenchmark,
  validateFundReport,
  validateHoldingsMapping,
  parseFundReport,
} from '../src/schema/validate.ts';
import { BENCHMARKS } from '../src/benchmarks.generated.ts';
import { SHIPPED_MAPPINGS } from '../src/mappings.generated.ts';
import { buildReport } from '../src/report.ts';
import { SCHEMA_VERSION } from '../src/schema/types.ts';
import type { HoldingsFile } from '../src/holdings.ts';

const SCHEMAS = join(import.meta.dirname, '../../../schemas');
const schema = (name: string) => JSON.parse(readFileSync(join(SCHEMAS, name), 'utf8'));

/** A field the validator requires must also be required by the published schema. */
function assertRequiredMatches(schemaFile: string, expected: string[]): void {
  const s = schema(schemaFile);
  for (const field of expected) {
    assert.ok(
      (s.required as string[]).includes(field),
      `${schemaFile} must list "${field}" as required — the validator enforces it`,
    );
  }
}

test('the published schemas require what the validators require', () => {
  assertRequiredMatches('benchmark.schema.json', ['schema_version', 'id', 'name', 'as_of', 'source_note', 'constituents']);
  assertRequiredMatches('holdings_mapping.schema.json', ['schema_version', 'name', 'columns']);
  assertRequiredMatches('fund_report.schema.json', [
    'schema_version',
    'generated_at',
    'fund',
    'benchmark',
    'holdings',
    'comparison',
    'excluded',
    'blockers',
  ]);
});

test('source_note is required on a benchmark, and a remedy on a blocker', () => {
  // Both are honesty fields, and both are required rather than optional on
  // purpose (SF-05, SF-15). If either becomes optional the schema has drifted
  // away from the decision that put it there.
  const b = schema('benchmark.schema.json');
  assert.ok(b.required.includes('source_note'));
  assert.equal(b.properties.source_note.minLength, 1);

  const r = schema('fund_report.schema.json');
  const blocker = r.properties.blockers.items;
  assert.ok(blocker.required.includes('remedy'));
  assert.equal(blocker.properties.remedy.minLength, 1);
});

test('the mapping schema requires a weight column', () => {
  // SF-11: weight is read, never derived. A mapping with no weight column has
  // nothing to read, and a derivation would be a guess dressed as a measurement.
  const s = schema('holdings_mapping.schema.json');
  assert.ok(s.properties.columns.required.includes('weight'));
  assert.ok(s.properties.columns.required.includes('ticker'));
});

test('the excluded-row reasons in the schema match the type', () => {
  const s = schema('fund_report.schema.json');
  const reasons: string[] = s.properties.excluded.items.properties.reason.enum;
  for (const expected of [
    'option',
    'cash',
    'money_market',
    'future',
    'currency',
    'swap',
    'bond',
    'no_ticker',
    'no_weight',
    'other_non_equity',
    'not_a_holding',
  ]) {
    assert.ok(reasons.includes(expected), `${expected} is a published reason`);
  }
});

test('every bundled benchmark validates', () => {
  for (const b of BENCHMARKS) {
    const r = validateBenchmark(b);
    assert.ok(r.ok, `${b.id}: ${r.problems.map((p) => `${p.path} ${p.message}`).join('; ')}`);
  }
});

test('every shipped mapping validates', () => {
  for (const m of SHIPPED_MAPPINGS) {
    const r = validateHoldingsMapping(m);
    assert.ok(r.ok, `${m.name}: ${r.problems.map((p) => `${p.path} ${p.message}`).join('; ')}`);
  }
});

test('a benchmark with no source_note is refused', () => {
  const r = validateBenchmark({
    schema_version: SCHEMA_VERSION,
    id: 'x',
    name: 'X',
    as_of: '2026-08-18',
    constituents: [{ ticker: 'AAPL', weight: 100 }],
  });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => p.path === 'source_note'));
});

test('a report a Second Floor build produced round-trips through JSON', () => {
  const file: HoldingsFile = {
    table: { rows: [], headerRow: 0, headers: [], body: [] },
    accounts: [],
    holdings: [
      { ticker: 'AAPL', name: 'Apple Inc', weight_raw: 60, account: null },
      { ticker: 'MSFT', name: 'Microsoft Corp', weight_raw: 40, account: null },
    ],
    excluded: [],
    unreadable: [],
    ignored: [],
    rows_read: 2,
    tickers_shortened: 0,
    weight_unit: 'percent',
    weight_unit_detected: false,
    blockers: [],
  };
  const { document } = buildReport({
    file,
    benchmark: BENCHMARKS[0]!,
    as_of: '2026-08-14',
    generated_at: '2026-08-18T00:00:00.000Z',
  });

  const round = parseFundReport(JSON.stringify(document));
  assert.ok(round.ok, round.problems.map((p) => p.message).join('; '));
  assert.deepEqual(round.document, document);
});

test('a report with no holdings list is refused with a readable reason', () => {
  // SF-13: this is the field questions 5-7 read. Its absence is not a small
  // schema violation, it is the whole feature.
  const r = validateFundReport({
    schema_version: SCHEMA_VERSION,
    generated_at: '2026-08-18T00:00:00.000Z',
    fund: { as_of: '2026-08-14' },
    benchmark: { id: 'sp500', name: 'S&P 500', as_of: '2026-08-18', source_note: 'x' },
    comparison: {},
    excluded: [],
    blockers: [],
  });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => p.path === 'holdings'));
});

test('a file that is not JSON is an ordinary outcome, not a crash', () => {
  const r = parseFundReport('this is not json');
  assert.equal(r.ok, false);
  assert.equal(r.problems.length, 1);
  assert.ok(r.problems[0]!.message.length > 0);
});

test('a report from an incompatible schema version is refused', () => {
  const r = validateFundReport({
    schema_version: '9.9.9',
    generated_at: '2026-08-18T00:00:00.000Z',
    fund: { as_of: '2026-08-14' },
    benchmark: { id: 'sp500', name: 'S&P 500', as_of: '2026-08-18', source_note: 'x' },
    holdings: [],
    comparison: {},
    excluded: [],
    blockers: [],
  });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => p.path === 'schema_version'));
});
