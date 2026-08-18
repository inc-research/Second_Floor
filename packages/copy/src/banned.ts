// SPDX-License-Identifier: MIT

/**
 * The banned-word list (AGENTS.md §7, SF-04).
 *
 * First Floor's list bans the words that turn a measurement into a promise.
 * Second Floor keeps all of them and adds the ones that turn a weight
 * difference into a verdict, which is this app's version of the same failure.
 *
 * The matching machinery is the vendored `lint.ts`; only the list lives here,
 * because extending the list is a Second Floor change and the vendored file is
 * not edited in place (SF-17).
 */

/** First Floor's, unchanged: a measurement is not a forecast or a promise. */
export const BANNED_FROM_FIRST_FLOOR = [
  'protect',
  'protected',
  'safe',
  'guarantee',
  'guaranteed',
  'should',
  'will',
  'ensures',
] as const;

/**
 * Second Floor's additions: a weight difference is an observation.
 *
 * Several of these are perfectly good technical terms, and that is exactly why
 * they are banned. "Overweight" is the standard word for holding more of
 * something than the index does, and to a specialist it is neutral. To the
 * reader this app is built for it sounds like a diagnosis. "Concentrated" reads
 * as a warning and "diversified" reads as an endorsement, when both are just
 * descriptions of a number the report has already printed.
 *
 * The replacement is always the number: "8.59% against 7.62% in the index."
 */
export const BANNED_IN_SECOND_FLOOR = [
  'overweight',
  'underweight',
  'overexposed',
  'underexposed',
  'concentrated',
  'diversified',
  'risky',
  'safer',
  'better',
  'worse',
  'outperform',
  'underperform',
  'outperforms',
  'underperforms',
  'recommend',
  'recommended',
  'avoid',
] as const;

export const BANNED_WORDS: readonly string[] = [
  ...BANNED_FROM_FIRST_FLOOR,
  ...BANNED_IN_SECOND_FLOOR,
];

/**
 * Straight quotes and apostrophes, which the deck must not contain (§7).
 *
 * The deck's strings are single-quoted, so a straight apostrophe would close
 * the string and break the build — but a straight double quote would not, and
 * this catches that half.
 */
export const TYPOGRAPHY_PATTERNS: readonly (readonly [string, RegExp])[] = [
  ['straight apostrophe', /'/],
  ['straight double quote', /"/],
];
