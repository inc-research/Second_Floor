// SPDX-License-Identifier: MIT

/**
 * Everything the views take from the two packages, in one place.
 *
 * The views import from here rather than reaching across into `@second-floor/core`
 * and `@second-floor/copy` individually, so what the page is allowed to touch is
 * a list somebody can read, and so a view cannot quietly start computing
 * something the core should own (INV-5).
 */

export {
  BENCHMARK_CHOICES,
  SHIPPED_MAPPINGS,
  XlsxError,
  benchmarkById,
  benchmarkOnlyWeight,
  looksLikeXlsx,
  xlsxToCsv,
  fundOnlyWeight,
  sharedWeightInBenchmark,
  sharedWeightInFund,
  type AssumptionLine,
  type Blocker,
  type Comparison,
  type FundReport,
  type HoldingsMapping,
  type LongitudinalComparison,
  type Recognition,
} from '@second-floor/core';

export {
  pct,
  points,
  plainDeck,
  readableReason as readableExclusion,
  renderLongitudinal,
  renderReport,
} from '@second-floor/copy';
