# Second Floor v2 — Migration Plan

## Decision this plan implements

The "two stored benchmarks" model (upload a fund, diff against a
repo-maintained SPY/QQQ snapshot scraped from Slickcharts) is being
**retired, not deprecated alongside a new option.** v2 ships with the
consensus engine as the only comparison method. There is no dual-mode
period in production. See `docs/algorithm-spec.md` and
`docs/onboarding-tutorial.md` for what replaces it.

This is a straight cutover, which simplifies this plan relative to a
parallel-run migration: there's no compatibility shim to maintain, no
feature flag splitting traffic between two engines, and no need to keep the
scraper alive during a transition window. The work is build v2 on a branch,
validate it, then replace v1 in one release.

## Scope

**In scope:**
- New ingestion path: arbitrary user-supplied holdings files (2+ funds),
  parsed per `docs/parsing-heuristics.md`.
- New comparison engine per `docs/algorithm-spec.md` (membership,
  weight consensus, peer delta, tolerance).
- New UI flow: "Add Fund" (repeatable) replacing "Select Benchmark"
  (dropdown of 2).
- New onboarding tutorial content (`docs/onboarding-tutorial.md`) as the
  primary top-of-funnel content, replacing the implicit "just pick S&P 500
  or NASDAQ 100" affordance.
- Removal of the benchmark-scraping job/script and its stored data files
  from the deploy path.

**Out of scope (explicitly not doing in this migration):**
- Any curated "quick-add known funds" convenience list. If wanted later,
  it's a links-only UI layer (ticker → issuer download page), not a stored
  dataset — and it's a separate decision from this migration, not a
  dependency of it.
- Multi-user accounts, saved fund sets, or report history/persistence,
  unless these already exist in v1 and need to be carried forward as-is.
- Any change to hosting (GitHub Pages) or the repo itself — this is a
  same-repo, feature-branch migration per the earlier scoping discussion.

## What gets removed

- The scraper/update job that pulls S&P 500 / NASDAQ 100 constituent data
  (however it's currently triggered — scheduled Action, manual script run,
  etc.).
- The stored benchmark data files themselves (and their loading code path).
- The "select a benchmark" dropdown UI and any copy referring to Second
  Floor's own S&P 500 / NASDAQ 100 data.
- Any docs/README language describing the two-benchmark model as current
  behavior — update these in the same PR that removes the code, not after.

## What gets kept

- Existing file-parsing robustness logic that overlaps with
  `parsing-heuristics.md` (audit before rewriting — some of this may
  already exist in the current TS codebase in a v1-specific form and just
  needs generalizing rather than replacing outright).
- Existing report-display components, to the extent their shape matches
  the new output contract in `algorithm-spec.md`'s output-contract table —
  reuse the UI, repoint the data.
- Hosting, CI/deploy pipeline, repo history, domain.

## Sequencing

1. **Branch and scaffold.** Create the v2 feature branch. Stand up the new
   parsing module and consensus module as isolated, independently testable
   units (per `parsing-heuristics.md` and `algorithm-spec.md`), without
   wiring them into the UI yet.
2. **Fixture-driven validation of parsing.** Build out the fixture set
   listed at the end of `parsing-heuristics.md` before touching the UI.
   This is the highest-risk part of the port; validate it in isolation.
3. **Fixture-driven validation of the consensus engine.** Feed known small
   fund sets (2-3 funds, hand-checkable) through the consensus module and
   confirm membership exceptions, delta/peer-delta, and tolerance
   classification match hand-calculated expectations.
4. **Wire up the new "Add Fund" flow**, replacing the benchmark dropdown.
   Reuse existing report-display components where the shape matches.
5. **Add the onboarding tutorial content** to the app itself (not just as
   a standalone doc) — likely a first-run panel or a persistent "how do I
   get a holdings file" link, since it's now load-bearing for new-user
   activation rather than a nice-to-have.
6. **Remove the scraper and stored benchmark data** in the same PR that
   flips the UI over — don't leave dead code/data behind "just in case."
7. **Update README / repo-facing docs** to describe v2 behavior.
8. **Tag and release as v2.0.0.** Note the breaking change in the release
   notes: existing users who bookmarked a "compare against S&P 500" flow
   will need to download SPY's holdings file themselves per the tutorial.

## Validation before cutover

- Run the new engine against the same fund pair v1 used to validate its
  original benchmark diff (if such a reference case exists), and confirm
  the membership/deviation findings are directionally consistent — this
  isn't a like-for-like check (the methods differ deliberately) but it's a
  sanity check that nothing is obviously broken.
- Manually walk through the onboarding tutorial as a first-time user would
  (fresh browser, no prior context) and confirm every linked issuer page
  and download button still matches what the tutorial describes — issuer
  sites change layouts without notice, so this is worth a periodic re-check
  independent of the migration itself.
- Confirm the diagnostics/warnings panel (weight basis used, resolution
  floor, excluded rows, date-alignment warnings) is visible in the UI, not
  just present in underlying data — this is what lets a user trust an
  unfamiliar report method the first time they see it.

## Rollback consideration

Because this is a static site with no user data migration involved (no
accounts, no server-side state to convert), rollback is simply: revert the
release, redeploy the prior tag. No data migration to reverse. This is
worth confirming explicitly rather than assuming — if v1 accumulated any
persisted state (saved reports, local storage, etc.) that v2's data shapes
don't understand, note that here before cutover, not after.

## Open questions to resolve before or during implementation

- Does v1 have any persisted user state (local storage, saved comparisons)
  that needs a compatibility path, or is every session stateless today?
- Is a "quick-add known funds" links list (SPY/QQQ/IWM/GLD, matching the
  tutorial) wanted in the initial v2 release, or added later as a
  convenience pass once the core flow is validated with real users?
- What's the minimum number of funds the UI should require before running
  a report — the algorithm spec assumes 2+, but is there a UX reason to
  encourage 3+ (peer-delta is more informative with more funds)?
