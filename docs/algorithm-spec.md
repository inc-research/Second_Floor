# Second Floor v2 — Algorithm Spec: Cross-Fund Consensus Profile

## Status

This replaces the "compare uploaded holdings against a stored S&P 500 / NASDAQ 100
benchmark" model. There is no privileged benchmark fund anymore. Every fund the
user brings in — including what used to be "the benchmark" — is treated as one
member of a set, and every member is measured against the group.

Concretely: the old flow was `upload → diff against stored SPY/QQQ file`.
The new flow is `upload N funds (link, fetch, or file) → build a consensus
profile across all N → report where each fund departs from the group`.

Second Floor no longer scrapes or stores benchmark data. See
`docs/onboarding-tutorial.md` (or equivalent) for how users are expected to
obtain a "benchmark" fund themselves — typically by downloading the public
holdings file for SPY, QQQ, IWM, GLD, etc. from the issuer's site and
uploading it exactly like any other fund. A benchmark, in this model, is just
a fund the user chose to include.

## Why this method, in one paragraph

Funds that claim to track the same thing should hold the same names in
similar proportions. Rather than trusting one fund (an index provider's file)
as ground truth and diffing everything else against it, this method builds
ground truth *from the set itself*: for each ticker, the cross-fund mean
weight is the reference, and each fund is scored as over/under/true against
that mean. This works whether the set is "four S&P 500 ETFs" or "my current
holding vs. the index I think it tracks" — the user decides what belongs in
the set, including whether to add a public index fund as a reference point.

## Two questions the report answers

1. **Membership** — which tickers are missing from at least one fund in the
   set? Funds tracking the same index should hold the same names. Any
   exception is either a real construction difference (e.g. a truncated
   sleeve, a sampling strategy) or a data problem, and both matter more than
   any weight delta — membership exceptions lead the report, ahead of weight
   deltas.
2. **Weight consensus** — for each ticker, the cross-fund mean weight is the
   reference. Each fund's weight is classified `OVER`, `UNDER`, or `TRUE`
   against it, with the delta reported in basis points and as a percentage
   of the mean.

## Three method choices to preserve exactly

These are judgment calls baked into the original implementation. A port that
drops them silently degrades the report's accuracy — carry them forward
deliberately.

### 1. Weight basis: prefer market value over disclosed percentage

Issuers disclose weight as a percentage rounded to ~2 decimal places, which
floors resolution at roughly 0.5bp — coarser than many of the differences
this tool is built to catch. A market-value (or notional/position-value)
column, when present, carries full precision and should be preferred.

- `weight_basis` per fund: `"auto"` (default) | `"market_value"` |
  `"disclosed"`.
- `"auto"`: use market value if a value column is detected and parses to a
  usable total; otherwise fall back to the disclosed percentage column.
- Record which basis was actually used per fund in the run's diagnostics.
- **Mixing bases across funds in the same report is a warning, not an
  error.** A fund measured at 2 decimal places and a fund measured at full
  market-value precision are not on the same ruler, and the user should see
  that flagged, but the report should still run.

### 2. The mean is taken over funds that hold the ticker — not over all funds

If a fund doesn't hold a name, treating that as a 0% weight for the purpose
of computing the mean drags the mean down and makes every *other* fund look
artificially overweight — one real membership gap turns into N−1 phantom
weight anomalies.

- Weight consensus (`OVER`/`UNDER`/`TRUE`, `Delta_bp`) is computed only over
  the subset of funds that actually hold the ticker.
- Membership (who's missing it) is reported as its own separate section, not
  folded into the weight numbers.

### 3. Report peer delta (leave-one-out) alongside mean delta

With a small number of funds, a fund's deviation from a mean that includes
itself is mechanically damped. Example: with 3 funds, a fund that is truly
3bp off its peers will show only ~2bp of deviation against the all-fund mean,
because its own value pulls the mean toward itself.

- `Delta_bp` = fund's weight − mean weight (mean includes this fund).
- `Peer_Delta_bp` = fund's weight − mean weight of the *other* funds only
  (leave-one-out).
- `Peer_Delta_bp` is the correct column to highlight when the goal is "does
  this one fund look different from the rest" (e.g., a fund suspected of
  running a truncated or overweighted sleeve). Surface both, but treat
  `Peer_Delta_bp` as the primary sort key for "largest deviations."

## Tolerance / resolution floor

Because disclosed weights are only precise to some number of decimal places,
a delta smaller than that resolution isn't a real signal — it's rounding
noise. Compute a floor from the coarsest resolution among the funds in the
set (e.g. if the least-precise fund discloses 2 decimal places, the floor is
~0.5bp) and classify any `|Delta_bp|` inside that floor as `TRUE` (i.e., not
meaningfully different) rather than `OVER`/`UNDER`. Allow an explicit
override (`tolerance_bp`), but default to the computed floor. Record which
source (explicit vs. computed) was used.

## Renormalization before comparison

Holdings files include cash, futures, and "other assets" lines that are not
comparable across funds. Strip these before comparison and renormalize the
remaining equity weights to sum to 100%. Without this step, a fund simply
carrying more cash reads as uniformly underweight on every single name,
which is a false signal.

- Maintain the "cash-like" exclusion list as data, not inline logic, so it's
  easy to extend (ticker strings like `CASH`, `USD`, `NET OTHER ASSETS`,
  common cash-equivalent SEDOL/ticker placeholders used by major issuers).
- Log every excluded row (fund, raw ticker, raw weight, reason) in the run's
  diagnostics — this should be visible to the user, not silently dropped.

## Ticker matching across issuers

Different issuers write the same security differently, especially for share
classes: `BRK.B` / `BRK-B` / `BRK/B` / `BRKB`.

1. Normalize each ticker first: uppercase, convert `-` and `/` separators to
   `.`, strip anything that isn't `A-Z0-9.`, collapse repeated dots.
2. If two funds still don't match after normalization, fall back to a
   *squashed* comparison (dots removed entirely) to catch issuers that drop
   the separator altogether (`BRKB`).
3. **Never auto-merge an ambiguous squash.** If two genuinely different
   tickers squash to the same string, leave them unmatched and flag it — a
   silent incorrect merge is a worse failure than a false membership
   exception the user can see and investigate.
4. Every fallback remap should be recorded (`from ticker → to ticker`, which
   fund) for the audit trail, not applied invisibly.

## Output contract (browser-adapted)

The original module wrote CSVs, a JSON manifest, and a text readme to a
local directory. Second Floor is static/client-side, so there is no
filesystem to write to. Equivalent outputs, in-app:

| Original (Python, disk) | v2 (TypeScript, browser) |
|---|---|
| `01_membership_exceptions.csv` | Membership exceptions table (in-app, sortable) |
| `02_fund_summary.csv` | Per-fund summary panel |
| `03_general_profile.csv` | Full weight-consensus table |
| `04_weight_matrix.csv` | Ticker × fund weight matrix (in-app pivot) |
| `05_delta_bp_matrix.csv` | Ticker × fund delta matrix |
| `06_focus_profile.csv` | Optional filtered view (user-selected ticker watchlist) |
| `08_load_diagnostics.csv` | Per-fund load diagnostics (weight basis used, rows parsed, resolution floor, warnings) |
| `09_excluded_rows.csv` | Cash/non-equity rows stripped before renormalization |
| `manifest.json` | Run metadata object (funds included, generated timestamp, tolerance used, warning count) |
| `READ_ME_FIRST.txt` | Plain-language summary panel shown above the report |

All of the above should also be exportable as a downloadable CSV/JSON bundle
(client-side blob download) for users who want to keep or share a report,
mirroring the original's "dated output folder" behavior via a single
zipped download instead of a directory.

## Focus ticker subset

Users should be able to supply a watchlist of tickers (e.g. a set of
semiconductor names) and get a filtered version of the report scoped to just
those tickers, pivoted fund-by-fund with mean weight and delta. This is the
mechanism for the "is this fund overweight semiconductors" use case from the
original product description — it survives unchanged in the new model, it
just runs against a user-assembled fund set instead of a fund-vs-benchmark
pair.

## Explicitly out of scope for the port

- No AUM or dollar-figure output — everything is percentage weight, as in
  the original.
- No opinion on which fund is "correct" — the report states deviation from
  the group, not a verdict on tracking error against a named index.
- No server-side scraping, scheduled refresh jobs, or stored benchmark
  files. If a future version wants to reintroduce a convenience "well-known
  fund" quick-add (e.g. a small curated list of tickers with known issuer
  download URLs, to speed up the tutorial flow), that is a UI/link
  convenience layer only — it must not reintroduce a stored/parsed
  benchmark dataset that the app owns and maintains.
