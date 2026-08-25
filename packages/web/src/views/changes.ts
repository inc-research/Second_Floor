// SPDX-License-Identifier: MIT

/**
 * The three across-time answers, per fund.
 *
 * The dates are printed together at the top of each fund, because a change over
 * three months and the same change over three years are different things, and
 * the reader is the only one who knows which this is.
 */

import { el, append, table } from '../dom.ts';
import { directionTable, directional, plain, type Cell } from '../table.ts';
import { pct, plainDeck, points, type SectionKey } from '../shim.ts';
import type { AppState } from '../state.ts';

const MAX_ROWS = 30;

export interface ChangesHandlers {
  onBack: () => void;
}

function section(key: SectionKey, body: HTMLElement | null, absent = false): HTMLElement {
  const s = plainDeck[key];
  const node = el('section');
  append(node, [el('h3', {}, s.title), el('p', {}, s.mechanism)]);
  node.appendChild(
    absent || body === null ? el('p', { class: 'faint' }, s.whenAbsent) : body,
  );
  node.appendChild(el('p', { class: 'faint' }, `What would change this: ${s.whatWouldChangeIt}`));
  return node;
}

function days(earlier: string | null, later: string | null): number | null {
  if (earlier === null || later === null) return null;
  const a = Date.parse(`${earlier}T00:00:00Z`);
  const b = Date.parse(`${later}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

export function changesView(state: AppState, h: ChangesHandlers): HTMLElement {
  const comparison = state.changes!;
  const root = el('section');
  append(root, [el('h1', {}, 'What has changed')]);

  for (const f of comparison.funds) {
    const block = el('section', { class: 'fund' });
    const gap = days(f.previous_as_of, f.current_as_of);
    append(block, [
      el('h2', {}, f.label),
      el(
        'p',
        {},
        f.previous_as_of && f.current_as_of
          ? `A file from ${f.previous_as_of} against one from ${f.current_as_of}${
              gap === null ? '' : ` — ${gap} days apart`
            }.`
          : 'One of these two files does not say what day it is from, so the gap between them is unknown.',
      ),
    ]);

    const removed = el('div');
    if (f.removed.length > 0) {
      removed.appendChild(
        table(
          ['Company', 'Share it had'],
          f.removed.slice(0, MAX_ROWS).map((r) => [
            r.name ? `${r.ticker} — ${r.name}` : r.ticker,
            pct(r.weight),
          ]),
        ),
      );
    }
    block.appendChild(section('removed', removed, f.removed.length === 0));

    const added = el('div');
    if (f.added.length > 0) {
      added.appendChild(
        table(
          ['Company', 'Share it has now'],
          f.added.slice(0, MAX_ROWS).map((a) => [
            a.name ? `${a.ticker} — ${a.name}` : a.ticker,
            pct(a.weight),
          ]),
        ),
      );
    }
    block.appendChild(section('added', added, f.added.length === 0));

    const moved = el('div');
    if (f.moved.length > 0) {
      const rows: Cell[][] = f.moved.slice(0, MAX_ROWS).map((m) => [
        plain(m.name ? `${m.ticker} — ${m.name}` : m.ticker),
        plain(pct(m.weight_previous)),
        plain(pct(m.weight_current)),
        // Signed, so the direction survives without the colour (SF-21).
        directional(points(m.change), m.change),
      ]);
      moved.appendChild(directionTable(['Company', 'Was', 'Now', 'Change'], rows));
    }
    if (f.unchanged > 0) {
      moved.appendChild(
        el(
          'p',
          { class: 'faint' },
          `${f.unchanged} ${f.unchanged === 1 ? 'company is' : 'companies are'} held at exactly the same share as before.`,
        ),
      );
    }
    block.appendChild(section('moved', moved, f.moved.length === 0 && f.unchanged === 0));

    root.appendChild(block);
  }

  root.appendChild(
    el('button', { onclick: () => h.onBack() }, 'Back to the report'),
  );
  return root;
}
