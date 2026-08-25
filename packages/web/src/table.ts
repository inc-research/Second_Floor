// SPDX-License-Identifier: MIT

/**
 * A table whose cells can carry direction.
 *
 * The vendored `dom.ts` has a `table()` for plain tables and it is used
 * everywhere one will do. This is the Second Floor version for the two tables
 * that colour a cell — the departures and the across-time moves — and it exists
 * because the alternative was rendering a plain table and then reaching back
 * into it with `querySelectorAll` to paint cells.
 *
 * That alternative is worse for two reasons. It builds the wrong thing and then
 * corrects it, which is a shape that quietly breaks the moment the markup
 * changes underneath it. And it needs DOM query methods that the vendored test
 * shim does not have, so the coloured half of the report would only ever be
 * exercised in a browser — which is to say, not on any commit.
 *
 * **Colour never carries meaning on its own** (SF-21). A cell given a direction
 * class must also carry a sign or a word, so the report survives being printed,
 * screenshotted in grey, or read by one of the roughly one man in twelve who
 * does not tell red from green. This module cannot enforce that on its own —
 * `assertSigned` below is what does, and the view tests call it.
 */

import { el } from './dom.ts';

/** One cell: the text, and optionally the direction it carries. */
export interface Cell {
  text: string;
  /** `above`, `below`, or nothing. Never the only carrier of the meaning. */
  direction?: 'above' | 'below';
}

export function plain(text: string): Cell {
  return { text };
}

/** A cell whose direction is coloured — and is also in the text. */
export function directional(text: string, value: number): Cell {
  return value === 0 ? { text } : { text, direction: value > 0 ? 'above' : 'below' };
}

/**
 * Whether a cell's text carries its direction without the colour.
 *
 * A signed number does (`+1.20`, `−0.35`), and so does a word. A bare number
 * does not, and that is the failure this catches.
 */
export function carriesDirectionInText(cell: Cell): boolean {
  if (cell.direction === undefined) return true;
  return /[+−-]/.test(cell.text) || /[A-Za-z]/.test(cell.text);
}

/**
 * A table with direction-carrying cells, wrapped so wide tables scroll inside
 * their own container rather than pushing the page sideways.
 */
export function directionTable(headers: readonly string[], rows: readonly Cell[][]): HTMLElement {
  const wrap = el('div', { class: 'scroll-x' });
  const node = el('table');

  if (headers.some((h) => h.trim() !== '')) {
    const head = el('thead');
    const row = el('tr');
    for (const h of headers) row.appendChild(el('th', {}, h));
    head.appendChild(row);
    node.appendChild(head);
  }

  const body = el('tbody');
  for (const cells of rows) {
    const row = el('tr');
    cells.forEach((cell, i) => {
      const classes = [i === 0 ? '' : 'num', cell.direction ?? ''].filter((c) => c !== '');
      row.appendChild(el('td', { class: classes.join(' ') }, cell.text));
    });
    body.appendChild(row);
  }
  node.appendChild(body);

  wrap.appendChild(node);
  return wrap;
}
