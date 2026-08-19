# Second Floor

Takes a fund's holdings file and a benchmark index, and says exactly how the two differ.

It is for someone who owns an ETF — through a workplace plan, or because somebody recommended it —
and wants to know what is actually inside it compared to the index it is measured against. It gives
no advice, ranks nothing, and predicts nothing.

Everything runs in the browser. The holdings file is read locally and never uploaded; there is no
backend, no account, and no network call after the page loads.

A companion to **First Floor**, which reads the options of buffer and managed-floor funds. Second
Floor reads the equity of any fund that publishes a holdings file.

It recognises the holdings files published by iShares, JPMorgan, State Street SPDR, First Trust,
VanEck, Dimensional, Invesco and Fidelity, and reads them without being told which columns are which.
CSV or Excel — the spreadsheet is read directly, so nothing has to be converted first. Any other
format can be mapped by hand, and supporting a new issuer is a JSON file rather than a code change.

## The seven questions

From one holdings file and one benchmark:

1. What does the fund hold that the index does not?
2. What is in the index that the fund skipped?
3. What do both hold?
4. For what both hold, how do the weights differ?

From one holdings file and a report saved earlier:

5. What has been dropped since the previous report?
6. What has been added?
7. For what is in both, how have the weights moved?

## Where things are

The real documentation is in three files, and they are worth reading in this order:

| File | What it is |
|---|---|
| [`AGENTS.md`](AGENTS.md) | The build brief — invariants, layout, the computational rules, the gated build order. |
| [`DECISIONS.md`](DECISIONS.md) | Why the app is shaped the way it is, with the condition that would reverse each decision. |
| [`schemas/`](schemas/) | The published contract: benchmark, fund report, holdings mapping. |

Instructions for *using* the app are in the app, at the moment they are needed, rather than here
(SF-22). The reader this is built for is not going to open a README.

## Building it

```
npm install
npm run build            # typecheck every package
npm test                 # 120 tests on a fresh clone; 141 beside the issuer files
npm run build --workspace @second-floor/web
npm run serve --workspace @second-floor/web
```

The last command serves the built site at the root *and* under `/second-floor/`, so the
project-page subpath can be looked at rather than assumed, and prints the `file://` path too.
All three have to work.

Node ≥ 22.18.0. There are no runtime dependencies; `typescript` and `esbuild` are the only
dev ones.

## Checks that are not tests

```
npm run check:vendored     # the six First Floor modules are still byte-identical
npm run check:benchmarks   # benchmarks.generated.ts matches the snapshots
node scripts/generate-mappings.mjs --check
```

The site build additionally refuses to produce a `dist/` that references an external origin, that
loads a module script (browsers refuse those from `file://`), or that uses an absolute asset path.

## Refreshing an index snapshot

The benchmark lists are transcribed by hand and go stale. To refresh one: replace the `.txt` in
`benchmark_constants/`, set `as_of` in `benchmarks.json` to the day you copied it, and run
`npm run build:benchmarks`.

The date is asserted, never inferred from the file's modification time — which records when the file
was last touched by anything at all, and would put a confident wrong date on a fresh checkout
(SF-23).

## Licences

Code MIT (`LICENSE`). Written explanations CC BY 4.0 (`LICENSE-CONTENT`) — the plain-English
copy is the actual contribution and should be quotable and translatable. Vendored fonts are
OFL 1.1 (`packages/web/fonts/LICENSE-FONTS.md`).
