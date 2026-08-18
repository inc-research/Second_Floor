// SPDX-License-Identifier: MIT

/**
 * Assembles the report document, and renders nothing (SF-13, INV-5).
 *
 * The JSON is the artifact the app computes; the page is one rendering of it.
 * That is what makes the longitudinal half of SF-01 possible without a server:
 * questions 5–7 compare a document the user saved last quarter against the one
 * just computed. No storage, no account, no upload.
 *
 * Rounding happens at the render boundary, never here. The core returns full
 * precision and the renderer decides (FF's `copy/src/render.ts`).
 */

import { compare } from './compare.ts';
import type { HoldingsFile } from './holdings.ts';
import type { Blocker } from './diagnostics.ts';
import { SCHEMA_VERSION, type Benchmark, type FundReport } from './schema/types.ts';

export interface BuildReportInput {
  file: HoldingsFile;
  benchmark: Benchmark;
  /** The date the holdings file describes. */
  as_of: string;
  /** User-supplied, optional, never an input to a computation (FF D-02). */
  label?: string;
  source_filename?: string;
  mapping_name?: string;
  /** Injected so a report is reproducible in a test. */
  generated_at?: string;
}

/**
 * An assumption the reader has to be holding to read a figure correctly (INV-1).
 *
 * These travel with the report rather than being reconstructed by a renderer,
 * because a renderer that can reach a number without its caveats will
 * eventually print one.
 */
export interface AssumptionLine {
  /** Short label, for a caption. */
  key: string;
  /** The sentence itself. Written for the §1 reader. */
  text: string;
}

export interface AssembledReport {
  document: FundReport;
  assumptions: AssumptionLine[];
}

/** Assemble the report document from a read holdings file and a benchmark. */
export function buildReport(input: BuildReportInput): AssembledReport {
  const { file, benchmark } = input;

  const result = compare({
    holdings: file.holdings,
    benchmark,
    rows_read: file.rows_read,
    rows_excluded: file.excluded.length,
    rows_unreadable: file.unreadable.length,
  });

  const blockers: Blocker[] = [...file.blockers, ...result.blockers];

  const document: FundReport = {
    schema_version: SCHEMA_VERSION,
    generated_at: input.generated_at ?? new Date().toISOString(),
    fund: {
      ...(input.label !== undefined ? { label: input.label } : {}),
      as_of: input.as_of,
      ...(input.source_filename !== undefined ? { source_filename: input.source_filename } : {}),
      ...(input.mapping_name !== undefined ? { mapping_name: input.mapping_name } : {}),
    },
    benchmark: {
      id: benchmark.id,
      name: benchmark.name,
      as_of: benchmark.as_of,
      source_note: benchmark.source_note,
    },
    holdings: result.holdings,
    comparison: result.comparison,
    // The excluded ledger is what the fund holds that is not a share. Footer
    // rows are not holdings and stay out of it (INV-3).
    excluded: [...file.excluded, ...file.unreadable],
    blockers,
  };

  return { document, assumptions: assumptionsFor(document, file) };
}

/**
 * The assumption lines a reader needs alongside any figure in this report.
 *
 * Every one of these is something that, if the reader did not know it, would
 * make a number here mean something other than what it says.
 */
export function assumptionsFor(document: FundReport, file?: HoldingsFile): AssumptionLine[] {
  const lines: AssumptionLine[] = [];
  const t = document.comparison.totals;

  lines.push({
    key: 'dates',
    text:
      `The fund’s holdings are as of ${document.fund.as_of}. The ${document.benchmark.name} list is ` +
      `as of ${document.benchmark.as_of}. If those two dates are far apart, some of the difference ` +
      `you see is the gap between them rather than a choice the fund made.`,
  });

  lines.push({ key: 'benchmark_source', text: document.benchmark.source_note });

  if (t.fund_rows_excluded > 0) {
    lines.push({
      key: 'excluded',
      text:
        `This fund holds ${t.fund_rows_excluded} ${t.fund_rows_excluded === 1 ? 'thing' : 'things'} ` +
        `that ${t.fund_rows_excluded === 1 ? 'is' : 'are'} not a share in a company — options, cash, ` +
        `and the like. Those are listed separately and are left out of the comparison, because a ` +
        `benchmark is a list of companies and there is nothing to match them against.`,
    });
  }

  // SF-12: the raw sum is the honest signal that scaling did something.
  const sum = t.fund_weight_sum_raw;
  if (Math.abs(sum - 100) > 1) {
    lines.push({
      key: 'normalisation',
      text:
        `The shares in this fund add up to ${sum.toFixed(1)}% of it, not 100%. ` +
        (sum < 99
          ? `The rest is held in the things listed separately below. `
          : `That is because the fund’s own figures count some holdings above the whole. `) +
        `To compare like with like, both this fund and the index have been scaled so their shares ` +
        `add up to 100. Every percentage below is after that scaling.`,
    });
  }

  if (file && file.weight_unit_detected) {
    lines.push({
      key: 'weight_unit',
      text:
        `The percentages were read as ${file.weight_unit === 'percent' ? 'percentages' : 'fractions'} ` +
        `because that is what the column adds up to. The file did not say which it was.`,
    });
  }

  // SF-10: the look-through case, stated in the reader's own terms.
  if (t.fund_names === 1 && t.fund_rows_compared === 1) {
    lines.push({
      key: 'single_holding',
      text:
        `This fund holds one share holding, and it is another fund. That is a common way to track ` +
        `an index: rather than buy all the companies, the fund buys a single fund that already ` +
        `owns them. This page reads one file at a time and does not open the second fund, so the ` +
        `comparison below is honest but not very informative. To see inside, download the holdings ` +
        `file for that inner fund and read it here instead.`,
    });
  }

  return lines;
}

/** Round a report's figures for display. Rendering only — never fed back into the core. */
export function roundedPercent(value: number, dp = 2): string {
  return value.toFixed(dp);
}
