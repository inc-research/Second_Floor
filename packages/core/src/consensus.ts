// SPDX-License-Identifier: MIT

/**
 * The consensus engine (docs/algorithm-spec.md).
 *
 * v1 asked how one fund differed from an index somebody had transcribed. v2
 * asks how each fund differs from the others, and builds the reference out of
 * the set itself: for each ticker, the cross-fund mean weight is the yardstick,
 * and every fund is measured against it.
 *
 * Two questions, in this order:
 *
 *   1. **Membership.** Which tickers is at least one fund missing? Funds
 *      tracking the same thing should hold the same names, so any exception is
 *      either a real construction difference or a data problem — and both
 *      matter more than any weight difference. Membership leads the report.
 *   2. **Weight consensus.** For each ticker, how far is each fund from the
 *      mean, in basis points and as a share of that mean.
 *
 * Three method choices are load-bearing and are commented where they happen.
 * They are the difference between this report and a plausible-looking wrong
 * one, and a port that drops them silently degrades the answer without
 * changing its shape.
 */

import { fsum } from './sum.ts';
import { applyAlignment, buildAlignment, type Alignment } from './matching.ts';
import { WARNINGS, BLOCKERS, type Blocker } from './diagnostics.ts';
import { normaliseTicker, squashTicker } from './tickers.ts';
import type { LoadedFund } from './fundset.ts';
import type {
  ConsensusRow,
  ConsensusTotals,
  DateAlignmentPair,
  ExcludedRow,
  FundSummary,
  MembershipException,
  TickerConsensus,
  TickerRemap,
  Verdict,
  Warning,
} from './schema/types.ts';

/**
 * The narrowest band worth calling meaningful, in basis points.
 *
 * Below this, two funds measured at full precision differ by an amount no
 * reader could act on and no file could be checked against. The computed floor
 * usually exceeds it; this only bites when every fund was read from market
 * value and has no rounding floor at all.
 */
export const MIN_TOLERANCE_BP = 0.05;

/** One percentage point is a hundred basis points. */
const BP_PER_POINT = 100;

export interface ConsensusInput {
  funds: readonly LoadedFund[];
  /** Half-width of the in-line band. Omit to compute it from the funds. */
  tolerance_bp?: number;
  /** A watchlist, for the focused view. Normalised like any other ticker. */
  focus_tickers?: readonly string[];
  /** Days apart before the snapshot dates are called out. */
  max_date_spread_days?: number;
}

export interface ConsensusResult {
  funds: FundSummary[];
  consensus: TickerConsensus[];
  membership: MembershipException[];
  focus_tickers: string[];
  totals: ConsensusTotals;
  excluded: ExcludedRow[];
  remaps: TickerRemap[];
  date_alignment: DateAlignmentPair[];
  warnings: Warning[];
  blockers: Blocker[];
}

/**
 * Compare funds' implied prices to detect a snapshot-date mismatch.
 *
 * A share has one closing price on one day. If two funds' files are from the
 * same day, every implied price they share must agree to rounding. A systematic
 * gap means the files are from different days, however they are labelled — and
 * this is detectable with no external price source at all, which is what makes
 * it worth doing in an app that fetches nothing.
 *
 * It matters because issuers publish on different cadences. Some post holdings
 * daily; others post monthly, a fortnight after month end. A same-day download
 * of two such funds compares one date against another, and no amount of care in
 * the downloading fixes it.
 */
export function checkDateAlignment(
  funds: readonly LoadedFund[],
  tolerancePct = 0.5,
): { pairs: DateAlignmentPair[]; warnings: Warning[] } {
  const usable = funds.filter((f) => f.implied_prices.size >= 20);
  const pairs: DateAlignmentPair[] = [];
  const warnings: Warning[] = [];

  for (let i = 0; i < usable.length; i++) {
    for (let j = i + 1; j < usable.length; j++) {
      const a = usable[i] as LoadedFund;
      const b = usable[j] as LoadedFund;
      const ratios: number[] = [];
      for (const [ticker, priceA] of a.implied_prices) {
        const priceB = b.implied_prices.get(ticker);
        if (priceB === undefined || priceA <= 0 || priceB <= 0) continue;
        ratios.push((priceA / priceB - 1) * 100);
      }
      if (ratios.length < 20) continue;

      const sorted = [...ratios].sort((x, y) => x - y);
      const mid = Math.floor(sorted.length / 2);
      const median =
        sorted.length % 2 === 0
          ? ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2
          : (sorted[mid] as number);
      const mean = fsum(ratios) / ratios.length;
      const dispersion = Math.sqrt(
        fsum(ratios.map((r) => (r - mean) ** 2)) / Math.max(1, ratios.length - 1),
      );
      const agree = (ratios.filter((r) => Math.abs(r) < tolerancePct).length / ratios.length) * 100;

      pairs.push({
        fund_a: a.summary.id,
        fund_b: b.summary.id,
        names_compared: ratios.length,
        median_price_gap_pct: median,
        dispersion_pct: dispersion,
        pct_within_tolerance: agree,
        same_date: agree >= 90,
      });

      if (agree < 90) {
        warnings.push(
          WARNINGS.priceMismatch(a.summary.id, b.summary.id, agree, ratios.length, median),
        );
      }
    }
  }

  if (usable.length < 2) warnings.push(WARNINGS.priceCheckUnavailable());
  return { pairs, warnings };
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2
    : (sorted[mid] as number);
}

/** Every ticker any fund holds, with each fund measured against the group. */
export function buildConsensus(input: ConsensusInput): ConsensusResult {
  const funds = input.funds;
  const warnings: Warning[] = [];
  const blockers: Blocker[] = [];

  if (funds.length < 2) {
    return {
      funds: funds.map((f) => f.summary),
      consensus: [],
      membership: [],
      focus_tickers: [],
      totals: {
        fund_count: funds.length,
        union_tickers: 0,
        held_by_all: 0,
        membership_exceptions: 0,
        tolerance_bp: MIN_TOLERANCE_BP,
        tolerance_source: 'computed',
        resolution_floor_bp: 0,
        as_of_min: null,
        as_of_max: null,
      },
      excluded: funds.flatMap((f) => f.excluded),
      remaps: [],
      date_alignment: [],
      warnings,
      blockers: [BLOCKERS.tooFewFunds(funds.length)],
    };
  }

  const seen = new Set<string>();
  for (const f of funds) {
    if (seen.has(f.summary.id)) blockers.push(BLOCKERS.duplicateFund(f.summary.id));
    seen.add(f.summary.id);
  }
  if (blockers.length > 0) {
    return {
      funds: funds.map((f) => f.summary),
      consensus: [],
      membership: [],
      focus_tickers: [],
      totals: {
        fund_count: funds.length,
        union_tickers: 0,
        held_by_all: 0,
        membership_exceptions: 0,
        tolerance_bp: MIN_TOLERANCE_BP,
        tolerance_source: 'computed',
        resolution_floor_bp: 0,
        as_of_min: null,
        as_of_max: null,
      },
      excluded: funds.flatMap((f) => f.excluded),
      remaps: [],
      date_alignment: [],
      warnings,
      blockers,
    };
  }

  for (const f of funds) warnings.push(...f.warnings);
  if (funds.length === 2) warnings.push(WARNINGS.twoFundsOnly());

  // ---- share-class notation ---------------------------------------------
  const alignment: Alignment = buildAlignment(
    funds.map((f) => ({ fund_id: f.summary.id, holdings: f.holdings })),
  );
  if (alignment.ambiguous.size > 0) {
    for (const forms of alignment.ambiguous.values()) {
      warnings.push(WARNINGS.ambiguousSquash(forms));
    }
  }
  if (alignment.remaps.length > 0) {
    const byFund = [...new Set(alignment.remaps.map((r) => r.fund_id))];
    const examples = alignment.remaps
      .slice(0, 6)
      .map((r) => `${r.from} to ${r.to}`)
      .join(', ');
    warnings.push(WARNINGS.remapped(alignment.remaps.length, byFund, examples));
  }

  const aligned = funds.map((f) => ({
    id: f.summary.id,
    weights: new Map(
      applyAlignment(f.holdings, alignment).map((h) => [h.ticker, h.weight_raw]),
    ),
    names: new Map(
      applyAlignment(f.holdings, alignment)
        .filter((h) => (h.name ?? '') !== '')
        .map((h) => [h.ticker, h.name as string]),
    ),
  }));

  // ---- dates -------------------------------------------------------------
  const dates = funds.map((f) => f.summary.as_of).filter((d): d is string => d !== null).sort();
  const asOfMin = dates[0] ?? null;
  const asOfMax = dates[dates.length - 1] ?? null;
  const maxSpread = input.max_date_spread_days ?? 3;
  if (asOfMin !== null && asOfMax !== null && asOfMin !== asOfMax) {
    const days = Math.round(
      (Date.parse(`${asOfMax}T00:00:00Z`) - Date.parse(`${asOfMin}T00:00:00Z`)) / 86_400_000,
    );
    if (days > maxSpread) warnings.push(WARNINGS.dateSpread(days, asOfMin, asOfMax));
  }

  const { pairs: dateAlignment, warnings: priceWarnings } = checkDateAlignment(funds);
  warnings.push(...priceWarnings);

  // ---- the tolerance band ------------------------------------------------
  //
  // A fund publishing two decimal places cannot express a difference finer than
  // half a basis point, so calling a smaller one a departure from the group is
  // reading the rounding. The band is set by the *coarsest* fund in the set,
  // because a comparison is only as fine as its bluntest instrument.
  const floors = funds.map((f) => f.summary.resolution_floor_bp);
  const floor = floors.length > 0 ? Math.max(...floors) : 0;
  const tolerance =
    input.tolerance_bp !== undefined
      ? input.tolerance_bp
      : Math.max(floor, MIN_TOLERANCE_BP);
  const toleranceSource = input.tolerance_bp !== undefined ? 'explicit' : 'computed';

  const marketValue = funds.filter((f) => f.summary.basis === 'market_value').map((f) => f.summary.id);
  const disclosed = funds.filter((f) => f.summary.basis === 'disclosed').map((f) => f.summary.id);
  if (marketValue.length > 0 && disclosed.length > 0) {
    warnings.push(WARNINGS.mixedBases(marketValue, disclosed));
  }

  // ---- the union ---------------------------------------------------------
  const union = new Set<string>();
  for (const f of aligned) for (const t of f.weights.keys()) union.add(t);

  const names = new Map<string, string>();
  for (const f of aligned) {
    for (const [ticker, name] of f.names) if (!names.has(ticker)) names.set(ticker, name);
  }

  const consensus: TickerConsensus[] = [];
  const membership: MembershipException[] = [];
  let heldByAll = 0;

  for (const ticker of union) {
    const heldBy: string[] = [];
    const missingFrom: string[] = [];
    const weights: number[] = [];

    for (const f of aligned) {
      const w = f.weights.get(ticker);
      if (w === undefined) missingFrom.push(f.id);
      else {
        heldBy.push(f.id);
        weights.push(w);
      }
    }

    // METHOD CHOICE 2. The mean is over the funds that *hold* the ticker, never
    // over all of them. Treating an absent name as a 0% weight would drag the
    // mean down and make every other fund look as though it held too much —
    // turning one real membership gap into N−1 phantom weight anomalies. What
    // is missing is reported as membership, where it belongs.
    const mean = weights.length > 0 ? fsum(weights) / weights.length : 0;
    const total = fsum(weights);

    const rows: ConsensusRow[] = aligned.map((f) => {
      const w = f.weights.get(ticker);
      if (w === undefined) {
        return {
          fund_id: f.id,
          weight: null,
          delta_bp: null,
          peer_delta_bp: null,
          delta_pct_of_mean: null,
          verdict: 'absent' as Verdict,
        };
      }

      const deltaBp = (w - mean) * BP_PER_POINT;

      // METHOD CHOICE 3. The peer delta leaves this fund out of the mean it is
      // measured against. With few funds a fund's deviation from a mean that
      // includes itself is mechanically damped: with three funds, one that is
      // truly 3bp from its peers shows only 2bp against the all-fund mean,
      // because its own value pulls the mean toward it. Both are reported;
      // this is the one to read when asking whether a single fund stands out.
      const peers = weights.length - 1;
      const peerDeltaBp =
        peers > 0 ? (w - (total - w) / peers) * BP_PER_POINT : null;

      // The verdict is taken on the all-fund delta, which is the figure the
      // tolerance band was calibrated for.
      const verdict: Verdict =
        Math.abs(deltaBp) <= tolerance ? 'in_line' : deltaBp > 0 ? 'above' : 'below';

      return {
        fund_id: f.id,
        weight: w,
        delta_bp: deltaBp,
        peer_delta_bp: peerDeltaBp,
        delta_pct_of_mean: mean !== 0 ? ((w - mean) / mean) * 100 : null,
        verdict,
      };
    });

    const name = names.get(ticker);
    consensus.push({
      ticker,
      ...(name !== undefined ? { name } : {}),
      mean_weight: mean,
      median_weight: median(weights),
      held_by: heldBy,
      missing_from: missingFrom,
      rows,
    });

    if (missingFrom.length === 0) heldByAll++;
    else {
      membership.push({
        ticker,
        ...(name !== undefined ? { name } : {}),
        held_by: heldBy,
        missing_from: missingFrom,
        mean_weight_among_holders: mean,
      });
    }
  }

  // Sorted by how much weight the holders give it: a name one fund is missing
  // at 4% of the portfolio is a different finding from one missing at 0.001%.
  // Ties break on ticker so the JSON and the page cannot disagree.
  membership.sort((a, b) =>
    b.mean_weight_among_holders !== a.mean_weight_among_holders
      ? b.mean_weight_among_holders - a.mean_weight_among_holders
      : a.ticker.localeCompare(b.ticker),
  );
  consensus.sort((a, b) =>
    b.mean_weight !== a.mean_weight ? b.mean_weight - a.mean_weight : a.ticker.localeCompare(b.ticker),
  );

  // ---- the watchlist -----------------------------------------------------
  const focus: string[] = [];
  const unknown: string[] = [];
  for (const raw of input.focus_tickers ?? []) {
    const normalised = normaliseTicker(raw);
    if (normalised === '') continue;
    const settled = alignment.canonical.get(squashTicker(normalised)) ?? normalised;
    if (focus.includes(settled) || unknown.includes(settled)) continue;
    if (union.has(settled)) focus.push(settled);
    else unknown.push(settled);
  }
  if (unknown.length > 0) warnings.push(WARNINGS.focusUnmatched(unknown));

  return {
    funds: funds.map((f) => f.summary),
    consensus,
    membership,
    focus_tickers: focus,
    totals: {
      fund_count: funds.length,
      union_tickers: union.size,
      held_by_all: heldByAll,
      membership_exceptions: membership.length,
      tolerance_bp: tolerance,
      tolerance_source: toleranceSource,
      resolution_floor_bp: floor,
      as_of_min: asOfMin,
      as_of_max: asOfMax,
    },
    excluded: funds.flatMap((f) =>
      f.excluded.map((e) => ({ ...e, identifier: `${f.summary.id}: ${e.identifier}` })),
    ),
    remaps: alignment.remaps,
    date_alignment: dateAlignment,
    warnings,
    blockers,
  };
}

/**
 * The rows a reader wants first: where one fund stands furthest from the rest.
 *
 * Sorted on the **peer** delta, for the reason given at method choice 3 — it is
 * the column that answers "does this one fund look different", which is the
 * question this view exists for. Ties break on ticker then fund, so the order
 * is deterministic and the page and the JSON agree.
 */
export interface Deviation {
  ticker: string;
  name?: string;
  fund_id: string;
  weight: number;
  mean_weight: number;
  delta_bp: number;
  peer_delta_bp: number;
  delta_pct_of_mean: number | null;
  verdict: Verdict;
}

export function largestDeviations(
  result: ConsensusResult,
  limit?: number,
): Deviation[] {
  const out: Deviation[] = [];
  for (const t of result.consensus) {
    for (const row of t.rows) {
      if (row.weight === null || row.delta_bp === null || row.peer_delta_bp === null) continue;
      out.push({
        ticker: t.ticker,
        ...(t.name !== undefined ? { name: t.name } : {}),
        fund_id: row.fund_id,
        weight: row.weight,
        mean_weight: t.mean_weight,
        delta_bp: row.delta_bp,
        peer_delta_bp: row.peer_delta_bp,
        delta_pct_of_mean: row.delta_pct_of_mean,
        verdict: row.verdict,
      });
    }
  }
  out.sort((a, b) => {
    const d = Math.abs(b.peer_delta_bp) - Math.abs(a.peer_delta_bp);
    if (d !== 0) return d;
    const t = a.ticker.localeCompare(b.ticker);
    return t !== 0 ? t : a.fund_id.localeCompare(b.fund_id);
  });
  return limit === undefined ? out : out.slice(0, limit);
}
