// SPDX-License-Identifier: MIT
//
// Adapted from First Floor: packages/core/src/diagnostics.ts
//
// The Blocker / Measured<T> model is First Floor's, carried over unchanged in
// shape. The BLOCKERS constant is Second Floor's own, because the things that
// can go missing here are different things (AGENTS.md §5.7).
//
// Not byte-checked by scripts/check-vendored.mjs — under SF-17 a module that
// needed changing is a Second Floor module, and stops claiming verbatim
// provenance rather than quietly diverging under a header that says otherwise.

/**
 * INV-2: a missing input blocks its metric and names a remedy. Nothing is
 * defaulted quietly.
 *
 * The rule this enforces is that a zero and an unknown are opposite claims. A
 * weight difference of 0.00 means "the fund and the index hold this name at the
 * same weight"; a weight difference that could not be computed means nothing at
 * all, and printing it as 0.00 asserts the first while knowing the second.
 */

export type BlockerCode =
  | 'no_weight_column'
  | 'no_ticker_column'
  | 'no_equity_rows'
  | 'zero_weight_sum'
  | 'unrecognised_format'
  | 'benchmark_unavailable'
  | 'report_version_mismatch'
  | 'benchmark_mismatch';

export interface Blocker {
  code: BlockerCode;
  /** What is missing, in the report's own voice. */
  message: string;
  /**
   * What the reader could do about it. Required, not optional (SF-15): a
   * blocker with no remedy is a dead end, and "what would make this different"
   * is the half a hurried implementation drops and the half a non-specialist
   * needs.
   */
  remedy: string;
  /** Tickers, column names or filenames the blocker attaches to, when specific. */
  subjects?: string[];
}

/** A quantity that is either measured or explicitly absent, never silently defaulted. */
export type Measured<T> =
  | { value: T; blockers: readonly [] }
  | { value: null; blockers: readonly [Blocker, ...Blocker[]] };

export function measured<T>(value: T): Measured<T> {
  return { value, blockers: [] };
}

export function blocked<T>(first: Blocker, ...rest: Blocker[]): Measured<T> {
  return { value: null, blockers: [first, ...rest] };
}

export function isMeasured<T>(m: Measured<T>): m is { value: T; blockers: readonly [] } {
  return m.value !== null;
}

/** The sentence a renderer prints in place of the figure — cause and remedy together. */
export function explain(blockers: readonly Blocker[]): string {
  return blockers.map((b) => `${b.message} ${b.remedy}`).join(' ');
}

export const BLOCKERS = {
  noWeightColumn: (): Blocker => ({
    code: 'no_weight_column',
    message: 'No column in this file was read as the percentage each holding makes up of the fund.',
    remedy: 'Open the column mapper and point at the column holding those percentages — it is often called “Weight”, “% of Net Assets” or “Weightings”.',
  }),

  noTickerColumn: (): Blocker => ({
    code: 'no_ticker_column',
    message: 'No column in this file was read as the ticker symbol.',
    remedy: 'Open the column mapper and point at the column holding the symbols, such as NVDA or AAPL.',
  }),

  noEquityRows: (excluded: number): Blocker => ({
    code: 'no_equity_rows',
    message:
      excluded === 0
        ? 'This file has no rows in it.'
        : `None of the ${excluded} rows in this file is a share in a company. They are options, cash, or other holdings.`,
    remedy:
      'Some funds hold their shares indirectly, through another fund. If that is the case here, the holdings file for that inner fund is the one to compare — this page reads one file at a time and does not open a fund held inside a fund.',
  }),

  zeroWeightSum: (): Blocker => ({
    code: 'zero_weight_sum',
    message: 'The percentages in this file add up to zero, so there is nothing to compare in proportion.',
    remedy: 'Check that the mapped weight column is the right one; a column of blanks or zeros reads this way.',
  }),

  unrecognisedFormat: (filename?: string): Blocker => ({
    code: 'unrecognised_format',
    message: filename
      ? `The layout of ${filename} did not match any of the file formats this page already knows.`
      : 'The layout of this file did not match any of the file formats this page already knows.',
    remedy: 'Use the column mapper to say which column is which. It takes a minute, and you can save what you set so the next file from the same company is read straight away.',
    ...(filename !== undefined ? { subjects: [filename] } : {}),
  }),

  benchmarkUnavailable: (id: string, available: string[]): Blocker => ({
    code: 'benchmark_unavailable',
    message: `The benchmark “${id}” is not one of the ones included with this page.`,
    remedy: `Choose one of the benchmarks included: ${available.join(', ')}.`,
    subjects: [id],
  }),

  reportVersionMismatch: (found: string, expected: string): Blocker => ({
    code: 'report_version_mismatch',
    message: `That saved report was made by version ${found} of this page, and this is version ${expected}. The two do not line up field for field.`,
    remedy: 'Run the older holdings file through this page again to make a fresh report, then compare the two.',
  }),

  benchmarkMismatch: (previous: string, current: string): Blocker => ({
    code: 'benchmark_mismatch',
    message: `The saved report was compared against ${previous}, and this one against ${current}. Comparing them would mix two different questions.`,
    remedy: `Re-run this fund against ${previous} to compare like with like.`,
    subjects: [previous, current],
  }),
} as const;
