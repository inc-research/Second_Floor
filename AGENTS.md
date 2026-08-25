# Second Floor — build brief

For the agent building this. Read this file and `DECISIONS.md` before writing anything.

Decisions are cited as **SF-nn** and live in `DECISIONS.md`. Decisions inherited from the companion
app are cited as **FF D-nn**. Computational rules are cited as **§n** and live in §5 below.
Invariants are cited as **INV-n** and live in §2. When you write code that depends on one of these,
cite it in a comment — that is the house style of this family, and it is what lets the next agent
tell a considered choice from an accident.

The four documents in `docs/` are the specification this version implements, and
`reference/v2_consensus_oracle.py` is the Python it was ported from. Where this file and those
disagree, this file records why (§11).

---

## §1 · What this is

Second Floor takes the holdings files of two or more funds and says exactly where they part company.
It is for someone who owns an ETF — through a workplace plan, or because somebody recommended it —
and wants to know what is actually inside it compared with the alternatives.

**There is no privileged fund.** v1 compared one file against an index snapshot this repository
maintained by hand; v2 builds the reference out of the set the reader assembles (SF-26). A benchmark
is simply a fund somebody chose to include.

### The questions it answers

**From two or more holdings files:**

1. Which companies are held by some of the funds and not by others?
2. For each company, how far does each fund sit from the average of the funds holding it — as a
   percentage, in percentage points, and in basis points?
3. Which fund stands furthest from the rest, and where?
4. The same, cut down to a watchlist of companies the reader supplies.

**From those files and a report saved earlier:**

5. What has each fund sold since that report? At the weight it had.
6. What has each fund bought? At the weight it now has.
7. For what each fund still holds, how far has the weight moved?

Question 1 leads the report. A company only some of the funds hold is either a real difference in
construction or a problem with a file, and either matters more than any difference in weighting
(SF-30).

### What it does not do

- It does not give advice, rank funds, or say what to hold (SF-04).
- It does not say any fund is correct. It says how the funds differ from each other.
- It does not fetch anything, monitor anything, or run on a schedule. Nothing is uploaded (SF-03).
- It does not forecast. Every number is arithmetic on dated lists.
- It does not look through a fund held inside another fund.
- It does not produce a money figure. Everything is a share of a fund.
- It does not evaluate. *"Held at 8.59% where the others average 7.62%"* is the output.
  *"Overweight"* is jargon for the same thing and is not used; *"too concentrated"* is a verdict and
  is not knowable (SF-33).

### Who is reading it

A blue-collar worker who wants to understand an investment they already own or have been pitched.
Not a hostile reader, not an ignorant one — an intelligent adult who has not been given the
vocabulary. Every interface and report decision resolves toward that person. When a sentence could
be shorter or a word could be plainer, it should be.

---

## §2 · Invariants

Numbered so that code can cite them.

**INV-1 · A figure never appears without the assumptions that produced it.**
Every figure depends on which funds are in the set, which rows were set aside, the tolerance band,
and which weight basis each fund was read on. `assumptionsFor` derives those from the document
rather than letting a view write them, so a renderer cannot reach the numbers without also holding
these.

**INV-2 · A missing input blocks its metric and names a remedy. Nothing is defaulted quietly.**
`remedy` is required on `Blocker` (SF-15). Never substitute a zero and proceed — a zero weight and
an unknown weight are opposite claims.

The companion model is `Warning`, and the distinction is load-bearing. A blocker means a figure
cannot be produced. A warning means it was produced and something about it needs saying: the funds
are on different rulers, the files are from different days, a second table was not used. The
specification is explicit that mixing weight bases is a warning and not an error, and the same
reasoning covers the rest.

**INV-3 · Every row of every input file is accounted for.**
Each row is compared, or counted and disclosed with a stated reason. `rowsBalance` in
`core/src/holdings.ts` is the test, not the hope.

**INV-4 · The join key is the normalised ticker, and a squashed fallback settled by evidence.**
§5.1. Not the name, not the CUSIP, not a fuzzy match. The fallback is qualified in SF-29 and is
never applied without the whole fund set agreeing; an ambiguous case is flagged and left alone.

**INV-5 · The report JSON and the on-page report carry the same numbers.**
The JSON is the artifact; the page renders it. The page may round — rounding happens at the render
boundary, in `packages/copy/src/render.ts`, never in the core. It may not compute.

**INV-6 · The page can make no network request, and no secret is in the bundle.**
SF-03. Stated as two separate checks in `packages/web/build.mjs` and in CI, because they are two
different promises: the bundle contains no network primitive of any kind, and any origin it names
is on a list someone added on purpose (SF-37).

**INV-7 · Prose passes the lint.**
`lintDeckDeep` over the whole copy deck, as a test. Note that this is *not* the vendored `lintDeep`,
which knows only First Floor's eight words — see §7 and SF-33.

---

## §3 · Repository layout

```
2f_stadium/
  AGENTS.md  DECISIONS.md  README.md
  LICENSE (MIT)  LICENSE-CONTENT (CC BY 4.0)
  package.json           workspaces, node >= 22.18.0
  tsconfig.base.json  tsconfig.json

  docs/                  the v2 specification
    algorithm-spec.md  parsing-heuristics.md  migration-plan.md  onboarding-tutorial.md

  reference/
    v2_consensus_oracle.py   the Python this was ported from (FF D-14)
    generate_vectors.py      regenerates vectors/consensus_oracle.json from it
    v1_prototype.py          v1's oracle, retired

  vectors/consensus_oracle.json   the frozen numbers the port is checked against

  packages/core/src/
    grid.ts                §5.2 delimiter sniff, ragged rows padded
    verticalPaste.ts       §5.3 a table pasted one cell per line
    aliases.ts             §5.4 the column vocabularies — data, never conditionals
    detect.ts              §5.5 header scoring, stacked blocks, the as-of date
    numbers.ts             §5.6 permissive parsing, decimal precision
    classify.ts            §5.7 rows that are not equity
    tickers.ts             §5.1 the join key, and the reading rule before it
    holdings.ts            the reader, kept from v1
    mappings.generated.ts  emitted from examples/mapping_*.json
    recognise.ts           which shipped mapping fits a file
    fundset.ts             §5.8 one fund, loaded end to end
    matching.ts            §5.9 one security across issuers
    consensus.ts           §5.10 the engine
    consensusReport.ts     assembles; renders nothing
    bundle.ts              §5.12 the downloadable zip
    longitudinal.ts        §5.11 the same funds, a quarter apart
    schema/types.ts  schema/validate.ts
    adapters/csv.ts †  adapters/optionNames.ts †  sum.ts †
    adapters/xlsx.ts       .xlsx → CSV text; the one async thing in the core
    diagnostics.ts ‡

  packages/copy/src/
    plain.ts  render.ts  types.ts  banned.ts  lintDeck.ts  lint.ts †

  packages/web/src/
    main.ts  state.ts  shim.ts  table.ts  dom.ts †
    views/  start.ts  funds.ts  report.ts  changes.ts  guide.ts  tutorial.ts
  packages/web/fonts/    Arvo, Newsreader (woff2, SF-18)
  packages/web/public/   index.html, styles.css source

  schemas/  consensus_report.schema.json  holdings_mapping.schema.json
  scripts/  generate-mappings.mjs  check-vendored.mjs
  examples/ mapping_*.json (source); real issuer downloads land here, gitignored
  fixtures/ synthetic look-alikes for committed tests (FF D-31)
  .github/workflows/pages.yml
```

`†` = vendored from First Floor, verbatim and drift-checked (SF-17).
`‡` = adapted from First Floor; shape kept, contents Second Floor's own.

### The vendored files

Copy each with a header naming its origin, then do not touch the body. `check-vendored.mjs` diffs
each against its origin and fails the build on drift.

| Destination | Why it is kept |
|---|---|
| `core/src/adapters/csv.ts` | RFC 4180 with BOM, CRLF, quoted newlines, ragged rows. `CsvTable.rows` returns every row untruncated, which is exactly what `grid.ts` needs. |
| `core/src/adapters/optionNames.ts` | Used only to **reject** option rows in files with no asset-class column. |
| `core/src/sum.ts` | `fsum` / `fsumBy`. Summing thousands of weights naively is a determinism defect (FF D-33). |
| `copy/src/lint.ts` | `lintText` / `lintDeep`. **Extend in `lintDeck.ts`, never here** — see §7. |
| `web/src/dom.ts` | `el`, `table`, `download`, `copyText`. Sets text via `textContent` only, so a ticker from a file cannot become markup. |
| `web/test/dom-shim.ts` | The fake DOM the view tests install. |

Two Second Floor modules exist because the vendored ones could not be edited: `lintDeck.ts`
(§7) and `web/src/table.ts` (§8). Both say so in their headers. That is SF-17 working — a needed
change is a new file, not an edit.

### Toolchain

`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`,
`noFallthroughCasesInSwitch`, `isolatedModules`, `allowImportingTsExtensions`,
`rewriteRelativeImportExtensions`, `composite`, ES2022. Node ≥ 22.18.0. Tests are
`node --test 'test/**/*.test.ts'` with native type stripping. **No `ajv`** (SF-16) — hand-write the
validators. `typescript` and `esbuild` are the only dev dependencies (SF-27).

---

## §4 · The two documents

JSON Schema in `schemas/`, TypeScript mirrored in `core/src/schema/types.ts`. Version them `0.2.0`
and check compatibility on the minor (SF-14). Where a field exists to keep the app honest, make it
**required**, and write the reasoning into the schema description.

### `consensus_report` — the primary artifact

```
schema_version  generated_at
funds[]      { id, label, as_of, as_of_source, basis, basis_column,
               disclosed_decimals, resolution_floor_bp, positions,
               raw_weight_sum, rows_read, rows_excluded, excluded_weight,
               duplicates_folded, tickers_shortened, mapping_name,
               header_row, blocks_found }
totals       { fund_count, union_tickers, held_by_all, membership_exceptions,
               tolerance_bp, tolerance_source, resolution_floor_bp,
               as_of_min, as_of_max }
consensus[]  { ticker, name?, mean_weight, median_weight, held_by[],
               missing_from[], rows[] { fund_id, weight, delta_bp,
               peer_delta_bp, delta_pct_of_mean, verdict } }   ← required for Q5–7
membership[] { ticker, name?, held_by[], missing_from[], mean_weight_among_holders }
focus_tickers[]  excluded[]  remaps[]  date_alignment[]  warnings[]  blockers[]
```

`consensus[]` is the field that is easy to leave out and impossible to add retroactively. Questions
5–7 read the *previous* report's per-fund weights; a report carrying only the membership list cannot
answer them next quarter.

`funds[].label` is user-supplied and never enters a computation (FF D-02) — but unlike v1 it is
*required*, because a report about several funds has to be able to tell them apart. Both it and
`funds[].id` default to the fund's place in the set — `Benchmark Fund`, then `Check Fund 1`,
`Check Fund 2`, as far as the reader adds files — and neither is uppercased or otherwise reshaped;
an id is a name, not a ticker (SF-38).

### `holdings_mapping`

Unchanged in shape from v1, and now serving two masters: `detect.ts` synthesizes one from a file's
own headings, and the eleven in `examples/` refine it where the issuer is recognised (SF-34). Still
data — supporting an issuer better is a JSON file, never a branch.

---

## §5 · Computational rules

The edge case that motivates each rule is given with it, because a rule without its counterexample
gets optimised away by the next person.

### §5.1 · The join key

```
normalise(t) = t.trim().toUpperCase()
                .replace(/[-\/ ]/g, '.')
                .replace(/[^A-Z0-9.]/g, '')
                .replace(/\.+/g, '.')
                .replace(/^\.+|\.+$/g, '')
```

- `BRK.B`, `BRK-B`, `BRK/B` and `BRK B` all become `BRK.B`.
- `GOOG` and `GOOGL` must **not** merge. Different securities, different weights.
- `100 HK` becomes `100HK`, fails `isUsableTicker` on its leading digit, and is **disclosed** rather
  than compared. v1 carried it into the comparison as a name every other fund was missing;
  disclosure is the better of the two wrong answers (SF-29).
- `BRKB` reaches `BRK.B` only through the squash fallback in §5.9, never through this function.

A *second*, looser rule runs earlier, inside `holdings.ts`: `canonicalTicker` plus
`isReadableIdentifier`. It admits things this one refuses, because at reading time those are rows
the file really contains and INV-3 requires them accounted for. The two compose safely in that
order and `tickers.ts` says why.

Do not join on names. `ALPHABET INC-CL A -`, `Alphabet Inc` and `Alphabet Inc. Class A Common Stock`
are one company in three files, and no normalisation reconciles them.

### §5.2 · Raw ingestion

Sniff the delimiter over `, ; \t |`, scored on how *consistently* each splits the file rather than
how many fields it makes — a comma inside a quoted company name in a semicolon-separated file wins a
raw count and loses a consistency test. Weight the score by the modal width, or a delimiter absent
from the file scores perfectly by finding one column everywhere.

Then **pad every row to the width of the widest row before looking for a header.** A preamble line
like `Fund Holdings as of, Aug 19 2026` is two cells wide and the table under it is nine; a reader
that locks the column count from the first row discards the holdings table entirely, which is a
total data loss dressed as a successful parse.

Keep blank rows. Closing a gap moves every row index below it.

### §5.3 · A table pasted one cell per line

Copying a rendered web table often yields one value per line. Attempt recovery only when the file
has 14+ rows **and at most one populated cell per row across the whole file** — tested on populated
cells rather than grid width, because an indent splits the paste into an empty column and a value
column and a width test misses every indented paste.

Sweep candidate widths from the first numeric cell, then 2–16. A width validates when the remaining
cells divide evenly, the presumed header names a ticker column **and** a weight-or-value column,
and — the test doing the real work — at least 80% of the values under that heading parse as numbers.

If nothing validates, return the grid untouched and let it fail downstream normally. A narrow file
that is genuinely narrow must not be mangled into a wide one.

### §5.4 · Column vocabularies

Substring containment against a normalised cell, never equality. The lists are in `aliases.ts` and
are **data**: a new issuer is an array entry, never a branch.

`pickColumn` walks the **aliases**, not the columns, in two passes (exact, then containment). This
is load-bearing. Walking the columns makes the answer depend on which heading the issuer put first,
so `Identifier, Ticker` reads the identifier and `Ticker, Identifier` reads the ticker — the same
two columns, two different answers. Several issuers carry both, with `Identifier` holding a FIGI or
a CUSIP, so `identifier` is last in the ticker vocabulary and only a file with nothing else reaches
it (First Trust, where it *is* the symbol).

### §5.5 · Finding the table

Score each row: +2 for a ticker alias, +2 for a weight alias, +1 for a value alias, plus a width
bonus capped at six cells and divided by a hundred so it only ever breaks a tie. A row qualifies
only with a ticker alias **and** a weight-or-value alias — a name column alone is not a header, and
preamble lines are full of the word "holdings".

**Find every header row, not just the best.** Some files stack tables: a feeder block naming the
fund itself and its cash, then the header repeated for the real holdings. Reading from the first
header to end of file concatenates both, weights sum to ~200%, and renormalisation halves every
position — a wrong answer that looks entirely reasonable. Take the largest block and **name the
others in a warning**; a block is sized by rows it would contribute (a usable ticker and a parseable
number), not by populated cells, or the label line between two tables counts as a row of the first.

If no row qualifies, raise a blocker naming the file. Do not guess.

**The as-of date** comes from the preamble: a labelled date (`as of`, `as at`, `holdings date`,
`effective date`, `report date`) wins outright; failing that any parseable date, recorded as the
weaker reading it is; failing that the file name, weaker still. Formats: `YYYY-MM-DD`,
`MM/DD/YYYY`, `Month D, YYYY`, `D-Mon-YYYY`. The source is always recorded.

### §5.6 · Numbers

`7.24%`, `1,234.00`, `$1,234`, `(0.55)` for an accounting negative. **Anything unparseable fails to
null, never to zero** — a zero weight and an unknown weight are opposite claims, and the row is
excluded downstream with its reason rather than held at 0%. A cash label in a numeric column is
null too, which the vendored `parseNumber` cannot know; `parseValue` wraps it.

**Precision** is the *modal* decimal count over the first 400 values, not the maximum — one stray
six-place value in a file of two-place values is a stray, and taking the maximum credits the fund
with a precision it does not have. A fund publishing `d` places has a floor of `50 × 10⁻ᵈ` basis
points: two places gives 0.5bp.

### §5.7 · Rows that are not equity

Three kinds of evidence, in order of how far they can be trusted:

1. The ticker is a known cash placeholder.
2. The ticker starts with a digit. No US equity symbol does; identifiers that do are bookkeeping.
3. The security name matches a non-equity phrase — with **word boundaries**, since this is the
   loosest test: `CASH` as a standalone word, never a name containing those four letters
   (`Cashmere Textiles` is a company).

Some placeholders are also real symbols: `CASH` is Pathward Financial, `USD` is a leveraged fund.
For those the ticker alone is not evidence and the name must corroborate, or the app deletes a real
holding and calls it housekeeping.

Where a recognised mapping names an asset-class column, `holdings.ts` applies that too, and the two
together are stricter than either alone. Order there is load-bearing: options, then cash, then
equity — `EQUITY CALL OPTION` contains `EQUITY`. This is the difference that made the port disagree
with its own oracle (§11).

**Every rejection records its reason, its identifier and its weight** (INV-3).

### §5.8 · Loading one fund

```
grid → vertical-paste recovery → block detection → issuer recognition
     → readHoldings → weight basis → non-equity classification
     → duplicate folding → renormalisation → resolution floor
```

Recognition runs against the **original text**, not the extracted block. A shipped mapping states
the header row it expects and that number refers to the file as the issuer wrote it; handing it a
block whose header is row 0 points every mapping at the wrong line, and recognition then silently
never fires for any file with a title above its table — which is most of them. This was a real
defect, found by the oracle comparison.

**Weight basis** (SF-28): `auto` prefers a market-value column because a disclosed percentage
rounded to two places cannot express better than half a basis point. Record which was used per fund;
mixing across a set is a warning, not an error. The disclosed column still sets the precision even
when the values come from market value, because it states what the issuer chose to publish; a fund
read from market value has no rounding floor at all.

**Renormalise over the equity rows only, after the exclusions, and report the raw sum.** That is why
the exclusions happen first: leave cash in and the base every real position is divided by is
inflated, so a fund simply holding more cash reads as below the group on every single name — true
arithmetic, false answer, and systematic enough to look like a finding.

Fold duplicate tickers by summing. A fund can list one name on several rows.

### §5.9 · One security across issuers

Bucket the union by squashed form. Then, per bucket:

- One spelling → that is the name.
- **Any single fund lists two of them** → they are different securities to that issuer. Flag as
  ambiguous and merge nothing.
- Otherwise → notations of one holding. Canonical is the spelling most funds use, ties to the dotted
  form.

That middle rule is the whole thing, and the specification only gestures at it. With no index to
appeal to, both spellings appear in the union, so a squash test alone cannot tell one security
written twice from two securities. Record every rewrite. **A silent incorrect merge is far worse
than a membership exception the reader can see and check.**

### §5.10 · The engine

For company `t` with holder set `H`:

```
mean(t)        = fsum(w_f for f in H) / |H|        ← holders only (SF-30)
delta_bp(f)    = (w_f − mean) × 100                ← 1 percentage point = 100 bp
peer_delta(f)  = (w_f − (Σ_H − w_f)/(|H|−1)) × 100 ← leave-one-out (SF-31)
verdict(f)     = |delta_bp| ≤ tolerance ? in_line : delta_bp > 0 ? above : below
missing_from   = the funds not in H                ← membership, its own section
```

`peer_delta = delta × |H| / (|H| − 1)` exactly. It is an identity, so it is a test.

`tolerance` is the **coarsest** resolution in the set, floored at 0.05bp, or an explicit override
that records itself as explicit (SF-32). A comparison is only as fine as its bluntest instrument.

Sorting is part of the spec, not a UI preference — the JSON and the page must agree (INV-5).
Membership by mean weight among holders descending; the deviations view by `|peer_delta|`
descending; ties on ticker ascending everywhere, so output is deterministic.

Every sum uses `fsum` (FF D-33).

**The snapshot-date check.** A share has one closing price on one day, so funds whose files are from
the same day must imply the same prices for the names they share — market value ÷ shares. A
systematic gap says the files are from different days whatever they are labelled, and it needs no
external price source, which is what makes it worth doing in an app that fetches nothing. Issuers
publish on different cadences; some daily, some monthly a fortnight after month end.

### §5.11 · The same funds, a quarter apart

Operating on two `consensus_report` documents, per fund, keyed on ticker: what is in the previous
and not the current (at the weight it had), what is new (at the weight it now has), and how far the
rest has moved. Carry both dates and print them together — a change over three months and the same
change over three years are different things.

Refuse, with a remedy, a version mismatch or a differing set of funds. A report against itself must
produce three empty lists per fund.

### §5.12 · The bundle

The oracle wrote a dated folder of CSVs, a JSON manifest and a text readme. A static page has no
filesystem, so the equivalent is one stored zip under the same names, plus the report document
itself so the reader has the thing this app reads back. Fixed timestamps, so the same report builds
to the same bytes.

---

## §6 · Build order

Each phase has a gate. Run the gate; do not assume the phase.

| Phase | What | Gate |
|---|---|---|
| A | Specs into `docs/`, oracle into `reference/` | Build clean, v1 tests still green |
| B–C | `grid`, `verticalPaste`, `aliases`, `detect`, `numbers`, `classify`, `fundset` | Every fixture yields a header row and a working mapping; the paste fixture recovers; the stacked fixture names its unused block; INV-3 holds on all |
| D | `matching`, `consensus` | The algebraic properties, including `peer = delta × n/(n−1)` exactly; the frozen oracle vectors; the squash collision stays unmerged |
| E–F | `consensusReport`, schema, `bundle`, `longitudinal` | Round-trip `deepEqual`; a v1 report refused with a remedy; the zip's central directory reads back; a report against itself yields nothing changed |
| G | The copy deck | `lintDeckDeep` clean over the whole deck; every section has all four fields; rounding only in `render.ts` |
| H | The page | The `url()` assertion; no network primitive in the bundle; only allowed origins; `file://` works; keyboard navigation; 200% zoom; colour never alone |
| I | Docs, and the removals | `grep -ri benchmark` finds only history; fresh-clone run with nothing skipped |

---

## §7 · Prose rules

The copy is a deliverable, not decoration.

**Replace jargon with mechanism, never with a verdict.** Not *"overweight NVDA"* — jargon. Not
*"dangerously concentrated"* — a verdict. Instead: *"This fund puts 8.59% of its money in NVDA. The
others average 7.62%. So it holds about 1 percentage point more than they do."*

**Banned words**, lint-enforced, word-boundary matched. First Floor's list — *protect, protected,
safe, guarantee, guaranteed, should, will, ensures* — plus Second Floor's:

```
overweight, underweight, overexposed, underexposed, concentrated, diversified,
risky, safer, better, worse, outperform, underperform, recommend, avoid
```

Some are legitimate technical terms. That is the point: legitimate to a specialist, misleading to
this reader, who hears *"concentrated"* as a warning and *"diversified"* as an endorsement.

**Run `lintDeckDeep`, not the vendored `lintDeep`.** The vendored matcher knows First Floor's eight
words only; Second Floor's seventeen live in `banned.ts` because the vendored file is not edited in
place. Nothing joined the two until v2, so the deck was being checked against half the list —
exactly the half this app's vocabulary invites (SF-33). There is a test asserting the vendored lint
alone is insufficient.

**Say the unit.** A difference is *"1.0 percentage points"*. Written *"1.0%"* it reads as a 1%
relative change, a different and much smaller quantity.

**Explain the thing before naming it.** A basis point is introduced as *a hundredth of a percentage
point* before any table relies on it, and there is a test that the explanation precedes the reliance.

**Typographic apostrophes and inner quotes** throughout. The strings are single-quoted, so a straight
apostrophe closes one and breaks the build — a convention with teeth. `lintTypography` catches the
half that would not break it: a straight double quote.

**Every figure states what would change it.** `Section` carries `mechanism`, `whatWouldChangeIt` and
`whenAbsent`, all required. `whenAbsent` is printed instead of the figure when a blocker fires, and
it is why INV-2 can be honoured in the interface rather than only in the data.

---

## §8 · Styling

Dark-mode modern newspaper, consistent with First Floor.

**Faces (SF-18).** Arvo for the wordmark and headings, Newsreader for body, a monospace stack for
tickers and aligned figures. Self-hosted, base64'd into the stylesheet at build time, never linked.

**Size.** Body text at `1.6875rem` with `line-height: 1.6`, measure capped at `68ch`. **Every other
size is derived from `--body-size`** rather than written out; v1 set the body from a token and then
wrote thirty literals, which is how a stylesheet ends up with a nominal scale nothing follows. The
wordmark is deliberately outside that scale and keeps its own clamp — the masthead is the one thing
that should not shrink with the text.

**Colour (SF-21).** Near-black ground, warm off-white text at 7:1 or better, one accent. Colour
encodes **direction only** — held above the group, held below it — and never magnitude. Gradients
are never used for text.

Colour never carries meaning alone. Every coloured cell also carries a sign (`+1.0`) or a word.
`web/src/table.ts` builds those cells with their class rather than painting a plain table afterwards
— the alternative needed DOM query methods the vendored test shim lacks, so the coloured half of the
report would only ever have been exercised in a browser. `carriesDirectionInText` is the assertion.

**The accent marks the fields as well as the links.** v2 asks for several files scattered down a
long page, and a field that looks like a rule gets walked past. Only the border moves; the fill
stays, so contrast is unchanged, and focus is told from rest by outline width rather than hue.

**Layout.** One column. Each section is headed with the question the reader is asking, in their
words. Wide tables scroll inside their own `overflow-x` container and never push the page sideways.

**Instructions in place (SF-22).** How to get a holdings file appears on the intake, describing the
route rather than linking it, because issuer URLs rot. The tutorial is the one exception and prints
four links under the date they were checked (SF-37), because v2 has no dropdown to fall back on and
a first-time reader with nothing to click is the person this model loses.

---

## §9 · Fixtures and test data

**The rule: a fresh clone runs the whole suite with nothing skipped.** Real issuer downloads are
gitignored, so any test that can only run beside them is a test that does not run for anyone else.
Check with `git ls-files -z | xargs -0 tar cf - | tar xf - -C /tmp/clone` and run the gates there.

Committed tests run against synthetic look-alikes in `fixtures/` (FF D-31) reproducing the same
shapes — preamble depths, asset-class vocabularies, identifier oddities — without carrying claims
about real products.

| Fixture | Covers |
|---|---|
| `clean_style.csv` | The baseline: one header row, obvious names, both a percentage and a market value so the two bases can be checked against each other. |
| `stacked_tables_style.csv` | A feeder block above the real holdings, a blank row inside the preamble, and a label line between the two tables. |
| `vertical_paste_style.csv` | A web table pasted one cell per line. |
| `alias_odd_style.csv` | `Local Symbol` and `Weighting`, semicolon-separated, currency-formatted values, an accounting negative, and a `USD` line. |
| `squash_dotted_style.csv` / `squash_joined_style.csv` | `OMEGA.B` against `OMEGAB` — the fallback match, and the remap that must be recorded. |
| `squash_collision_style.csv` | One fund holding *both* spellings, which proves they are different securities and must not be merged. |
| `consensus_c_style.csv` | The third fund of the hand-checked set, summing to 100 so the arithmetic is checkable on paper. |
| `ishares_style_q1.csv` / `_q2.csv` | Two FLEX option contracts an asset-class column catches and a name classifier does not — the divergence in §11. |
| `jpmorgan_style.csv` | The `EQUITY CALL OPTION` ordering trap, a REIT that is equity, a `CURRENCIES` row that is not, footer rows. |
| `statestreet_style.csv` | Three preamble lines and a blank one, bare OCC symbols, a short call at a negative weight, `-` for a ticker. |
| `firsttrust_style.csv` | `Identifier` as the ticker column, a `Classification` that is a GICS sector and must not be read as an asset class, fractional weights. |
| `vaneck_style.csv` · `invesco_style.csv` · `fidelity_style.csv` · `dimensional_style.csv` · `multi_fund_style.csv` · `fund_of_fund_style.csv` | Carried from v1; the issuer-format tests still exercise them. |

---

## §10 · Definition of done

- All seven questions answered end to end, in the browser, starting from real issuer files.
- The report saves as a bundle, re-opens, and drives the across-time view.
- Every phase gate green.
- INV-3's row identity holds on every fixture.
- No network primitive in the bundle; no secret anywhere; only allowed origins named.
- `lintDeckDeep` passes over the whole copy deck.
- The port reproduces the oracle's frozen numbers, or disagrees for a reason that is written down
  and asserted.
- Read the interface once as the person in §1. If a sentence needs vocabulary the reader has not
  been given, it is not done.

---

## §11 · Where this disagrees with the oracle

`reference/v2_consensus_oracle.py` is the specification's own implementation, and the port matches
it to 5e-9 on two of the three frozen fixture sets. The third disagrees deliberately.

The oracle classifies a row from its ticker and its name alone. It has no notion of an asset-class
column, so run against `ishares_style_q1.csv` it counts `IVV US FLEX` — a June 2026 put — as a
holding. Second Floor reads the asset-class column the issuer publishes, recognises both option
contracts, and sets them aside with a reason.

This is not cosmetic. Two option contracts in the table inflate the base every real position is
divided by, which moves another company's delta by about two basis points.

Both answers are frozen in `vectors/consensus_oracle.json` and the divergence is **asserted** in
`packages/core/test/oracle-vectors.test.ts`, because a divergence nobody checked is
indistinguishable from a defect. If you change the classifier, that test is where you will find out.
