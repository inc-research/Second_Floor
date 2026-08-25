# Second Floor v2 — Parsing Heuristics Spec

## Why this doc exists separately from the algorithm spec

The consensus math (mean, delta, tolerance) is a handful of arithmetic rules
and is low-risk to port. The part that's actually hard, and easy to
flatten into "close enough" during a mechanical translation, is *getting a
clean [Ticker, Weight, Name] table out of whatever file a random issuer
publishes.* That's most of the original module's line count, and it exists
because real holdings files are inconsistent: different column names,
preamble rows before the real header, multiple stacked tables in one file,
and — from copy-pasted web tables — files that got mangled into one column
entirely.

Every rule below should be ported with its reasoning intact and covered by a
fixture file, not just transliterated line-by-line.

## 1. Raw file ingestion — assume nothing about shape

Issuer files are ragged: a preamble line like `"Fund Holdings as of, Aug 19
2026"` is narrower than the actual table below it. A naive CSV parser that
locks column count from the first row will silently truncate or corrupt the
real holdings table.

**Rule:** parse the file with no header assumption, read every row as raw
string cells, and pad every row out to the width of the widest row in the
file *before* attempting to find a header.

- CSV: use a parser with delimiter auto-detection (comma / semicolon / tab /
  pipe) rather than assuming comma — Papaparse's auto-detect covers this.
- Excel (`.xlsx`/`.xls`): read all sheets as raw string grids (SheetJS,
  `header: 1` / raw mode) — same "no header assumption" rule applies.
- Normalize empty-string cells to a null/blank sentinel consistently before
  any downstream detection logic runs.

## 2. Recover tables pasted as a single column ("vertical paste")

Copying a rendered web table (an issuer's holdings tab, a benchmark listing
page) out of a browser often yields one cell per line: every header cell on
its own line, then every record's cells in order, with no single line
containing both a ticker and a weight. Header detection fails on this shape
because it's looking for a row, not a stream.

**Detection:** only attempt this recovery if (a) the file has a nontrivial
number of rows (original threshold: 14+) and (b) at most one populated cell
per row across the whole file — i.e. it's genuinely one value per line, not
just a sparse table.

**Recovery:**
1. Flatten all non-empty cells into a single ordered list.
2. Try candidate row-widths `k` (start from the position of the first
   numeric-looking cell, since that's usually where the header block ends;
   then sweep a reasonable range, e.g. 2–16).
3. A candidate `k` is valid if: the remaining cell count divides evenly by
   `k`, the first `k` cells (the presumed header) contain something matching
   the ticker-alias vocabulary AND something matching the weight- or
   value-alias vocabulary, and — checking the actual data — at least ~80% of
   the values in the presumed weight/value column position parse as numbers.
4. On the first valid `k`, re-chunk the flat list into a `k`-wide table
   (header row + records) and hand that to normal header detection.
5. If no `k` validates, return the input unchanged — let it fail downstream
   with a normal "couldn't find a header" error rather than silently
   mangling a file that just happens to be narrow.

## 3. Column-name vocabularies (alias matching, not exact match)

Issuers don't agree on column names. Match by *substring containment* against
a normalized cell (lowercased, punctuation collapsed to spaces, whitespace
collapsed), not exact string equality.

| Field | Alias examples to match against |
|---|---|
| Ticker | `ticker`, `symbol`, `holding ticker`, `ticker symbol`, `local symbol`, `issue ticker`, `sedol ticker` |
| Weight | `weight`, `% of net assets`, `percent of net assets`, `portfolio weight`, `% of fund`, `percentage of fund`, `weighting`, `fund weight`, `% of total`, `net assets %`, `% net assets`, `allocation` |
| Name | `name`, `security name`, `company`, `holding name`, `holdings`, `description`, `security description`, `issuer name`, `company name` |
| Market value | `market value`, `base market value`, `value`, `market value ($)`, `position value`, `notional value` |

Keep these as a data table (JSON/const array), not inline conditionals — new
issuer formats will need new aliases added without touching logic.

## 4. Header row detection

Scan the first N rows (original: 30) of the raw grid and score each row:

- +2 if it contains a ticker-alias cell
- +2 if it contains a weight-alias cell
- +1 if it contains a market-value-alias cell
- small tiebreak bonus for having more populated cells (capped, so a wide
  row doesn't always win purely on width)

A row only qualifies as a header candidate if it has **both** a ticker alias
and (a weight alias **or** a value alias) — name/value alone isn't enough.
Take the highest-scoring qualifying row. If none qualifies, raise a clear
error naming the file, rather than guessing.

## 5. Multiple stacked tables in one file

Some issuer files contain more than one table (e.g. equity holdings followed
by a separate futures/cash table with its own header row further down).

**Rule:** find *all* header-row candidates in the file, not just the best
one, and treat the file as N blocks bounded by consecutive header rows.
Parse each block independently.

- Default policy: use the **largest** block (most parsed rows) as "the"
  holdings table, and emit a warning naming the other block(s) found and
  how many rows each had, so the user/dev can see what was excluded rather
  than losing it silently.
- Allow an explicit override to pick a specific block by header-row index,
  or to concatenate/merge all blocks (deduping by ticker with weights
  summed) when that's the right call for a given file.

## 6. Weight/number parsing

Values arrive as `"7.24%"`, `"1,234.00"`, `"$1,234"`, `"(0.55)"` (accounting
negative), or plain junk. Parse permissively, fail to null (not zero) on
anything unparseable:

1. If already numeric, pass through.
2. Detect and strip parens-as-negative: `"(0.55)"` → `-0.55`.
3. Strip `%`, `$`, thousands separators, non-breaking spaces.
4. Empty string, `-`, `--` → null, not zero.
5. Anything that still doesn't parse as a float → null, and the row should
   be excluded downstream (with the reason logged), not treated as a 0%
   holding.

## 7. Cash / non-equity row exclusion

Maintain an explicit exclusion set of ticker-like strings that represent
cash, cash-equivalents, or "other assets" lines rather than real holdings
(e.g. blank, `-`, `--`, `n/a`, `cash`, `usd`, `us dollar`, `cash & other`,
`cash and other`, common issuer-specific cash-sleeve placeholders). Filter
these out — and any row whose ticker doesn't survive as a 1–12 character
token after cleaning — before renormalizing weights. Log every excluded row
(fund, raw ticker/name/weight, reason) for the diagnostics panel; don't drop
silently.

## 8. Ticker normalization and cross-issuer matching

See algorithm-spec.md §"Ticker matching across issuers" for the full rule
(normalize → squash-fallback → never auto-merge ambiguous squashes). The
normalization function itself:

1. Trim, uppercase.
2. Replace `-`, `/`, and spaces with `.`.
3. Strip anything outside `[A-Z0-9.]`.
4. Collapse repeated dots to one, strip leading/trailing dots.

## 9. Duplicate tickers within one fund's file

If a fund's file lists the same ticker on more than one row (common with
files that include both a primary line and a strategy/derivative overlay
line for the same name), group by normalized ticker and sum weights, keeping
the first non-null name. Log the duplicate count per fund in diagnostics.

## 10. "As-of" date detection

Scan the preamble rows (everything before the header row) for an explicit
"as of" style label first (`as of`, `as at`, `holdings date`, `effective
date`, `report date`, case-insensitive) and parse the date near it. If
nothing matches, fall back to scanning the preamble for *any* parseable
date. Support at minimum: `YYYY-MM-DD`, `MM/DD/YYYY`, `Month D, YYYY` (and
abbreviated month), `D-Mon-YYYY`. Surface a **date alignment warning** when
funds being compared have different as-of dates — this matters because
weights are implicitly priced as of that date, and comparing across
mismatched dates conflates real portfolio differences with market movement.

## 11. Weight resolution / decimal-precision detection

For each fund, sample disclosed weight values (original: first ~400
non-null rows) and determine the modal number of decimal places actually
present. This becomes that fund's resolution floor (e.g. 2 decimals →
~0.5bp floor) and feeds the tolerance calculation in algorithm-spec.md. Do
this per fund — funds are not assumed to share a common precision.

## Fixtures to build alongside this port

At minimum, one fixture file per pattern above, ideally sourced from real
(or realistic reconstructions of) issuer formats:

- A standard clean file (single header row, ticker/weight/name columns
  obviously named) — the baseline case.
- A file with a multi-line preamble before the real header (issuer
  "as of" banner rows).
- A file with two stacked tables (equities + a futures/cash block).
- A vertical-paste file (one cell per line, from a copy-pasted web table).
- A file using an unusual alias for one or more columns (e.g. `"Weighting"`
  instead of `"Weight"`, `"Local Symbol"` instead of `"Ticker"`).
- A file with at least one accounting-negative or currency-formatted weight
  value.
- A file with a share-class ticker written in a different convention than
  another fixture (`BRK.B` vs `BRKB`) to exercise squash-matching.
- A file with a genuinely ambiguous squash collision (two different tickers
  that squash to the same string) to confirm it's flagged, not merged.
