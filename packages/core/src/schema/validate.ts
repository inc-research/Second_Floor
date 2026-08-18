// SPDX-License-Identifier: MIT

/**
 * Hand-written validators (SF-16).
 *
 * First Floor's core pulls `ajv` and `ajv-formats`. Second Floor has three small
 * documents, and a page whose premise is that it does nothing behind your back
 * should be readable end to end rather than shipping a schema compiler to check
 * a dozen fields.
 *
 * The JSON Schemas in `schemas/` remain the published contract — that is what a
 * third-party reimplementation reads. These check the same thing at runtime, and
 * a test keeps the two honest about each other.
 *
 * Never throws. A malformed file is an ordinary state of the upload step, not
 * an error condition, and surfacing it here is the whole reason the step exists.
 */

import { SCHEMA_VERSION, type Benchmark, type FundReport, type HoldingsMapping } from './types.ts';

export interface Problem {
  /** Dotted path to the offending field, e.g. `holdings[3].weight_raw`. */
  path: string;
  /** What is wrong, in language the §1 reader could act on. */
  message: string;
}

export type ValidationResult<T> =
  | { ok: true; document: T; problems: [] }
  | { ok: false; document: null; problems: Problem[] };

const ok = <T>(document: T): ValidationResult<T> => ({ ok: true, document, problems: [] });
const bad = <T>(problems: Problem[]): ValidationResult<T> => ({ ok: false, document: null, problems });

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SEMVER = /^\d+\.\d+\.\d+$/;

/** Compatibility is checked on the MINOR below 1.0 (SF-14, FF D-34). */
export function checkSchemaVersion(found: unknown, path: string, problems: Problem[]): void {
  if (typeof found !== 'string' || !SEMVER.test(found)) {
    problems.push({ path, message: 'schema_version must look like 0.1.0.' });
    return;
  }
  const [fMajor, fMinor] = found.split('.');
  const [eMajor, eMinor] = SCHEMA_VERSION.split('.');
  const compatible = fMajor !== eMajor ? false : eMajor === '0' ? fMinor === eMinor : Number(fMinor) <= Number(eMinor);
  if (!compatible) {
    problems.push({
      path,
      message: `This file says it is version ${found}, and this page reads ${SCHEMA_VERSION}. Run the holdings file through this page again to make a fresh one.`,
    });
  }
}

function requireString(v: unknown, path: string, problems: Problem[], minLength = 1): void {
  if (typeof v !== 'string' || v.length < minLength) {
    problems.push({ path, message: `${path} is required and must be text.` });
  }
}

function requireDate(v: unknown, path: string, problems: Problem[]): void {
  if (typeof v !== 'string' || !DATE.test(v)) {
    problems.push({ path, message: `${path} must be a date written as YYYY-MM-DD.` });
  }
}

function requireNumber(v: unknown, path: string, problems: Problem[]): void {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    problems.push({ path, message: `${path} must be a number.` });
  }
}

// ---------------------------------------------------------------------------

export function validateBenchmark(input: unknown): ValidationResult<Benchmark> {
  const problems: Problem[] = [];
  if (!isObject(input)) return bad([{ path: '', message: 'That is not a benchmark document.' }]);

  checkSchemaVersion(input['schema_version'], 'schema_version', problems);
  requireString(input['id'], 'id', problems);
  requireString(input['name'], 'name', problems);
  requireDate(input['as_of'], 'as_of', problems);
  // Required, because one honesty requirement attaches to every snapshot: it is
  // a transcription taken on a stated day, not a live feed (SF-05, SF-23).
  requireString(input['source_note'], 'source_note', problems);

  const constituents = input['constituents'];
  if (!Array.isArray(constituents) || constituents.length === 0) {
    problems.push({ path: 'constituents', message: 'constituents must be a list with at least one entry.' });
  } else {
    constituents.forEach((c, i) => {
      if (!isObject(c)) {
        problems.push({ path: `constituents[${i}]`, message: 'Each constituent must be an object.' });
        return;
      }
      requireString(c['ticker'], `constituents[${i}].ticker`, problems);
      requireNumber(c['weight'], `constituents[${i}].weight`, problems);
    });
  }

  return problems.length === 0 ? ok(input as unknown as Benchmark) : bad(problems);
}

export function validateHoldingsMapping(input: unknown): ValidationResult<HoldingsMapping> {
  const problems: Problem[] = [];
  if (!isObject(input)) return bad([{ path: '', message: 'That is not a column mapping.' }]);

  checkSchemaVersion(input['schema_version'], 'schema_version', problems);
  requireString(input['name'], 'name', problems);

  const columns = input['columns'];
  if (!isObject(columns)) {
    problems.push({ path: 'columns', message: 'columns is required.' });
  } else {
    requireString(columns['ticker'], 'columns.ticker', problems);
    // SF-11: weight is read, never derived. A mapping without one has nothing
    // to read, and a derivation would be a guess dressed as a measurement.
    requireString(columns['weight'], 'columns.weight', problems);
  }

  const match = input['match'];
  if (match !== undefined) {
    if (!isObject(match) || !Array.isArray(match['headers'])) {
      problems.push({ path: 'match.headers', message: 'A signature must list the headers it expects.' });
    }
    if (typeof match === 'object' && match !== null && typeof (match as Record<string, unknown>)['filename'] === 'string') {
      try {
        new RegExp((match as Record<string, string>)['filename'] as string);
      } catch {
        problems.push({ path: 'match.filename', message: 'match.filename is not a valid pattern.' });
      }
    }
  }

  return problems.length === 0 ? ok(input as unknown as HoldingsMapping) : bad(problems);
}

export function validateFundReport(input: unknown): ValidationResult<FundReport> {
  const problems: Problem[] = [];
  if (!isObject(input)) {
    return bad([
      {
        path: '',
        message: 'That file is not a report from this page. Look for the one you downloaded, ending in .json.',
      },
    ]);
  }

  checkSchemaVersion(input['schema_version'], 'schema_version', problems);
  requireString(input['generated_at'], 'generated_at', problems);

  const fund = input['fund'];
  if (!isObject(fund)) {
    problems.push({ path: 'fund', message: 'fund is required.' });
  } else {
    requireDate(fund['as_of'], 'fund.as_of', problems);
  }

  const benchmark = input['benchmark'];
  if (!isObject(benchmark)) {
    problems.push({ path: 'benchmark', message: 'benchmark is required.' });
  } else {
    requireString(benchmark['id'], 'benchmark.id', problems);
    requireString(benchmark['name'], 'benchmark.name', problems);
    requireDate(benchmark['as_of'], 'benchmark.as_of', problems);
    requireString(benchmark['source_note'], 'benchmark.source_note', problems);
  }

  // SF-13: this is the field questions 5-7 read. A report without it is not a
  // report this page can compare against, however well-formed the rest is.
  const holdings = input['holdings'];
  if (!Array.isArray(holdings)) {
    problems.push({
      path: 'holdings',
      message: 'This report does not list the fund’s holdings, so there is nothing to compare against.',
    });
  } else {
    holdings.forEach((h, i) => {
      if (!isObject(h)) {
        problems.push({ path: `holdings[${i}]`, message: 'Each holding must be an object.' });
        return;
      }
      requireString(h['ticker'], `holdings[${i}].ticker`, problems);
      requireNumber(h['weight_raw'], `holdings[${i}].weight_raw`, problems);
      requireNumber(h['weight_normalised'], `holdings[${i}].weight_normalised`, problems);
    });
  }

  if (!isObject(input['comparison'])) {
    problems.push({ path: 'comparison', message: 'comparison is required.' });
  }
  if (!Array.isArray(input['excluded'])) {
    problems.push({ path: 'excluded', message: 'excluded is required, even when it is empty.' });
  }
  if (!Array.isArray(input['blockers'])) {
    problems.push({ path: 'blockers', message: 'blockers is required, even when it is empty.' });
  }

  return problems.length === 0 ? ok(input as unknown as FundReport) : bad(problems);
}

/** Parse and validate in one step. A malformed paste is an ordinary outcome. */
export function parseFundReport(text: string): ValidationResult<FundReport> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return bad([{ path: '', message: `That file is not readable as JSON: ${(e as Error).message}` }]);
  }
  return validateFundReport(parsed);
}
