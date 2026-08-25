// SPDX-License-Identifier: MIT

/**
 * Blockers and warnings (INV-2, SF-15).
 *
 * Adapted from First Floor's `diagnostics.ts` — the `Blocker` shape is theirs,
 * the contents are Second Floor's, and this file deliberately does not claim
 * verbatim provenance because it was changed (SF-17). It is not in
 * `check-vendored.mjs`'s map for that reason.
 *
 * Two models, and the difference between them is the whole point:
 *
 * - A **blocker** means a figure cannot be produced. It names what would make
 *   it produceable. `remedy` is required, not optional, because "what would
 *   make this different" is the half a hurried implementation drops and the
 *   half a non-specialist needs.
 * - A **warning** means the figure was produced and something about it needs
 *   saying. The report still runs. Mixing weight bases across funds is the
 *   specification's own example: a fund measured to two decimal places and a
 *   fund measured at full precision are not on the same ruler, and the reader
 *   should see that said, not be refused a report over it.
 */

import type { Warning } from './schema/types.ts';

export type BlockerCode =
  | 'no_header_row'
  | 'no_ticker_column'
  | 'no_weight_column'
  | 'no_equity_rows'
  | 'zero_weight_sum'
  | 'too_few_funds'
  | 'duplicate_fund'
  | 'report_version_mismatch'
  | 'fund_set_mismatch';

export interface Blocker {
  code: BlockerCode;
  message: string;
  /** Required (SF-15). A blocker with no remedy is a dead end. */
  remedy: string;
  subjects?: string[];
}

export function explain(blockers: readonly Blocker[]): string {
  return blockers.map((b) => `${b.message} ${b.remedy}`).join(' ');
}

/**
 * The blockers, as factories.
 *
 * Every message and remedy is finished English in the report's own voice. It
 * lives here rather than in `packages/copy` because a blocker is produced at
 * the point of failure and must travel with the data that failed — a renderer
 * that had to look up the words could render a figure without them.
 */
export const BLOCKERS = {
  noHeaderRow: (filename?: string): Blocker => ({
    code: 'no_header_row',
    message:
      filename === undefined
        ? 'No row in this file looks like the top of a holdings table.'
        : `No row in ${filename} looks like the top of a holdings table.`,
    remedy:
      'A holdings table has a row naming its columns, with one of them holding the symbols and another the weights or the market values. If this file is a PDF or a picture of a table rather than a data file, look on the fund’s page for a Download or Export button instead.',
    ...(filename !== undefined ? { subjects: [filename] } : {}),
  }),

  noTickerColumn: (): Blocker => ({
    code: 'no_ticker_column',
    message: 'No column in this file holds the symbols.',
    remedy:
      'Say which column holds the symbols — the short codes like AAPL or BRK.B, one per holding.',
  }),

  noWeightColumn: (): Blocker => ({
    code: 'no_weight_column',
    message:
      'No column in this file holds either the percentages or the market values.',
    remedy:
      'Say which column holds each holding’s share of the fund, or which holds what each holding is worth. Either one is enough.',
  }),

  noEquityRows: (excluded: number): Blocker => ({
    code: 'no_equity_rows',
    message:
      excluded === 0
        ? 'No row in this file could be read as a holding.'
        : `Every one of the ${excluded} rows read was set aside as something other than a share — cash, a future, an option, or a line that is not a holding at all.`,
    remedy:
      'Check that this is the full holdings file rather than a summary. A fund that reaches the market through another fund holds one thing, and this app does not open the second fund.',
  }),

  zeroWeightSum: (): Blocker => ({
    code: 'zero_weight_sum',
    message: 'The weights in this file add up to nothing.',
    remedy:
      'Check that the right column was read as the weight. A column of dashes or of zeroes cannot be scaled to add to 100%.',
  }),

  tooFewFunds: (given: number): Blocker => ({
    code: 'too_few_funds',
    message:
      given === 0
        ? 'No funds have been added yet.'
        : 'Only one fund has been added, and one fund has nothing to be compared with.',
    remedy:
      'Add at least one more holdings file. Two funds will work; three or more says more, because with only two, every difference is just the gap between the pair.',
  }),

  duplicateFund: (id: string): Blocker => ({
    code: 'duplicate_fund',
    message: `Two of the funds added are both called ${id}.`,
    remedy:
      'Give one of them a different name, or remove it. Each fund needs its own name so the report can say which is which.',
    subjects: [id],
  }),

  reportVersionMismatch: (found: string, expected: string): Blocker => ({
    code: 'report_version_mismatch',
    message: `That saved report was written by a different version of this app (${found}, against ${expected}).`,
    remedy:
      'Run the same holdings files through this version and save a fresh report. The two cannot be lined up, and guessing at the difference would put wrong numbers next to right ones.',
  }),

  fundSetMismatch: (missing: readonly string[]): Blocker => ({
    code: 'fund_set_mismatch',
    message: `The saved report and this one do not cover the same funds — ${missing.join(', ')} appears in one and not the other.`,
    remedy:
      'Compare a saved report against a run of the same funds. A fund that is in one report and not the other has nothing to be compared with, and the rest would be measured against a different group.',
    subjects: [...missing],
  }),
} as const;

/**
 * The warnings, as factories.
 *
 * Each one states what was observed and why it matters, and none of them says
 * what the reader should do about it — that is a judgement the app does not
 * make (SF-04).
 */
export const WARNINGS = {
  mixedBases: (marketValue: readonly string[], disclosed: readonly string[]): Warning => ({
    code: 'mixed_bases',
    message: `The weights for ${marketValue.join(', ')} were worked out from what each holding is worth, which carries full precision. The weights for ${disclosed.join(', ')} are the percentages those funds published, which are rounded. Small differences between the two groups may be the rounding rather than the funds.`,
    subjects: [...marketValue, ...disclosed],
  }),

  dateSpread: (days: number, earliest: string, latest: string): Warning => ({
    code: 'date_spread',
    message: `These files are from ${days} days apart (${earliest} to ${latest}). Prices moved in between, so some of the difference between the funds is that movement rather than what they chose to hold.`,
    subjects: [earliest, latest],
  }),

  dateUnknown: (fundId: string): Warning => ({
    code: 'date_unknown',
    message: `${fundId}’s file does not say what day it is from, and no date was given for it. There is no way to tell whether it lines up with the others.`,
    subjects: [fundId],
  }),

  priceMismatch: (
    a: string,
    b: string,
    agree: number,
    names: number,
    gap: number,
  ): Warning => ({
    code: 'price_mismatch',
    message: `${a} and ${b} imply different prices for the same shares — only ${agree.toFixed(1)}% of the ${names} names they both hold agree, and the typical gap is ${gap >= 0 ? '+' : '−'}${Math.abs(gap).toFixed(2)}%. A share has one price at one close, so these two files are not from the same day whatever they are labelled.`,
    subjects: [a, b],
  }),

  priceCheckUnavailable: (): Warning => ({
    code: 'price_check_unavailable',
    message:
      'Fewer than two of these files give both a share count and a market value, so the day each file is from could not be checked against the others. The dates are taken from what the files say.',
  }),

  extraBlocks: (fundId: string, used: number, others: readonly string[]): Warning => ({
    code: 'extra_blocks',
    message: `${fundId}’s file holds more than one table. The one starting at row ${used + 1} was used, and these were not: ${others.join(', ')}.`,
    subjects: [fundId],
  }),

  excludedRows: (fundId: string, rows: number, weight: number, byReason: string): Warning => ({
    code: 'excluded_rows',
    message: `${fundId}: ${rows} ${rows === 1 ? 'row was' : 'rows were'} set aside before the weights were scaled, together ${weight.toFixed(4)}% of the fund (${byReason}). They are listed in full under what was set aside.`,
    subjects: [fundId],
  }),

  weightSumOff: (fundId: string, sum: number): Warning => ({
    code: 'weight_sum_off',
    message: `${fundId}’s weights add up to ${sum.toFixed(2)}% before scaling, where about 100% was expected. Worth checking that the right column was read as the weight.`,
    subjects: [fundId],
  }),

  ambiguousSquash: (forms: readonly string[]): Warning => ({
    code: 'ambiguous_squash',
    message: `These symbols differ only in how the share class is punctuated and could not be matched with certainty, so they were left as they are: ${forms.join(', ')}. Treating them as one holding when they are two would be a worse mistake than leaving them apart.`,
    subjects: [...forms],
  }),

  remapped: (count: number, funds: readonly string[], examples: string): Warning => ({
    code: 'remapped',
    message: `${count} ${count === 1 ? 'symbol' : 'symbols'} across ${funds.join(', ')} matched only after ignoring how the share class is punctuated (${examples}). Worth checking these are the same holding.`,
    subjects: [...funds],
  }),

  twoFundsOnly: (): Warning => ({
    code: 'two_funds_only',
    message:
      'With two funds, the group is just the pair. Every figure below is one fund measured against the other, split between them, so neither has an opinion the other does not. A third fund gives the group something to say.',
  }),

  focusUnmatched: (unknown: readonly string[]): Warning => ({
    code: 'focus_unmatched',
    message: `None of the funds hold ${unknown.join(', ')}, so ${unknown.length === 1 ? 'it is' : 'they are'} left out of the focused view.`,
    subjects: [...unknown],
  }),
} as const;
