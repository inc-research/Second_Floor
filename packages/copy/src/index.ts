// SPDX-License-Identifier: MIT

/**
 * The copy deck. One voice, plain, at v1 (SF-20).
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
  deckFor,
  pct,
  points,
  readableReason,
  renderLongitudinal,
  renderReport,
} from './render.ts';
export type { Deck, Section, SectionKey, Voice } from './types.ts';
export { lintDeep, lintText, formatFindings, type LintFinding } from './lint.ts';
