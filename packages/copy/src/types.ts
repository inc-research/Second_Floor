// SPDX-License-Identifier: MIT

/**
 * The deck typing.
 *
 * `Deck` is a record over every question, so adding a question without adding
 * its copy fails compilation rather than shipping a blank section. First Floor's
 * pattern, and the reason its report never has an unexplained figure in it.
 */

/** One voice at v1 (SF-20). The type stays so a second is a data addition. */
export type Voice = 'plain';

/**
 * The seven questions (SF-01), plus the two framing sections every report
 * carries. Keys are stable — they appear in the rendered anchor links.
 */
export type SectionKey =
  | 'overview'
  | 'fund_only'
  | 'benchmark_only'
  | 'shared'
  | 'weight_differences'
  | 'removed'
  | 'added'
  | 'moved'
  | 'excluded';

export interface Section {
  /**
   * The heading, written as the question the reader is asking, in their words.
   * Not a technical label (§8).
   */
  title: string;
  /**
   * What this section is and how the number was arrived at. Mechanism, never a
   * verdict (§7).
   */
  mechanism: string;
  /** What would make this section come out differently. */
  whatWouldChangeIt: string;
  /** Printed instead of the figures when a blocker fires. Required (INV-2). */
  whenAbsent: string;
}

export type Deck = Record<SectionKey, Section>;
