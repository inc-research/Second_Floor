# Second Floor

Takes the holdings files of two or more funds and shows exactly where they part company.

It is for someone who owns an ETF — through a workplace plan, or because somebody recommended it —
and wants to know what is actually inside it compared with the alternatives. It gives no advice,
ranks nothing, and predicts nothing.

Everything runs in the browser. The files are read locally and never uploaded; there is no backend,
no account, and no network call after the page loads.

A companion to **First Floor**, which reads the options of buffer and managed-floor funds. Second
Floor reads the equity of any fund that publishes a holdings file.

## How it works

There is no index built in. You bring every fund yourself — including the well-known one you want to
measure the others against, which is just another holdings file downloaded the same way.

For each company, the reference is the average share of the money that the funds *holding it* put
into it. Every fund is then measured against that average. So the ground truth comes out of the set
you assembled rather than from a list this repository maintains, and adding or removing a fund
changes every figure.

Two questions lead the report:

1. **What do some of these funds hold that the others do not?** Funds meant to follow the same list
   of companies hold much the same companies, so an exception is either a real difference in
   construction or a problem with the file — and either matters more than any difference in
   weighting.
2. **Where does one fund stand furthest from the rest?** In percentage points and in basis points,
   against the average of the *other* funds, leaving that fund out of it.

And, from a report you saved earlier: what each fund has sold, what it has bought, and how far the
rest has moved.

It reads CSV and Excel as issuers actually publish them — preamble rows, stacked tables, a web table
pasted one cell per line — and works out which columns are which from their own headings. The
holdings files of eight issuers are additionally recognised by name, which lets the reader use what
those files say about asset class rather than inferring it.

## Where things are

| File | What it is |
|---|---|
| [`AGENTS.md`](AGENTS.md) | The build brief — invariants, layout, the computational rules, the gated build order. |
| [`DECISIONS.md`](DECISIONS.md) | Why the app is shaped the way it is, with the condition that would reverse each decision. |
| [`docs/`](docs/) | The v2 specifications: the algorithm, the parsing heuristics, the migration, the tutorial. |
| [`schemas/`](schemas/) | The published contract: the consensus report, and the holdings mapping. |
| [`reference/`](reference/) | The Python this port was made from, kept so the claim can be rechecked. |

Instructions for *using* the app are in the app, at the moment they are needed, rather than here.
The reader this is built for is not going to open a README.

## Building it

```
npm install
npm run build            # typecheck every package
npm test                 # 234 tests, none skipped on a fresh clone
npm run build --workspace @second-floor/web
npm run serve --workspace @second-floor/web
```

The last command serves the built site at the root *and* under `/second-floor/`, so the project-page
subpath can be looked at rather than assumed, and prints the `file://` path too. All three have to
work.

Node ≥ 22.18.0. There are no runtime dependencies; `typescript` and `esbuild` are the only dev ones.

## Checks that are not tests

```
npm run check:vendored                      # the six First Floor modules are still byte-identical
node scripts/generate-mappings.mjs --check   # the generated mapping module matches examples/
python3 reference/generate_vectors.py        # regenerate the oracle's frozen numbers
```

The site build additionally refuses to produce a `dist/` that can make a network request of any
kind, that names an origin outside a stated list, that loads a module script (browsers refuse those
from `file://`), or that uses an absolute asset path.

## Checked against the original

The consensus arithmetic is a port of `reference/v2_consensus_oracle.py`. Its numbers are frozen
into `vectors/consensus_oracle.json`, and two of the three fixture sets reproduce to within 5e-9.

The third disagrees on purpose, and the disagreement is asserted rather than tolerated: the oracle
reads only a ticker and a name, so it counts a FLEX option contract as a holding, while this reads
the asset-class column the issuer publishes and sets it aside. Both answers are in the vectors file
so the difference cannot quietly become something else.

## Licences

Code MIT (`LICENSE`). Written explanations CC BY 4.0 (`LICENSE-CONTENT`) — the plain-English copy is
the actual contribution and should be quotable and translatable. Vendored fonts are OFL 1.1
(`packages/web/fonts/LICENSE-FONTS.md`).
