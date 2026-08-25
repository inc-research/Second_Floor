// SPDX-License-Identifier: MIT

/**
 * The join key (docs/parsing-heuristics.md §8, docs/algorithm-spec.md
 * "Ticker matching across issuers").
 *
 * v1 joined a fund against a bundled index snapshot, and the two sides spelled
 * a share class two ways at most: `BRK/B` from an issuer, `BRK.B` from
 * Slickcharts. Substituting the separator was the whole rule.
 *
 * v2 joins N issuer files against each other, and the spellings multiply:
 * `BRK.B`, `BRK-B`, `BRK/B`, `BRK B`, and `BRKB` with no separator at all. So
 * the rule grows a second half — a stricter normalisation, and a *squashed*
 * fallback for the issuers who drop the separator entirely. The fallback is
 * resolved in `matching.ts`, never here, because it needs the whole fund set to
 * decide and this function only ever sees one string.
 */

/**
 * Normalise a ticker for cross-issuer matching.
 *
 * Trim, upper-case, settle `-`, `/` and space on `.`, drop anything that is not
 * `A-Z0-9.`, collapse runs of dots, and strip leading and trailing ones.
 *
 * What it deliberately does not do:
 *
 * - It does not merge share classes. `GOOG` and `GOOGL` are different
 *   securities at different weights, and folding them together would silently
 *   answer a question nobody asked.
 * - It does not remove the dot. `BRK.B` stays `BRK.B`; reaching `BRKB` is the
 *   squash fallback's job, and that one is only ever applied with evidence
 *   from the fund set (see `matching.ts`).
 *
 * The space substitution is the one change from v1's `canonicalTicker`, and it
 * is why a foreign listing behaves differently here: `100 HK` becomes `100HK`,
 * which then fails `isUsableTicker` on its leading digit and is disclosed as an
 * identifier rather than compared. That is the oracle's behaviour and it is
 * deliberate — a Hong Kong listing has no counterpart in a set of US funds, and
 * saying so out loud beats carrying it into the comparison as a name every
 * other fund is missing.
 */
export function normaliseTicker(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replaceAll('-', '.')
    .replaceAll('/', '.')
    .replaceAll(' ', '.')
    .replace(/[^A-Z0-9.]/g, '')
    .replace(/\.+/g, '.')
    .replace(/^\.+|\.+$/g, '');
}

/**
 * The separator-free form, used only as a fallback match key.
 *
 * Never applied on its own. `matching.ts` squashes the whole union and merges a
 * bucket only when the fund set proves the two spellings are one security.
 */
export function squashTicker(normalised: string): string {
  return normalised.replaceAll('.', '');
}

/**
 * The longest thing that can still be a symbol.
 *
 * US listed symbols run to five characters. Twelve leaves room for the longer
 * identifiers issuers put in a ticker column and still excludes prose — issuer
 * exports end with footer rows whose first cell is a sentence, and without a
 * limit a legal disclaimer becomes a holding every other fund is missing.
 */
const MAX_TICKER_LENGTH = 12;

/**
 * Whether a normalised ticker is usable as a join key at all.
 *
 * The leading-digit test is the oracle's, and it is doing more work than it
 * looks. No US equity symbol starts with a digit; identifiers that do are
 * internal bookkeeping — `2602335D` for a contra line, `912797TY3` for a
 * Treasury bill, `100HK` for a foreign listing. A row failing this is disclosed
 * with a reason, never dropped (INV-3).
 */
export function isUsableTicker(normalised: string): boolean {
  if (normalised === '') return false;
  if (normalised.length > MAX_TICKER_LENGTH) return false;
  return true;
}

// ---------------------------------------------------------------------------
// The reading stage
// ---------------------------------------------------------------------------
//
// `normaliseTicker` above is the *join* key: the form two issuer files must
// agree on before their weights can be differenced. What follows is the
// *reading* rule, used by `holdings.ts` while a single file is still being
// turned into rows. The two are kept apart deliberately.
//
// They compose safely in that order. `canonicalTicker` performs a subset of
// `normaliseTicker`'s substitutions and `normaliseTicker` is idempotent over
// its own output, so normalising a canonicalised ticker gives the same string
// as normalising the raw one. Nothing downstream depends on which path a
// ticker took.

/**
 * v1's §5.1 rule, kept because the holdings reader is kept.
 *
 * Trim, upper-case, and settle the class-share separator on `.`. It leaves
 * spaces and unrecognised characters alone, which is what makes it the right
 * rule at *reading* time: a row whose identifier is `IVV US FLEX` or a footer
 * sentence still looks like what it is, and can be disclosed as such, rather
 * than being compressed into something that resembles a symbol.
 */
export function canonicalTicker(raw: string): string {
  return raw.trim().toUpperCase().replaceAll('-', '.').replaceAll('/', '.');
}

/**
 * Drop a trailing exchange code, for the files whose convention is to add one
 * (SF-24).
 *
 * Dimensional writes `DG US` for Dollar General and `TRS US` for TriMas — 1,927
 * of DXUV's 2,037 rows — so the code says which file this is, not which market
 * the security trades on. Read literally, that fund overlaps a US large-cap
 * peer on five names; once the code is dropped, on 406.
 *
 * Opt-in per mapping, never a default, and what it did is counted and said out
 * loud. Only a code separated by a space is dropped, so `UHAL/B U` becomes
 * `UHAL/B` and `FCFS` — which the same file writes with no code — is untouched.
 * Longest suffix first, so `US` is tried before `U`.
 */
export function stripExchangeSuffix(raw: string, suffixes: readonly string[]): string {
  const trimmed = raw.trim();
  const ordered = [...suffixes].sort((a, b) => b.length - a.length);
  for (const suffix of ordered) {
    if (suffix === '') continue;
    const tail = ` ${suffix}`;
    if (trimmed.length > tail.length && trimmed.toUpperCase().endsWith(tail.toUpperCase())) {
      return trimmed.slice(0, trimmed.length - tail.length).trim();
    }
  }
  return trimmed;
}

/**
 * Whether a canonicalised identifier could be a holding's symbol at all.
 *
 * The reading-stage counterpart to `isUsableTicker`, and deliberately looser:
 * it admits `100 HK` and `912797TY3`, because at reading time those are rows
 * the file really does contain and INV-3 requires them to be accounted for.
 * The join stage is where they stop being comparable.
 *
 * The length and space limits are not fussiness. Issuer exports end with footer
 * rows whose first cell is a sentence — one closes with `Holdings are subject
 * to change.` and a paragraph of boilerplate — and that cell lands in the
 * ticker column. Without a limit it is "usable", and a legal disclaimer becomes
 * a holding.
 */
export function isReadableIdentifier(canonical: string): boolean {
  if (canonical === '') return false;
  if (canonical === '-' || canonical === '--' || canonical === 'N/A' || canonical === 'NA') {
    return false;
  }
  if (canonical.length > MAX_TICKER_LENGTH) return false;
  // One space separates a foreign listing from its exchange code. Two is prose,
  // or an option description like `IVV US FLEX`.
  if ((canonical.match(/ /g) ?? []).length > 1) return false;
  // Must contain at least one letter. A bare number is a row index or a CUSIP
  // fragment, not a symbol.
  return /[A-Z]/.test(canonical);
}
