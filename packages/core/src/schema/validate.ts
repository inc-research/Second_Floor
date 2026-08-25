// SPDX-License-Identifier: MIT

/**
 * Hand-written validators, and no `ajv` (SF-16).
 *
 * Two small documents whose validators are a few hundred lines of explicit
 * checks. A page whose whole premise is that it does nothing behind your back
 * is a page that should be readable end to end, and a schema validator is not
 * where that claim should stop.
 *
 * Nothing here throws. A malformed document is an ordinary state of the step
 * that loads it, and it comes back as a list of problems naming where each one
 * is.
 */

import { SCHEMA_VERSION, type ConsensusReport, type HoldingsMapping } from './types.ts';

export interface Problem {
  path: string;
  message: string;
}

export type ValidationResult<T> =
  | { ok: true; document: T; problems: [] }
  | { ok: false; document: null; problems: Problem[] };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SEMVER = /^\d+\.\d+\.\d+$/;

function ok<T>(document: T): ValidationResult<T> {
  return { ok: true, document, problems: [] };
}

function bad<T>(problems: Problem[]): ValidationResult<T> {
  return { ok: false, document: null, problems };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function requireString(v: unknown, path: string, problems: Problem[], minLength = 1): void {
  if (typeof v !== 'string' || v.length < minLength) {
    problems.push({ path, message: `expected a string of at least ${minLength} character(s)` });
  }
}

function requireNumber(v: unknown, path: string, problems: Problem[]): void {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    problems.push({ path, message: 'expected a finite number' });
  }
}

function requireArray(v: unknown, path: string, problems: Problem[]): boolean {
  if (!Array.isArray(v)) {
    problems.push({ path, message: 'expected an array' });
    return false;
  }
  return true;
}

/**
 * Below 1.0 the MINOR is the compatibility axis.
 *
 * Every 0.x document shares major 0, so a major-only check would be vacuous: a
 * 0.1 reader would happily accept a 0.2 document whose shape it does not know.
 * At 1.0 the ordinary rule resumes and a later minor is readable.
 *
 * This is the single implementation. v1 carried two, differently shaped, in two
 * modules; they agreed by luck rather than by construction.
 */
export function schemaCompatible(found: string, expected: string = SCHEMA_VERSION): boolean {
  if (!SEMVER.test(found) || !SEMVER.test(expected)) return false;
  const [fMajor, fMinor] = found.split('.').map(Number) as [number, number, number];
  const [eMajor, eMinor] = expected.split('.').map(Number) as [number, number, number];
  if (fMajor !== eMajor) return false;
  return eMajor === 0 ? fMinor === eMinor : fMinor <= eMinor;
}

export function checkSchemaVersion(found: unknown, path: string, problems: Problem[]): void {
  if (typeof found !== 'string' || !SEMVER.test(found)) {
    problems.push({ path, message: 'expected a semantic version like 0.2.0' });
    return;
  }
  if (!schemaCompatible(found)) {
    problems.push({
      path,
      message: `version ${found} cannot be read by this version, which writes ${SCHEMA_VERSION}`,
    });
  }
}

export function validateHoldingsMapping(input: unknown): ValidationResult<HoldingsMapping> {
  const problems: Problem[] = [];
  if (!isObject(input)) return bad([{ path: '', message: 'expected an object' }]);

  checkSchemaVersion(input['schema_version'], 'schema_version', problems);
  requireString(input['name'], 'name', problems);

  const columns = input['columns'];
  if (!isObject(columns)) {
    problems.push({ path: 'columns', message: 'expected an object' });
  } else {
    requireString(columns['ticker'], 'columns.ticker', problems);
    requireString(columns['weight'], 'columns.weight', problems);
  }

  const match = input['match'];
  if (match !== undefined) {
    if (!isObject(match)) {
      problems.push({ path: 'match', message: 'expected an object' });
    } else {
      if (!Array.isArray(match['headers'])) {
        problems.push({ path: 'match.headers', message: 'expected an array' });
      }
      if (typeof match['filename'] === 'string') {
        try {
          new RegExp(match['filename']);
        } catch {
          problems.push({ path: 'match.filename', message: 'is not a valid regular expression' });
        }
      }
    }
  }

  return problems.length > 0 ? bad(problems) : ok(input as unknown as HoldingsMapping);
}

/**
 * Validate a consensus report.
 *
 * Deeper than v1's fund-report validator, which checked `comparison`,
 * `excluded` and `blockers` for container type and nothing else. The fields
 * that carry the numbers are the ones a malformed file gets wrong, and a
 * validator that waves them through is a validator that lets a wrong report
 * into the across-time comparison.
 */
export function validateConsensusReport(input: unknown): ValidationResult<ConsensusReport> {
  const problems: Problem[] = [];
  if (!isObject(input)) return bad([{ path: '', message: 'expected an object' }]);

  checkSchemaVersion(input['schema_version'], 'schema_version', problems);
  requireString(input['generated_at'], 'generated_at', problems);

  if (requireArray(input['funds'], 'funds', problems)) {
    const funds = input['funds'] as unknown[];
    if (funds.length < 2) {
      problems.push({ path: 'funds', message: 'a consensus report describes at least two funds' });
    }
    funds.forEach((f, i) => {
      if (!isObject(f)) {
        problems.push({ path: `funds[${i}]`, message: 'expected an object' });
        return;
      }
      requireString(f['id'], `funds[${i}].id`, problems);
      requireString(f['label'], `funds[${i}].label`, problems);
      requireNumber(f['positions'], `funds[${i}].positions`, problems);
      requireNumber(f['raw_weight_sum'], `funds[${i}].raw_weight_sum`, problems);
      requireNumber(f['resolution_floor_bp'], `funds[${i}].resolution_floor_bp`, problems);
      if (f['basis'] !== 'market_value' && f['basis'] !== 'disclosed') {
        problems.push({
          path: `funds[${i}].basis`,
          message: 'expected "market_value" or "disclosed"',
        });
      }
      const asOf = f['as_of'];
      if (asOf !== null && (typeof asOf !== 'string' || !DATE.test(asOf))) {
        problems.push({ path: `funds[${i}].as_of`, message: 'expected null or a YYYY-MM-DD date' });
      }
    });
  }

  const totals = input['totals'];
  if (!isObject(totals)) {
    problems.push({ path: 'totals', message: 'expected an object' });
  } else {
    for (const key of [
      'fund_count',
      'union_tickers',
      'held_by_all',
      'membership_exceptions',
      'tolerance_bp',
      'resolution_floor_bp',
    ]) {
      requireNumber(totals[key], `totals.${key}`, problems);
    }
    if (totals['tolerance_source'] !== 'explicit' && totals['tolerance_source'] !== 'computed') {
      problems.push({
        path: 'totals.tolerance_source',
        message: 'expected "explicit" or "computed"',
      });
    }
  }

  // `consensus` is the field questions 5-7 read next quarter. A report carrying
  // only the membership list cannot answer them, so it is required and its
  // contents are checked rather than assumed.
  if (requireArray(input['consensus'], 'consensus', problems)) {
    (input['consensus'] as unknown[]).forEach((c, i) => {
      if (!isObject(c)) {
        problems.push({ path: `consensus[${i}]`, message: 'expected an object' });
        return;
      }
      requireString(c['ticker'], `consensus[${i}].ticker`, problems);
      requireNumber(c['mean_weight'], `consensus[${i}].mean_weight`, problems);
      requireArray(c['held_by'], `consensus[${i}].held_by`, problems);
      requireArray(c['missing_from'], `consensus[${i}].missing_from`, problems);
      if (requireArray(c['rows'], `consensus[${i}].rows`, problems)) {
        (c['rows'] as unknown[]).forEach((r, j) => {
          if (!isObject(r)) {
            problems.push({ path: `consensus[${i}].rows[${j}]`, message: 'expected an object' });
            return;
          }
          requireString(r['fund_id'], `consensus[${i}].rows[${j}].fund_id`, problems);
          const verdict = r['verdict'];
          if (
            verdict !== 'above' &&
            verdict !== 'below' &&
            verdict !== 'in_line' &&
            verdict !== 'absent'
          ) {
            problems.push({
              path: `consensus[${i}].rows[${j}].verdict`,
              message: 'expected "above", "below", "in_line" or "absent"',
            });
          }
        });
      }
    });
  }

  for (const key of ['membership', 'focus_tickers', 'excluded', 'remaps', 'date_alignment', 'warnings', 'blockers']) {
    requireArray(input[key], key, problems);
  }

  // Every blocker carries a remedy (SF-15). Checked here too, because a report
  // written by something else could carry a blocker without one, and a blocker
  // with no remedy is a dead end the reader cannot act on.
  if (Array.isArray(input['blockers'])) {
    (input['blockers'] as unknown[]).forEach((b, i) => {
      if (!isObject(b)) {
        problems.push({ path: `blockers[${i}]`, message: 'expected an object' });
        return;
      }
      requireString(b['code'], `blockers[${i}].code`, problems);
      requireString(b['message'], `blockers[${i}].message`, problems);
      requireString(b['remedy'], `blockers[${i}].remedy`, problems);
    });
  }

  return problems.length > 0 ? bad(problems) : ok(input as unknown as ConsensusReport);
}

/** Parse text into a report. A malformed file is a problem, never an exception. */
export function parseConsensusReport(text: string): ValidationResult<ConsensusReport> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return bad([
      {
        path: '',
        message: `that file is not JSON: ${error instanceof Error ? error.message : 'unreadable'}`,
      },
    ]);
  }
  return validateConsensusReport(parsed);
}
