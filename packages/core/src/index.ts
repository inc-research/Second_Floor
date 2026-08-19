// SPDX-License-Identifier: MIT

/**
 * Second Floor core — pure functions for comparing a fund's holdings against a
 * benchmark index.
 *
 * No I/O, no network, no DOM. Every surface consumes this package; there is one
 * implementation and it is this one.
 *
 * The seven questions it answers are frozen (SF-01), and each has an exact
 * answer computable from two lists of tickers and weights. No market data, no
 * history, no assumptions.
 */

// The contract.
export {
  SCHEMA_VERSION,
  type Benchmark,
  type BenchmarkConstituent,
  type Comparison,
  type ComparisonTotals,
  type ExcludedRow,
  type ExclusionReason,
  type ExclusiveHolding,
  type FormatSignature,
  type FundReport,
  type HoldingsMapping,
  type ReportHolding,
  type Right,
  type SharedHolding,
  type WeightUnit,
} from './schema/types.ts';

export {
  checkSchemaVersion,
  parseFundReport,
  validateBenchmark,
  validateFundReport,
  validateHoldingsMapping,
  type Problem,
  type ValidationResult,
} from './schema/validate.ts';

// The blocker model behind INV-2.
export {
  BLOCKERS,
  blocked,
  explain,
  isMeasured,
  measured,
  type Blocker,
  type BlockerCode,
  type Measured,
} from './diagnostics.ts';

// §5.1 — the join key, and the only join key.
export { canonicalTicker, isUsableTicker } from './tickers.ts';

// §5.2 — benchmark snapshots. The bundled ones arrive through the generated
// module, because the core reads no files (FF D-36).
export {
  benchmarkNames,
  benchmarkWeights,
  buildBenchmark,
  parseSlickchartsTable,
  type BenchmarkManifestEntry,
  type ParseBenchmarkResult,
} from './benchmarks.ts';
export { BENCHMARKS, BENCHMARK_CHOICES, benchmarkById } from './benchmarks.generated.ts';

// §5.3, §5.4 — reading a holdings file. One generic reader plus mapping data,
// never one reader per issuer (FF D-17).
export {
  detectWeightUnit,
  foldHoldings,
  rawWeightSum,
  readHoldings,
  rowsBalance,
  type Holding,
  type HoldingsFile,
  type ReadHoldingsOptions,
} from './holdings.ts';
export { SHIPPED_MAPPINGS } from './mappings.generated.ts';
export { RECOGNITION_THRESHOLD, recogniseFormat, type Recognition } from './recognise.ts';

// §5.5 — the four questions.
export {
  benchmarkOnlyWeight,
  compare,
  fundOnlyWeight,
  normaliseWeights,
  sharedWeightInBenchmark,
  sharedWeightInFund,
  type CompareInput,
  type CompareResult,
} from './compare.ts';

// §5.6 — the three questions across time.
export {
  compareReports,
  daysBetween,
  schemaCompatible,
  type LongitudinalComparison,
  type LongitudinalResult,
  type WeightAt,
  type WeightMove,
} from './longitudinal.ts';

// Report assembly. Assembles, and renders nothing (INV-5).
export {
  assumptionsFor,
  buildReport,
  roundedPercent,
  type AssembledReport,
  type AssumptionLine,
  type BuildReportInput,
} from './report.ts';

// The CSV reader, vendored from First Floor (SF-17).
export { parseCsv, parseNumber, type CsvOptions, type CsvTable } from './adapters/csv.ts';

// The spreadsheet reader, for the issuers that publish nothing else. The one
// asynchronous thing in the core, because decompression is; it turns bytes into
// CSV text and everything past it is unchanged and unaware.
export {
  XlsxError,
  looksLikeXlsx,
  readXlsx,
  xlsxToCsv,
  type XlsxSheet,
} from './adapters/xlsx.ts';

// Exact summation. Summing 4,700 weights naively is a determinism defect
// (FF D-33).
export { fsum, fsumBy } from './sum.ts';
