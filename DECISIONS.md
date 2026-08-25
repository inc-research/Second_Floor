# Second Floor — decision register

Decisions settled before implementation began, with the reasoning and the condition that would
reverse each one. The point of recording the reversal condition is that a coding agent (or you, in
six months) can tell the difference between a decision that is load-bearing and one that was merely
a coin flip.

Second Floor is a companion to **First Floor**, and inherits a good deal from it. First Floor's own
register lives at `export_fund_profiler/DECISIONS.md`; its entries are cited here as **FF D-nn** so
that an inherited decision is visibly inherited and the two numbering schemes cannot collide.

Settled 18 August 2026. Amend by appending, never by editing in place.

---

## Scope and posture

### SF-01 · Seven questions, frozen for v1
Four cross-sectional — what the fund holds that the benchmark does not, what the benchmark holds
that the fund does not, what both hold, and by how much the shared weights differ. Three
longitudinal — what has been dropped since a previous report, what has been added, and how the
shared weights have moved. Nothing else ships in v1.

The list is short on purpose. These four questions have exact answers computable from two lists of
tickers and weights, with no market data, no history, and no assumptions. The moment a fifth
question is added — sector drift, tracking error, overlap ratios — it brings a dependency the
answer to the first four does not have.

*Reverses if:* a question is added that is still exactly computable from the same two inputs. Anything
requiring price history, returns, or a third data source is a different project.

### SF-02 · Every fund whose holdings the user can obtain, not only buffered ones
First Floor reads the *options* of buffer and managed-floor funds. Second Floor reads the *equity*
of any fund that publishes a holdings file — which is nearly all of them, and overwhelmingly the
plain index and sector ETFs an ordinary person actually owns. The buffered funds in
`export_fund_profiler/template_input_csv_set/` are development fixtures because they were to hand,
not because they are the target.

*Reverses if:* a class of format proves genuinely unreadable. That narrows the claim in the
interface — it does not narrow the design, which is format-agnostic by construction (SF-07, SF-11).

### SF-03 · Everything happens in the browser, and therefore the app can hold no secret
The file is read locally and never uploaded. No backend, no account, no telemetry, no network call
after page load. Inherited from FF D-22, and Second Floor has even less excuse than First Floor to
break it: a holdings file says what someone owns.

The consequence deserves its own sentence, because it is the sort of thing that gets rediscovered
expensively. **A static site served from GitHub Pages has no server, so it has nowhere to keep a
secret.** Anything the page can read, a reader can read. An API key in the source, in the bundle, or
injected into the bundle from an Actions secret at build time is a *published* key — the Actions
secret protects the repository, not the artifact. So: no key ships, and no feature that would
require one is in scope.

This is recorded because the planning directive raised it, having seen a key exposed in a notebook.
For the avoidance of doubt: there is no key of any kind anywhere in this repository today, and
`fundprofiler_beta_foundation.py` makes no network call.

*Reverses if:* never, for the static site. A feature genuinely needing a key would need a server,
which is a different deployment target and a different decision.

### SF-04 · Measurement, not advice — and a weight difference is not a verdict
"This fund holds NVDA at 8.59% where the index holds it at 7.62%" is a measurement. "This fund is
overweight NVDA" is jargon for the same measurement. "This fund is too concentrated in
semiconductors" is a verdict, and is not something this app knows.

Extends FF D-25, which banned the words that turn a measurement into a promise. Second Floor's
audience is more exposed to the failure than First Floor's: someone who came here to check an
investment they already own will read any evaluative adjective as a recommendation to act.

*Reverses if:* never. It is the reason the app is trustworthy enough to be worth using.

---

## Data model

### SF-05 · The benchmark is bundled, and this reverses FF D-10
First Floor refuses to ship an index composition (FF D-10): membership and weights are not knowable
from a holdings file, so estimating them is inventing data, and the section is omitted rather than
guessed. That reasoning is correct and Second Floor keeps it — for *estimates*.

A maintainer-curated snapshot is not an estimate. It is a transcription of a published list, dated
and attributed, and it is either right or visibly wrong. So Second Floor bundles it.

The reason to reverse is the audience. First Floor asks its user for a `reference_composition`
document; the everyman this app is built for cannot produce one, has never seen a JSON file, and
would close the tab. An app that answers "what is in the S&P 500 that your fund is missing" only
for people who can already produce the S&P 500 answers it for nobody.

The cost is real and is paid openly: a bundled snapshot goes stale, and staleness is disclosed
rather than hidden (SF-06).

*Reverses if:* an authoritative, freely redistributable, dated composition feed appears that a
static page could bundle at build time. Then the transcription step goes away and the honesty
problem goes with it.

### SF-06 · No staleness gate — the date is stated, never enforced
First Floor blocks active share when the composition is more than 90 days from the position
(`MAX_COMPOSITION_GAP_DAYS`, FF spec §10). Second Floor does not.

The benchmark snapshots are refreshed by hand by the maintainer as the indices rebalance, and the
cadence of that is a fact about one person's calendar, not about the data. A gate calibrated to it
would either fire constantly on a correct snapshot or never fire on a bad one, and a blocker that
routinely appears on healthy input is a blocker users learn to ignore — which costs more than it
saves, because it teaches them to ignore the ones that matter.

So the benchmark's `as_of` appears on the report, in the JSON export, and beside the benchmark's
name at the point of selection. It is never a blocker.

*Reverses if:* the refresh becomes automated and acquires a reliable cadence, at which point a gate
would mean something.

### SF-07 · A benchmark is data, not code
Adding an index is a source file plus an entry in `benchmark_constants/benchmarks.json`. It is never
a new branch, a new module, or a new parser. Mirrors FF D-17 and FF D-41, which held the same line
for issuer formats and are the reason First Floor supports four issuers without four adapters.

The manifest carries what the source file cannot: `as_of`, the display name, the `source_note`, and
which parser reads it. The Slickcharts exports carry no date of their own, so the date is an
assertion by the maintainer and is stored where an assertion belongs — in a file a human edits,
next to the file it describes.

*Reverses if:* a benchmark appears whose format no parser option can express. The answer then is a
new parser *named in the manifest*, not a branch inside an existing one.

### SF-08 · The canonical ticker is the join key, and it is the only join key
Trim, uppercase, and replace `-` and `/` with `.`. This is `clean_ticker` from
`fundprofiler_beta_foundation.py`, and it is the whole rule. `BRK/B` in the xt export and `BRK.B` in
the Slickcharts S&P snapshot are the same security; `BF.B` is the other one this matters for.

Names are not a join key. `ALPHABET INC-CL A -`, `Alphabet Inc`, and
`Alphabet Inc. Class A Common Stock` are three spellings of one company across three files in this
repository, and no normalisation reconciles them. First Floor's `activeShare` joins on name
(`analytics/sleeve.ts`) and is correct to, because a collared structure's constituents come from one
file; Second Floor joins two files from two publishers and cannot.

Dual share classes stay distinct. `GOOG` and `GOOGL` are separate rows in both benchmark snapshots
with different weights, and merging them would silently answer a question nobody asked.

Exchange-suffixed tickers are left exactly as they are. `100 HK`, `22UA GR` and `285A JP` appear in
`xt_holdings.csv`; they are genuine equities that will simply never match a US benchmark, which is
the correct answer and not an error.

*Reverses if:* a fixture appears where one security is spelled two ways this rule cannot reconcile.
The fix is then an alias table in the benchmark manifest — data, per SF-07 — and never a heuristic.

### SF-09 · Only equity rows are compared; the rest are counted and disclosed
A holdings file is not a list of stocks. `TEND_holdings.csv` is one ETF, three option contracts, a
money-market fund and a cash-collateral line. Feeding those to a ticker comparison produces
`IVV US FLEX` as a "holding the benchmark is missing", which is nonsense dressed as a finding.

So non-equity rows are excluded from the four comparisons — and then counted, their total weight
stated, and listed on request. This is FF D-16 ("silence beats a caveated wrong number") applied to
rows rather than to figures: the row is not compared, and it is not disappeared either. A user whose
weights sum to 87% is owed the other 13%.

*Reverses if:* never. The disclosure half is the load-bearing half.

### SF-10 · No look-through
`IVVB_holdings.csv` holds exactly one equity: `IVV`, an S&P 500 ETF, at 100.36%. Compared against
the S&P 500 the honest answer is "this fund holds one thing, and it is not any of the 503 names in
the index" — which is true, and useless, unless the report also says plainly that the fund reaches
the index through another fund and that this app does not open the second one.

Opening it would mean shipping the holdings of every fund that might appear inside another fund,
which is the hosted-data-feed obligation the whole design avoids (FF D-03).

*Reverses if:* the user supplies the inner fund's holdings file themselves. That is a v2 feature and
a composition of two things the app already does, not a new capability.

### SF-11 · Weight is read, never derived
Every holdings file examined publishes a weight column outright: iShares `Weight (%)`, JPMorgan
`% of Net Assets`, the xt export `Weightings`. So Second Floor reads it.

First Floor derives weights from `market_value` because it needs a market value anyway for the
option arithmetic, and because it is reconstructing a structure rather than reporting a composition
(`adapters/mapping.ts`). Second Floor needs neither. Deriving a number the file already states is a
chance to be wrong about something that was handed over correctly.

A file with no weight column falls through to the manual mapper, where the user says which column it
is. It never falls through to a computed guess.

*Reverses if:* a format appears with market values and no weights and is common enough to matter.
Even then the derivation is a *mapping option* the user turns on, not a silent fallback.

### SF-12 · Both sides are normalised before differencing, and both raw sums are reported
Fund weights do not sum to 100. `IVVB` sums past it because `IVV` alone is 100.36%; a partial
holdings list sums well under it; the xt export carries a short call at −16.76%. Differencing raw
weights against a benchmark that does sum to 100 reports a difference driven by the discrepancy in
totals rather than by composition.

So both sides are scaled to sum to 1 over their compared (equity) rows before differencing — and
both raw sums are printed, because the raw sum is the honest signal that scaling did something. A
fund whose equity rows sum to 64% has had a large adjustment applied and the reader should be able
to see that they did.

Follows the same reasoning as `activeShare`'s normalisation in `analytics/sleeve.ts`, and the same
role `weights_sum_raw` plays there.

### SF-13 · The report document is the primary artifact; the page renders it
The JSON export is the thing the app computes. The on-page report is one rendering of it. Mirrors
FF D-05, and it is what makes the longitudinal half of SF-01 possible without a server: questions
5–7 compare a report document the user saved last quarter against the one just computed. No storage,
no account, no history, no upload.

It also means the export has to be *sufficient* — everything questions 5–7 need must be in it, or
the feature is broken for anyone who saved a file before the field was added.

### SF-14 · Below 1.0, the MINOR version is the compatibility axis
Inherited verbatim from FF D-34. A 0.1.x reader refuses 0.2.x and vice versa, because every 0.x
document shares major 0 and a major-only check would be vacuous. At 1.0 the ordinary rule resumes.

### SF-15 · A blocker carries a remedy
Inherited from FF D-37. `Blocker.remedy` is required, not optional, because "what would make this
different" is the half a hurried implementation drops and the half a non-specialist needs. A blocker
with no remedy is a dead end.

---

## Implementation

### SF-16 · TypeScript, and zero runtime dependencies
TypeScript for the same reason as FF D-13: one implementation, running in the browser without
shipping an interpreter. The pandas prototype is a test oracle, not a component — FF D-14's pattern,
run once, freeze the numbers, port against them, retire.

Zero runtime dependencies is the departure. First Floor's core pulls `ajv` and `ajv-formats` for
schema validation. Second Floor has three small schemas whose validators are a few hundred lines of
hand-written checks returning `Problem[]`, and a page whose premise is that it does nothing behind
your back is a page that should be readable end to end. `esbuild` and `typescript` stay as build-time
dev dependencies.

*Reverses if:* the schemas grow enough that hand-written validation becomes the larger maintenance
burden. Three documents is a long way from that.

### SF-17 · Vendored modules are copied verbatim and never edited in place
Six modules come across from First Floor unchanged (listed in `AGENTS.md` §3). Each carries a
provenance header naming its origin path, and each stays byte-identical to that origin below the
header. A needed change is a *new Second Floor file*, not an edit.

This is the rule that makes `export_fund_profiler/MANIFEST.md`'s central claim — "no copied file was
modified" — true rather than aspirational, and it means a drift between the two floors can be found
with `diff` instead of by reading.

*Reverses if:* the two codebases diverge enough that a vendored file is more confusing than a
rewrite. Then it is rewritten wholesale as a Second Floor file and stops claiming provenance.

### SF-18 · Fonts are embedded, never linked
Arvo and Newsreader are vendored and base64'd into the stylesheet at build time. Inherited from
FF D-42, and SF-03 makes it mandatory rather than merely preferable: a `<link>` to a font host is a
network call on every open that tells that host who is reading a page whose entire premise is that
nobody is told anything.

Separate font files alongside the CSS would keep the page smaller and break the moment someone moves
the HTML without the folder — and the `file://` case has to work. The build asserts the stylesheet
contains no `url()` that is not a `data:` URI, so the promise is checked rather than remembered.

### SF-19 · The build emits a self-contained static directory
One directory, relative paths throughout, deployed by a GitHub Actions workflow to Pages. It must
work opened from a `file://` path and from a project-page subpath (`/second-floor/`) without a
rebuild, because an absolute `/assets/…` that works on a user site silently breaks on a project one.

---

## Interaction and presentation

### SF-20 · One voice, plain, at v1
First Floor ships plain and technical decks (FF D-24) and defaults to plain. Second Floor ships plain
only. Its audience is explicitly and exclusively non-specialist, so a technical deck is a second set
of prose to write, lint and keep synchronised for a reader who is not coming.

The `Deck` typing is kept — the type that fails compilation when a metric has no copy — so adding a
technical voice later is a data addition and not a refactor.

*Reverses if:* the app acquires an audience that wants the specialist vocabulary. The machinery is
already there.

### SF-21 · Large type, and colour carries direction only
The directive is explicit that colour gradients have been impairing legibility, so: colour encodes
**direction** — held above the benchmark, held below it — and never magnitude. Magnitude is the
number, which is exact and which everyone can read.

Colour never carries meaning alone. Every coloured cell also carries a sign or a word, so the report
survives being printed, screenshotted in greyscale, or read by someone who does not distinguish red
from green — roughly one man in twelve, in an audience the directive describes as blue-collar men.

Body type is set at a stated minimum size and line length, in numbers, in `AGENTS.md` §8. "Reasonably
large" is not a specification.

### SF-22 · Fetching instructions are product, not documentation
How to get a holdings file from an issuer's page, and how to save the report JSON, keep it, and
bring it back next quarter, appear in the interface at the moment they are needed — not in a README
the target user will never open.

Following FF D-32, they describe the *path* rather than linking it: issuer site, fund page, the
"holdings" or "portfolio" tab, the download link. Issuer URLs rot, and a broken link table is both a
recurring chore and a worse first impression than no link at all.

---

## Second pass

Settled 18 August 2026, while writing the build brief.

### SF-23 · The snapshot date is an assertion, and it is recorded as one — SF-O-01 closed
Both current snapshots were captured **2026-08-18**, stated by the maintainer. That date goes into
`benchmark_constants/benchmarks.json` as the `as_of` for `sp500` and `nasdaq100`.

It is worth being precise about what the date means, because two different dates are in play and
only one of them is knowable here. This is the date the *snapshot was taken*, not the date the index
was *last rebalanced*. Slickcharts publishes neither, and the app is not in a position to infer the
second from the first. So the field is named for what it is, and the `source_note` says so: a
transcription taken on a stated day, not an index effective date.

The general rule this settles: **a snapshot's `as_of` is always maintainer-asserted and always lives
in the manifest.** It is never derived from a file's modification time, which records when the file
was last touched by anything at all — a `git clone`, a `cp`, an editor that rewrote line endings —
and would silently produce a confident wrong date on a fresh checkout. Where a date cannot be
asserted, schema validation fails loudly rather than defaulting.

*Reverses if:* a source begins publishing its own effective date, at which point that date is read
rather than asserted and this becomes a parsing question instead of a manifest one.

---

## Third pass

Settled 19 August 2026, on receiving two holdings files each from State Street, First Trust,
Dimensional, Invesco, VanEck and Fidelity. **SF-O-02 is closed** — the six issuers ship as
`examples/mapping_*.json`, and every one of them is a plain index or sector fund, which is the class
SF-02 says this app is actually about. Vanguard publishes no downloadable holdings file and is out
of scope until it does.

Five of the six needed nothing but a JSON file, which is FF D-17 working as intended. Two did not,
and both are recorded here because each qualifies a rule that was written before the evidence
arrived.

### SF-24 · A mapping may name exchange codes to drop from a ticker — §5.1 qualified, not repealed
Dimensional writes tickers Bloomberg-style: `DG US` for Dollar General, `TRS US` for TriMas, some
truncated to `PSKY U`, and 111 of DXUV's 2,037 rows with no code at all. §5.1 says exchange suffixes
pass through untouched, and for `100 HK` and `285A JP` that is right — they are foreign listings, and
never matching a US benchmark is the correct answer rather than an error.

This is the case §5.1 did not have in front of it. Read literally, a US value fund overlaps the
S&P 500 on **five names and 3.12% of its weight**, against **406 names and 66.75%** once the code is
dropped. Nothing about the fund produced that number; the file's naming convention did.

So `holdings_mapping.ticker_exchange_suffixes` names the codes to drop, and `stripExchangeSuffix`
runs *before* §5.1 rather than instead of it — `UHAL/B U` becomes `UHAL/B` and then `UHAL.B`. It is
opt-in per mapping, never a default, and what it did is counted on `HoldingsFile.tickers_shortened`
and said out loud in the mapper view. A page that quietly rewrites the key it joins on is asking to
be trusted about something the reader can no longer see.

The line: this is for a file that appends a code to *every* domestic ticker, which is a statement
about the file's convention. It is never a tool for reaching a match. Stripping `HK` from `100 HK`
would invent a US holding, and no mapping may do that.

*Reverses if:* an issuer is found writing the same file with and without codes in a way that makes
the convention unknowable per row, at which point the suffix belongs in the recogniser's evidence as
a question rather than in the mapping as an answer.

### SF-25 · The core reads .xlsx, and it is the one asynchronous thing in it
Six of the ten issuer downloads are `.xlsx` — State Street, First Trust and VanEck publish nothing
else. The previous answer was a sentence in the start view: open it in Excel and use Save As. That
sentence is a step, and the person in §1 does not have Excel open, may not have Excel at all, and is
exactly who gives up there.

An `.xlsx` is a zip of XML, and `DecompressionStream` is built into both the browser and Node, so
`adapters/xlsx.ts` turns one into CSV text with no dependency added (SF-16 holds). Everything past it
— `parseCsv`, the mappings, the recogniser, `readHoldings` — is unchanged and unaware. That is why it
is an adapter and not a second format inside the reader.

Decompression is asynchronous, so this is the only `async` function in the core. The pure synchronous
reader on the far side of it is untouched, and the boundary is one call at the point a file is
chosen.

Two things it deliberately does not do. It does not apply number formats: First Trust stores `0.1097`
in a cell formatted `0.00%`, so Excel *displays* 10.97% and its Save As writes that string, while
this writes `0.1097`. Both read correctly, because §5.4 decides percent-or-fraction from the values
rather than being told — which is the case that rule exists for, and the reason the First Trust
mapping states no `weight_unit`. Reimplementing Excel's format language to arrive at the same answer
would be a large new surface with its own defects. And it does not evaluate formulas; issuer exports
always carry cached values.

It *does* honour stated row numbers rather than counting the rows present. A spreadsheet omits what
is empty, and VanEck puts a blank row between its title and its headings: close that gap up and every
`header_row` below it is off by one. This was found the hard way, by a lossy conversion that shipped
two wrong `header_row` values before the real reader disagreed with it.

*Reverses if:* an issuer publishes a workbook whose weights are only correct once a number format is
applied. That is a real possibility and the fix is bounded — percent formats, then currency — but
nothing in hand needs it, and guessing at it now would be untested code.

---

## Open, as of v1

Kept as written, because the register is amended by appending. The live entries are carried into
the v2 table at the foot of this file, with what became of each.

| # | Question | Blocking |
|---|---|---|
| ~~SF-O-01~~ | ~~Capture dates of the two Slickcharts snapshots.~~ **Closed by SF-23.** | — |
| ~~SF-O-02~~ | ~~Which non-buffer ETF holdings files will be supplied as fixtures?~~ **Closed by the third pass** — two each from State Street, First Trust, Dimensional, Invesco, VanEck and Fidelity. Vanguard publishes none. | — |
| SF-O-03 | Which 1–4 further benchmarks are wanted, and is their constituent data obtainable in the same form? | Post-v1 |
| SF-O-04 | Is `second-floor` free on GitHub, and does the family want one org for both floors? | Repo creation |
| SF-O-05 | Does the report JSON need the fund's own name in it by default, given FF D-02's caution about labelling a real product? | Phase 3 |

---

## Fourth pass — v2

Settled 25 August 2026, on building the consensus engine. This pass reverses more of the register
than the three before it put together, so each entry names the decision it overturns and says what
the new evidence was. Nothing above this line is edited; that is the rule, and it is the reason the
reversals are legible at all.

The shape of the change in one sentence: **there is no privileged fund any more.** v1 compared one
holdings file against an index snapshot the maintainer transcribed by hand. v2 takes N funds the
reader supplies and builds the reference out of the set itself — for each company, the average
weight across the funds holding it, with every fund measured against that.

### SF-26 · The benchmark is retired, not deprecated — SF-05 and SF-07 are overturned
SF-05 reversed First Floor's D-10 to bundle an index snapshot, on the grounds that the audience
cannot produce a composition file and an app requiring one answers nothing for them. That reasoning
was right about the audience and wrong about the remedy.

Two costs made it wrong. The snapshot goes stale the day it is taken and only a maintainer's
calendar refreshes it, which SF-06 could only disclose rather than fix. And a hand transcription of
a published list is a claim this repository makes about the world, maintained by one person, in a
project whose entire premise is that it asserts nothing it cannot show you.

The consensus model removes both at once. A well-known index fund is *a fund*, downloaded from its
issuer exactly like any other, and the reader supplies it. First Floor's D-10 instinct — do not ship
data you cannot stand behind — is restored, and the audience is still served, because getting SPY's
holdings file is the same act as getting their own fund's.

What goes with it: `benchmark_constants/`, `benchmarks.ts`, the generated module,
`build-benchmarks.mjs`, `benchmark.schema.json`, the two npm scripts, the CI step, and SF-06's
staleness argument, which no longer has a subject. SF-07 stands for *formats* and is dead for
*benchmarks* — there are none.

*Reverses if:* never for the transcription. A freely redistributable dated composition feed would
be a fund-shaped input like any other, and would arrive through the same door.

### SF-27 · Zero runtime dependencies hold — SF-16 reaffirmed against the specification
`docs/parsing-heuristics.md` names Papaparse and SheetJS. They are read here as descriptions of
required *behaviour*, not as required libraries: delimiter auto-detection, no header assumption,
raw string grids, all sheets readable.

The existing parsers already do it. `adapters/csv.ts` handles RFC 4180 with the concessions real
files need, and `adapters/xlsx.ts` turns a workbook into CSV with `DecompressionStream` and no
dependency at all. What was missing was a delimiter sniff and a padded-grid reader, and those are
`grid.ts` — sixty lines built on top of the vendored reader without editing it.

The bundle is a page whose whole claim is that it does nothing behind your back. Adding a megabyte
of someone else's parser to it would cost more than it saves.

*Reverses if:* a format arrives that the hand-written readers genuinely cannot express. `.xls`, the
old binary one, is the plausible candidate.

### SF-28 · Weight is derived from market value where a file gives one — SF-11 is overturned
SF-11 said weight is read and never derived, because every file examined published one outright and
deriving a number the file already states is a chance to be wrong about something handed over
correctly. That holds when the question is "what does this fund hold". It does not hold when the
question is "how does this fund differ from those three".

Issuers publish percentages rounded to about two decimal places, which cannot express a difference
finer than half a basis point. Many of the differences between funds following the same list of
companies are smaller than that. A market-value column carries full precision, so `weight_basis`
defaults to `auto` and prefers it, falling back to the published percentage.

The reversal is bounded by disclosure. Which basis each fund was read on is recorded, shown on the
page, and written into the report; and **mixing bases across a set is a warning, not an error** —
a fund measured to two places and a fund measured at full precision are not on the same ruler, and
the reader should see that said rather than be refused a report over it.

*Reverses if:* an issuer is found whose market-value column disagrees with its own percentages by
more than rounding, at which point the published figure is the one it stands behind.

### SF-29 · The join key gains a squashed fallback — SF-08 qualified, not repealed
SF-08 said the canonical ticker is the join key and the only one. v2 keeps that and adds one
fallback, because it now joins files from three or four publishers rather than one file against one
index, and issuers disagree about share classes in a way substitution alone cannot reconcile:
`BRK.B`, `BRK-B`, `BRK/B` and `BRKB` are one security spelled four ways.

Normalisation settles the first three. The fourth needs the dot removed, and removing the dot from
everything would merge securities that genuinely differ by one.

The rule that settles it is the one the specification only gestures at, and it had to be worked out
against the oracle: with no index to appeal to, **both spellings can appear in the union**, so a
squash test alone cannot tell one security written twice from two securities. The distinguishing
evidence is per fund — *if any single fund lists both forms, they are different securities to that
issuer*, and nothing is merged. If no fund lists both, they are notations of one holding and are
brought together. Every rewrite is recorded on the report; an ambiguous one is flagged and left
alone, because a silent incorrect merge is far worse than a membership exception the reader can see
and check.

`normaliseTicker` is also stricter than v1's `canonicalTicker` — spaces become dots and anything
outside `A-Z0-9.` is dropped — which is why a foreign listing like `100 HK` now becomes `100HK`, is
refused as a key on its leading digit, and is disclosed rather than compared. v1 carried it into the
comparison as a name every other fund was missing. Disclosure is the better of the two answers.

*Reverses if:* an issuer writes the same file with and without separators unpredictably, at which
point the spelling belongs in the recogniser's evidence as a question rather than in the alignment
as an answer.

### SF-30 · The mean is taken over the funds that hold a company, never over all of them
If a fund does not hold a name, counting that as a zero weight drags the mean down and makes every
*other* fund look as though it held too much — one real membership gap becomes N−1 phantom
anomalies. So the average is over the holders, and what is missing is reported separately.

This is why membership is a section rather than a column, and why it leads the report. It is also
the single method choice most likely to be lost in a mechanical port, because the wrong version is
simpler and produces plausible numbers.

*Reverses if:* never. `mean_over: 'all'` exists in the oracle and is deliberately not ported.

### SF-31 · The peer delta is reported alongside the mean delta, and ranks the deviations
A fund's deviation from a mean that includes itself is mechanically damped when funds are few: with
three funds, one that truly sits 3 basis points from its peers shows 2 against the all-fund mean,
because its own value pulls the mean toward it.

So both are computed. `delta_bp` is against the mean including the fund; `peer_delta_bp` leaves it
out. The relation is exact — `peer = delta × n / (n − 1)` over the holders — which makes it a test
rather than a claim. The peer delta is what "largest deviations" sorts on, because it answers the
question that view exists for.

The verdict is taken on `delta_bp`, since that is the figure the tolerance band is calibrated for.

### SF-32 · The tolerance band is the coarsest resolution in the set
A fund publishing two decimal places cannot express a difference finer than half a basis point, so
calling a smaller one a departure from the group is reading the rounding. The band is set by the
*least* precise fund present — a comparison is only as fine as its bluntest instrument — with a
floor of 0.05 basis points for sets read entirely from market value, and an explicit override that
records itself as explicit.

This replaces SF-06's argument in its new setting. v1 declined a staleness gate because it would
fire constantly on healthy input; this gate is computed from the data in front of it rather than
from a maintainer's calendar, so it means something every time it fires.

### SF-33 · The banned-word list holds, and now actually runs — SF-04 reaffirmed
v2's own vocabulary is `OVER`, `UNDER` and `TRUE`, and the source documents describe a fund as
"quietly overweight" and as running a "concentrated sleeve". Every one of those words is banned. The
verdicts render as *more than the others*, *less than the others* and *about the same*, which say
the direction and name what it was measured against — both of which the specialist terms leave out.

Basis points had to be introduced, because the differences this app now looks for are often too
small to see in two decimal places. The unit is explained where it is first used, mechanism before
term, and there is a test that the explanation precedes the reliance.

Writing this exposed a hole that had been open since v1. The vendored `lint.ts` matches First
Floor's eight words; Second Floor's seventeen additions live in `banned.ts` because the vendored
file is not edited in place (SF-17). **Nothing joined the two.** `lintDeep` over the deck checked
half the list and ignored exactly the half v2 invites hardest, so `overweight` could have shipped
with the lint green. `lintDeck.ts` closes it — same machinery, whole list, still no edit to the
vendored file — and a test asserts the vendored lint alone is insufficient so the gap cannot
quietly reopen.

*Reverses if:* never. It is the reason the app is worth trusting.

### SF-34 · The issuer mappings survive as a refinement layer over generic detection
`docs/parsing-heuristics.md` describes a wholly generic reader: alias vocabularies, header scoring,
shape assumed from nothing. That is the right primary path, because v2 must read a file from an
issuer nobody has written a mapping for.

It is not sufficient on its own, and the oracle proved it. The generic classifier reads a ticker and
a name; it has no idea what an `Asset Class` column is. Run against a fixture holding two FLEX
option contracts, it counted `IVV US FLEX` — a June 2026 put — as a holding, which inflated the base
every real position is divided by and moved another company's delta by two basis points. The eleven
shipped mappings also carry SF-24's exchange codes, without which a value fund overlaps a large-cap
peer on five names instead of four hundred and six.

So detection runs first and always, emitting a `HoldingsMapping` — the same shape a hand-written one
has, which is the hinge that let `readHoldings` and everything it knows about exclusion ledgers and
INV-3 be kept rather than rewritten. When the recogniser identifies the issuer, that mapping is
merged over the detected one and supplies what detection cannot infer.

This is where the divergence from the oracle is recorded deliberately: the port is right and the
oracle is wrong, the two option contracts are disclosed with a reason, and
`vectors/consensus_oracle.json` freezes both answers so the disagreement is asserted rather than
discovered later as a defect.

*Reverses if:* the mapping set becomes a maintenance burden out of proportion to what it catches.
Measured against two option contracts and four hundred names, it is not close.

### SF-35 · Questions 5–7 survive, retargeted to consensus reports — SF-01 amended
SF-01 froze seven questions for v1. Four of them were about a fund and an index and are gone with
it. The three across-time ones are orthogonal to the whole change — what a fund has bought, sold and
shifted since a report you saved does not depend on what it was being compared against — so they are
kept and answered per fund.

A differing set of funds is refused with a remedy. Comparing three funds against a saved run of a
different three measures each fund against a different group and calls the difference drift.

`SCHEMA_VERSION` goes to 0.2.0, and under SF-14 that is what makes a v1 report refuse to load rather
than be read as a consensus report and turned into nonsense.

### SF-36 · The bundle is a hand-written store-only zip
The oracle wrote a dated folder of CSVs, a JSON manifest and a text readme. A static page has no
filesystem, so the equivalent is one zip holding the same files under the same names.

Written by hand and stored rather than deflated: a local header, the bytes, a central directory,
about eighty lines. The alternative is a runtime dependency, which SF-27 has just declined for
larger reasons. Timestamps are fixed rather than taken from the clock, so building the same report
twice produces the same bytes.

### SF-37 · Issuer links ship in the tutorial, under a date — SF-22 qualified
SF-22 says fetching instructions describe the route rather than linking it, because issuer URLs rot
and a table of dead links is both a recurring chore and a worse first impression than none. That
holds, and every instruction outside the tutorial still follows it.

The tutorial is the exception, and the reason is that its job changed. v1 offered a dropdown, so a
reader who could not find a holdings file still got an answer. v2 has no dropdown: if they cannot
get a file, they get nothing. A first-time reader with nothing to click is precisely the person this
model loses.

So four issuer product pages are printed, beneath a stated date on which they were checked by hand,
and beside the search that outlasts every redesign. A link that is honestly dated fails honestly.

This also forced INV-6 to be stated properly. The old gate grepped the built bundle for `https://`
and passed because the page contained no URLs — but it would equally have passed a bundle that
quietly called `fetch` on a same-origin path. It is now two checks: the page can make no request of
any kind, and any origin it names is on a list someone added on purpose. Both are asserted in
`build.mjs` and in CI, and both were verified by making them fail.

*Reverses if:* the links need re-checking more than about once a year, at which point the chore has
outgrown the benefit and the tutorial goes back to describing the route alone.

---

## Fifth pass — after the first live run

Settled 25 August 2026, on the first report run through the shipped v2 by someone who had not built
it. Two things surfaced, and both are the same kind of mistake: the page knew something it never
said out loud.

### SF-38 · A fund is named for its place in the set, not for its file — and an id is not a ticker
v2 named each fund from its file, on the reasoning that issuer downloads are named after the fund
often enough to be worth trying: `SMH_asof_20260818.csv` becomes `SMH`. Real downloads are not named
that way. A browser saves what the issuer sends, and what the issuer sends is `holdings.csv` — so
the first fund was called `HOLDIN`, the six letters that survived the truncation, and the second was
`HOLDIN2`. Those names then headed the columns of every table in the report.

The failure is not that the guess was wrong. It is that a wrong guess here is *silent*: `HOLDIN2`
looks exactly like a ticker, so it reads as information rather than as a shrug, and a reader with
two files open has to work out which one it means. The name was there to save that work.

Funds are named for their place in the set now. The first is the **Benchmark Fund** — the
well-known one most readers bring as their own point of reference — and each one after it is
**Check Fund 1**, **Check Fund 2**, and so on, as far as the reader adds files; there is no ceiling,
the set takes what it is given. The file's own name is still printed beside each fund on the list,
which is where a file name was always the useful thing.

Naming one fund the Benchmark Fund is a name, and SF-26 is untouched by it: there is still no
benchmark in this app, nothing is measured against that fund, and every figure in the report is a
distance from the average of the whole set. The name says which file the reader brought as their
reference point, not which one the arithmetic leans on — and the intake, the fund list and the
report all say so in that many words, because a name this suggestive has to be disclaimed where it
appears rather than in a glossary.

With it goes the uppercasing. `loadFund` shouted every id, which was right when an id was four
letters off a ticker and is wrong for `BENCHMARK FUND`. Ids are trimmed and otherwise left as
written. The one thing that got shorter is the saved bundle's file name: stringing the default names
together gave a sixty-character name that said only how many funds there were, so a set with no
names the reader typed is saved as `second-floor-3-funds-2026-08-25.zip`, and a set with names the
reader typed still carries them.

*Reverses if:* readers rename funds routinely enough that the default is only ever a placeholder, at
which point the name should be asked for at intake rather than guessed at all.

### SF-39 · Every field that takes a holdings file is filled, not outlined
The intake's button was filled in the house orange and the fund list's *Add another fund* was an
outline, which was never decided — it is what `primary` on one and not the other happened to mean.
Read down the page it says the app wants one file and tolerates the rest, when it cannot say
anything at all until it has two.

Every field that takes a holdings file now carries the fill. Buttons that only navigate — the
tutorial, the glossary — keep the outline, and that difference is now carrying the distinction it
was meant to. Each of those buttons also names the fund the click fills (`Check Fund 2 — choose the
file`), so the slot is known before the file chooser opens rather than after.

*Reverses if:* a page ever holds enough filled buttons that the fill stops meaning anything, which
on a page with one action per step it does not.

---

## Open, as of v2

| # | Question | Blocking |
|---|---|---|
| ~~SF-O-03~~ | ~~Which further benchmarks are wanted?~~ **Closed by SF-26** — there are no benchmarks. A further reference point is a fund the reader downloads. | — |
| SF-O-04 | Is `second-floor` free on GitHub, and does the family want one org for both floors? | Repo creation |
| ~~SF-O-05~~ | ~~Does the report need the fund's own name in it by default?~~ **Closed** — every fund carries a `label`, editable, because with several funds in one report they have to be told apart. It is never an input to a computation (FF D-02). It defaulted from the file name until SF-38, and now defaults to the fund's place in the set. | — |
| SF-O-06 | Should a set of funds be comparable when their as-of dates differ by more than a few days, or refused? Today it warns and runs, and the implied-price check gives a second opinion. | Post-v2 |
| SF-O-07 | Is a curated links-only quick-add list (ticker → issuer download page) worth the maintenance the tutorial's four links already cost? | Post-v2 |
| SF-O-08 | Should the report offer the raw file as the issuer published it, alongside the bundle, for a reader who wants to check the arithmetic by hand? | Post-v2 |
