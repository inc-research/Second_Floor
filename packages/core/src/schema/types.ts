// SPDX-License-Identifier: MIT

/**
 * The two documents, as TypeScript.
 *
 * The JSON Schemas in `schemas/` are the published contract; these types mirror
 * them, and a test regenerates and compares so drift is caught rather than
 * remembered.
 *
 * v1 had three documents. `benchmark` is gone with the bundled index snapshots,
 * and `fund_report` is replaced by `consensus_report`, which describes a set of
 * funds rather than one fund against an index.
 */

/**
 * Bumped on any breaking change. Below 1.0 compatibility is checked on the
 * MINOR, because every 0.x document shares major 0 and a major-only check would
 * be vacuous.
 *
 * 0.1.0 was v1's fund report. The bump to 0.2.0 is what makes a saved v1 report
 * refuse to load into v2 with a remedy, rather than being read as a consensus
 * report and producing nonsense.
 */
export const SCHEMA_VERSION = '0.2.0';

/**
 * Option right. Second Floor never prices an option — this exists because the
 * vendored `adapters/optionNames.ts` imports it, and that file is verbatim
 * (SF-17). Options are recognised only so they can be excluded.
 */
export type Right = 'call' | 'put';

// ---------------------------------------------------------------------------
// holdings_mapping — kept, and now also synthesized
// ---------------------------------------------------------------------------

export type WeightUnit = 'percent' | 'fraction';

/** How a file announces which format it is, so a mapping can be offered for it. */
export interface FormatSignature {
  /** Regular-expression source matched against the file name. Never sufficient alone. */
  filename?: string;
  /** Header cells that must be present. Matched with punctuation and spacing ignored. */
  headers: string[];
  /** Strings expected somewhere above the header row. */
  preamble?: string[];
}

/**
 * A column mapping.
 *
 * In v1 every mapping was hand-written, one per issuer. In v2 the primary path
 * synthesizes one from the file's own headings (`detect.ts`), and the
 * hand-written ones are kept as a refinement layer: they carry what detection
 * cannot infer — an asset-class vocabulary, the exchange codes one issuer
 * appends to every domestic ticker, the shape heuristics for a file with no
 * type column at all — and they are merged over the detected mapping when the
 * recogniser identifies the issuer.
 *
 * This is still *data* (SF-07). Supporting another issuer better is a JSON
 * file, never a branch.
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
    /** Used to tell shares from options from cash, where the file says. */
    asset_class?: string;
    market_value?: string;
  };
  /** Omit to detect from the values. */
  weight_unit?: WeightUnit;
  /**
   * Values of the asset-class column meaning each row kind. Checked in the
   * order option → cash → equity, because `EQUITY CALL OPTION` contains
   * `EQUITY`.
   */
  option_markers?: string[];
  cash_markers?: string[];
  equity_markers?: string[];
  /**
   * Recognise non-equity rows from the identifier's shape, for files with no
   * asset-class column at all.
   */
  shape_heuristics?: boolean;
  /**
   * Exchange codes to drop from the end of a ticker before it is normalised,
   * given without the separating space: `["US", "U"]`.
   *
   * Opt-in per mapping, counted, and disclosed on the result — never a default,
   * and never a tool for reaching a match.
   */
  ticker_exchange_suffixes?: string[];
}

// ---------------------------------------------------------------------------
// The exclusion ledger
// ---------------------------------------------------------------------------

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
  /** A footer, a disclaimer, a blank spacer — not a position the fund took. */
  | 'not_a_holding'
  // The reasons the v2 classifier adds. Each names the evidence that found it,
  // so a reader can disagree with a specific test rather than with the filter.
  | 'cash_placeholder_ticker'
  | 'non_symbol_identifier'
  | 'cash_collateral'
  | 'net_other_assets'
  | 'cash_fund'
  | 'cash_equivalent'
  | 'derivative'
  | 'accrual'
  | 'margin'
  | 'contra_line'
  | 'unusable_ticker';

/** Every row is compared, or counted and disclosed with a reason (INV-3). */
export interface ExcludedRow {
  identifier: string;
  name?: string;
  reason: ExclusionReason;
  /** What the file said, so the disclosed total is honest. */
  weight_raw: number | null;
}

// ---------------------------------------------------------------------------
// consensus_report — the primary artifact
// ---------------------------------------------------------------------------

export type WeightBasis = 'auto' | 'market_value' | 'disclosed';

/** Which basis a fund was actually read on. `auto` never appears here. */
export type ResolvedBasis = 'market_value' | 'disclosed';

/**
 * How a fund's weight compares with the group.
 *
 * Deliberately not the specialist words. "Overweight" is the standard term and
 * to a specialist it is neutral; to the reader this app is built for it sounds
 * like a diagnosis, and the app's whole claim is that it measures rather than
 * judges (SF-04). `absent` is kept separate from the three because not holding
 * a name is a membership fact, not a weight of zero.
 */
export type Verdict = 'above' | 'below' | 'in_line' | 'absent';

/**
 * Something worth telling the reader that does not stop the report.
 *
 * The distinction from a blocker is load-bearing. A blocker means a figure
 * cannot be computed and names what would fix it. A warning means the figure is
 * computed and something about it needs saying — the funds are measured on
 * different rulers, the snapshots are from different days, a second table in
 * the file was not used. The specification is explicit that mixing weight bases
 * is a warning and not an error, and the same reasoning covers the rest.
 */
export interface Warning {
  code: string;
  message: string;
  subjects?: string[];
}

/** One fund as it was read, for the per-fund summary and the diagnostics panel. */
export interface FundSummary {
  /** The fund's own ticker, used as the key everywhere. */
  id: string;
  label: string;
  source_filename?: string;
  /** Null when the file gave no date up and none was supplied. */
  as_of: string | null;
  as_of_source: 'stated' | 'labelled' | 'preamble' | 'filename' | 'unknown';
  basis: ResolvedBasis;
  /** The column the weights actually came from. */
  basis_column: string;
  /** Decimal places the issuer published, when weights were disclosed. */
  disclosed_decimals: number | null;
  /** The finest difference this fund could express, in basis points. */
  resolution_floor_bp: number;
  positions: number;
  /** Before renormalisation — the honest signal that scaling did something. */
  raw_weight_sum: number;
  rows_read: number;
  rows_excluded: number;
  excluded_weight: number;
  duplicates_folded: number;
  tickers_shortened: number;
  /** The mapping used, whether synthesized or a recognised issuer's. */
  mapping_name: string;
  header_row: number;
  blocks_found: number;
}

/** One fund's position in one ticker, measured against the group. */
export interface ConsensusRow {
  fund_id: string;
  /** Null when the fund does not hold the ticker. */
  weight: number | null;
  /** `weight − mean`, in basis points. Null when absent. */
  delta_bp: number | null;
  /** `weight − mean of the other holders`, in basis points. Null when absent. */
  peer_delta_bp: number | null;
  /** The delta as a share of the mean, in per cent. Null when absent or mean is zero. */
  delta_pct_of_mean: number | null;
  verdict: Verdict;
}

export interface TickerConsensus {
  ticker: string;
  name?: string;
  /** Mean weight across the funds that hold it — never across all funds. */
  mean_weight: number;
  median_weight: number;
  /** Fund ids holding it. */
  held_by: string[];
  /** Fund ids that do not. Empty on a ticker every fund holds. */
  missing_from: string[];
  rows: ConsensusRow[];
}

/** A ticker at least one fund in the set does not hold. Leads the report. */
export interface MembershipException {
  ticker: string;
  name?: string;
  held_by: string[];
  missing_from: string[];
  /** Mean among the funds that do hold it, which is what makes it worth ranking. */
  mean_weight_among_holders: number;
}

/** A ticker rewritten to match another fund's spelling of the same security. */
export interface TickerRemap {
  fund_id: string;
  from: string;
  to: string;
}

/** One pair of funds, checked for whether their files are from the same day. */
export interface DateAlignmentPair {
  fund_a: string;
  fund_b: string;
  names_compared: number;
  median_price_gap_pct: number;
  dispersion_pct: number;
  pct_within_tolerance: number;
  same_date: boolean;
}

export interface ConsensusTotals {
  fund_count: number;
  union_tickers: number;
  held_by_all: number;
  membership_exceptions: number;
  /** Half-width of the in-line band, in basis points. */
  tolerance_bp: number;
  tolerance_source: 'explicit' | 'computed';
  /** The coarsest resolution among the funds, which is where a computed band came from. */
  resolution_floor_bp: number;
  as_of_min: string | null;
  as_of_max: string | null;
}

export interface ConsensusReport {
  schema_version: string;
  generated_at: string;
  funds: FundSummary[];
  totals: ConsensusTotals;
  /** Every ticker any fund holds, with each fund measured against the group. */
  consensus: TickerConsensus[];
  /** The headline: tickers not held by every fund. */
  membership: MembershipException[];
  /** The user's watchlist, when one was given. Canonicalised to matched tickers. */
  focus_tickers: string[];
  excluded: ExcludedRow[];
  remaps: TickerRemap[];
  date_alignment: DateAlignmentPair[];
  warnings: Warning[];
  blockers: import('../diagnostics.ts').Blocker[];
}
