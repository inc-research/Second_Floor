// SPDX-License-Identifier: MIT

/**
 * What the page is allowed to touch.
 *
 * Views import from here rather than from the packages directly, so the surface
 * the interface has access to is a list somebody can read in one screen. It is
 * also where a view is stopped from reaching into the core and computing
 * something: the page renders the report, it does not produce it (INV-5).
 */

export {
  buildReport,
  largestDeviations,
  loadFund,
  looksLikeXlsx,
  parseConsensusReport,
  compareReports,
  bundleFilename,
  bundleZip,
  XlsxError,
  xlsxToCsv,
  type AssumptionLine,
  type Blocker,
  type ConsensusReport,
  type ConsensusResult,
  type Deviation,
  type ExcludedRow,
  type ExclusionReason,
  type FundSummary,
  type LoadedFund,
  type LongitudinalComparison,
  type MembershipException,
  type TickerConsensus,
  type Verdict,
  type Warning,
  type WeightBasis,
} from '@second-floor/core';

export {
  bp,
  pct,
  plainDeck,
  points,
  readableReason,
  readableVerdict,
  renderLongitudinal,
  renderReport,
  shortVerdict,
  type Section,
  type SectionKey,
} from '@second-floor/copy';
