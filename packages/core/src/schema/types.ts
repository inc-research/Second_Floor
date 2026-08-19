// SPDX-License-Identifier: MIT

/**
 * The three documents (AGENTS.md §4), as TypeScript.
 *
 * The JSON Schemas in `schemas/` are the published contract; these types mirror
 * them. A test regenerates and compares, so drift is caught rather than
 * remembered (FF D-36's pattern).
 */

/** Bumped on any breaking change. Compatibility is checked on the MINOR below 1.0 (SF-14). */
export const SCHEMA_VERSION = '0.1.0';

/**
 * Option right. Second Floor never prices an option — this exists because the
 * vendored `adapters/optionNames.ts` imports it, and that file is verbatim
 * (SF-17). Options are recognised here only so they can be excluded (§5.3).
 */
export type Right = 'call' | 'put';

// ---------------------------------------------------------------------------
// benchmark
// ---------------------------------------------------------------------------

export interface BenchmarkConstituent {
  /** Canonical form, per §5.1. */
  ticker: string;
  /** Display only. Never a join key (§5.1). */
  name?: string;
  /** As published, in percent. */
  weight: number;
  rank?: number;
}

export interface Benchmark {
  schema_version: string;
  id: string;
  name: string;
  /**
   * The date the snapshot was transcribed, asserted by the maintainer in the
   * manifest (SF-23). Not an index effective date — the source publishes
   * neither, and `source_note` must not imply otherwise.
   */
  as_of: string;
  /** Required. What this snapshot is and is not (SF-05, SF-07). */
  source_note: string;
  constituents: BenchmarkConstituent[];
}

// ---------------------------------------------------------------------------
// holdings_mapping
// ---------------------------------------------------------------------------

export type WeightUnit = 'percent' | 'fraction';

/** How a file announces which format it is, so a mapping can be offered for it (FF D-41). */
export interface FormatSignature {
  /** Regular-expression source matched against the file name. Never sufficient alone. */
  filename?: string;
  /** Header cells that must be present. Matched with punctuation and spacing ignored. */
  headers: string[];
  /** Strings expected somewhere above the header row. */
  preamble?: string[];
}

/**
 * A saved column mapping. Much smaller than First Floor's `ColumnMapping`: no
 * option fields, no expiry conventions, no multiplier. Second Floor reads a
 * ticker and a weight (SF-11).
 *
 * This is *data* (SF-07). Supporting another issuer is a JSON file in
 * `examples/`, never a branch.
 */
export interface HoldingsMapping {
  schema_version: string;
  name: string;
  delimiter?: string;
  header_row?: number;
  /** Column whose value separates one fund from another, if the file mixes them. */
  account_column?: string;
  match?: FormatSignature;
  columns: {
    ticker: string;
    name?: string;
    weight: string;
    /** Used to tell shares from options from cash, where the file says (§5.3). */
    asset_class?: string;
    market_value?: string;
  };
  /** Omit to detect from the values (§5.4). */
  weight_unit?: WeightUnit;
  /**
   * Values of the asset-class column meaning each row kind. Checked in the
   * order option → cash → equity, because `EQUITY CALL OPTION` contains
   * `EQUITY` (§5.3).
   */
  option_markers?: string[];
  cash_markers?: string[];
  equity_markers?: string[];
  /**
   * Recognise non-equity rows from the identifier's shape, for files with no
   * asset-class column at all. A named strategy the mapping switches on, never
   * a per-issuer branch (FF D-17).
   */
  shape_heuristics?: boolean;
  /**
   * Exchange codes to drop from the end of a ticker before §5.1 canonicalises
   * it, given without the separating space: `["US", "U"]`.
   *
   * §5.1 says exchange suffixes pass through untouched, and for `100 HK` and
   * `285A JP` that is right — they are foreign listings, and never matching a US
   * benchmark is the correct answer. This is the case §5.1 did not have in front
   * of it: a file that appends a code to *every* domestic ticker, which says
   * something about the file's convention rather than about the securities.
   * Dimensional writes 1,927 of DXUV's 2,037 rows as `DG US`; read literally, a
   * US value fund overlaps the S&P 500 on five names and 3.12% of its weight.
   *
   * Opt-in per mapping, counted, and disclosed on the result — never a default.
   */
  ticker_exchange_suffixes?: string[];
}

// ---------------------------------------------------------------------------
// fund_report — the primary artifact (SF-13)
// ---------------------------------------------------------------------------

export interface ReportHolding {
  ticker: string;
  name?: string;
  /** As the file stated it, in percent. Not clamped, not absolutised (§5.4). */
  weight_raw: number;
  /** Scaled so the compared rows sum to 1 (§5.4). */
  weight_normalised: number;
}

export type ExclusionReason =
  | 'option'
  | 'cash'
  | 'money_market'
  | 'future'
  | 'currency'
  | 'swap'
  | 'bond'
  | 'no_ticker'
  | 'no_weight'
  | 'other_non_equity'
  /**
   * Not a holding at all — a footer, a disclaimer, a blank spacer. Issuer
   * exports end with them: the JPMorgan file closes with "Holdings are subject
   * to change." and a paragraph of brand boilerplate. Distinguished from an
   * excluded holding because it is not a position the fund took, and counting
   * it as one would overstate what the fund holds outside the comparison.
   */
  | 'not_a_holding';

/** INV-3: every row is compared, or counted and disclosed with a reason. */
export interface ExcludedRow {
  identifier: string;
  name?: string;
  reason: ExclusionReason;
  /** What the file said, so the disclosed total is honest. */
  weight_raw: number | null;
}

export interface SharedHolding {
  ticker: string;
  name?: string;
  weight_fund: number;
  weight_benchmark: number;
  /** `weight_fund − weight_benchmark`, in percentage points (§5.5). */
  difference: number;
}

export interface ExclusiveHolding {
  ticker: string;
  name?: string;
  weight_normalised: number;
}

export interface ComparisonTotals {
  fund_rows_read: number;
  fund_rows_compared: number;
  fund_rows_excluded: number;
  fund_rows_unreadable: number;
  /** The honest signal that normalisation did something (SF-12). */
  fund_weight_sum_raw: number;
  benchmark_weight_sum_raw: number;
  fund_names: number;
  benchmark_names: number;
  shared_names: number;
}

export interface Comparison {
  /** Q1: in the fund, not in the benchmark. */
  fund_only: ExclusiveHolding[];
  /** Q2: in the benchmark, not in the fund. */
  benchmark_only: ExclusiveHolding[];
  /** Q3 and Q4: in both, with the weight difference. */
  shared: SharedHolding[];
  totals: ComparisonTotals;
}

export interface FundReport {
  schema_version: string;
  generated_at: string;
  fund: {
    /** User-supplied, optional, never an input to a computation (FF D-02). */
    label?: string;
    as_of: string;
    source_filename?: string;
    mapping_name?: string;
  };
  benchmark: {
    id: string;
    name: string;
    as_of: string;
    source_note: string;
  };
  /**
   * Every compared holding, with weights. Required, and the field most easily
   * left out: questions 5–7 read the *previous* report's per-ticker weights, so
   * a report carrying only the comparison cannot answer them (SF-13).
   */
  holdings: ReportHolding[];
  comparison: Comparison;
  excluded: ExcludedRow[];
  blockers: import('../diagnostics.ts').Blocker[];
}
