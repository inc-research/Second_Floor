// SPDX-License-Identifier: MIT

/**
 * Rendering a report as Markdown, and the number formatting the page shares.
 *
 * **Rounding happens here and nowhere in the core** (INV-5). The core returns
 * full precision every time; this is the render boundary, and it is the only
 * place a figure is shortened. A number that arrives already rounded cannot be
 * shown to a different precision, and the JSON and the page would then disagree
 * about what was measured.
 */

import { largestDeviations, type ConsensusResult } from '@second-floor/core';
import type {
  AssumptionLine,
  ConsensusReport,
  ExclusionReason,
  LongitudinalComparison,
  Verdict,
} from '@second-floor/core';
import { plainDeck } from './plain.ts';
import type { Deck, SectionKey, Voice } from './types.ts';

/** Rows shown before a table is cut short and says so. */
const MAX_ROWS = 25;

export function deckFor(_voice: Voice = 'plain'): Deck {
  return plainDeck;
}

/** A percentage. The minus is a real minus sign, not a hyphen. */
export function pct(x: number, dp = 2): string {
  return x < 0 ? `−${Math.abs(x).toFixed(dp)}%` : `${x.toFixed(dp)}%`;
}

/**
 * A difference in percentage points, always signed.
 *
 * Signed on purpose: the sign is the direction, and it has to survive being
 * printed in grey, screenshotted, or read by someone who does not tell red from
 * green. Colour never carries the meaning on its own.
 */
export function points(x: number, dp = 2): string {
  return `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(dp)}`;
}

/**
 * A difference in basis points.
 *
 * A basis point is a hundredth of a percentage point. The unit is the method's
 * own and it is useful — the differences between funds tracking the same thing
 * are often too small to see in two decimal places of a percentage — but it is
 * not a word this reader has been given, so the copy explains it before any
 * table uses it and the page never prints it bare.
 */
export function bp(x: number, dp = 1): string {
  return `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(dp)}`;
}

/** One percentage point is a hundred basis points. */
export function pointsToBp(x: number): number {
  return x * 100;
}

/**
 * How a fund's holding compares with the group, in words.
 *
 * Never `OVER` or `UNDER`, and never "overweight". The method's own labels are
 * neutral to a specialist and sound like a diagnosis to this reader, and the
 * app measures rather than judges. The words say the direction and name what
 * the direction is measured against, which the specialist terms leave out.
 */
export function readableVerdict(verdict: Verdict): string {
  switch (verdict) {
    case 'above':
      return 'more than the others';
    case 'below':
      return 'less than the others';
    case 'in_line':
      return 'about the same';
    case 'absent':
      return 'does not hold it';
  }
}

/** The same, as a short cell for a wide table. */
export function shortVerdict(verdict: Verdict): string {
  switch (verdict) {
    case 'above':
      return 'more';
    case 'below':
      return 'less';
    case 'in_line':
      return 'same';
    case 'absent':
      return '—';
  }
}

/** Why a row was set aside, in words rather than in a code. */
export function readableReason(reason: ExclusionReason): string {
  switch (reason) {
    case 'option':
      return 'an option contract';
    case 'cash':
    case 'cash_placeholder_ticker':
      return 'cash';
    case 'money_market':
    case 'cash_fund':
      return 'a money-market fund';
    case 'cash_collateral':
      return 'cash put up as collateral';
    case 'cash_equivalent':
      return 'something held in place of cash';
    case 'future':
      return 'a futures contract';
    case 'currency':
      return 'a holding of a currency';
    case 'swap':
    case 'derivative':
      return 'a contract based on something else';
    case 'bond':
      return 'a bond or a bill';
    case 'net_other_assets':
      return 'the fund’s other assets, netted off';
    case 'accrual':
      return 'money owed to or by the fund';
    case 'margin':
      return 'margin';
    case 'contra_line':
      return 'a book-keeping line';
    case 'non_symbol_identifier':
      return 'an identifier that is not a stock symbol';
    case 'no_ticker':
    case 'unusable_ticker':
      return 'a row with no usable symbol';
    case 'no_weight':
      return 'a row with no readable weight';
    case 'other_non_equity':
      return 'something other than shares';
    case 'not_a_holding':
      return 'not a holding at all';
  }
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

function table(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  if (rows.length === 0) return '';
  const head = `| ${headers.join(' | ')} |`;
  const rule = `| ${headers.map(() => '---').join(' | ')} |`;
  const body = rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
  return [head, rule, body].join('\n');
}

function truncated(shown: number, total: number): string {
  return total > shown ? `\n\n*Showing ${shown} of ${total}.*` : '';
}

function section(deck: Deck, key: SectionKey, body: string, absent = false): string {
  const s = deck[key];
  const parts = [`## ${s.title}`, '', s.mechanism, ''];
  if (absent || body === '') {
    parts.push(`*${s.whenAbsent}*`, '');
  } else {
    parts.push(body, '');
  }
  parts.push(`**What would change this:** ${s.whatWouldChangeIt}`, '');
  return parts.join('\n');
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The whole report as Markdown, for the copy-as-text button. */
export function renderReport(
  report: ConsensusReport,
  result: ConsensusResult,
  assumptions: readonly AssumptionLine[],
  voice: Voice = 'plain',
): string {
  const deck = deckFor(voice);
  const t = report.totals;
  const out: string[] = ['# What is in these funds', ''];

  if (report.blockers.length > 0) {
    out.push('## Before anything else', '');
    for (const b of report.blockers) out.push(`**${b.message}** ${b.remedy}`, '');
  }

  out.push(
    section(
      deck,
      'overview',
      [
        `${count(t.fund_count, 'fund', 'funds')}: ${report.funds.map((f) => f.label).join(', ')}.`,
        '',
        `Between them they hold ${count(t.union_tickers, 'company', 'companies')}. ` +
          `${t.held_by_all} of those are held by all ${t.fund_count}.`,
      ].join('\n'),
    ),
  );

  out.push(
    section(
      deck,
      'membership',
      table(
        ['Company', 'Held by', 'Not held by', 'Average share where held'],
        report.membership
          .slice(0, MAX_ROWS)
          .map((m) => [
            `${m.ticker}${m.name ? ` — ${m.name}` : ''}`,
            m.held_by.join(', '),
            m.missing_from.join(', '),
            pct(m.mean_weight_among_holders),
          ]),
      ) + truncated(Math.min(MAX_ROWS, report.membership.length), report.membership.length),
      report.membership.length === 0,
    ),
  );

  const deviations = largestDeviations(result, MAX_ROWS);
  out.push(
    section(
      deck,
      'deviations',
      table(
        ['Company', 'Fund', 'This fund', 'The others', 'Difference', 'In basis points', ''],
        deviations.map((d) => [
          `${d.ticker}${d.name ? ` — ${d.name}` : ''}`,
          d.fund_id,
          pct(d.weight),
          pct(d.mean_weight),
          points(d.weight - d.mean_weight),
          bp(d.peer_delta_bp),
          readableVerdict(d.verdict),
        ]),
      ),
      deviations.length === 0,
    ),
  );

  out.push(
    section(
      deck,
      'fund_summary',
      table(
        ['Fund', 'Companies', 'More than the others', 'Less', 'About the same', 'Does not hold'],
        report.funds.map((f) => {
          let above = 0;
          let below = 0;
          let inLine = 0;
          let absent = 0;
          for (const c of report.consensus) {
            const row = c.rows.find((r) => r.fund_id === f.id);
            if (!row) continue;
            if (row.verdict === 'above') above++;
            else if (row.verdict === 'below') below++;
            else if (row.verdict === 'in_line') inLine++;
            else absent++;
          }
          return [f.label, String(f.positions), String(above), String(below), String(inLine), String(absent)];
        }),
      ),
    ),
  );

  if (report.focus_tickers.length > 0) {
    const focused = report.consensus.filter((c) => report.focus_tickers.includes(c.ticker));
    out.push(
      section(
        deck,
        'focus',
        table(
          ['Company', ...report.funds.map((f) => f.id), 'Average'],
          focused.map((c) => [
            c.ticker,
            ...report.funds.map((f) => {
              const row = c.rows.find((r) => r.fund_id === f.id);
              return row && row.weight !== null ? pct(row.weight) : '—';
            }),
            pct(c.mean_weight),
          ]),
        ),
        focused.length === 0,
      ),
    );
  }

  out.push(
    section(
      deck,
      'excluded',
      table(
        ['Row', 'Why it was set aside', 'What the file said'],
        report.excluded
          .slice(0, MAX_ROWS)
          .map((e) => [
            `${e.identifier}${e.name ? ` — ${e.name}` : ''}`,
            readableReason(e.reason),
            e.weight_raw === null ? 'nothing readable' : pct(e.weight_raw),
          ]),
      ) + truncated(Math.min(MAX_ROWS, report.excluded.length), report.excluded.length),
      report.excluded.length === 0,
    ),
  );

  out.push(
    section(
      deck,
      'diagnostics',
      table(
        ['Fund', 'Read from', 'Weights from', 'Published to', 'File dated', 'Date found'],
        report.funds.map((f) => [
          f.label,
          f.mapping_name,
          f.basis === 'market_value'
            ? 'what each holding is worth'
            : `the published percentages (${f.basis_column})`,
          f.disclosed_decimals === null
            ? 'not stated'
            : `${count(f.disclosed_decimals, 'decimal place', 'decimal places')}`,
          f.as_of ?? 'not stated',
          f.as_of_source,
        ]),
      ),
    ),
  );

  if (report.warnings.length > 0) {
    out.push('## Worth knowing', '');
    for (const w of report.warnings) out.push(`- ${w.message}`, '');
  }

  if (assumptions.length > 0) {
    out.push('## What these figures rest on', '');
    for (const a of assumptions) out.push(`- ${a.text}`);
    out.push('');
  }

  return out.join('\n');
}

/** The three across-time answers as Markdown. */
export function renderLongitudinal(
  comparison: LongitudinalComparison,
  voice: Voice = 'plain',
): string {
  const deck = deckFor(voice);
  const out: string[] = ['# What has changed', ''];

  for (const f of comparison.funds) {
    out.push(`## ${f.label}`, '');
    out.push(
      f.previous_as_of && f.current_as_of
        ? `Comparing a file from ${f.previous_as_of} against one from ${f.current_as_of}.`
        : 'One of these two files does not say what day it is from, so the gap between them is unknown.',
      '',
    );

    out.push(
      section(
        deck,
        'removed',
        table(
          ['Company', 'Share it had'],
          f.removed.slice(0, MAX_ROWS).map((r) => [r.ticker, pct(r.weight)]),
        ) + truncated(Math.min(MAX_ROWS, f.removed.length), f.removed.length),
        f.removed.length === 0,
      ),
    );

    out.push(
      section(
        deck,
        'added',
        table(
          ['Company', 'Share it has now'],
          f.added.slice(0, MAX_ROWS).map((a) => [a.ticker, pct(a.weight)]),
        ) + truncated(Math.min(MAX_ROWS, f.added.length), f.added.length),
        f.added.length === 0,
      ),
    );

    const movedBody =
      table(
        ['Company', 'Was', 'Now', 'Change'],
        f.moved
          .slice(0, MAX_ROWS)
          .map((m) => [m.ticker, pct(m.weight_previous), pct(m.weight_current), points(m.change)]),
      ) +
      truncated(Math.min(MAX_ROWS, f.moved.length), f.moved.length) +
      (f.unchanged > 0
        ? `\n\n${count(f.unchanged, 'company is', 'companies are')} held at exactly the same share as before.`
        : '');

    out.push(section(deck, 'moved', movedBody, f.moved.length === 0 && f.unchanged === 0));
  }

  return out.join('\n');
}
