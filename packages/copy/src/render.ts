// SPDX-License-Identifier: MIT

/**
 * Report → Markdown.
 *
 * Rounding happens here, at the render boundary, never in the core (INV-5). The
 * core returns full precision and the renderer decides.
 *
 * The same numbers reach the page renderer through the same functions, so the
 * downloaded Markdown and the on-screen report cannot disagree.
 */

import {
  sharedWeightInBenchmark,
  sharedWeightInFund,
  type AssumptionLine,
  type Comparison,
  type FundReport,
  type LongitudinalComparison,
} from '@second-floor/core';

import { plainDeck } from './plain.ts';
import type { Deck, SectionKey, Voice } from './types.ts';

export function deckFor(_voice: Voice = 'plain'): Deck {
  return plainDeck;
}

/**
 * A percentage, for display. Two places: the S&P tail is quantised at 0.01%.
 *
 * Negatives take a real minus sign (U+2212) rather than a hyphen, so a short
 * position in the excluded ledger is not typeset differently from a negative
 * difference two tables above it.
 */
export function pct(x: number, dp = 2): string {
  return x < 0 ? `−${Math.abs(x).toFixed(dp)}%` : `${x.toFixed(dp)}%`;
}

/**
 * A difference, in percentage points, always signed.
 *
 * The sign is not decoration. Colour carries direction in the UI, and colour
 * never carries meaning alone (SF-21), so the sign is what survives greyscale
 * printing and readers who do not distinguish red from green.
 */
export function points(x: number, dp = 2): string {
  return `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(dp)}`;
}

/** How many names, said in words rather than a bare integer. */
function count(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

function table(headers: string[], rows: string[][]): string[] {
  if (rows.length === 0) return [];
  return [
    `| ${headers.join(' | ')} |`,
    `| ${headers.map((_, i) => (i === 0 ? '---' : '---:')).join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
    '',
  ];
}

function section(deck: Deck, key: SectionKey, body: string[], absent: boolean): string[] {
  const s = deck[key];
  const out = [`## ${s.title}`, ''];
  if (absent) {
    out.push(s.whenAbsent, '');
    return out;
  }
  out.push(s.mechanism, '');
  out.push(...body);
  out.push(`*What would change this:* ${s.whatWouldChangeIt}`, '');
  return out;
}

/** How many rows of a long list to print before summarising the rest. */
const MAX_ROWS = 25;

function truncated(total: number, shown: number): string[] {
  if (total <= shown) return [];
  return [`*${total - shown} more not shown here. The downloaded file has all of them.*`, ''];
}

/** Render the cross-sectional report — questions 1 to 4. */
export function renderReport(
  report: FundReport,
  assumptions: readonly AssumptionLine[],
  voice: Voice = 'plain',
): string {
  const deck = deckFor(voice);
  const c: Comparison = report.comparison;
  const t = c.totals;
  const out: string[] = [];

  const title = report.fund.label ?? 'This fund';
  out.push(`# ${title} against the ${report.benchmark.name}`, '');
  out.push(
    `Holdings as of **${report.fund.as_of}**. ${report.benchmark.name} list as of ` +
      `**${report.benchmark.as_of}**.`,
    '',
  );
  if (report.fund.label !== undefined) {
    out.push(
      `You named this report *${report.fund.label}*. That name came from you and was not used in ` +
        'any of the arithmetic below.',
      '',
    );
  }

  out.push(...section(deck, 'overview', [
    `This fund holds ${count(t.fund_names, 'company', 'companies')}. The ` +
      `${report.benchmark.name} lists ${count(t.benchmark_names, 'company', 'companies')}. ` +
      `${count(t.shared_names, 'company', 'companies')} appear on both.`,
    '',
  ], false));

  if (report.blockers.length > 0) {
    out.push('## Before the figures', '');
    for (const b of report.blockers) out.push(`- ${b.message} ${b.remedy}`);
    out.push('');
  }

  // Q1
  out.push(...section(deck, 'fund_only',
    [
      ...table(
        ['Company', 'Ticker', 'Share of the fund'],
        c.fund_only.slice(0, MAX_ROWS).map((h) => [h.name ?? '—', h.ticker, pct(h.weight_normalised)]),
      ),
      ...truncated(c.fund_only.length, MAX_ROWS),
    ],
    c.fund_only.length === 0,
  ));

  // Q2
  out.push(...section(deck, 'benchmark_only',
    [
      ...table(
        ['Company', 'Ticker', 'Share of the index'],
        c.benchmark_only.slice(0, MAX_ROWS).map((h) => [h.name ?? '—', h.ticker, pct(h.weight_normalised)]),
      ),
      ...truncated(c.benchmark_only.length, MAX_ROWS),
    ],
    c.benchmark_only.length === 0,
  ));

  // Q3. The copy says the overlap's share of the fund matters more than its
  // name count, so the figure has to be here or that sentence is an evasion.
  out.push(...section(deck, 'shared',
    [
      `${count(t.shared_names, 'company', 'companies')} on both lists. Together they are ` +
        `${pct(sharedWeightInFund(c))} of this fund, and ${pct(sharedWeightInBenchmark(c))} of ` +
        `the ${report.benchmark.name}.`,
      '',
    ],
    t.shared_names === 0,
  ));

  // Q4
  out.push(...section(deck, 'weight_differences',
    [
      ...table(
        ['Company', 'Ticker', 'In the fund', 'In the index', 'Difference'],
        c.shared
          .slice(0, MAX_ROWS)
          .map((h) => [h.name ?? '—', h.ticker, pct(h.weight_fund), pct(h.weight_benchmark), points(h.difference)]),
      ),
      ...truncated(c.shared.length, MAX_ROWS),
      'The Difference column is in percentage points — the plain gap between the two percentages ' +
        'beside it.',
      '',
    ],
    c.shared.length === 0,
  ));

  // The excluded ledger.
  out.push(...section(deck, 'excluded',
    [
      ...table(
        ['What it is', 'Kind', 'Share of the fund'],
        [...report.excluded]
          .sort((a, b) => Math.abs(b.weight_raw ?? 0) - Math.abs(a.weight_raw ?? 0))
          .slice(0, MAX_ROWS)
          .map((e) => [e.name ?? e.identifier, readableReason(e.reason), e.weight_raw === null ? '—' : pct(e.weight_raw)]),
      ),
      ...truncated(report.excluded.length, MAX_ROWS),
    ],
    report.excluded.length === 0,
  ));

  out.push('## What you have to know to read this', '');
  for (const a of assumptions) out.push(`- ${a.text}`);
  out.push('');

  out.push('---', '');
  out.push(
    'This page compares two lists. It does not give advice, rank funds, or say what to hold. ' +
      'Every figure above is arithmetic on the two files named at the top.',
    '',
  );

  return out.join('\n');
}

/** Render the across-time report — questions 5 to 7. */
export function renderLongitudinal(
  comparison: LongitudinalComparison,
  voice: Voice = 'plain',
): string {
  const deck = deckFor(voice);
  const out: string[] = [];

  out.push(`# What has changed in this fund`, '');
  out.push(
    `Comparing your saved report from **${comparison.previous_as_of}** against the one from ` +
      `**${comparison.current_as_of}**. Both were measured against the ` +
      `${comparison.benchmark_name}.`,
    '',
  );

  out.push(...section(deck, 'removed',
    [
      ...table(
        ['Company', 'Ticker', 'Share it was'],
        comparison.removed.slice(0, MAX_ROWS).map((h) => [h.name ?? '—', h.ticker, pct(h.weight)]),
      ),
      ...truncated(comparison.removed.length, MAX_ROWS),
    ],
    comparison.removed.length === 0,
  ));

  out.push(...section(deck, 'added',
    [
      ...table(
        ['Company', 'Ticker', 'Share it is now'],
        comparison.added.slice(0, MAX_ROWS).map((h) => [h.name ?? '—', h.ticker, pct(h.weight)]),
      ),
      ...truncated(comparison.added.length, MAX_ROWS),
    ],
    comparison.added.length === 0,
  ));

  out.push(...section(deck, 'moved',
    [
      ...table(
        ['Company', 'Ticker', 'Was', 'Now', 'Change'],
        comparison.moved
          .slice(0, MAX_ROWS)
          .map((h) => [h.name ?? '—', h.ticker, pct(h.weight_previous), pct(h.weight_current), points(h.change)]),
      ),
      ...truncated(comparison.moved.length, MAX_ROWS),
      comparison.unchanged_names > 0
        ? `${count(comparison.unchanged_names, 'company', 'companies')} held at exactly the same ` +
          'share as before, and are not listed.'
        : '',
      '',
    ],
    comparison.moved.length === 0,
  ));

  return out.join('\n');
}

/** An exclusion reason, in words rather than a code. */
export function readableReason(reason: string): string {
  switch (reason) {
    case 'option':
      return 'An options contract';
    case 'cash':
      return 'Cash';
    case 'money_market':
      return 'A money-market fund';
    case 'future':
      return 'A futures contract';
    case 'currency':
      // Not necessarily foreign: a fund's plain dollar balance is filed under
      // this heading by at least one issuer.
      return 'A currency holding';
    case 'swap':
      return 'A swap contract';
    case 'bond':
      return 'A bond or a government note';
    case 'no_ticker':
      return 'No ticker symbol given';
    case 'no_weight':
      return 'No percentage given';
    case 'not_a_holding':
      return 'Not a holding';
    default:
      return 'Something other than a share';
  }
}
