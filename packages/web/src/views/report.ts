// SPDX-License-Identifier: MIT

/**
 * The report.
 *
 * Membership leads, ahead of any weight difference — that ordering is the
 * method's, not a layout preference, and the specification is explicit about
 * it. Nothing renders without its caveat: `section()` pulls the copy for a key
 * and prints the mechanism above the figures and what would change them below,
 * so a table cannot reach the page on its own.
 *
 * Colour carries direction only, never size, and never on its own: every
 * coloured cell also carries a sign or a word, so the report survives being
 * printed, screenshotted in grey, or read by someone who does not tell red from
 * green.
 */

import { el, append, table, copyText } from '../dom.ts';
import { directionTable, directional, plain, type Cell } from '../table.ts';
import {
  bp,
  bundleZip,
  largestDeviations,
  pct,
  plainDeck,
  points,
  readableReason,
  renderReport,
  shortVerdict,
  type ConsensusReport,
  type ConsensusResult,
  type SectionKey,
} from '../shim.ts';
import { filePicker } from './start.ts';
import type { AppState } from '../state.ts';

const MAX_ROWS = 30;

export interface ReportHandlers {
  onDownload: () => void;
  onLoadPrevious: (text: string) => void;
  onChanges: () => void;
  onBack: () => void;
}

/** A section with its copy. Figures never appear without the caveat (INV-1). */
function section(key: SectionKey, body: HTMLElement | null, absent = false): HTMLElement {
  const s = plainDeck[key];
  const node = el('section');
  append(node, [el('h2', {}, s.title), el('p', {}, s.mechanism)]);
  if (absent || body === null) {
    node.appendChild(el('p', { class: 'faint' }, s.whenAbsent));
  } else {
    node.appendChild(body);
  }
  node.appendChild(
    el('p', { class: 'faint' }, `What would change this: ${s.whatWouldChangeIt}`),
  );
  return node;
}

function truncatedNote(shown: number, total: number): HTMLElement | null {
  return total > shown ? el('p', { class: 'faint' }, `Showing ${shown} of ${total}.`) : null;
}

export function reportView(state: AppState, h: ReportHandlers): HTMLElement {
  const report = state.report as ConsensusReport;
  const result = state.result as ConsensusResult;
  const root = el('section');
  const t = report.totals;

  // Blockers first, before any figure (INV-2).
  for (const b of state.blockers) {
    const blocker = el('div', { class: 'blocker' });
    append(blocker, [el('p', {}, b.message), el('p', {}, b.remedy)]);
    root.appendChild(blocker);
  }

  root.appendChild(el('h1', {}, 'What is in these funds'));

  // ---- overview ---------------------------------------------------------
  const overview = el('div');
  append(overview, [
    el(
      'p',
      {},
      `${t.fund_count} funds: ${report.funds.map((f) => f.label).join(', ')}. Between them they hold ${t.union_tickers} companies, and ${t.held_by_all} of those are held by all ${t.fund_count}.`,
    ),
  ]);
  root.appendChild(section('overview', overview));

  // ---- membership, first ------------------------------------------------
  const membershipRows = report.membership.slice(0, MAX_ROWS);
  const membership = el('div');
  if (membershipRows.length > 0) {
    membership.appendChild(
      table(
        ['Company', 'Held by', 'Not held by', 'Average share where held'],
        membershipRows.map((m) => [
          m.name ? `${m.ticker} — ${m.name}` : m.ticker,
          m.held_by.join(', '),
          m.missing_from.join(', '),
          pct(m.mean_weight_among_holders),
        ]),
      ),
    );
    const note = truncatedNote(membershipRows.length, report.membership.length);
    if (note) membership.appendChild(note);
  }
  root.appendChild(section('membership', membership, report.membership.length === 0));

  // ---- the largest departures -------------------------------------------
  const deviations = largestDeviations(result, MAX_ROWS);
  const deviationBody = el('div');
  if (deviations.length > 0) {
    const head = ['Company', 'Fund', 'This fund', 'The others', 'Difference', 'Basis points', ''];
    // The three coloured cells each carry the direction in their text as well:
    // two signed numbers and a word. Colour is never the only channel (SF-21).
    const rows: Cell[][] = deviations.map((d) => {
      const gap = d.weight - d.mean_weight;
      return [
        plain(d.name ? `${d.ticker} — ${d.name}` : d.ticker),
        plain(d.fund_id),
        plain(pct(d.weight)),
        plain(pct(d.mean_weight)),
        directional(points(gap), gap),
        directional(bp(d.peer_delta_bp), d.peer_delta_bp),
        directional(shortVerdict(d.verdict), d.verdict === 'above' ? 1 : d.verdict === 'below' ? -1 : 0),
      ];
    });
    deviationBody.appendChild(directionTable(head, rows));
    deviationBody.appendChild(
      el(
        'p',
        { class: 'faint' },
        'The basis-point column compares each fund with the average of the others, leaving that fund out of it.',
      ),
    );
  }
  root.appendChild(section('deviations', deviationBody, deviations.length === 0));

  // ---- per fund ---------------------------------------------------------
  const summaryBody = el('div');
  summaryBody.appendChild(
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
  );
  root.appendChild(section('fund_summary', summaryBody));

  // ---- the watchlist ----------------------------------------------------
  if (report.focus_tickers.length > 0) {
    const focused = report.consensus.filter((c) => report.focus_tickers.includes(c.ticker));
    const focusBody = el('div');
    if (focused.length > 0) {
      focusBody.appendChild(
        table(
          ['Company', ...report.funds.map((f) => f.id), 'Average'],
          focused.map((c) => [
            c.name ? `${c.ticker} — ${c.name}` : c.ticker,
            ...report.funds.map((f) => {
              const row = c.rows.find((r) => r.fund_id === f.id);
              return row && row.weight !== null ? pct(row.weight) : '—';
            }),
            pct(c.mean_weight),
          ]),
        ),
      );
    }
    root.appendChild(section('focus', focusBody, focused.length === 0));
  }

  // ---- the whole matrix -------------------------------------------------
  const matrixRows = report.consensus.slice(0, MAX_ROWS);
  const matrixBody = el('div');
  matrixBody.appendChild(
    table(
      ['Company', ...report.funds.map((f) => f.id), 'Average'],
      matrixRows.map((c) => [
        c.name ? `${c.ticker} — ${c.name}` : c.ticker,
        ...report.funds.map((f) => {
          const row = c.rows.find((r) => r.fund_id === f.id);
          return row && row.weight !== null ? pct(row.weight) : '—';
        }),
        pct(c.mean_weight),
      ]),
    ),
  );
  const matrixNote = truncatedNote(matrixRows.length, report.consensus.length);
  if (matrixNote) matrixBody.appendChild(matrixNote);
  root.appendChild(section('matrix', matrixBody, report.consensus.length === 0));

  // ---- what was set aside -----------------------------------------------
  const excludedRows = report.excluded.slice(0, MAX_ROWS);
  const excludedBody = el('div');
  if (excludedRows.length > 0) {
    excludedBody.appendChild(
      table(
        ['Row', 'Why it was set aside', 'What the file said'],
        excludedRows.map((e) => [
          e.name ? `${e.identifier} — ${e.name}` : e.identifier,
          readableReason(e.reason),
          e.weight_raw === null ? 'nothing readable' : pct(e.weight_raw),
        ]),
      ),
    );
    const note = truncatedNote(excludedRows.length, report.excluded.length);
    if (note) excludedBody.appendChild(note);
  }
  root.appendChild(section('excluded', excludedBody, report.excluded.length === 0));

  // ---- how each file was read -------------------------------------------
  const diagnosticsBody = el('div');
  diagnosticsBody.appendChild(
    table(
      ['Fund', 'Read as', 'Weights from', 'Published to', 'File dated', 'Rows set aside'],
      report.funds.map((f) => [
        f.label,
        f.mapping_name,
        f.basis === 'market_value' ? 'what each holding is worth' : 'the published percentages',
        f.disclosed_decimals === null ? 'not stated' : `${f.disclosed_decimals} decimal places`,
        f.as_of ?? 'the file does not say',
        String(f.rows_excluded),
      ]),
    ),
  );
  diagnosticsBody.appendChild(
    el(
      'p',
      { class: 'faint' },
      t.tolerance_source === 'computed'
        ? `A difference of ${t.tolerance_bp} basis points or less counts as no difference, taken from the least precise fund here.`
        : `A difference of ${t.tolerance_bp} basis points or less counts as no difference, as set for this run.`,
    ),
  );
  root.appendChild(section('diagnostics', diagnosticsBody));

  // ---- warnings ---------------------------------------------------------
  if (report.warnings.length > 0) {
    const warnings = el('section');
    warnings.appendChild(el('h2', {}, 'Worth knowing'));
    const list = el('ul');
    for (const w of report.warnings) list.appendChild(el('li', {}, w.message));
    warnings.appendChild(list);
    root.appendChild(warnings);
  }

  // ---- the assumptions --------------------------------------------------
  if (state.assumptions.length > 0) {
    const assumptions = el('section');
    assumptions.appendChild(el('h2', {}, 'What these figures rest on'));
    const list = el('ul');
    for (const a of state.assumptions) list.appendChild(el('li', {}, a.text));
    assumptions.appendChild(list);
    root.appendChild(assumptions);
  }

  // ---- keeping it -------------------------------------------------------
  const keep = el('section');
  append(keep, [
    el('h2', {}, 'Keeping this'),
    el(
      'p',
      {},
      'Save the report and you can open it here again next quarter, alongside fresh files for the same funds, and see what each of them has bought, sold and shifted in between. It saves as a folder of spreadsheets plus the report itself, so it is readable without this page — and the report is what this page reads back.',
    ),
  ]);

  const previousPicker = filePicker('.json,application/json', (file) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => h.onLoadPrevious(String(reader.result)));
    reader.readAsText(file);
  });

  const actions = el('div', { class: 'actions' });
  append(actions, [
    el('button', { class: 'primary', onclick: () => h.onDownload() }, 'Save this report'),
    previousPicker,
    el('button', { onclick: () => previousPicker.click() }, 'Open a report saved earlier'),
    el(
      'button',
      {
        onclick: () => {
          void copyText(renderReport(report, result, state.assumptions));
        },
      },
      'Copy as text',
    ),
    ...(state.changes ? [el('button', { onclick: () => h.onChanges() }, 'What has changed')] : []),
    el('button', { onclick: () => h.onBack() }, 'Start again'),
  ]);
  keep.appendChild(actions);
  root.appendChild(keep);

  return root;
}

/** Save the bundle. A blob built here; nothing leaves the machine. */
export function downloadReport(report: ConsensusReport, filename: string): void {
  const bytes = bundleZip(report);
  const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
