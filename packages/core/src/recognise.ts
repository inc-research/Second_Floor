// SPDX-License-Identifier: MIT

/**
 * Which shipped mapping was this file written for? (FF D-41, at Second Floor's
 * scale.)
 *
 * A holdings file from a large issuer is not an arbitrary CSV: the header row
 * and the file name are both stable. Asking someone to answer five dropdowns
 * about a file whose shape is already known is the step at which an ordinary
 * person gives up, and this audience is the whole point (AGENTS.md §1).
 *
 * The line this must not cross is FF D-17. **Nothing about an issuer is encoded
 * here.** A profile is an ordinary mapping in `examples/`, the signatures live
 * in the mapping data, and supporting another issuer is a JSON file.
 *
 * Two rules carried over from First Floor because both were load-bearing there:
 *
 * - A signature only *nominates* a profile. The profile must then actually read
 *   the file before it is offered, so a signature that matches a file whose body
 *   is something else is discarded on the result (FF D-39).
 * - The file name may only ever *add* confidence, never be required. Renaming a
 *   download is the likelier accident, so a renamed file is still recognised
 *   from its columns alone.
 */

import { parseCsv } from './adapters/csv.ts';
import { readHoldings, rowsBalance } from './holdings.ts';
import type { HoldingsMapping } from './schema/types.ts';

/** Below this, a nomination is not offered and the user maps columns by hand. */
export const RECOGNITION_THRESHOLD = 0.8;

export interface Recognition {
  mapping: HoldingsMapping;
  /** 0–1. Headers carry most of it; the file name and preamble only add. */
  confidence: number;
  /**
   * What the recogniser noticed, in sentences a person can check.
   *
   * A page that silently fills a form in is asking to be trusted about
   * something the user can no longer see. So it says what it matched.
   */
  evidence: string[];
  /** Equity rows the mapping actually read. The half of the test that is observable. */
  rows_read: number;
  /** The fund's ticker, when the file name gave one up. */
  ticker_hint?: string;
}

/** Punctuation and spacing vary between exports of the same format; the words do not. */
function normaliseHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Score one mapping against a file.
 *
 * Returns null when the mapping carries no signature, or when it read nothing —
 * being unable to parse someone's export is ordinary and should fall through to
 * the manual mapper, not to an error (FF D-39).
 */
function score(
  text: string,
  filename: string | undefined,
  mapping: HoldingsMapping,
): Recognition | null {
  const signature = mapping.match;
  if (!signature) return null;

  const evidence: string[] = [];

  const table = parseCsv(text, {
    ...(mapping.delimiter !== undefined ? { delimiter: mapping.delimiter } : {}),
    ...(mapping.header_row !== undefined ? { headerRow: mapping.header_row } : {}),
  });
  const present = new Set(table.headers.map(normaliseHeader));

  const wanted = signature.headers.map(normaliseHeader);
  const matched = wanted.filter((h) => present.has(h));
  if (wanted.length === 0) return null;
  const headerScore = matched.length / wanted.length;

  if (matched.length > 0) {
    evidence.push(
      `${matched.length} of ${wanted.length} expected column headings are present, including ${signature.headers
        .filter((h) => present.has(normaliseHeader(h)))
        .slice(0, 3)
        .join(', ')}.`,
    );
  }

  // The preamble only adds. A file whose issuer changed its title line is still
  // the same format.
  let preambleBonus = 0;
  let tickerHint: string | undefined;
  if (signature.preamble && signature.preamble.length > 0) {
    const above = table.rows
      .slice(0, table.headerRow)
      .map((r) => r.join(' '))
      .join('\n');
    const hits = signature.preamble.filter((p) => above.includes(p));
    if (hits.length > 0) {
      preambleBonus = 0.05 * (hits.length / signature.preamble.length);
      evidence.push(`The lines above the table mention ${hits.map((h) => `“${h}”`).join(' and ')}.`);
    }
  }

  // The file name may only ever add confidence (FF D-41).
  let filenameBonus = 0;
  if (signature.filename && filename !== undefined) {
    const m = new RegExp(signature.filename).exec(filename);
    if (m) {
      filenameBonus = 0.05;
      tickerHint = m.groups?.['ticker']?.toUpperCase();
      evidence.push(
        tickerHint
          ? `The file name matches this issuer’s pattern, and names the fund ${tickerHint}.`
          : 'The file name matches this issuer’s pattern.',
      );
    }
  }

  // FF D-39's load-bearing half: whether a mapping works is observable.
  const read = readHoldings(text, mapping);
  if (read.holdings.length === 0) return null;
  if (!rowsBalance(read)) return null;

  evidence.push(
    `Reading it that way finds ${read.holdings.length} ${
      read.holdings.length === 1 ? 'share holding' : 'share holdings'
    }${read.excluded.length > 0 ? ` and ${read.excluded.length} other holdings such as options or cash` : ''}.`,
  );

  return {
    mapping,
    confidence: Math.min(1, headerScore + preambleBonus + filenameBonus),
    evidence,
    rows_read: read.holdings.length,
    ...(tickerHint !== undefined ? { ticker_hint: tickerHint } : {}),
  };
}

/**
 * Recognise a file's format among the shipped mappings.
 *
 * Returns every candidate above the threshold, best first, so a caller can show
 * the runner-up rather than pretending there was only ever one answer. Empty
 * when nothing fits, which is an ordinary outcome and routes to the manual
 * mapper.
 */
export function recogniseFormat(
  text: string,
  mappings: readonly HoldingsMapping[],
  filename?: string,
): Recognition[] {
  const scored: Recognition[] = [];
  for (const mapping of mappings) {
    const r = score(text, filename, mapping);
    if (r !== null && r.confidence >= RECOGNITION_THRESHOLD) scored.push(r);
  }
  return scored.sort((a, b) =>
    b.confidence !== a.confidence ? b.confidence - a.confidence : b.rows_read - a.rows_read,
  );
}
