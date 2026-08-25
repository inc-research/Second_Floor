// SPDX-License-Identifier: MIT

/**
 * The copy deck. One voice, plain.
 *
 * The `Deck` typing fails compilation when a question has no copy, so a section
 * cannot ship blank. The banned-word lint fails the build when a sentence turns
 * a measurement into a verdict.
 */

export { plainDeck } from './plain.ts';
export {
  BANNED_WORDS,
  BANNED_FROM_FIRST_FLOOR,
  BANNED_IN_SECOND_FLOOR,
  TYPOGRAPHY_PATTERNS,
} from './banned.ts';
export {
  bp,
  deckFor,
  pct,
  points,
  pointsToBp,
  readableReason,
  readableVerdict,
  renderLongitudinal,
  renderReport,
  shortVerdict,
} from './render.ts';
export type { Deck, Section, SectionKey, Voice } from './types.ts';
export { lintDeep, lintText, formatFindings, type LintFinding } from './lint.ts';
// The lint that runs over Second Floor's own deck: same machinery, whole list.
// The vendored one above matches First Floor's eight words only.
export { lintDeckDeep, lintDeckText, lintTypography } from './lintDeck.ts';
