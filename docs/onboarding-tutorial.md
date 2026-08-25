# Second Floor — Getting Your First Report (10-Minute Tutorial)

This is written for someone who has never downloaded a fund's holdings file
before. If you already know what a "holdings file" is, skip to
**Quick Reference** at the bottom.

## What Second Floor actually does

You give it two or more funds' holdings files. It doesn't need to know which
one is "the benchmark" — it looks at every ticker across every fund you
gave it and shows you where any one fund holds noticeably more or less of a
name than the others do. If you upload your own fund alongside a well-known
index fund, that comparison is exactly what tells you whether your fund is
quietly overweight (or missing) something the index isn't.

There is no built-in benchmark data anymore — you bring every fund yourself,
including the reference one. That's what this tutorial is for.

## Step 1: Get a holdings file — any fund, including your own

Every ETF issuer publishes a daily (or near-daily) holdings file for free,
no account required. It's usually a CSV or Excel file listing every ticker
the fund holds and its weight.

Four you can use to try Second Floor right now, as familiar reference points:

| Ticker | Fund | Tracks | Where to get holdings |
|---|---|---|---|
| **SPY** | SPDR S&P 500 ETF Trust | S&P 500 | [State Street product page](https://www.ssga.com/us/en/intermediary/etfs/spdr-sp-500-etf-trust-spy) → **Holdings** tab → Download |
| **QQQ** | Invesco QQQ Trust | Nasdaq-100 | [Invesco product page](https://www.invesco.com/qqq-etf/en/about.html) → **Holdings** → Download/Export |
| **IWM** | iShares Russell 2000 ETF | Russell 2000 | [iShares product page](https://www.ishares.com/us/products/239710/ishares-russell-2000-etf) → **Data Download (Excel)** |
| **GLD** | SPDR Gold Shares | Gold bullion | [State Street product page](https://www.ssga.com/us/en/intermediary/etfs/spdr-gold-shares-gld) → **Holdings** tab |

A note on GLD specifically: it holds one thing — physical gold bullion — so
its "holdings file" is a single line, not a basket of tickers. It's a fine
example of *what a holdings file looks like*, but not useful for the
ticker-by-ticker comparison Second Floor does. Use it to see the file
format; use SPY/QQQ/IWM (or your own fund) for an actual comparison.

To find the holdings file for a fund not listed here: search
`"[ticker] holdings download"` or go straight to the issuer's site — every
major issuer (State Street/SPDR, iShares/BlackRock, Vanguard, Invesco,
Schwab) publishes daily holdings on that fund's own product page, usually
under a tab literally called **Holdings**, with a **Download** or **Export**
button nearby (often CSV or Excel).

If you already hold a fund in a brokerage account and want to check it,
your broker's fund detail page will usually link to the same issuer page —
or you can search the fund's ticker directly.

## Step 2: Save the file somewhere you'll find it

Whatever your browser's default download location is (usually a
`Downloads` folder) is fine. You don't need to rename it or convert it —
Second Floor reads CSV and Excel files as issuers actually publish them,
including the messy ones with a few header rows before the real table
starts.

## Step 3: Repeat Step 1 for a second fund

This is the fund you want to check. It could be:
- A fund you already own, to see how it actually compares to an index it
  claims to track.
- A different provider's version of "the same" index (e.g. SPY vs. IVV vs.
  VOO — three different S&P 500 ETFs from three different issuers) to see
  whether they really are interchangeable.
- Any two funds you're deciding between.

You can add more than two — the more funds in the set, the more useful the
"where does this one fund stand out from the group" comparison becomes.

## Step 4: Upload both (or all) files to Second Floor

Each file gets its own button, and the button says which fund it fills.
The first is the **Benchmark Fund** — start with the well-known one you
want to measure the others against — and the ones after it are **Check
Fund 1**, **Check Fund 2**, and so on, for as many funds as you add.

Those are labels for telling the funds apart in the report's tables, and
you can type over any of them on the fund list. Nothing is measured
against the Benchmark Fund in particular: every figure in the report is a
distance from the average of the whole set you gave it.

Second Floor will show you what it detected for each file (ticker, weight,
and — if available — an "as of" date pulled from the file) before running
the comparison, so you can catch a wrong file before generating a report.

## Step 5: Read the report

Two sections matter most:

- **Membership exceptions** — tickers that some funds hold and others
  don't. This is often the most telling difference between funds that
  claim to track the same thing.
- **Largest deviations** — tickers where one fund's weight differs most
  from the group average, in basis points. This is where you'd spot, say,
  a fund running an unusually concentrated semiconductor sleeve relative
  to its peers.

If you added a watchlist of specific tickers (say, a handful of
semiconductor names) when uploading, there's also a focused view scoped to
just those.

## Quick reference

1. Get a holdings file for each fund you want to compare (issuer's product
   page → Holdings → Download). No account needed.
2. Upload each file to Second Floor.
3. Read membership exceptions first, then largest deviations.
4. Add a ticker watchlist if you want a focused view on specific names.

## Troubleshooting

- **"Couldn't find a header row"** — the file may be a PDF or an image
  rather than a real data file (CSV/XLS/XLSX). Look for a **Download** or
  **Export** button specifically, not just a page showing holdings on
  screen.
- **A fund shows way more or fewer tickers than expected** — some issuer
  pages show only "top 10" or "top 25" holdings on the visible page; make
  sure you downloaded the *full* holdings file, not a summary view.
- **Weights don't add to 100%** — normal. Second Floor strips cash and
  non-equity lines and renormalizes automatically; this is explained in
  each fund's load diagnostics if you want to see exactly what was
  excluded.
