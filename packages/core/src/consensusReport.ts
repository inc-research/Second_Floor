// SPDX-License-Identifier: MIT

/**
 * Assembling the report document — the primary artifact.
 *
 * The JSON is what the app computes; the page is one rendering of it (INV-5).
 * That is what makes the across-time half possible with no server: a report
 * saved this quarter is compared against one built next quarter, with no
 * storage, no account and no upload.
 *
 * It assembles and it renders nothing. No rounding happens here — rounding is
 * a render-boundary concern and lives in `packages/copy`. The core hands over
 * full precision every time.
 */

import { buildConsensus, type ConsensusInput, type ConsensusResult } from './consensus.ts';
import { SCHEMA_VERSION, type ConsensusReport } from './schema/types.ts';

export interface AssumptionLine {
  key: string;
  text: string;
}

export interface AssembledReport {
  document: ConsensusReport;
  result: ConsensusResult;
  /** INV-1: a figure never travels without what produced it. */
  assumptions: AssumptionLine[];
}

export interface BuildReportInput extends ConsensusInput {
  /** Injected so a test can produce a reproducible document. */
  generated_at?: string;
}

export function buildReport(input: BuildReportInput): AssembledReport {
  const result = buildConsensus(input);
  const document: ConsensusReport = {
    schema_version: SCHEMA_VERSION,
    generated_at: input.generated_at ?? new Date().toISOString(),
    funds: result.funds,
    totals: result.totals,
    consensus: result.consensus,
    membership: result.membership,
    focus_tickers: result.focus_tickers,
    excluded: result.excluded,
    remaps: result.remaps,
    date_alignment: result.date_alignment,
    warnings: result.warnings,
    blockers: result.blockers,
  };
  return { document, result, assumptions: assumptionsFor(document) };
}

/**
 * The assumptions every figure in this report rests on.
 *
 * INV-1 says a figure never appears without them. They are generated from the
 * document rather than written by a view, so a renderer cannot reach the
 * numbers without also holding these.
 */
export function assumptionsFor(document: ConsensusReport): AssumptionLine[] {
  const lines: AssumptionLine[] = [];
  const t = document.totals;

  lines.push({
    key: 'reference',
    text: `Every figure here is measured against the other funds in this set, not against any index. The reference for each holding is the average weight across the funds that hold it — ${t.fund_count} funds, ${t.union_tickers} holdings between them.`,
  });

  lines.push({
    key: 'dates',
    text:
      t.as_of_min === null
        ? 'At least one of these files does not say what day it is from, so how well the snapshots line up is unknown.'
        : t.as_of_min === t.as_of_max
          ? `All of these files are from ${t.as_of_min}.`
          : `These files span ${t.as_of_min} to ${t.as_of_max}. Some of the difference between the funds is the market moving in between.`,
  });

  lines.push({
    key: 'tolerance',
    text:
      t.tolerance_source === 'explicit'
        ? `A difference of ${t.tolerance_bp} basis points or less is treated as no difference, because that figure was set by hand for this run.`
        : `A difference of ${t.tolerance_bp} basis points or less is treated as no difference. That comes from the least precise fund in the set: it publishes weights rounded finely enough to express ${t.resolution_floor_bp} basis points and no finer, so anything smaller would be reading the rounding.`,
  });

  const bases = new Set(document.funds.map((f) => f.basis));
  lines.push({
    key: 'basis',
    text:
      bases.size > 1
        ? 'The weights for some of these funds were worked out from what each holding is worth, and for others they are the percentages the fund published. The first carries more precision than the second.'
        : bases.has('market_value')
          ? 'The weights were worked out from what each holding is worth, rather than from the percentages the funds published, because that carries more precision.'
          : 'The weights are the percentages these funds published, rounded as the funds rounded them.',
  });

  const excludedWeight = document.funds.reduce((sum, f) => sum + f.excluded_weight, 0);
  if (document.excluded.length > 0) {
    lines.push({
      key: 'excluded',
      text: `${document.excluded.length} rows were set aside across the set — cash, futures, collateral and other lines that are not shares — together about ${excludedWeight.toFixed(2)}% before the weights were scaled. Every one is listed, with why. Without setting them aside, a fund simply holding more cash would read as holding less of everything.`,
    });
  }

  const scaled = document.funds.filter((f) => Math.abs(f.raw_weight_sum - 100) > 1);
  if (scaled.length > 0) {
    lines.push({
      key: 'normalisation',
      text: `Each fund's weights are scaled so its holdings add to 100% before anything is compared. ${scaled
        .map((f) => `${f.id} added to ${f.raw_weight_sum.toFixed(2)}% before scaling`)
        .join('; ')}.`,
    });
  }

  if (t.fund_count === 2) {
    lines.push({
      key: 'two_funds',
      text: 'With two funds there is no group opinion to speak of: each fund is measured against the other one and nothing else.',
    });
  }

  return lines;
}
