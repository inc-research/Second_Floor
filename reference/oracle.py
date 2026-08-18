#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""
An independent implementation of the four comparisons, used once as a test
oracle and then retired (FF D-14).

Written from AGENTS.md §5.1–§5.5 rather than transliterated from the TypeScript,
because a transliteration reproduces the original's mistakes and proves nothing.
Where the two disagree, one of them is wrong and the spec decides which.

`math.fsum` throughout, never the `sum()` builtin (FF D-33). Python 3.12 changed
`sum()` to Neumaier compensated summation, so an oracle using it produces
last-ulp-different results depending on the interpreter's minor version — a real
determinism defect First Floor found the first time it ran its gate. `fsum` is
exactly rounded on every version and gives the TypeScript port a target that is
a mathematical fact rather than a property of someone's runtime.

Run:  python3 reference/oracle.py            (writes vectors/*.json)
      python3 reference/oracle.py --print    (dumps a summary to stdout)
"""

import csv
import io
import json
import math
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONSTANTS = os.path.join(ROOT, "benchmark_constants")
FIXTURES = os.path.join(ROOT, "export_fund_profiler", "template_input_csv_set")
VECTORS = os.path.join(ROOT, "vectors")


# --- §5.1 the join key ------------------------------------------------------

def canonical_ticker(raw):
    """Trim, uppercase, and settle the class-share separator on a dot."""
    return raw.strip().upper().replace("-", ".").replace("/", ".")


def is_usable_ticker(t):
    if t == "" or t in ("-", "--", "N/A", "NA"):
        return False
    if len(t) > 12:
        return False
    if t.count(" ") > 1:
        return False
    return any(c.isalpha() for c in t)


# --- §5.2 the benchmark snapshot -------------------------------------------

def parse_slickcharts(path):
    """
    Parse the markdown table.

    Cells are indexed by raw position after dropping only the leading and
    trailing empties created by the row's own delimiters. Dropping every empty
    cell — which is what the beta prototype does — shifts the weight column onto
    the price column on any row with a blank cell.
    """
    out = {}
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            if "|" not in line or line.strip() == "":
                continue
            cells = line.split("|")
            if cells and cells[0].strip() == "":
                cells = cells[1:]
            if cells and cells[-1].strip() == "":
                cells = cells[:-1]
            cells = [c.strip() for c in cells]
            if len(cells) <= 3:
                continue
            if all(re.fullmatch(r":?-{2,}:?", c) for c in cells):
                continue

            rank = cells[0].replace("\\", "")
            if not re.fullmatch(r"\d+", rank):
                continue

            weight_cell = cells[3].replace("\\", "").replace("%", "").replace(",", "").strip()
            try:
                weight = float(weight_cell)
            except ValueError:
                continue

            symbol_cell = cells[2].replace("\\", "")
            m = re.search(r"\[([^\]]*)\]\([^)]*\)", symbol_cell)
            symbol = m.group(1) if m else symbol_cell
            ticker = canonical_ticker(symbol)
            if not is_usable_ticker(ticker):
                continue

            out[ticker] = out.get(ticker, 0.0) + weight
    return out


# --- §5.3 / §5.4 the holdings file -----------------------------------------

OPTION_MARKERS = ("option", "warrant", "swaption", "derivative")
CASH_MARKERS = ("money market", "cash")
EQUITY_MARKERS = ("common stock", "reit", "stock", "equity", "adr", "ordinary")
OTHER_MARKERS = ("future", "currenc", "forward", "swap", "bond", "treasury", "bill")


def classify(asset_class):
    """Options first, then cash, then equity. `EQUITY CALL OPTION` contains `EQUITY`."""
    v = asset_class.strip().lower()
    if v == "":
        return None
    if any(m in v for m in OPTION_MARKERS):
        return "option"
    if any(m in v for m in OTHER_MARKERS):
        return "other"
    if any(m in v for m in CASH_MARKERS):
        return "cash"
    if any(m in v for m in EQUITY_MARKERS):
        return "equity"
    return None


def parse_weight(raw):
    cleaned = raw.strip().replace("$", "").replace(",", "").replace("%", "").strip()
    if cleaned in ("", "-", "--"):
        return None
    negative = cleaned.startswith("(") and cleaned.endswith(")")
    if negative:
        cleaned = cleaned[1:-1]
    try:
        value = float(cleaned)
    except ValueError:
        return None
    return -value if negative else value


def read_holdings(path, header_row, ticker_col, name_col, weight_col, class_col):
    with open(path, encoding="utf-8-sig", newline="") as fh:
        rows = list(csv.reader(fh))
    headers = [h.strip() for h in rows[header_row]]
    idx = {h: i for i, h in enumerate(headers)}

    holdings = {}
    names = {}
    excluded = 0
    for row in rows[header_row + 1:]:
        if not any(c.strip() for c in row):
            continue
        def cell(col):
            i = idx.get(col, -1)
            return row[i] if 0 <= i < len(row) else ""

        ticker = canonical_ticker(cell(ticker_col))
        weight = parse_weight(cell(weight_col))

        if not is_usable_ticker(ticker) and weight is None:
            continue  # footer, not a holding

        kind = classify(cell(class_col))
        if kind != "equity":
            excluded += 1
            continue
        if not is_usable_ticker(ticker) or weight is None:
            excluded += 1
            continue

        holdings[ticker] = holdings.get(ticker, 0.0) + weight
        if ticker not in names:
            names[ticker] = cell(name_col).strip()
    return holdings, names, excluded


# --- §5.4 normalisation, §5.5 the four answers ------------------------------

def normalise_to_100(weights):
    total = math.fsum(weights.values())
    if total == 0:
        return {}
    return {k: v / total * 100.0 for k, v in weights.items()}


def compare(fund_raw, bench_raw):
    fund = normalise_to_100(fund_raw)
    bench = normalise_to_100(bench_raw)

    fund_only = sorted(
        ({"ticker": t, "weight_normalised": w} for t, w in fund.items() if t not in bench),
        key=lambda h: (-h["weight_normalised"], h["ticker"]),
    )
    bench_only = sorted(
        ({"ticker": t, "weight_normalised": w} for t, w in bench.items() if t not in fund),
        key=lambda h: (-h["weight_normalised"], h["ticker"]),
    )
    shared = sorted(
        (
            {
                "ticker": t,
                "weight_fund": w,
                "weight_benchmark": bench[t],
                "difference": w - bench[t],
            }
            for t, w in fund.items()
            if t in bench
        ),
        key=lambda h: (-abs(h["difference"]), h["ticker"]),
    )
    return {
        "fund_only": fund_only,
        "benchmark_only": bench_only,
        "shared": shared,
        "totals": {
            "fund_names": len(fund),
            "benchmark_names": len(bench),
            "shared_names": len(shared),
            "fund_weight_sum_raw": math.fsum(fund_raw.values()),
            "benchmark_weight_sum_raw": math.fsum(bench_raw.values()),
        },
    }


CASES = [
    {
        "id": "jpm_hedged_vs_sp500",
        "benchmark": "sp500_slickcharts.txt",
        "file": "JPMorgan-Hedged-Equity-Laddered-Overlay-ETF-ETF-Shares-Holdings-08-14-2026.xlsx - Holdings.csv",
        "header_row": 7,
        "ticker": "Ticker",
        "name": "Security Description",
        "weight": "% of Net Assets",
        "asset_class": "Security Type",
    },
    {
        "id": "jpm_nasdaq_vs_nasdaq100",
        "benchmark": "nasdaq100_slickchart.txt",
        "file": "JPMorgan-Nasdaq-Hedged-Equity-Laddered-Overlay-ETF-ETF-Shares-Holdings-08-14-2026.csv",
        "header_row": 0,
        "ticker": "Ticker",
        "name": "Security Description",
        "weight": "% of Net Assets",
        "asset_class": "Security Type",
    },
]


def main():
    os.makedirs(VECTORS, exist_ok=True)
    for case in CASES:
        bench = parse_slickcharts(os.path.join(CONSTANTS, case["benchmark"]))
        fund, names, excluded = read_holdings(
            os.path.join(FIXTURES, case["file"]),
            case["header_row"],
            case["ticker"],
            case["name"],
            case["weight"],
            case["asset_class"],
        )
        result = compare(fund, bench)
        result["case"] = case["id"]
        result["excluded_rows"] = excluded

        out = os.path.join(VECTORS, case["id"] + ".json")
        with open(out, "w", encoding="utf-8") as fh:
            json.dump(result, fh, indent=2, sort_keys=True)
            fh.write("\n")

        t = result["totals"]
        print(
            f"{case['id']}: {t['fund_names']} fund names, {t['benchmark_names']} benchmark names, "
            f"{t['shared_names']} shared, {len(result['fund_only'])} fund-only, "
            f"{len(result['benchmark_only'])} benchmark-only, raw sum {t['fund_weight_sum_raw']:.2f}%"
        )
        if "--print" in sys.argv:
            for h in result["shared"][:8]:
                print(
                    f"    {h['ticker']:<8} fund {h['weight_fund']:7.4f}  "
                    f"index {h['weight_benchmark']:7.4f}  diff {h['difference']:+7.4f}"
                )


if __name__ == "__main__":
    main()
