// SPDX-License-Identifier: MIT

/**
 * Matching one security across issuers
 * (docs/algorithm-spec.md "Ticker matching across issuers").
 *
 * `normaliseTicker` settles `BRK-B`, `BRK/B` and `BRK B` on `BRK.B`. What it
 * cannot settle is the issuer who drops the separator altogether and writes
 * `BRKB`, because removing the dot from everything would also merge securities
 * that genuinely differ by one.
 *
 * So the squashed form is a *fallback*, and it needs evidence. v1 could ask an
 * index which spelling was right; v2 has no privileged fund to ask, so both
 * spellings can appear in the union and a bare squash test cannot tell "one
 * security written two ways" from "two securities".
 *
 * The distinguishing evidence is this: **if any single fund lists both forms,
 * they must be different securities to that issuer**, and they are left alone.
 * If no fund lists both, they are two notations for one holding and can be
 * brought together. That test is the whole rule, and it is why an ambiguous
 * squash is flagged rather than merged — a silent incorrect merge is a far
 * worse failure than a membership exception the reader can see and check.
 */

import { squashTicker } from './tickers.ts';
import { fsum } from './sum.ts';
import type { Holding } from './holdings.ts';
import type { TickerRemap } from './schema/types.ts';

export interface AlignmentInput {
  fund_id: string;
  holdings: readonly Holding[];
}

export interface Alignment {
  /** Squashed form → the spelling everything is brought to. */
  canonical: Map<string, string>;
  /** Squashed forms that could not be settled, with the spellings involved. */
  ambiguous: Map<string, string[]>;
  remaps: TickerRemap[];
}

/**
 * Decide, across the whole fund set, which spellings are one security.
 *
 * Where a bucket has to pick a winner it takes the spelling most funds use, and
 * breaks a tie toward the dotted form — the dot is what `normaliseTicker`
 * produces from every separator, so it is the form the rest of the app already
 * agrees on.
 */
export function buildAlignment(funds: readonly AlignmentInput[]): Alignment {
  const counts = new Map<string, number>();
  const perFund: Set<string>[] = [];

  for (const fund of funds) {
    const forms = new Set<string>();
    for (const h of fund.holdings) {
      forms.add(h.ticker);
      counts.set(h.ticker, (counts.get(h.ticker) ?? 0) + 1);
    }
    perFund.push(forms);
  }

  const buckets = new Map<string, string[]>();
  for (const ticker of counts.keys()) {
    const key = squashTicker(ticker);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(ticker);
    else buckets.set(key, [ticker]);
  }

  const canonical = new Map<string, string>();
  const ambiguous = new Map<string, string[]>();

  for (const [key, forms] of buckets) {
    if (forms.length === 1) {
      canonical.set(key, forms[0] as string);
      continue;
    }
    // Any one fund listing two of these spellings settles it: to that issuer
    // they are different securities, so they are not notations of one holding.
    const oneFundHoldsBoth = perFund.some(
      (held) => forms.filter((f) => held.has(f)).length > 1,
    );
    if (oneFundHoldsBoth) {
      ambiguous.set(key, [...forms].sort());
      continue;
    }
    let winner = forms[0] as string;
    for (const form of forms) {
      const a = counts.get(form) ?? 0;
      const b = counts.get(winner) ?? 0;
      if (a > b || (a === b && form.includes('.') && !winner.includes('.'))) winner = form;
    }
    canonical.set(key, winner);
  }

  const remaps: TickerRemap[] = [];
  const settled = new Set(canonical.values());
  for (const fund of funds) {
    for (const h of fund.holdings) {
      if (settled.has(h.ticker)) continue;
      const hit = canonical.get(squashTicker(h.ticker));
      if (hit !== undefined && hit !== h.ticker) {
        remaps.push({ fund_id: fund.fund_id, from: h.ticker, to: hit });
      }
    }
  }

  return { canonical, ambiguous, remaps };
}

/**
 * Rewrite one fund's holdings to the settled spellings.
 *
 * An exact match always wins, so a fund already using the canonical form is
 * untouched. A rewrite can collide with a row the fund already had — a file
 * carrying both `BRKB` and `BRK.B` where the set settled on the latter — so the
 * result is folded, summing weights.
 */
export function applyAlignment(
  holdings: readonly Holding[],
  alignment: Alignment,
): Holding[] {
  const settled = new Set(alignment.canonical.values());
  const out = new Map<string, Holding>();

  for (const h of holdings) {
    let ticker = h.ticker;
    if (!settled.has(ticker)) {
      const hit = alignment.canonical.get(squashTicker(ticker));
      if (hit !== undefined) ticker = hit;
    }
    const existing = out.get(ticker);
    if (existing) {
      existing.weight_raw = fsum([existing.weight_raw, h.weight_raw]);
    } else {
      out.set(ticker, { ...h, ticker });
    }
  }
  return [...out.values()];
}
