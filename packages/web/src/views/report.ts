// SPDX-License-Identifier: MIT

import { el, append, download, copyText } from '../dom.ts';
import {
  benchmarkOnlyWeight,
  fundOnlyWeight,
  pct,
  points,
  plainDeck,
  readableExclusion,
  renderReport,
  sharedWeightInBenchmark,
  sharedWeightInFund,
  type Comparison,
  type FundReport,
} from '../shim.ts';
import type { AppState } from '../state.ts';
import type { SectionKey } from '@second-floor/copy';

export interface ReportHandlers {
  onDownload: () => void;
  onLoadPrevious: (text: string) => void;
  onChanges: () => void;
  onBack: () => void;
}

/** How many rows to show before offering the rest through the download. */
const MAX_ROWS = 30;

/**
 * A section: the question as the heading, the mechanism, the figures, and what
 * would change it. Nothing renders without its caveat (INV-1).
 */
function section(key: SectionKey, body: HTMLElement[], absent: boolean): HTMLElement {
  const copy = plainDeck[key];
  const root = el('section', {}, el('h2', {}, copy.title));
  if (absent) {
    append(root, [el('p', { class: 'quiet' }, copy.whenAbsent)]);
    return root;
  }
  append(root, [el('p', {}, copy.mechanism)]);
  append(root, body);
  append(root, [el('p', { class: 'assumption' }, `What would change this: ${copy.whatWouldChangeIt}`)]);
  return root;
}

function moreRow(total: number, shown: number): HTMLElement | null {
  if (total <= shown) return null;
  return el('p', { class: 'faint' },
    `${total - shown} more are not shown here. The downloaded file has every one of them.`);
}

/**
 * A table whose numeric cells carry direction.
 *
 * Colour is the second channel, never the only one (SF-21): the sign is in the
 * cell text, so the meaning survives greyscale printing and readers who do not
 * distinguish red from green.
 */
function differenceTable(rows: Comparison['shared']): HTMLElement {
  const head = el('tr', {},
    el('th', {}, 'Company'),
    el('th', {}, 'Ticker'),
    el('th', { class: 'num' }, 'In the fund'),
    el('th', { class: 'num' }, 'In the index'),
    el('th', { class: 'num' }, 'Difference'));

  const body = rows.slice(0, MAX_ROWS).map((r) =>
    el('tr', {},
      el('td', {}, r.name ?? '—'),
      el('td', { class: 'ticker' }, r.ticker),
      el('td', { class: 'num' }, pct(r.weight_fund)),
      el('td', { class: 'num' }, pct(r.weight_benchmark)),
      el('td', { class: `num ${r.difference > 0 ? 'above' : r.difference < 0 ? 'below' : ''}` },
        points(r.difference))));

  return el('div', { class: 'scroll-x' },
    el('table', {}, el('thead', {}, head), el('tbody', {}, ...body)));
}

function weightTable(
  rows: { ticker: string; name?: string; weight_normalised: number }[],
  weightHeading: string,
): HTMLElement {
  return el('div', { class: 'scroll-x' },
    el('table', {},
      el('thead', {}, el('tr', {},
        el('th', {}, 'Company'),
        el('th', {}, 'Ticker'),
        el('th', { class: 'num' }, weightHeading))),
      el('tbody', {}, ...rows.slice(0, MAX_ROWS).map((r) =>
        el('tr', {},
          el('td', {}, r.name ?? '—'),
          el('td', { class: 'ticker' }, r.ticker),
          el('td', { class: 'num' }, pct(r.weight_normalised)))))));
}

export function reportView(state: AppState, h: ReportHandlers): HTMLElement {
  const root = el('div', { class: 'wide' });
  const report = state.report as FundReport;
  const c = report.comparison;
  const t = c.totals;

  append(root, [
    el('h1', {}, `${report.fund.label ?? 'This fund'} against the ${report.benchmark.name}`),
    el('p', { class: 'quiet' },
      `Your holdings file is dated ${report.fund.as_of}. The ${report.benchmark.name} list is ` +
      `dated ${report.benchmark.as_of}.`),
  ]);

  // Blockers before anything else — a figure the page could not work out must
  // not be discovered halfway down (INV-2).
  for (const b of report.blockers) {
    append(root, [
      el('div', { class: 'blocker' },
        el('p', {}, b.message),
        el('p', { class: 'remedy' }, b.remedy)),
    ]);
  }

  append(root, [
    section('overview', [
      el('p', {},
        `This fund holds ${t.fund_names} ${t.fund_names === 1 ? 'company' : 'companies'}. ` +
        `The ${report.benchmark.name} lists ${t.benchmark_names}. ${t.shared_names} appear on both.`),
    ], false),
  ]);

  // Q1
  append(root, [
    section('fund_only', [
      el('p', {},
        `${c.fund_only.length} ${c.fund_only.length === 1 ? 'company' : 'companies'}, ` +
        `together ${pct(fundOnlyWeight(c))} of the fund.`),
      weightTable(c.fund_only, 'Share of the fund'),
      moreRow(c.fund_only.length, MAX_ROWS),
    ].filter(Boolean) as HTMLElement[], c.fund_only.length === 0),
  ]);

  // Q2
  append(root, [
    section('benchmark_only', [
      el('p', {},
        `${c.benchmark_only.length} ${c.benchmark_only.length === 1 ? 'company' : 'companies'}, ` +
        `together ${pct(benchmarkOnlyWeight(c))} of the index.`),
      weightTable(c.benchmark_only, 'Share of the index'),
      moreRow(c.benchmark_only.length, MAX_ROWS),
    ].filter(Boolean) as HTMLElement[], c.benchmark_only.length === 0),
  ]);

  // Q3 — the share of each side matters more than the count, so it is given.
  append(root, [
    section('shared', [
      el('p', {},
        `${t.shared_names} ${t.shared_names === 1 ? 'company' : 'companies'} on both lists. ` +
        `Together they are ${pct(sharedWeightInFund(c))} of this fund, and ` +
        `${pct(sharedWeightInBenchmark(c))} of the ${report.benchmark.name}.`),
    ], t.shared_names === 0),
  ]);

  // Q4
  append(root, [
    section('weight_differences', [
      differenceTable(c.shared),
      moreRow(c.shared.length, MAX_ROWS),
      el('p', { class: 'faint' },
        'The Difference column is in percentage points — the plain gap between the two ' +
        'percentages beside it. A plus means the fund holds more of that company than the index ' +
        'does.'),
    ].filter(Boolean) as HTMLElement[], c.shared.length === 0),
  ]);

  // The excluded ledger (INV-3).
  append(root, [
    section('excluded', [
      el('div', { class: 'scroll-x' },
        el('table', {},
          el('thead', {}, el('tr', {},
            el('th', {}, 'What it is'),
            el('th', {}, 'Kind'),
            el('th', { class: 'num' }, 'Share of the fund'))),
          el('tbody', {}, ...[...report.excluded]
            .sort((a, b) => Math.abs(b.weight_raw ?? 0) - Math.abs(a.weight_raw ?? 0))
            .slice(0, MAX_ROWS)
            .map((e) => el('tr', {},
              el('td', {}, e.name ?? e.identifier),
              el('td', {}, readableExclusion(e.reason)),
              el('td', { class: 'num' }, e.weight_raw === null ? '—' : pct(e.weight_raw))))))),
      moreRow(report.excluded.length, MAX_ROWS),
    ].filter(Boolean) as HTMLElement[], report.excluded.length === 0),
  ]);

  // --- the assumptions, in full ---------------------------------------------
  append(root, [
    el('h2', {}, 'What you have to know to read this'),
    ...state.assumptions.map((a) => el('p', { class: 'assumption' }, a.text)),
  ]);

  // --- saving and coming back -----------------------------------------------
  append(root, [
    el('h2', {}, 'Keep this, and compare it next time'),
    el('p', {},
      'Download this report and keep the file somewhere you can find it again — the same folder ' +
      'as the holdings file is a good habit. Next quarter, run the new holdings file through this ' +
      'page and bring the saved one back here. It will show you exactly what the fund has bought, ' +
      'sold, and shifted in between.'),
    el('p', { class: 'quiet' },
      'The file is saved to your own computer. Nothing is stored here, and there is no account, ' +
      'so the copy you keep is the only copy there is.'),
  ]);

  const prevInput = el('input', { type: 'file' });
  prevInput.setAttribute('accept', '.json,application/json');
  prevInput.style.display = 'none';
  prevInput.addEventListener('change', () => {
    const f = prevInput.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => h.onLoadPrevious(String(reader.result ?? ''));
    reader.readAsText(f);
  });

  append(root, [
    el('p', {},
      el('button', { class: 'primary', onclick: h.onDownload }, 'Download this report'),
      ' ',
      el('button', { onclick: () => prevInput.click() }, 'Open a report I saved before'),
      ' ',
      el('button', {
        onclick: () => copyText(renderReport(report, state.assumptions)),
      }, 'Copy as text'),
    ),
    prevInput,
  ]);

  if (state.changes) {
    append(root, [
      el('p', {}, el('button', { class: 'primary', onclick: h.onChanges }, 'See what has changed')),
    ]);
  }

  append(root, [
    el('hr', {}),
    el('p', {},
      el('button', { onclick: h.onBack }, 'Start again with a different file')),
  ]);

  return root;
}

/** Offer the report document as a download. Blob URL; there is no server. */
export function downloadReport(report: FundReport, filename: string): void {
  download(filename, JSON.stringify(report, null, 2));
}
