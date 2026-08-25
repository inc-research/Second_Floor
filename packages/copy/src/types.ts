// SPDX-License-Identifier: MIT

/**
 * The deck typing.
 *
 * `Deck` is a record over every section, so adding a section without adding its
 * copy fails compilation rather than shipping a blank heading. First Floor's
 * pattern, and the reason its report never has an unexplained figure in it.
 */

/** One voice. The type stays so a second is a data addition, not a refactor. */
export type Voice = 'plain';

/**
 * The sections of the report, plus the three across-time ones.
 *
 * Keys are stable — they appear in the rendered anchor links. `membership`
 * comes first among the findings on purpose: a name only some of the funds
 * hold is a better question than any difference in weighting, so it leads.
 */
export type SectionKey =
  | 'overview'
  | 'membership'
  | 'deviations'
  | 'matrix'
  | 'fund_summary'
  | 'focus'
  | 'excluded'
  | 'diagnostics'
  | 'removed'
  | 'added'
  | 'moved';

export interface Section {
  /**
   * The heading, written as the question the reader is asking, in their words.
   * Not a technical label.
   */
  title: string;
  /**
   * What this section is and how the number was arrived at. Mechanism, never a
   * verdict.
   */
  mechanism: string;
  /** What would make this section come out differently. */
  whatWouldChangeIt: string;
  /** Printed instead of the figures when a blocker fires. Required (INV-2). */
  whenAbsent: string;
}

export type Deck = Record<SectionKey, Section>;
