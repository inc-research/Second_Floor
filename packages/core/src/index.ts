// SPDX-License-Identifier: MIT

/**
 * Second Floor core — pure functions for measuring a set of funds against
 * itself.
 *
 * No I/O, no network, no DOM, and one asynchronous function: reading a
 * spreadsheet, because decompression is asynchronous. Every surface consumes
 * this package; there is one implementation and it is this one.
 */

// The contract.
export {
  SCHEMA_VERSION,
  type ConsensusReport,
  type ConsensusRow,
  type ConsensusTotals,
  type DateAlignmentPair,
  type ExcludedRow,
  type ExclusionReason,
  type FormatSignature,
  type FundSummary,
  type HoldingsMapping,
  type MembershipException,
  type ResolvedBasis,
  type Right,
  type TickerConsensus,
  type TickerRemap,
  type Verdict,
  type Warning,
  type WeightBasis,
  type WeightUnit,
} from './schema/types.ts';

export {
  checkSchemaVersion,
  parseConsensusReport,
  schemaCompatible,
  validateConsensusReport,
  validateHoldingsMapping,
  type Problem,
  type ValidationResult,
} from './schema/validate.ts';

// The blocker and warning models behind INV-2.
export { BLOCKERS, WARNINGS, explain, type Blocker, type BlockerCode } from './diagnostics.ts';

// The join key, and the reading rule that precedes it.
export {
  canonicalTicker,
  isReadableIdentifier,
  isUsableTicker,
  normaliseTicker,
  squashTicker,
  stripExchangeSuffix,
} from './tickers.ts';

// Reading a file: no header assumption, then find the table.
export {
  CANDIDATE_DELIMITERS,
  detectDelimiter,
  gridToCsv,
  populatedCells,
  toGrid,
  type Grid,
} from './grid.ts';
export { recoverVerticalPaste, type VerticalRecovery } from './verticalPaste.ts';
export {
  AMBIGUOUS_PLACEHOLDERS,
  CASH_LIKE,
  NAME_ALIASES,
  SHARES_ALIASES,
  TICKER_ALIASES,
  VALUE_ALIASES,
  WEIGHT_ALIASES,
  matchesAlias,
  normaliseCell,
  pickColumn,
} from './aliases.ts';
export {
  DETECTED_MAPPING_NAME,
  detectAsOf,
  detectFormat,
  findBlocks,
  locateHeader,
  parseDateText,
  scoreHeaderRow,
  type DetectedFormat,
  type HeaderCandidate,
  type TableBlock,
} from './detect.ts';
export {
  DECIMALS_SAMPLE,
  looksNumeric,
  modalDecimals,
  parseValue,
  resolutionFloorBp,
} from './numbers.ts';
export { NON_EQUITY_PATTERNS, classifyNonEquity } from './classify.ts';

// The holdings reader, and the issuer mappings that refine it.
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

// One fund, loaded end to end.
export { loadFund, mergeMappings, type LoadFundOptions, type LoadedFund } from './fundset.ts';

// Matching one security across issuers.
export {
  applyAlignment,
  buildAlignment,
  type Alignment,
  type AlignmentInput,
} from './matching.ts';

// The engine.
export {
  MIN_TOLERANCE_BP,
  buildConsensus,
  checkDateAlignment,
  largestDeviations,
  type ConsensusInput,
  type ConsensusResult,
  type Deviation,
} from './consensus.ts';

// Report assembly. Assembles, and renders nothing (INV-5).
export {
  assumptionsFor,
  buildReport,
  type AssembledReport,
  type AssumptionLine,
  type BuildReportInput,
} from './consensusReport.ts';

// The downloadable bundle: the oracle's dated folder of CSVs, as one zip.
export {
  bundleFilename,
  bundleFiles,
  bundleZip,
  crc32,
  readMeFirst,
  stamp,
  toCsv,
  zip,
  type BundleEntry,
} from './bundle.ts';

// The same funds, a quarter apart.
export {
  compareReports,
  daysBetween,
  type FundChanges,
  type LongitudinalComparison,
  type LongitudinalResult,
  type WeightAt,
  type WeightMove,
} from './longitudinal.ts';

// The CSV reader, vendored from First Floor (SF-17).
export { parseCsv, parseNumber, type CsvOptions, type CsvTable } from './adapters/csv.ts';

// The spreadsheet reader, for the issuers that publish nothing else.
export {
  XlsxError,
  looksLikeXlsx,
  readXlsx,
  xlsxToCsv,
  type XlsxSheet,
} from './adapters/xlsx.ts';

// Exact summation. Summing thousands of weights naively is a determinism
// defect (FF D-33).
export { fsum, fsumBy } from './sum.ts';
