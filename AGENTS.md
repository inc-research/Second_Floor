# Second Floor — build brief

For the agent building this. Read this file and `DECISIONS.md` before writing anything.

Decisions are cited as **SF-nn** and live in `DECISIONS.md`. Decisions inherited from the companion
app are cited as **FF D-nn** and live in `export_fund_profiler/DECISIONS.md`. Computational rules are
cited as **§n** and live in §5 of this file. Invariants are cited as **INV-n** and live in §2. When
you write code that depends on one of these, cite it in a comment — that is the house style of this
family, and it is what lets the next agent tell a considered choice from an accident.

---

## §1 · What this is

Second Floor takes a fund's holdings file and a benchmark index, and says exactly how the two
differ. It is for someone who owns an ETF — through a workplace plan, or because somebody
recommended it — and wants to know what is actually inside it compared to the index it is measured
against.

It answers seven questions and no others (SF-01).

**From one holdings file and one benchmark:**

1. What tickers are in the fund that are not in the benchmark?
2. What tickers are in the benchmark that are excluded from the fund?
3. What tickers are in both?
4. For each ticker in both, what is the difference in weighting between the fund and the benchmark?

**From one holdings file and a report saved earlier:**

5. Have any tickers from the previous report been removed from the fund? Which, and at what weights?
6. Have any tickers been added since the previous report? Which, and at what weights?
7. For each ticker in both reports, has its weight in the fund changed, and by how much?

### What it does not do

- It does not give advice, rank funds, or say what to hold (SF-04).
- It does not fetch anything, monitor anything, or run on a schedule. Nothing is uploaded (SF-03).
- It does not forecast. Every number is arithmetic on two dated lists.
- It does not look through a fund held inside another fund (SF-10).
- It does not evaluate. "Held at 8.59% against 7.62% in the index" is the output. "Overweight" is
  jargon for the same thing and is not used; "too concentrated" is a verdict and is not knowable.

### Who is reading it

The directive names the audience: a blue-collar worker who wants to understand an investment they
already own or have been pitched. Not a hostile reader, not an ignorant one — an intelligent adult
who has not been given the vocabulary. Every interface and report decision resolves toward that
person. When a sentence could be shorter or a word could be plainer, it should be.

---

## §2 · Invariants

Numbered so that code can cite them.

**INV-1 · A figure never appears without the assumptions that produced it.**
A weight difference depends on the benchmark's date, on which rows were excluded, and on the
normalisation in §5.4. A renderer must not be able to reach the number without also holding those.
First Floor enforces this with `Figure<T>` binding values to assumption lines (`report.ts`); use the
same shape.

**INV-2 · A missing input blocks its metric and names a remedy. Nothing is defaulted quietly.**
The blocker model in `diagnostics.ts` is vendored for exactly this. `remedy` is required (SF-15).
Never substitute a zero and proceed — a zero weight difference and an unknown weight difference are
opposite claims.

**INV-3 · Every row of every input file is accounted for.**
Each row is compared, or counted and disclosed with a stated reason (SF-09). The count of rows in
must equal compared + excluded + unreadable + ignored, and that identity is a test, not a hope
(`rowsBalance` in `core/src/holdings.ts`).

The fourth bucket is not padding. *Excluded* means the fund holds it and it is not a share — an
option, cash, a future — and its weight belongs in the "what else is in here" disclosure.
*Ignored* means the row is not a holding at all: issuer exports end with footers, and the JPMorgan
file closes with `Holdings are subject to change.` and a paragraph of brand boilerplate, both of
which land in the ticker column. Folding those into the excluded ledger would assert that the fund
holds a legal disclaimer.

**INV-4 · The join key is the canonical ticker and nothing else.**
§5.1. Not the name, not the CUSIP, not a fuzzy match. If a ticker is missing from a row, the row is
unreadable and is disclosed as such under INV-3.

**INV-5 · The report JSON and the on-page report carry the same numbers.**
The JSON is the artifact; the page renders it (SF-13). The page may round — rounding happens at the
render boundary, never in the core, following First Floor's `copy/src/render.ts`. It may not compute.

**INV-6 · No network call after page load, and no secret in the bundle.**
SF-03. Enforced at build (SF-18's `url()` assertion) and checked at Phase 6's gate.

**INV-7 · Prose passes the lint.**
The vendored `lint.ts` plus §7's additions, run over the whole copy deck as a test.

---

## §3 · Repository layout

Standalone repository rooted at this directory. `git init` here; `export_fund_profiler/` stays as a
read-only reference and is **not** built, tested, or deployed — add it to `.gitignore`'s sibling
concerns by leaving it out of the workspaces glob and the tsconfig references.

```
2f_stadium/
  AGENTS.md              this file
  DECISIONS.md           the register
  SPEC.md                §5 extracted, once it outgrows this file
  README.md              short; the real instructions are in the app (SF-22)
  LICENSE                MIT, code
  LICENSE-CONTENT        CC BY 4.0, prose
  package.json           workspaces, node >= 22.18.0
  tsconfig.base.json  tsconfig.json

  benchmark_constants/
    benchmarks.json            the SF-07 manifest — as_of, name, source_note, parser
    sp500_slickcharts.txt      503 constituents
    nasdaq100_slickchart.txt   102 constituents

  packages/core/src/
    tickers.ts             §5.1 canonicalisation
    benchmarks.ts          §5.2 Slickcharts markdown → Benchmark
    benchmarks.generated.ts  emitted by scripts/build-benchmarks.mjs
    holdings.ts            §5.3, §5.4 CSV → Holding[] + ExclusionLedger
    mappings.generated.ts  emitted from examples/mapping_*.json
    compare.ts             §5.5 the four answers
    longitudinal.ts        §5.6 the three answers
    report.ts              assembles; renders nothing
    schema/types.ts  schema/validate.ts
    adapters/csv.ts †  adapters/optionNames.ts †  sum.ts †
    adapters/xlsx.ts       .xlsx → CSV text; the one async thing in the core (SF-25)
    diagnostics.ts ‡

  packages/copy/src/
    plain.ts  render.ts  types.ts  lint.ts †

  packages/web/src/
    main.ts  state.ts  dom.ts †
    views/  start.ts  mapper.ts  report.ts  compare.ts  guide.ts
  packages/web/fonts/      Arvo, Newsreader (woff2, SF-18)
  packages/web/public/     index.html, styles.css source

  schemas/
    benchmark.schema.json
    fund_report.schema.json
    holdings_mapping.schema.json

  scripts/
    build-benchmarks.mjs   .txt + manifest → benchmarks.generated.ts
    generate-mappings.mjs  examples/mapping_*.json → mappings.generated.ts
    check-vendored.mjs     SF-17 drift check

  examples/    mapping_*.json (source), a sample report; real issuer downloads
               land here and are gitignored — data, not repository content
  fixtures/    synthetic look-alikes for committed tests (FF D-31)
               plus test/xlsx-fixture.ts, which builds workbooks in memory
  .github/workflows/pages.yml
```

`†` = vendored from First Floor, verbatim and drift-checked (SF-17).
`‡` = adapted from First Floor; shape kept, contents Second Floor's own.

### The vendored files

Copy each with a header naming its origin, then do not touch the body.

| Destination | Source under `export_fund_profiler/` | Why |
|---|---|---|
| `core/src/adapters/csv.ts` † | `packages/core/src/adapters/csv.ts` | RFC 4180 with BOM, CRLF, quoted newlines, ragged rows, header-row detection; `parseNumber` handles `$ 414,570,896.48` and `8.59%` and parenthesised negatives. Reads every fixture in this repo. |
| `core/src/adapters/optionNames.ts` † | `packages/core/src/adapters/optionNames.ts` | Used only to **reject** option rows in files with no asset-class column (§5.3). |
| `core/src/sum.ts` † | `packages/core/src/pricing/sum.ts` | `fsum` / `fsumBy`. Summing 4,700 weights naively is a determinism defect (FF D-33). |
| `copy/src/lint.ts` † | `packages/copy/src/lint.ts` | `lintText` / `lintDeep`, word-boundary matched. Extend the word list in Second Floor's own module (§7); do not edit this one. |
| `web/src/dom.ts` † | `packages/web/src/dom.ts` | `el`, `table`, `download`, `copyText`. Sets text via `textContent` only, so a ticker from a file cannot become markup. |
| `core/src/diagnostics.ts` ‡ | `packages/core/src/diagnostics.ts` | `Blocker`, `Measured<T>`, `explain` keep First Floor's shape. The `BLOCKERS` constant is rewritten, because the things that can go missing here are different things (§5.7). |

`optionNames.ts` keeps its `adapters/` directory because it imports
`../schema/types.ts`; flattening it would mean editing an import line, and it would stop being
verbatim. `core/src/schema/types.ts` must therefore export `Right`.

The adapted file is deliberately **not** in `check-vendored.mjs`'s map. Under SF-17 a module that
needed changing is a Second Floor module and stops claiming verbatim provenance, rather than
diverging quietly under a header that says it has not.

Header format:

```ts
// SPDX-License-Identifier: MIT
//
// Vendored verbatim from First Floor: packages/core/src/adapters/csv.ts
// Do not edit in place (SF-17). Changes belong in a new Second Floor module.
```

`scripts/check-vendored.mjs` diffs each body against its origin and fails the build on drift.

### Not reused, and why

`analytics/sleeve.ts`'s `activeShare` is the nearest existing analytic and does not fit. It joins on
`Constituent.name` (INV-4 says ticker), binds to `PreparedStructure` (options machinery), collapses
to one scalar (SF-01 wants four lists), and hard-blocks above a 90-day gap (SF-06 declines the gate).
Read it for its *shape* — normalise both sides, count and list one-sided names, carry `source_note`
on the figure — and write your own.

`adapters/mapping.ts` and `adapters/recognise.ts` are built to reconstruct option contracts and
discard the ticker (`MappedRow.holding` is `{name, marketValue, sector}`). Second Floor's mapping is
much smaller (§4). Read `recognise.ts` for the D-41 pattern — a signature that *nominates* a profile,
which must then read the file before it is offered — and reimplement at Second Floor's scale.

### Toolchain

Mirror First Floor's `tsconfig.base.json` exactly: `strict`, `noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `isolatedModules`,
`allowImportingTsExtensions`, `rewriteRelativeImportExtensions`, `composite`, ES2022. Node ≥ 22.18.0.
Tests are `node --test 'test/**/*.test.ts'` with native type stripping. **No `ajv`** (SF-16) — hand
write the validators. `typescript` and `esbuild` are the only dev dependencies.

---

## §4 · The three documents

JSON Schema in `schemas/`, TypeScript types generated or hand-mirrored in `core/src/schema/types.ts`.
Version them `0.1.0` and check compatibility on the minor (SF-14).

Where a field exists to keep the app honest, make it **required**. First Floor makes `source_note`
mandatory on `reference_composition` with the reasoning written into the schema description — "one
honesty requirement attaches to every composition file… saying so is not optional, so the field is
not optional." Follow that, and write the reasoning into the description the same way.

### `benchmark`

```
schema_version  as_of (date, required)  name  source_note (required, minLength 1)
constituents[] { ticker (canonical), name, weight, rank? }
```

Benchmarks are bundled with the app (SF-05) — a deliberate reversal of First Floor's FF D-10, made
because the audience in §1 cannot produce an index composition file and an app that requires one
answers nothing for them. `as_of` is required and comes from the manifest, not the source file
(SF-07). `source_note` is required and must say what the snapshot is and is not — a transcription of
a published list on a stated date, maintained by hand, not a live feed.

### `fund_report` — the primary artifact (SF-13)

This is what the app computes and what the user downloads. Everything questions 5–7 will need next
quarter must be in it, or the longitudinal feature breaks for anyone holding an older file.

```
schema_version
generated_at
fund      { label?, as_of, source_filename?, mapping_name? }
benchmark { id, name, as_of, source_note }
holdings[]      { ticker, name?, weight_raw, weight_normalised }   ← required for Q5–7
comparison {
  fund_only[]      { ticker, name?, weight_normalised }
  benchmark_only[] { ticker, name?, weight_normalised }
  shared[]         { ticker, name?, weight_fund, weight_benchmark, difference }
  totals { fund_rows_read, fund_rows_compared, fund_weight_sum_raw,
           benchmark_weight_sum_raw, fund_names, benchmark_names, shared_names }
}
excluded[] { ticker_or_identifier, reason_code, weight_raw }        ← INV-3
blockers[] { code, message, remedy, subjects? }
```

`holdings[]` is the field that is easy to leave out and impossible to add retroactively. Questions
5–7 need the *previous* report's full per-ticker weights; a report carrying only the comparison
cannot answer them.

`fund.label` is user-supplied, optional, and never enters a computation — FF D-02's rule. See
SF-O-05 before defaulting it from a filename.

### `holdings_mapping`

Deliberately much smaller than First Floor's `ColumnMapping`. No option fields, no expiry
conventions, no multiplier.

```
schema_version  name  delimiter?  header_row?  account_column?
match? { filename?, headers[], preamble[]? }
columns { ticker, name?, weight, asset_class?, market_value? }
weight_unit?     'percent' | 'fraction'   (default: detect, §5.4)
equity_markers?  cash_markers?  option_markers?
shape_heuristics?         classify non-equity rows from the identifier's shape (§5.3)
ticker_exchange_suffixes? market codes to drop before §5.1 canonicalises (SF-24)
```

Ship one per known issuer in `examples/mapping_*.json` (SF-07's rule applied to formats: a new
issuer is a JSON file, never a branch — FF D-17, FF D-41).

**Eleven ship.** iShares, JPMorgan (two — the same issuer exports two header rows), the multi-fund
daily format, and, from the third pass: State Street SPDR, First Trust, VanEck, Dimensional, Invesco,
and Fidelity (two — the fund page is copied by hand and the headings arrive capitalised or not; the
recogniser ignores case, the reader looks columns up by their exact name and does not).

**Omit `weight_unit` when the same file can arrive in two units.** First Trust stores `0.1097` in a
cell formatted `0.00%`, so the workbook holds a fraction and Excel's Save As writes `10.97%`. Stating
the unit makes the mapping right for one route and wrong for the other; §5.4's detection is right for
both (SF-25).

---

## §5 · Computational rules

The edge case that motivates each rule is given with it, because a rule without its counterexample
gets optimised away by the next person.

### §5.1 · Ticker canonicalisation

```
canonical(t) = t.trim().toUpperCase().replace('-', '.').replace('/', '.')
```

That is the whole rule (SF-08). It is `clean_ticker` from `fundprofiler_beta_foundation.py`.

- `BRK/B` (xt export) and `BRK.B` (Slickcharts) must join. `BF.B` is the other affected S&P name.
- `GOOG` and `GOOGL` must **not** merge. Both appear in both snapshots, at different weights.
- `100 HK`, `22UA GR`, `285A JP` (xt export) pass through unchanged. They are real foreign-listed
  equities that will never match a US benchmark — a correct "held, not in the index" answer, not an
  error and not a row to exclude.
- An empty ticker after canonicalisation makes the row unreadable (INV-4), disclosed under INV-3.

**One qualification, and only where a mapping asks for it (SF-24).** Dimensional writes every
domestic ticker with a market code after it — `DG US`, `TRS US`, some truncated to `PSKY U` — so the
code says which *file* this is, not which market the security trades on. Read literally, DXUV
overlaps the S&P 500 on 5 names and 3.12% of its weight, against 406 names and 66.75% once the code
is dropped. `holdings_mapping.ticker_exchange_suffixes` names the codes; `stripExchangeSuffix` runs
**before** the rule above rather than instead of it, so `UHAL/B U` becomes `UHAL/B` and then
`UHAL.B`. It is opt-in, counted on `HoldingsFile.tickers_shortened`, and said out loud in the mapper
view.

This is never a tool for reaching a match. `100 HK` stays `100 HK`; stripping `HK` would invent a US
holding, which is worse than the miss it fixes.

Do not join on names. `ALPHABET INC-CL A -`, `Alphabet Inc`, and
`Alphabet Inc. Class A Common Stock` are one company in three files here, and no normalisation
reconciles them. Names are carried for display only.

### §5.2 · Parsing a Slickcharts snapshot

Both files are markdown tables pasted from Slickcharts. Format:

```
| \# | Company | Symbol | Weight | Price | Chg | % Chg |
| ----- | ----- | ----- | ----- | ----- | ----: | ----: |
| 1 | [NVIDIA Corp](https://…/NVDA) | [NVDA](https://…/NVDA) | 7.62% | 220.11 | \-4.90 | \-2.18% |
```

Rules:

1. **Split on `|` and index by raw position, after dropping the leading and trailing empties only.**
   The prototype filters *all* empty cells before indexing `parts[3]`, so one blank cell in any row
   silently shifts the weight column onto the price. This is the single most dangerous line in the
   prototype; do not port it.
2. Skip the alignment row (cells matching `^:?-+:?$`) and any blank line.
   `nasdaq100_slickchart.txt` opens with two blank lines.
3. Header cells are escaped (`\#`). Negative numbers are escaped (`\-4.90`). Strip a leading `\`
   before parsing anything.
4. Ticker comes from the Symbol column as `[SYM](url)`; fall back to the bare cell if unlinked.
   Company name comes from the Company column the same way — it is display-only per §5.1.
5. Weight is the Weight column with `%` stripped, parsed as a percent.
6. A row whose weight does not parse is skipped and counted. Never silently dropped.

Expected results, which are the Phase 1 gate: **503** S&P constituents, **102** NASDAQ-100
constituents (both indices list dual share classes separately). Weights sum near 100 — the S&P tail
is quantised at `0.01%` across a hundred-odd names, so do not assert an exact total.

Parsing runs at build time (`scripts/build-benchmarks.mjs`), emitting `benchmarks.generated.ts`. The
core stays pure and reads no files — FF D-36's pattern, for the same reason: a browser bundle cannot
read a `.txt` off disk. A test that regenerates and compares prevents drift.

### §5.3 · Deciding which rows are equity

This is where the real variation lives, and it must be got right before anything downstream means
anything (SF-09).

**When the file has an asset-class column, use it — but check option markers first.** JPMorgan's
`Security Type` column contains `EQUITY CALL OPTION` and `EQUITY PUT OPTION` alongside
`DOMESTIC COMMON STOCK`. A naive "does it contain *equity*" test classifies both option types as
equity. Order is load-bearing: options, then cash and money-market, then equity.

Observed vocabularies, which the shipped mappings must cover:

| File | Column | Values |
|---|---|---|
| iShares (`IVVB`, `TEND`) | `Asset Class` | `Equity`, `Futures`, `Money Market`, `Cash`, `Cash Collateral and Margins`, `Other Derivatives` |
| JPMorgan | `Security Type` | `DOMESTIC COMMON STOCK`, `REIT`, `EQUITY CALL OPTION`, `EQUITY PUT OPTION`, `MONEY MARKET`, `CURRENCIES` |
| VanEck (`SMH`, `TRUN`) | `Asset Class` | `Stock`, `Cash Bal`, `Cash` |
| Invesco | `Class of shares` | `Common Stock`, `Real Estate Investment Trust`, `Money Market Fund, Taxable`, `Uninvestible Cash`, `Currency` |
| State Street SPDR, First Trust, Dimensional, Fidelity | *(none)* | — |
| xt | *(none)* | — |

`REIT` is equity. `CURRENCIES` and `Futures` are not.

Two traps in that table. Invesco spells `Real Estate Investment Trust` out, which does not contain
the default `reit` marker, so without the mapping saying so a fund's whole property sleeve falls to
`other_non_equity`. And First Trust has a `Classification` column that looks like an asset class and
is a GICS sector — `Software`, `Information Technology` — so mapping it to `asset_class` sends
*every* holding to `other_non_equity`. A column is only an asset class if its vocabulary is row
kinds.

**Where the shape heuristics must stay off.** They read the identifier and the name together, so a
file whose tickers carry a market code trips them: `DG US` + `DOLLAR GENERAL CORP` contains
"us dollar", and `TRS US` matches the total-return-swap test. Dimensional loses three real holdings
to that. Where the rows the heuristics would have caught carry no ticker anyway — as Dimensional's
cash and currency-contract lines do — they are disclosed as unreadable either way, which is the safer
of the two wrong answers. Prefer a disclosed miss to a silent exclusion.

**When there is no asset-class column, classify from the identifier's shape.** `xt_holdings.csv` has
4,761 rows across 179 accounts and no type column at all. Reject:

- OCC-style contracts — `2VOO  280331C00645350`, `2SPX  280331P…`. Use the vendored
  `optionNames.ts` to recognise them; that is its only job here.
- Total-return swaps and autocalls — `AAPL TRS 03292029`.
- Cash lines — `Cash&Other`, and the file's money-market flag column when the mapping names one.
- Bare 9-character CUSIPs with no ticker — `912797TY3` (a Treasury bill), `8AMMF0JA0` (a bank MMDA).
  A CUSIP-shaped identifier in a ticker column means the issuer had no ticker to give.

Everything surviving is equity. This is a mapping-data question, not a code question (FF D-17): the
markers live in `holdings_mapping.equity_markers` / `cash_markers` / `option_markers`, and the shape
heuristics are a named, optional strategy the mapping switches on — never a per-issuer branch.

**Every rejection records its reason** into `excluded[]` with a `reason_code`, its raw weight, and
its identifier (INV-3). `rows_read == rows_compared + rows_excluded + rows_unreadable` is a test.

### §5.4 · Reading and normalising weights

**Read the published column (SF-11).** `Weight (%)` → `100.36`. `% of Net Assets` → `8.59%`.
`Weightings` → `0.92%`. The vendored `parseNumber` handles all three.

**Detect the unit unless the mapping states it.** A column whose values are mostly above 1 and whose
total is near 100 is percent; a column totalling near 1 is a fraction. When ambiguous, prefer what
the mapping says, and when the mapping says nothing, prefer percent and record the assumption as an
INV-1 assumption line.

**Preserve what the file says.** Weights above 100% (`IVV` at `100.36` in `IVVB_holdings.csv`) and
negative weights (a short call at `−16.76%` in the xt export) are real and are not clamped, dropped,
or absolutised. If a negative weight survives §5.3 into the equity set — a short equity position —
it stays negative and the report says so.

**Normalise both sides over compared rows only, and report both raw sums (SF-12).**

```
w_norm(i) = w_raw(i) / fsum(w_raw over compared rows)
```

Use `fsum`, not `+=`. The raw sums go into `comparison.totals` and onto the page, because they are
the honest signal that scaling did something: a fund whose equity rows sum to 64% has had a large
adjustment applied, and the reader is owed that fact.

Guard the zero denominator — a file with no compared equity rows blocks the comparison with a
remedy (INV-2), and does not divide.

### §5.5 · The four comparisons

Given `F` and `B` as maps from canonical ticker to normalised weight:

| Q | Answer |
|---|---|
| 1 | `keys(F) \ keys(B)`, each with its fund weight, sorted by weight descending |
| 2 | `keys(B) \ keys(F)`, each with its benchmark weight, sorted by weight descending |
| 3 | `keys(F) ∩ keys(B)`, with both weights |
| 4 | for each shared ticker, `difference = w_F − w_B`, sorted by `abs(difference)` descending |

Sort orders are part of the spec, not a UI preference — the JSON and the page must agree (INV-5), and
"largest difference first" is the order that answers the question the user asked.

Differences are reported in the same unit as the weights, and the copy names the unit explicitly:
*"1.0 percentage points"*, never *"1.0%"*, which reads as a relative change.

Ties break on ticker, ascending, so output is deterministic.

### §5.6 · The three longitudinal comparisons

Input is a previously downloaded `fund_report` document plus the current one. Both are validated
first; a version mismatch is refused with a remedy, never coerced (SF-14, INV-2).

Operating on `previous.holdings[]` and `current.holdings[]`, keyed on canonical ticker:

| Q | Answer |
|---|---|
| 5 | in previous, not in current — with the weight it *had*, per the directive |
| 6 | in current, not in previous — with the weight it *now has* |
| 7 | in both — `w_current − w_previous`, sorted by absolute change |

Carry both `fund.as_of` dates into the output and print them together. A comparison across an
unknown interval is not interpretable, and the user is the only one who knows whether three months
or three years passed.

Comparing a report against itself must produce three empty lists. That is the Phase 4 gate.

Refuse — with a remedy, not an error — to compare reports built against different benchmarks, or
reports whose `fund.label` differs when both are present. Both are more likely a mis-picked file than
an intention.

### §5.7 · Blockers

Second Floor's own `BLOCKERS` constant, in the vendored `diagnostics.ts` shape. Each carries a
message in the report's own voice and a required remedy (SF-15). Minimum set:

| Code | When | Remedy names |
|---|---|---|
| `no_weight_column` | Mapping found no weight column | Which column holds the percentages |
| `no_ticker_column` | Mapping found no ticker column | Which column holds the symbols |
| `no_equity_rows` | Every row was excluded by §5.3 | That this file may hold no direct equity — see SF-10 |
| `zero_weight_sum` | Compared weights sum to zero | Checking the weight column selection |
| `unrecognised_format` | No shipped mapping read the file | The manual mapper |
| `benchmark_unavailable` | Named benchmark not in the bundle | Which benchmarks are bundled |
| `report_version_mismatch` | Previous report's minor differs | Re-running the older file through the current app |
| `benchmark_mismatch` | Two reports, two benchmarks | Comparing like with like |

---

## §6 · Build order

Each phase has a gate. Run the gate; do not assume the phase. First Floor found a real determinism
defect (FF D-33) the first time it ran Gate 0, which is the argument for this whole structure.

### Phase 0 — the repository
`git init`. Workspace `package.json`, `tsconfig.base.json`, `tsconfig.json`, `LICENSE` (MIT),
`LICENSE-CONTENT` (CC BY 4.0), `.gitignore`. Vendor the six modules with provenance headers (SF-17).
Write `scripts/check-vendored.mjs`.

**Gate:** `tsc --build` clean. `check-vendored.mjs` passes. `export_fund_profiler/` is excluded from
workspaces and tsconfig references.

### Phase 1 — benchmarks
`tickers.ts`, `benchmarks.ts`, `benchmark_constants/benchmarks.json`, `build-benchmarks.mjs`,
`schemas/benchmark.schema.json`.

**Gate:** S&P parses to exactly 503 constituents, NASDAQ-100 to exactly 102. `BRK.B` and `BF.B`
present; `GOOG` and `GOOGL` both present and distinct. Weights sum within 0.5 of 100 on both. `BRK/B`
canonicalises to `BRK.B`. Regenerating `benchmarks.generated.ts` produces no diff.

**Snapshot dates (SF-23):** both current snapshots were captured **2026-08-18**. That is the `as_of`
for `sp500` and `nasdaq100` in the manifest. It is the date the transcription was taken, not an index
effective date — Slickcharts publishes neither, and the `source_note` must not imply otherwise.

For any *future* benchmark: the date is asserted by the maintainer in the manifest, never derived
from the file's modification time, which records when the file was last touched by anything at all
and would produce a confident wrong date on a fresh checkout. A benchmark with no assertable date
fails schema validation loudly rather than defaulting.

### Phase 2 — holdings
`holdings.ts`, `schemas/holdings_mapping.json`, one `examples/mapping_*.json` per known format,
`generate-mappings.mjs`.

**Gate:** all five files in `export_fund_profiler/template_input_csv_set/` read end to end.
Specifically: `IVVB_holdings.csv` yields exactly one equity row (`IVV` at `100.36`) and excludes the
options, futures, money market and cash-collateral rows with reasons. `TEND_holdings.csv` likewise.
Both JPMorgan files yield their common-stock and REIT rows and exclude `EQUITY CALL OPTION` and
`EQUITY PUT OPTION` — the §5.3 ordering trap. `xt_holdings.csv` splits on its `Account` column into
179 funds, and one selected account reads correctly with OCC contracts, TRS lines, CUSIP-only rows
and `Cash&Other` all excluded by shape. `100 HK` survives as equity. INV-3's row identity holds on
every file.

### Phase 3 — the comparison
`compare.ts`, `report.ts`, `schemas/fund_report.schema.json`, `schema/validate.ts`.

**Gate:** property tests, following FF D-40's argument that a conventional statistic is better
checked by algebra than by a frozen number — these hold for compositions nobody has written down.
- Identical compositions → both exclusive lists empty, every difference zero.
- Disjoint compositions → intersection empty, both exclusive lists complete.
- Rescaling either side by a constant changes no normalised difference.
- Relabelling (permuting row order) changes no output.
- `sum(differences over shared) + sum(fund_only) − sum(benchmark_only) == 0` to `fsum` precision.

Plus one golden case: run `fundprofiler_beta_foundation.py` against SPY-style holdings and the S&P
snapshot, and reproduce its shared-ticker differences. The prototype is a test oracle and is retired
once the port passes (FF D-14) — do not maintain it as a second implementation.

### Phase 4 — longitudinal
`longitudinal.ts`.

**Gate:** a report differenced against itself yields three empty lists. A hand-built pair in
`fixtures/` reproduces known adds, drops and drifts. A version-mismatched pair is refused with a
remedy. A benchmark-mismatched pair is refused with a remedy.

### Phase 5 — copy
`packages/copy`. The plain deck (SF-20), `render.ts` producing Markdown, the `Deck` type that fails
compilation when a metric has no copy.

**Gate:** `lintDeep` clean over the whole deck (INV-7). Every one of the seven questions has copy.
Rounding appears in `render.ts` and nowhere in `core`.

### Phase 6 — the page
`packages/web`, `index.html`, `styles.css`, the fonts, the views. §8 governs the styling.

**Gate:** the SF-18 assertion — no `url()` in the built stylesheet that is not a `data:` URI.
Devtools network tab is empty after load (INV-6). The page works from `file://`. Full keyboard
navigation. Legible at 200% browser zoom without horizontal page scroll — tables scroll inside their
own container, per the `scroll-x` wrapper in the vendored `dom.ts`. Colour-blind check: every
coloured cell also carries a sign or a word (SF-21).

### Phase 7 — deployment
`.github/workflows/pages.yml`, building and publishing one self-contained static directory with
relative paths throughout (SF-19).

**Gate:** the built output works opened from `file://` **and** served from a project subpath
(`/second-floor/`). No absolute asset paths. No secret in the workflow, in the bundle, or in the repo
— `grep -riE 'api.?key|secret|token'` over the built output returns nothing (SF-03).

---

## §7 · Prose rules

The copy is a deliverable, not decoration. The directive asks for intentional over-emphasis on
clarity, and the audience is the reason.

**Replace jargon with mechanism, never with a verdict.** This is First Floor's governing rule and it
transfers directly. Not *"overweight NVDA"* — that is jargon. Not *"dangerously concentrated"* —
that is a verdict. Instead: *"This fund holds NVDA at 8.59% of its money. The S&P 500 holds it at
7.62%. So the fund has about 1.0 percentage points more in NVDA than the index does."*

**Banned words**, lint-enforced, word-boundary matched. First Floor's list —
*protect, protected, safe, guarantee, guaranteed, should, will, ensures* — plus Second Floor's
additions for weighting verdicts:

```
overweight, underweight, overexposed, underexposed, concentrated, diversified,
risky, safer, better, worse, outperform, underperform, recommend, avoid
```

Some of these are legitimate technical terms. That is the point: they are legitimate to a specialist
and misleading to this audience, who will read *"concentrated"* as a warning and *"diversified"* as
an endorsement. Say the number instead.

**Say the unit.** A weight difference is *"1.0 percentage points"*. Written as *"1.0%"* it reads as a
1% relative change, which is a different and much smaller quantity.

**Explain the thing before naming it.** If a term must appear, the mechanism comes first and the term
second, in parentheses. Never the reverse.

**Typographic apostrophes and inner quotes** (`’` and `‘…’`) throughout the copy deck. The strings
are single-quoted, so a straight apostrophe closes the string and breaks the build — a convention
with teeth, borrowed from First Floor.

**Every figure states what would change it.** The `Deck` shape carries `mechanism`,
`whatWouldChangeIt`, and `whenAbsent` for each metric, and all three are required. `whenAbsent` is
the sentence printed instead of the figure when a blocker fires, and it is why INV-2 is possible to
honour in the UI rather than merely in the data.

---

## §8 · Styling

Dark-mode modern newspaper, consistent with First Floor — this app is presented as a member of a
family and must look like one.

**Faces (SF-18).** Arvo for the wordmark and all headings. Newsreader for body text. A monospace
stack for tickers and any column of aligned figures. All self-hosted, base64'd into the stylesheet at
build time, never linked.

**Size.** Body text at a minimum of `1.125rem` (18px) with `line-height: 1.6`. Measure capped at
`68ch`. Table figures may drop to `1rem` but no smaller. These are numbers because "reasonably large"
is not a specification, and because the audience skews toward readers over forty.

**Colour (SF-21).** A restrained dark palette: near-black ground, warm off-white text at a contrast
ratio of at least 7:1, one accent. Colour encodes **direction only** — held above the benchmark,
held below it — and never magnitude. Gradients are not used for text under any circumstances; the
directive is explicit that they have been impairing legibility.

Colour never carries meaning alone. Every coloured cell also carries a sign (`+1.0`) or a word, so
the report survives greyscale printing and readers who do not distinguish red from green.

**Theme.** Define the palette as tokens on `:root`, redefine under
`@media (prefers-color-scheme: light)` if a light mode ships. Give `body` an explicit background;
never let it inherit.

**Layout.** One column. Each of the seven questions is a section with the question itself as the
heading, in the user's words — *"What does this fund hold that the index doesn't?"* — not a
technical label. Wide tables scroll inside their own `overflow-x` container and never push the page
sideways.

**Instructions in place (SF-22).** How to download a holdings file from an issuer's page appears on
the intake view, describing the path — issuer site, fund page, the *Holdings* or *Portfolio* tab, the
export link — rather than linking it, because issuer URLs rot. How to save the report JSON and bring
it back appears on the report view, next to the download button, at the moment the user has a file
to save.

---

## §9 · Fixtures and test data

**Development targets** are the five real exports in
`export_fund_profiler/template_input_csv_set/`. They are read-only reference; do not modify them and
do not copy them into this repository's git history.

**Committed tests run against synthetic look-alikes** in `fixtures/`, following FF D-31: the
repository ships invented files that reproduce the same shapes — the same preamble depths, the same
asset-class vocabularies, the same identifier oddities — without carrying claims about real products.
They exercise the same code paths.

The rule this has to satisfy: **a fresh clone runs the whole suite with nothing skipped.** The
reference tree is gitignored, so any test that can only run beside it is a test that does not run
for anyone else, and a suite that quietly shrinks by half on someone else's machine is worse than a
smaller suite that is honest about its size. Check it with
`git ls-files -z | xargs -0 tar cf - | tar xf - -C /tmp/clone` and run the gates there.

The five fixtures and what each is for:

| Fixture | Covers |
|---|---|
| `ishares_style_q1.csv` / `_q2.csv` | The same invented fund a quarter apart — one holding sold, one bought, two trimmed, two untouched. Drives the questions 5–7 round trip. The untouched pair is the point: their share still moves, because the fund shrank around them. |
| `jpmorgan_style.csv` | The `EQUITY CALL OPTION` ordering trap, a REIT that is equity, a `CURRENCIES` row that is not, and two footer rows that are not holdings. |
| `multi_fund_style.csv` | Two accounts in one file, and shape classification with no asset-class column: OCC contracts, a `TRS` swap, a CUSIP-keyed bill, `Cash&Other`, a short position, and a foreign listing that must survive. |
| `fund_of_fund_style.csv` | SF-10's look-through case — one holding, at 100.36%, and it is another fund. |
| `statestreet_style.csv` | Three preamble lines *and a blank one* before the headings, options written as bare OCC symbols in the ticker column, a short call at a negative weight, `-` standing in for a ticker on the cash and money-market lines, and two footer paragraphs. |
| `firsttrust_style.csv` | A `Classification` column that is a GICS sector and must not be read as an asset class, fractional weights whose unit is detected rather than stated, and a `$USD` line that passes `isUsableTicker`. |
| `vaneck_style.csv` | A blank row inside the preamble, `Stock` / `Cash Bal` / `Cash` as the asset-class vocabulary, weights carrying `%` and values carrying `$`, and `-USD CASH-` — which canonicalises to a usable ticker and is kept out by its asset class alone. |
| `dimensional_style.csv` | SF-24's case: `ALPHA US`, the truncated `EPSLN U`, a bare `GAMMA`, and `DELTA/B U` — which proves the code is dropped *before* §5.1 rather than instead of it. Also why the shape heuristics stay off for this format. |
| `invesco_style.csv` | A byte-order mark, every field quoted, `Real Estate Investment Trust` spelled out, `Currency` and `Uninvestible Cash` told apart, and a weight written `--`. |
| `fidelity_style.csv` / `fidelity_lowercase_style.csv` | The same page copied by hand twice, capitalised and not. Cash lines carry no symbol at all, so they are excluded by name; a foreign listing given a numeric local code is disclosed rather than compared. |

Note that `jpmorgan_style.csv` deliberately holds one invented off-index name. Without it every
holding is an index member, the "what does this fund own that the index does not" section correctly
renders empty, and the view test covering all four tables has nothing to find.

The `.xlsx` reader's fixtures are built in memory by `packages/core/test/xlsx-fixture.ts` rather than
committed as binaries, so the format under test is written out where it can be read and its awkward
parts varied one at a time.

**SF-O-02 is closed.** Two holdings files each from State Street, First Trust, Dimensional, Invesco,
VanEck and Fidelity arrived on 19 August 2026, and all six are plain index or sector funds — the
class SF-02 says this app is actually about. Vanguard publishes no downloadable holdings file and is
out of scope until it does. Five of the six needed nothing but a JSON file; the two that did not are
SF-24 and SF-25, and both are recorded with the evidence that forced them. The rule stands for what
comes next: if adding a format requires a code change, stop and reconsider the mapping schema
instead.

---

## §10 · Definition of done

- All seven questions answered end to end, in the browser, starting from a real issuer CSV.
- The report downloads as JSON, re-uploads, and drives the longitudinal view.
- Every phase gate in §6 green.
- INV-3's row identity holds on all five development fixtures.
- No network call after load; no secret in the repository, the bundle, or the workflow.
- The lint passes over the whole copy deck.
- Read the interface once as the person in §1. If a sentence needs finance vocabulary the reader has
  not been given, it is not done.
