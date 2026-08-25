# -*- coding: utf-8 -*-
from __future__ import annotations
"""
etf_consensus_profile.py
========================

Builds a ground truth from the analyzed funds themselves, then measures every
fund against it. No external benchmark, no AUM, no dollar figures -- only what
can be computed from the holdings files you supply.

Two questions drive the output:

  1. MEMBERSHIP. Which tickers are missing from at least one fund? Funds
     tracking the same index should hold the same names. Any exception is
     either a real construction difference or a data problem, and both matter
     more than any weight delta, so they lead the report.

  2. WEIGHT CONSENSUS. For each ticker, the cross-fund mean weight is the
     reference. Each fund's weight is classified OVER, UNDER, or TRUE against
     it, with the delta reported in basis points and as a percentage of the
     mean.

-------------------------------------------------------------------------------
THREE METHOD CHOICES YOU SHOULD KNOW ABOUT
-------------------------------------------------------------------------------
1. WEIGHTS ARE DERIVED FROM MARKET VALUE WHERE AVAILABLE. Issuers disclose
   percentages rounded to two decimals, which floors resolution at ~0.5bp --
   coarser than most of the differences this module looks for. Market value
   columns carry full precision, so `weight_basis="auto"` prefers them and
   falls back to the disclosed percentage. The basis used is recorded per fund;
   mixing bases across funds is flagged, because a 2dp fund and a full-precision
   fund are not measured on the same ruler.

2. THE MEAN IS TAKEN OVER FUNDS THAT HOLD THE TICKER, not over all funds. If a
   fund omits a name, counting it as 0% would drag the mean down and make every
   other fund look overweight -- turning one membership gap into N-1 phantom
   weight anomalies. Membership is reported separately, where it belongs.

3. DEVIATION IS ALSO REPORTED AGAINST PEERS (leave-one-out). With a handful of
   funds, a fund's deviation from a mean that includes itself is mechanically
   damped: with 3 funds, a fund that is truly 3bp off its peers shows only 2bp
   against the all-fund mean, and drags the other two 1bp the other way. The
   peer delta (this fund vs the mean of the others) is the cleaner statement of
   "this fund differs" and is the column to use when one fund is the outlier.
"""

import datetime as _dt
import json
import os
import re
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

import numpy as np
import pandas as pd

__all__ = [
    "FundSpec",
    "ConsensusResult",
    "clean_ticker",
    "load_fund_holdings",
    "funds_from_csv",
    "build_consensus",
    "write_reports",
    "print_report",
]

# ---------------------------------------------------------------------------
# Column-name vocabularies for auto-detecting messy issuer files
# ---------------------------------------------------------------------------

_TICKER_ALIASES = (
    "ticker", "symbol", "holding ticker", "ticker symbol", "local symbol",
    "issue ticker", "sedol ticker",
)
_WEIGHT_ALIASES = (
    "weight", "% of net assets", "percent of net assets", "portfolio weight",
    "% of fund", "percentage of fund", "weighting", "fund weight",
    "% of total", "net assets %", "% net assets", "allocation",
)
_NAME_ALIASES = (
    "name", "security name", "company", "holding name", "holdings", "description",
    "security description", "issuer name", "company name",
)
_SHARES_ALIASES = (
    "shares", "shares held", "quantity", "number of shares", "share amount",
    "shares owned", "par value",
)
_VALUE_ALIASES = (
    "market value", "base market value", "value", "market value ($)",
    "position value", "notional value",
)
_CASH_LIKE = {
    "", "-", "--", "n/a", "na", "cash", "usd", "us dollar", "cash&other",
    "cash and other", "cash_usd", "xtsla", "mtsla", "sspxm", "blkfds",
    "cash collateral", "net other assets", "other assets",
}

_DATE_PATTERNS = (
    r"(\d{4}-\d{2}-\d{2})",
    r"(\d{1,2}/\d{1,2}/\d{4})",
    r"([A-Z][a-z]{2,8}\s+\d{1,2},?\s+\d{4})",
    r"(\d{1,2}-[A-Z][a-z]{2}-\d{4})",
)


# ---------------------------------------------------------------------------
# Small utilities
# ---------------------------------------------------------------------------


def clean_ticker(ticker) -> str:
    """Standardize a ticker for cross-source matching.

    Issuers disagree on share-class separators: BRK.B / BRK-B / BRK/B / BRKB.
    We normalize to the dot form, strip exchange suffixes (BHP.AX -> handled by
    caller if desired), and upper-case.
    """
    if ticker is None or (isinstance(ticker, float) and np.isnan(ticker)):
        return ""
    s = str(ticker).strip().upper()
    s = s.replace("-", ".").replace("/", ".").replace(" ", "")
    s = re.sub(r"[^A-Z0-9.]", "", s)
    s = re.sub(r"\.+", ".", s).strip(".")
    return s


def _squash_ticker(t: str) -> str:
    """Separator-free form of a ticker, used only as a fallback match key.

    Issuers disagree on share classes in a way clean_ticker cannot reconcile by
    substitution alone: Slickcharts and SSGA write BRK.B, iShares writes BRKB
    with no separator at all. Squashing both to BRKB lets them meet.
    """
    return t.replace(".", "")


def _build_alias_map(canonical: Iterable[str]) -> Tuple[Dict[str, str], Dict[str, List[str]]]:
    """Map squashed form -> canonical ticker, plus any ambiguous cases.

    Two different securities could in principle squash to the same string. Those
    are returned separately and never auto-matched: silently merging two tickers
    would be a far worse failure than leaving one unmatched.
    """
    buckets: Dict[str, List[str]] = {}
    for t in canonical:
        buckets.setdefault(_squash_ticker(t), []).append(t)
    alias = {k: v[0] for k, v in buckets.items() if len(v) == 1}
    ambiguous = {k: sorted(v) for k, v in buckets.items() if len(v) > 1}
    return alias, ambiguous


def _apply_alias_map(hold: pd.DataFrame, alias: Dict[str, str],
                     fund: str) -> Tuple[pd.DataFrame, List[Tuple[str, str]]]:
    """Rewrite a fund's tickers to canonical form where a fallback match exists.

    Only touches tickers that failed to match directly, so an exact match always
    wins. Every rewrite is returned for the audit trail rather than applied
    silently.
    """
    canon_set = set(alias.values())
    remapped: List[Tuple[str, str]] = []
    new = []
    for t in hold["Ticker"]:
        if t in canon_set:
            new.append(t)
            continue
        hit = alias.get(_squash_ticker(t))
        if hit and hit != t:
            remapped.append((t, hit))
            new.append(hit)
        else:
            new.append(t)
    if remapped:
        hold = hold.copy()
        hold["Ticker"] = new
        # A remap can collide with a row the fund already had; fold them.
        hold = (hold.groupby("Ticker", as_index=False)
                    .agg(Weight_Pct=("Weight_Pct", "sum"), Name=("Name", "first"),
             **({"Implied_Price": ("Implied_Price", "first")}
                if "Implied_Price" in hold.columns else {})))
    return hold, remapped


def _to_float(x) -> float:
    """Parse '7.24%', '1,234.00', '$1,234', '(0.55)' -> float. Junk -> NaN."""
    if x is None:
        return np.nan
    if isinstance(x, (int, float, np.number)):
        return float(x) if not pd.isna(x) else np.nan
    s = str(x).strip()
    if s.lower() in _CASH_LIKE:
        return np.nan
    neg = s.startswith("(") and s.endswith(")")
    s = s.strip("()")
    s = s.replace("%", "").replace("$", "").replace(",", "").replace("\u00a0", "")
    s = s.strip()
    if s in ("", "-", "--"):
        return np.nan
    try:
        v = float(s)
    except ValueError:
        return np.nan
    return -v if neg else v


def _norm(s) -> str:
    return re.sub(r"[^a-z0-9%& ]", " ", str(s).strip().lower())


def _matches_alias(cell: str, aliases: Sequence[str]) -> bool:
    c = _norm(cell)
    c = re.sub(r"\s+", " ", c).strip()
    if not c:
        return False
    return any(a in c for a in aliases)


def _parse_date(text: str) -> Optional[_dt.date]:
    for pat in _DATE_PATTERNS:
        m = re.search(pat, text)
        if not m:
            continue
        raw = m.group(1)
        for fmt in ("%Y-%m-%d", "%m/%d/%Y", "%d/%m/%Y", "%B %d, %Y", "%b %d, %Y",
                    "%B %d %Y", "%b %d %Y", "%d-%b-%Y"):
            try:
                return _dt.datetime.strptime(raw.replace(",", ", ").replace(",  ", ", "), fmt).date()
            except ValueError:
                continue
        try:
            return pd.to_datetime(raw, errors="raise").date()
        except Exception:
            continue
    return None


def _sniff_as_of(rows: Iterable[Sequence]) -> Optional[_dt.date]:
    """Look through the preamble rows of a holdings file for an 'as of' date."""
    for row in rows:
        joined = " ".join("" if pd.isna(c) else str(c) for c in row)
        if re.search(r"as of|as at|holdings date|effective date|report date", joined, re.I):
            d = _parse_date(joined)
            if d:
                return d
    # Second pass: any date at all in the preamble
    for row in rows:
        joined = " ".join("" if pd.isna(c) else str(c) for c in row)
        d = _parse_date(joined)
        if d:
            return d
    return None


def _display(obj) -> None:
    try:
        from IPython.display import display as _d  # type: ignore
        _d(obj)
    except Exception:
        print(obj.to_string() if hasattr(obj, "to_string") else obj)


# ---------------------------------------------------------------------------
# Fund specification
# ---------------------------------------------------------------------------

def _coerce_date(v) -> Optional[_dt.date]:
    if v is None or (isinstance(v, float) and np.isnan(v)):
        return None
    if isinstance(v, _dt.datetime):
        return v.date()
    if isinstance(v, _dt.date):
        return v
    return _parse_date(str(v))


def _read_raw(path: str) -> pd.DataFrame:
    """Read any tabular file with no header assumptions, everything as string.

    Issuer holdings files are ragged: the preamble rows ("Fund Holdings as of,
    Aug 19 2026") are narrower than the table below them. pandas.read_csv fixes
    the field count from the first line and then discards the wider rows, which
    silently deletes the entire holdings table. So we parse with the csv module
    and pad every row to the maximum width instead.
    """
    ext = os.path.splitext(path)[1].lower()
    if ext in (".xlsx", ".xls", ".xlsm"):
        return pd.read_excel(path, header=None, dtype=str)

    import csv
    with open(path, "r", newline="", encoding="utf-8-sig", errors="replace") as fh:
        sample = fh.read(16384)
        fh.seek(0)
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
        except csv.Error:
            dialect = csv.excel
        rows = [r for r in csv.reader(fh, dialect)]

    if not rows:
        raise ValueError(f"Empty file: {path}")
    width = max(len(r) for r in rows)
    padded = [r + [None] * (width - len(r)) for r in rows]
    df = pd.DataFrame(padded, dtype=object)
    df = df.replace(r"^\s*$", np.nan, regex=True)
    return _maybe_reshape_vertical(df)


def _maybe_reshape_vertical(df: pd.DataFrame) -> pd.DataFrame:
    """Rebuild a table that was pasted one cell per line.

    Copying a rendered web table (Slickcharts, an issuer's holdings tab) out of
    a browser often yields a single tall column: every cell on its own line,
    header cells first, then each record's cells in order. No single line
    contains both a ticker and a weight, so header detection fails.

    We recover the row width from the header block and re-chunk. Returns the
    input unchanged if the shape doesn't fit, so a genuinely single-column file
    still fails downstream with the normal error rather than being mangled.
    """
    if len(df) < 14:
        return df

    # A vertical paste has at most one populated cell per line. Leading tabs or
    # indentation can split it across two columns (an empty one and the value),
    # so test populated cells per row rather than the column count.
    if int(df.notna().sum(axis=1).max()) > 1:
        return df

    cells = [str(v).strip() for row in df.itertuples(index=False, name=None)
             for v in row if not pd.isna(v)]
    cells = [c for c in cells if c != ""]
    if len(cells) < 14:
        return df

    def _is_num(s: str) -> bool:
        v = _to_float(s)
        return v is not None and np.isfinite(v)

    def _valid(k: int) -> bool:
        """Does a row width of k produce a coherent table?"""
        if k < 2 or k > 16 or len(cells) <= k or (len(cells) - k) % k != 0:
            return False
        header = cells[:k]
        if not any(_matches_alias(h, _TICKER_ALIASES) for h in header):
            return False
        if not any(_matches_alias(h, _WEIGHT_ALIASES) or _matches_alias(h, _VALUE_ALIASES)
                   for h in header):
            return False
        # The weight column should hold numbers in most records.
        wpos = next((i for i, h in enumerate(header)
                     if _matches_alias(h, _WEIGHT_ALIASES)
                     or _matches_alias(h, _VALUE_ALIASES)), None)
        body = cells[k:]
        vals = [body[i] for i in range(wpos, len(body), k)]
        if not vals:
            return False
        return sum(_is_num(v) for v in vals) / len(vals) >= 0.8

    # Primary guess: the header block ends where the first numeric cell (a rank
    # or a data value) begins.
    candidates = []
    first_num = next((i for i, c in enumerate(cells) if _is_num(c)), None)
    if first_num:
        candidates.append(first_num)
    candidates.extend(range(2, 17))

    for k in candidates:
        if _valid(k):
            header = cells[:k]
            body = cells[k:]
            records = [body[i:i + k] for i in range(0, len(body), k)]
            out = pd.DataFrame([header] + records, dtype=object)
            return out.replace(r"^\s*$", np.nan, regex=True)

    return df


def _locate_header(raw: pd.DataFrame, max_scan: int = 30, path: str = "") -> int:
    """Find the row index that actually contains the column headers."""
    best, best_score = None, 0
    for i in range(min(max_scan, len(raw))):
        cells = [c for c in raw.iloc[i].tolist() if not pd.isna(c)]
        if not cells:
            continue
        has_tkr = any(_matches_alias(c, _TICKER_ALIASES) for c in cells)
        has_wt = any(_matches_alias(c, _WEIGHT_ALIASES) for c in cells)
        has_val = any(_matches_alias(c, _VALUE_ALIASES) for c in cells)
        score = 2 * has_tkr + 2 * has_wt + has_val + min(len(cells), 6) / 100.0
        if has_tkr and (has_wt or has_val) and score > best_score:
            best, best_score = i, score
    if best is None:
        raise ValueError(
            f"Could not locate a header row in {path or 'the input file'} "
            "containing a ticker column and a weight/value column. Set "
            "`skiprows` and the *_col fields on the ETFSpec for this file."
        )
    return best


def _pick_col(cols: Sequence[str], aliases: Sequence[str]) -> Optional[str]:
    # Exact-ish match first, then substring
    for c in cols:
        if _norm(c).strip() in [a.strip() for a in aliases]:
            return c
    for c in cols:
        if _matches_alias(c, aliases):
            return c
    return None


def _find_header_rows(raw: pd.DataFrame) -> List[int]:
    """Every row in the file that looks like a column-header row.

    Issuer files sometimes stack several tables in one download. iShares AU
    files, for example, lead with a small feeder-fund block (the ETF holding
    itself, plus cash) and then repeat the header for the real look-through
    holdings. Reading from the first header to end-of-file concatenates both,
    so weights sum to ~200% and every position is halved by renormalization.
    """
    hdrs: List[int] = []
    for i in range(len(raw)):
        cells = [c for c in raw.iloc[i].tolist() if not pd.isna(c)]
        if not cells:
            continue
        has_tkr = any(_matches_alias(c, _TICKER_ALIASES) for c in cells)
        has_wt = any(_matches_alias(c, _WEIGHT_ALIASES) for c in cells)
        has_val = any(_matches_alias(c, _VALUE_ALIASES) for c in cells)
        if has_tkr and (has_wt or has_val):
            hdrs.append(i)
    return hdrs


# Rows that are not equity positions. Each pattern carries a label so every
# exclusion can be shown to the user rather than silently applied -- a filter
# that quietly drops a real holding is worse than no filter at all.
_AMBIGUOUS_PLACEHOLDERS = {"cash", "usd", "cash_usd"}

_NON_EQUITY_PATTERNS = (
    (r"\bCASH\s+COLLATERAL\b", "cash_collateral"),
    (r"\bCOLLATERAL\b", "cash_collateral"),
    (r"\bNET\s+OTHER\s+ASSETS\b", "net_other_assets"),
    (r"\bOTHER\s+(ASSETS|PAYABLE|RECEIVABLE)\b", "net_other_assets"),
    (r"\bE[-\s]?MINI\b", "futures"),
    (r"\bFUT(URE|URES)?\b", "futures"),
    (r"\bCONTRA\b", "contra_line"),
    (r"\bMONEY\s?MARKET\b", "cash_fund"),
    (r"\b(CSH|CASH)\s?(FND|FUND)\b", "cash_fund"),
    (r"\bLIQUIDITY\s+(FUND|PORTFOLIO)\b", "cash_fund"),
    (r"\bTREASURY\s+BILL\b", "cash_equivalent"),
    (r"\bREPURCHASE\s+AGREEMENT\b|\bREPO\b", "cash_equivalent"),
    (r"\b(SWAP|FORWARD\s+CONTRACT)\b", "derivative"),
    (r"\b(ACCRUED|RECEIVABLE|PAYABLE)\b", "accrual"),
    (r"\bMARGIN\b", "margin"),
    (r"^\s*(USD|U\.S\. DOLLAR|US DOLLAR)\s*$", "cash"),
)


def _classify_non_equity(ticker: str, name: str) -> Optional[str]:
    """Return a reason string if this row is not an equity position, else None.

    Three kinds of evidence, in order of reliability:
      1. The ticker is a known cash placeholder.
      2. The ticker starts with a digit. US equity symbols do not; identifiers
         that do (e.g. '2602335D' for a contra line) are internal bookkeeping.
      3. The security name matches a non-equity phrase.
    Name matching is the loosest test, so it requires word boundaries -- 'CASH'
    as a standalone word, not any name containing those four letters.
    """
    t = (ticker or "").strip()
    n = (name or "").strip().upper()

    # Some cash placeholders collide with real listed symbols: CASH is Pathward
    # Financial, USD is a leveraged ETF. For these, the ticker alone is not
    # evidence -- the security name has to corroborate, or we would delete a
    # real holding and call it housekeeping.
    if t.lower() in _AMBIGUOUS_PLACEHOLDERS:
        if not n or n.lower() in _CASH_LIKE or any(
                re.search(pat, n) for pat, _ in _NON_EQUITY_PATTERNS):
            return "cash_placeholder_ticker"
        return None
    if t.lower() in _CASH_LIKE:
        return "cash_placeholder_ticker"
    if t and t[0].isdigit():
        return "non_symbol_identifier"
    for pat, label in _NON_EQUITY_PATTERNS:
        if re.search(pat, n):
            return label
    return None


def _parse_holdings_block(raw: pd.DataFrame, hdr: int, end: int,
                          spec: "FundSpec") -> Tuple[pd.DataFrame, dict]:
    """Parse one header-delimited table into [Ticker, Weight_Pct, Name]."""
    cols = [str(c).strip() if not pd.isna(c) else f"col_{j}"
            for j, c in enumerate(raw.iloc[hdr].tolist())]
    body = raw.iloc[hdr + 1:end].copy()
    body.columns = cols
    body = body.dropna(how="all")

    tcol = spec.ticker_col or _pick_col(cols, _TICKER_ALIASES)
    wcol = spec.weight_col or _pick_col(cols, _WEIGHT_ALIASES)
    ncol = spec.name_col or _pick_col(cols, _NAME_ALIASES)
    vcol = _pick_col(cols, _VALUE_ALIASES)

    if tcol is None:
        raise ValueError(f"{spec.ticker}: no ticker column found in {cols}")

    df = pd.DataFrame()
    df["Ticker"] = body[tcol].map(clean_ticker)
    df["Name"] = body[ncol].astype(str).str.strip() if ncol else ""

    vcol = spec.value_col or vcol
    basis = getattr(spec, "weight_basis", "auto")

    # Precision of the issuer's disclosed percentages, whether or not we use
    # them: it sets the finest difference this fund could express.
    decimals = _weight_decimals(body[wcol]) if wcol is not None else None
    floor_bp = (0.5 * 10 ** (2 - decimals)) if decimals is not None else None

    use_value = (vcol is not None) and (
        basis == "market_value" or (basis == "auto" and vcol is not None))
    if basis == "disclosed" and wcol is None:
        raise ValueError(
            f"{spec.ticker}: weight_basis='disclosed' but no weight column found "
            f"in {cols}")
    if basis == "market_value" and vcol is None:
        raise ValueError(
            f"{spec.ticker}: weight_basis='market_value' but no market-value "
            f"column found in {cols}")

    if use_value:
        vals = body[vcol].map(_to_float)
        total = vals[vals > 0].sum()
        if not total or not np.isfinite(total):
            raise ValueError(f"{spec.ticker}: cannot derive weights from '{vcol}'.")
        df["Weight_Pct"] = vals / total * 100.0
        weight_source = f"derived_from:{vcol}"
        floor_bp = 0.0          # full precision; no rounding floor
    elif wcol is not None:
        df["Weight_Pct"] = body[wcol].map(_to_float) * spec.weight_scale
        weight_source = f"column:{wcol}"
    else:
        raise ValueError(f"{spec.ticker}: no weight or market-value column found in {cols}")

    # Disclosed market value, used only as a sanity check against stated AUM.
    mkt_total = np.nan
    if vcol is not None:
        v = body[vcol].map(_to_float)
        v = v[np.isfinite(v) & (v > 0)]
        if len(v):
            mkt_total = float(v.sum())

    # Implied price per share = market value / shares. When two funds report the
    # same security, this number must agree to the penny IF the files are from
    # the same date -- it is a price, and a security has one price at one close.
    # It is therefore a date check that needs no external data source.
    scol = _pick_col(cols, _SHARES_ALIASES)
    if scol is not None and vcol is not None:
        sh = body[scol].map(_to_float)
        mv = body[vcol].map(_to_float)
        with np.errstate(divide="ignore", invalid="ignore"):
            df["Implied_Price"] = np.where((sh > 0) & (mv > 0), mv / sh, np.nan)
    else:
        df["Implied_Price"] = np.nan

    # Drop unparseable rows first, then classify what remains.
    df = df[df["Ticker"].str.len().between(1, 12)]
    df = df.dropna(subset=["Weight_Pct"])
    df = df[np.isfinite(df["Weight_Pct"])]

    keep_set = {clean_ticker(t) for t in getattr(spec, "keep_tickers", []) or []}
    extra = {clean_ticker(t) for t in getattr(spec, "extra_exclusions", []) or []}

    def _reason(row) -> Optional[str]:
        if row["Ticker"] in keep_set:
            return None
        if row["Ticker"] in extra:
            return "user_specified"
        return _classify_non_equity(row["Ticker"], row["Name"])

    reasons = df.apply(_reason, axis=1) if len(df) else pd.Series(dtype=object)
    excluded = pd.DataFrame({
        "Ticker": df["Ticker"], "Name": df["Name"],
        "Weight_Pct": df["Weight_Pct"], "Reason": reasons,
    })[reasons.notna()] if len(df) else pd.DataFrame(
        columns=["Ticker", "Name", "Weight_Pct", "Reason"])

    if getattr(spec, "exclude_non_equity", True):
        df = df[reasons.isna()]

    dupes = int(df["Ticker"].duplicated().sum())
    df = (df.groupby("Ticker", as_index=False)
            .agg(Weight_Pct=("Weight_Pct", "sum"), Name=("Name", "first"),
                 Implied_Price=("Implied_Price", "first")))

    info = {
        "header_row": int(hdr),
        "rows": int(len(df)),
        "weight_sum_pct": round(float(df["Weight_Pct"].sum()), 4),
        "ticker_col": tcol,
        "weight_source": weight_source,
        "name_col": ncol,
        "market_value_total": mkt_total,
        "excluded": excluded,
        "shares_col": scol,
        "prices_available": int(df["Implied_Price"].notna().sum()),
        "disclosed_decimals": decimals,
        "resolution_floor_bp": floor_bp,
    }
    return df, info




# ---------------------------------------------------------------------------
# Fund specification
# ---------------------------------------------------------------------------

@dataclass
class FundSpec:
    """One fund to profile. Everything is read from the holdings file.

    Parameters
    ----------
    ticker : str
        Fund's own ticker, e.g. 'VOO'. Used as the column key in outputs.
    holdings_path : str
        Path to the issuer holdings file (.csv, .txt, .xlsx, .xls).
    name : str
        Human-readable fund name.
    holdings_as_of : str | date | None
        Override the date sniffed from the file. Leave None to auto-detect.
    weight_basis : {'auto', 'market_value', 'disclosed'}
        Where weights come from. 'auto' (default) prefers a market-value column
        because it carries full precision, and falls back to the disclosed
        percentage. 'disclosed' forces the issuer's stated percentage even when
        market value is present -- useful only if you want to reproduce what the
        issuer publishes rather than measure it.
    ticker_col / weight_col / name_col / value_col : str | None
        Explicit column names if auto-detection fails for this issuer's format.
    skiprows : int | None
        Explicit header row offset if auto-detection fails.
    holdings_block : int | str | None
        Which table to read from a file containing several stacked tables.
    weight_scale : float
        Multiply parsed weights by this. Use 100.0 if a file expresses weights
        as fractions rather than percent. Ignored when weights come from
        market value.
    exclude_non_equity : bool
        Drop cash collateral, futures, contra lines, and other non-equity rows
        before renormalizing (default True). This matters more than it sounds:
        a cash line left in the table inflates the renormalization base, which
        dilutes every real position proportionally and shows up as a spurious
        size-correlated underweight against peers whose files were clean.
        Every excluded row is recorded and reported -- nothing is dropped
        silently. Set False to see the raw file as the issuer published it.
    keep_tickers : list of str
        Force-keep rows the classifier would exclude. Use if a real company's
        name trips a pattern.
    extra_exclusions : list of str
        Additional tickers to drop for this fund.
    """
    ticker: str
    holdings_path: str
    name: str = ""
    holdings_as_of: Optional[object] = None
    weight_basis: str = "auto"
    ticker_col: Optional[str] = None
    weight_col: Optional[str] = None
    name_col: Optional[str] = None
    value_col: Optional[str] = None
    skiprows: Optional[int] = None
    holdings_block: Optional[object] = None
    weight_scale: float = 1.0
    exclude_non_equity: bool = True
    keep_tickers: List[str] = field(default_factory=list)
    extra_exclusions: List[str] = field(default_factory=list)

    def __post_init__(self):
        self.ticker = str(self.ticker).strip().upper()
        self.name = self.name or self.ticker
        self.holdings_as_of = _coerce_date(self.holdings_as_of)
        if self.weight_basis not in ("auto", "market_value", "disclosed"):
            raise ValueError(
                f"{self.ticker}: weight_basis must be 'auto', 'market_value', "
                f"or 'disclosed'."
            )


def funds_from_csv(path: str) -> List[FundSpec]:
    """Build a fund list from a config CSV.

    Required columns: ticker, holdings_path
    Optional: name, holdings_as_of, weight_basis, ticker_col, weight_col,
              name_col, value_col, skiprows, holdings_block, weight_scale
    """
    cfg = pd.read_csv(path, dtype=str).fillna("")
    cfg.columns = [c.strip().lower() for c in cfg.columns]
    missing = {"ticker", "holdings_path"} - set(cfg.columns)
    if missing:
        raise ValueError(f"Config CSV missing columns: {sorted(missing)}")

    out: List[FundSpec] = []
    for _, r in cfg.iterrows():
        if not str(r["ticker"]).strip():
            continue
        g = lambda c: (str(r[c]).strip() if c in cfg.columns else "")
        out.append(FundSpec(
            ticker=r["ticker"],
            holdings_path=r["holdings_path"],
            name=g("name"),
            holdings_as_of=g("holdings_as_of") or None,
            weight_basis=g("weight_basis") or "auto",
            ticker_col=g("ticker_col") or None,
            weight_col=g("weight_col") or None,
            name_col=g("name_col") or None,
            value_col=g("value_col") or None,
            skiprows=int(g("skiprows")) if g("skiprows") else None,
            holdings_block=(int(g("holdings_block"))
                            if g("holdings_block").isdigit() else (g("holdings_block") or None)),
            weight_scale=float(g("weight_scale")) if g("weight_scale") else 1.0,
        ))
    return out


# ---------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------

def _weight_decimals(series: pd.Series) -> Optional[int]:
    """Decimal places in the issuer's disclosed percentages.

    Determines the resolution floor: a fund publishing 2dp cannot express a
    difference finer than 0.5bp, so anything smaller is unmeasurable for it.
    """
    dec = []
    for v in series.dropna().astype(str).head(400):
        v = v.strip().replace("%", "").replace(" ", "")
        if "." in v:
            dec.append(len(v.split(".")[-1]))
        elif v.lstrip("-").isdigit():
            dec.append(0)
    if not dec:
        return None
    return int(pd.Series(dec).mode().iloc[0])


def load_fund_holdings(spec: FundSpec) -> Tuple[pd.DataFrame, dict]:
    """Load one fund into a tidy [Ticker, Weight_Pct, Name] frame.

    Weights are renormalized to sum to 100% across equity positions. Holdings
    files include cash, futures and 'other' sleeves that we strip; without
    renormalizing, a fund carrying more cash would read as uniformly underweight
    against its peers on every single name.
    """
    if not os.path.exists(spec.holdings_path):
        raise FileNotFoundError(
            f"{spec.ticker}: holdings file not found: {spec.holdings_path}")

    raw = _read_raw(spec.holdings_path)
    load_warnings: List[str] = []

    if spec.skiprows is not None:
        hdrs = [spec.skiprows]
    else:
        hdrs = _find_header_rows(raw) or [_locate_header(raw, path=spec.holdings_path)]

    bounds = [(h, (hdrs[i + 1] if i + 1 < len(hdrs) else len(raw)))
              for i, h in enumerate(hdrs)]
    blocks = []
    for h, e in bounds:
        try:
            blocks.append(_parse_holdings_block(raw, h, e, spec))
        except ValueError:
            continue
    if not blocks:
        raise ValueError(f"{spec.ticker}: no parseable holdings table found.")

    if spec.holdings_block == "all":
        df = pd.concat([b[0] for b in blocks])
        df = (df.groupby("Ticker", as_index=False)
                .agg(Weight_Pct=("Weight_Pct", "sum"), Name=("Name", "first")))
        info = dict(blocks[0][1]); info["header_row"] = [b[1]["header_row"] for b in blocks]
        policy = "all_blocks"
    elif isinstance(spec.holdings_block, int):
        pick = next((b for b in blocks if b[1]["header_row"] == spec.holdings_block), None)
        if pick is None:
            raise ValueError(
                f"{spec.ticker}: holdings_block={spec.holdings_block} not among "
                f"header rows {[b[1]['header_row'] for b in blocks]}")
        df, info = pick; policy = f"explicit_row_{spec.holdings_block}"
    else:
        df, info = max(blocks, key=lambda b: len(b[0]))
        policy = "single_block" if len(blocks) == 1 else f"largest_of_{len(blocks)}"
        if len(blocks) > 1:
            others = [f"row {b[1]['header_row']} ({b[1]['rows']} positions)"
                      for b in blocks if b[1]["header_row"] != info["header_row"]]
            load_warnings.append(
                f"{spec.ticker}: {len(blocks)} stacked tables in "
                f"{os.path.basename(spec.holdings_path)}. Used the block at row "
                f"{info['header_row']} ({info['rows']} positions) and ignored: "
                f"{', '.join(others)}. Set holdings_block=N or 'all' to override."
            )

    preamble = [raw.iloc[i].tolist() for i in range(min(min(hdrs), len(raw)))]
    sniffed = _sniff_as_of(preamble) if preamble else None
    # Files exported by hand often carry no date inside but are named with one.
    from_name = None
    if sniffed is None:
        base = os.path.basename(spec.holdings_path)
        mm = re.search(r"(20\d{2})[-_]?(\d{2})[-_]?(\d{2})", base)
        if mm:
            try:
                from_name = _dt.date(int(mm.group(1)), int(mm.group(2)), int(mm.group(3)))
            except ValueError:
                from_name = None
    as_of = spec.holdings_as_of or sniffed or from_name

    excluded = info.get("excluded")
    if excluded is None:
        excluded = pd.DataFrame(columns=["Ticker", "Name", "Weight_Pct", "Reason"])
    excluded = excluded.copy()
    if len(excluded):
        excluded.insert(0, "Fund", spec.ticker)
        by_reason = excluded.groupby("Reason")["Weight_Pct"].agg(["size", "sum"])
        load_warnings.append(
            f"{spec.ticker}: excluded {len(excluded)} non-equity row(s) totalling "
            f"{excluded['Weight_Pct'].sum():.4f}% before renormalization ("
            + ", ".join(f"{r}: {int(v['size'])} row(s), {v['sum']:.4f}%"
                        for r, v in by_reason.iterrows())
            + "). Listed in the excluded-rows report."
        )

    raw_sum = float(df["Weight_Pct"].sum())
    if not (90.0 <= raw_sum <= 110.0):
        load_warnings.append(
            f"{spec.ticker}: parsed weights sum to {raw_sum:.2f}% before "
            f"renormalization (expected ~100%). Verify the weight column."
        )
    if raw_sum > 0:
        df["Weight_Pct"] = df["Weight_Pct"] / raw_sum * 100.0

    meta = {
        "fund": spec.ticker,
        "fund_name": spec.name,
        "file": os.path.basename(spec.holdings_path),
        "blocks_found": len(blocks),
        "block_policy": policy,
        "header_row": info["header_row"],
        "ticker_col": info["ticker_col"],
        "weight_basis_used": info["weight_source"],
        "disclosed_decimals": info.get("disclosed_decimals"),
        "resolution_floor_bp": info.get("resolution_floor_bp"),
        "name_col": info["name_col"],
        "holdings_as_of": as_of.isoformat() if as_of else None,
        "as_of_source": ("explicit" if spec.holdings_as_of
                         else "sniffed" if sniffed
                         else "filename" if from_name else "unknown"),
        "positions": int(len(df)),
        "raw_weight_sum_pct": round(raw_sum, 4),
        "market_value_total": info.get("market_value_total"),
        "shares_col": info.get("shares_col"),
        "prices_available": info.get("prices_available"),
        "excluded_rows": int(len(excluded)),
        "excluded_weight_pct": round(float(excluded["Weight_Pct"].sum()), 6) if len(excluded) else 0.0,
        "load_warnings": load_warnings,
        "_excluded": excluded,
    }
    return df, meta


# ---------------------------------------------------------------------------
# Consensus engine
# ---------------------------------------------------------------------------

def check_date_alignment(price_frames: Dict[str, pd.Series],
                         tolerance_pct: float = 0.5) -> Tuple[pd.DataFrame, List[str]]:
    """Compare funds' implied prices to detect snapshot-date mismatches.

    A security has one closing price on one date. If two funds' files are from
    the same date, every implied price they share must match to rounding. A
    systematic gap means the files are from different dates, however they are
    labelled -- and this is detectable without any external price source.

    Issuers do not all publish on the same cadence: State Street and BlackRock
    post daily holdings, while Vanguard posts complete holdings monthly, about
    15 days after month-end, because its ETFs are share classes of its mutual
    funds. So a same-day download of VOO and SPY compares 7/31 against 8/20.
    No amount of care in the pull can fix that -- only aligning the dates can.
    """
    funds = [f for f, s_ in price_frames.items() if s_.notna().sum() >= 20]
    rows: List[dict] = []
    warns: List[str] = []
    for i, a in enumerate(funds):
        for b in funds[i + 1:]:
            j = pd.concat([price_frames[a].rename("a"),
                           price_frames[b].rename("b")], axis=1).dropna()
            j = j[(j.a > 0) & (j.b > 0)]
            if len(j) < 20:
                continue
            ratio = (j.a / j.b - 1.0) * 100.0
            agree = float((ratio.abs() < tolerance_pct).mean() * 100.0)
            rows.append({
                "Fund_A": a, "Fund_B": b, "Names_Compared": int(len(j)),
                "Median_Price_Gap_Pct": float(ratio.median()),
                "Dispersion_Pct": float(ratio.std()),
                "Pct_Within_Tolerance": agree,
                "Same_Date": bool(agree >= 90.0),
            })
            if agree < 90.0:
                warns.append(
                    f"DATE MISMATCH: {a} and {b} imply different prices for the "
                    f"same securities -- only {agree:.1f}% of {len(j)} shared "
                    f"names agree within {tolerance_pct}% (median gap "
                    f"{ratio.median():+.2f}%, dispersion {ratio.std():.2f}%). "
                    f"These files are not from the same date, whatever their "
                    f"labels say. Note issuer cadences differ: Vanguard posts "
                    f"complete holdings monthly (~15 days after month-end) while "
                    f"State Street and BlackRock post daily, so a same-day pull "
                    f"cannot align them. Weight comparisons across this pair "
                    f"measure price drift, not construction."
                )
    return pd.DataFrame(rows), warns


@dataclass
class ConsensusResult:
    membership: pd.DataFrame     # tickers absent from one or more funds
    profile: pd.DataFrame        # long: one row per (ticker, fund)
    matrix: pd.DataFrame         # tickers x funds, weight %
    delta_matrix: pd.DataFrame   # tickers x funds, delta vs mean in bp
    by_fund: pd.DataFrame        # over/under/true counts per fund
    focus_profile: pd.DataFrame  # same as profile, focus tickers only
    focus_membership: pd.DataFrame
    fund_meta: pd.DataFrame
    excluded_rows: pd.DataFrame = field(default_factory=pd.DataFrame)
    date_alignment: pd.DataFrame = field(default_factory=pd.DataFrame)
    metadata: dict = field(default_factory=dict)
    warnings: List[str] = field(default_factory=list)


def build_consensus(
    funds: Sequence[FundSpec],
    focus_tickers: Optional[Sequence[str]] = None,
    *,
    tolerance_bp: Optional[float] = None,
    mean_over: str = "holders",
    max_date_spread_days: int = 3,
) -> ConsensusResult:
    """Profile every ticker held by any fund against the cross-fund consensus.

    Parameters
    ----------
    funds : list of FundSpec
        Two or more funds. Order is preserved in outputs.
    focus_tickers : list of str, optional
        Subset for the second, focused report. Cleaned with the same normalizer
        as the files, so 'brk-b' and 'BRK.B' both work.
    tolerance_bp : float, optional
        Half-width of the TRUE band, in basis points. Default is the coarsest
        resolution floor across the funds -- a fund publishing 2dp percentages
        cannot resolve better than 0.5bp, so calling a 0.3bp difference
        "overweight" would be reading noise. Set explicitly to override.
    mean_over : {'holders', 'all'}
        Whether the mean is taken over funds holding the ticker (default) or
        over all funds with absent treated as 0%. See the module docstring.
    """
    if len(funds) < 2:
        raise ValueError("build_consensus needs at least two funds to compare.")
    tickers_seen = [f.ticker for f in funds]
    dupes = {t for t in tickers_seen if tickers_seen.count(t) > 1}
    if dupes:
        raise ValueError(f"Duplicate fund tickers in input: {sorted(dupes)}")
    if mean_over not in ("holders", "all"):
        raise ValueError("mean_over must be 'holders' or 'all'.")

    warnings: List[str] = []
    holds: Dict[str, pd.DataFrame] = {}
    metas: List[dict] = []
    dates: List[_dt.date] = []

    excluded_all: List[pd.DataFrame] = []
    for spec in funds:
        df, meta = load_fund_holdings(spec)
        warnings.extend(meta["load_warnings"])
        holds[spec.ticker] = df
        ex = meta.pop("_excluded", None)
        if ex is not None and len(ex):
            excluded_all.append(ex)
        metas.append(meta)
        if meta["holdings_as_of"]:
            dates.append(_dt.date.fromisoformat(meta["holdings_as_of"]))
        else:
            warnings.append(
                f"{spec.ticker}: no holdings as-of date found in the file and "
                f"none supplied. This fund's snapshot date is unknown."
            )

    # ---- share-class notation, e.g. iShares BRKB vs Vanguard BRK.B ----
    counts: Dict[str, int] = {}
    form_sets: Dict[str, set] = {}
    for f, df in holds.items():
        form_sets[f] = set(df["Ticker"])
        for t in df["Ticker"]:
            counts[t] = counts.get(t, 0) + 1

    # With no external index, both spellings of a share class can appear in the
    # union (Vanguard's BRK.B alongside iShares' BRKB), so a bare squash test
    # cannot tell "one security, two notations" from "two securities". The
    # distinguishing evidence: if any single fund lists both forms, they must be
    # different securities to that issuer, and we leave them alone. If no fund
    # lists both, they are notation variants of the same holding.
    buckets: Dict[str, List[str]] = {}
    for t in counts:
        buckets.setdefault(_squash_ticker(t), []).append(t)
    alias_map: Dict[str, str] = {}
    ambiguous: Dict[str, List[str]] = {}
    for k, forms in buckets.items():
        if len(forms) == 1:
            alias_map[k] = forms[0]
        elif any(len(set(forms) & fs) > 1 for fs in form_sets.values()):
            ambiguous[k] = sorted(forms)
        else:
            # Canonical = the form most funds use; ties break to the dotted form.
            alias_map[k] = max(forms, key=lambda x: (counts[x], "." in x))
    if ambiguous:
        warnings.append(
            "Ticker(s) differing only by share-class separator could not be "
            "matched unambiguously and were left as-is: "
            + "; ".join(f"{k} -> {v}" for k, v in ambiguous.items())
        )
    alias_log: Dict[str, List[Tuple[str, str]]] = {}
    for spec in funds:
        holds[spec.ticker], remapped = _apply_alias_map(
            holds[spec.ticker], alias_map, spec.ticker)
        if remapped:
            alias_log[spec.ticker] = remapped
    if alias_log:
        warnings.append(
            f"{sum(len(v) for v in alias_log.values())} ticker(s) across "
            f"{len(alias_log)} fund(s) matched only after ignoring share-class "
            f"separators: "
            + "; ".join(f"{f}: " + ", ".join(f"{a}->{b}" for a, b in v)
                        for f, v in list(alias_log.items())[:6])
            + ". Verify these are the same security."
        )

    # ---- date coherence ----
    if dates:
        spread = (max(dates) - min(dates)).days
        if spread > max_date_spread_days:
            warnings.append(
                f"Holdings dates span {spread} days ({min(dates).isoformat()} to "
                f"{max(dates).isoformat()}). Weight differences across funds will "
                f"include price drift between snapshots, not just construction."
            )

    # ---- snapshot-date alignment via implied prices ----
    price_frames = {f: holds[f].set_index("Ticker")["Implied_Price"]
                    for f in holds if "Implied_Price" in holds[f].columns}
    date_alignment, price_warns = check_date_alignment(price_frames)
    warnings.extend(price_warns)
    if len(price_frames) < 2:
        warnings.append(
            "Implied-price date check unavailable: fewer than two funds report "
            "both share counts and market values. Snapshot dates are taken on "
            "trust from the files."
        )

    # ---- resolution floor ----
    floors = [m["resolution_floor_bp"] for m in metas
              if m.get("resolution_floor_bp") is not None]
    bases = {m["fund"]: ("market_value" if "derived_from" in str(m["weight_basis_used"])
                         else "disclosed") for m in metas}
    if len(set(bases.values())) > 1:
        mv = [f for f, b in bases.items() if b == "market_value"]
        dis = [f for f, b in bases.items() if b == "disclosed"]
        warnings.append(
            f"Mixed weight bases: {', '.join(mv)} derived from market value "
            f"(full precision) while {', '.join(dis)} use disclosed percentages "
            f"(rounded). Small deltas between these groups may be rounding, not "
            f"construction."
        )
    floor = max(floors) if floors else 0.0
    tol = float(tolerance_bp) if tolerance_bp is not None else max(floor, 0.05)

    # ---- assemble the matrix ----
    fund_order = [f.ticker for f in funds]
    matrix = pd.DataFrame({t: holds[t].set_index("Ticker")["Weight_Pct"]
                           for t in fund_order})
    matrix = matrix.reindex(columns=fund_order)

    names: Dict[str, str] = {}
    for t in fund_order:
        for tk, nm in zip(holds[t]["Ticker"], holds[t]["Name"]):
            if tk not in names and str(nm).strip():
                names[tk] = str(nm).strip()

    n_funds = len(fund_order)
    held = matrix.notna()
    holders = held.sum(axis=1)

    if mean_over == "all":
        basis = matrix.fillna(0.0)
    else:
        basis = matrix
    mean_w = basis.mean(axis=1, skipna=True)
    median_w = basis.median(axis=1, skipna=True)

    # Peer mean: for each fund, the mean of the OTHER funds holding the ticker.
    tot = basis.sum(axis=1, skipna=True)
    cnt = basis.notna().sum(axis=1)
    peer_mean = pd.DataFrame(index=matrix.index, columns=fund_order, dtype=float)
    for c in fund_order:
        others_n = cnt - basis[c].notna().astype(int)
        others_sum = tot - basis[c].fillna(0.0)
        peer_mean[c] = np.where(others_n > 0, others_sum / others_n.replace(0, np.nan), np.nan)

    delta = (matrix.sub(mean_w, axis=0)) * 100.0            # bp
    peer_delta = (matrix - peer_mean) * 100.0               # bp
    rel = matrix.sub(mean_w, axis=0).div(mean_w, axis=0) * 100.0

    def _classify(v):
        if pd.isna(v):
            return "ABSENT"
        if v > tol:
            return "OVER"
        if v < -tol:
            return "UNDER"
        return "TRUE"

    cls = delta.map(_classify)

    # ---- long profile ----
    rows = []
    for tk in matrix.index:
        for f in fund_order:
            rows.append({
                "Ticker": tk,
                "Company": names.get(tk, ""),
                "Fund": f,
                "Weight_Pct": matrix.at[tk, f],
                "Mean_Weight_Pct": mean_w[tk],
                "Median_Weight_Pct": median_w[tk],
                "Delta_bp": delta.at[tk, f],
                "Delta_Pct_of_Mean": rel.at[tk, f],
                "Peer_Mean_Pct": peer_mean.at[tk, f],
                "Peer_Delta_bp": peer_delta.at[tk, f],
                "Classification": cls.at[tk, f],
                "Held": bool(held.at[tk, f]),
                "Funds_Holding": int(holders[tk]),
                "Funds_Total": n_funds,
            })
    profile = pd.DataFrame(rows)
    profile = profile.sort_values(["Mean_Weight_Pct", "Ticker", "Fund"],
                                  ascending=[False, True, True]).reset_index(drop=True)

    # ---- membership report (the headline) ----
    miss_idx = matrix.index[holders < n_funds]
    membership = pd.DataFrame({
        "Ticker": miss_idx,
        "Company": [names.get(t, "") for t in miss_idx],
        "Funds_Holding": [int(holders[t]) for t in miss_idx],
        "Funds_Total": n_funds,
        "Held_By": [", ".join(f for f in fund_order if held.at[t, f]) for t in miss_idx],
        "MISSING_FROM": [", ".join(f for f in fund_order if not held.at[t, f]) for t in miss_idx],
        "Mean_Weight_Pct_Among_Holders": [float(matrix.loc[t].mean(skipna=True)) for t in miss_idx],
    }).sort_values("Mean_Weight_Pct_Among_Holders", ascending=False).reset_index(drop=True)

    if len(membership):
        warnings.append(
            f"{len(membership)} ticker(s) are not held by all {n_funds} funds. "
            f"See the membership report -- these are construction differences or "
            f"data problems, and either way they precede any weight comparison."
        )

    # ---- per-fund tallies ----
    by_fund = []
    for f in fund_order:
        col = cls[f]
        m = next(x for x in metas if x["fund"] == f)
        by_fund.append({
            "Fund": f,
            "Fund_Name": m["fund_name"],
            "Holdings_As_Of": m["holdings_as_of"],
            "Positions": int(held[f].sum()),
            "Weight_Basis": bases[f],
            "Excluded_Rows": int(m.get("excluded_rows", 0)),
            "Excluded_Weight_Pct": float(m.get("excluded_weight_pct", 0.0)),
            "Resolution_Floor_bp": m.get("resolution_floor_bp"),
            "OVER": int((col == "OVER").sum()),
            "UNDER": int((col == "UNDER").sum()),
            "TRUE": int((col == "TRUE").sum()),
            "ABSENT": int((col == "ABSENT").sum()),
            "Net_Delta_bp": float(delta[f].sum(skipna=True)),
            "Gross_Delta_bp": float(delta[f].abs().sum(skipna=True)),
            "Max_Over_bp": float(delta[f].max(skipna=True)),
            "Max_Under_bp": float(delta[f].min(skipna=True)),
            "Largest_Over": (delta[f].idxmax() if delta[f].notna().any() else None),
            "Largest_Under": (delta[f].idxmin() if delta[f].notna().any() else None),
        })
    by_fund = pd.DataFrame(by_fund)

    # ---- focus subset ----
    focus_clean: List[str] = []
    if focus_tickers:
        for t in focus_tickers:
            c = clean_ticker(t)
            c = alias_map.get(_squash_ticker(c), c)
            if c and c not in focus_clean:
                focus_clean.append(c)
        unknown = [t for t in focus_clean if t not in matrix.index]
        if unknown:
            warnings.append(
                f"{len(unknown)} focus ticker(s) are held by none of the funds "
                f"and are omitted from the focused report: {', '.join(unknown[:12])}"
                + (" ..." if len(unknown) > 12 else "")
            )
        focus_clean = [t for t in focus_clean if t in matrix.index]

    focus_profile = (profile[profile["Ticker"].isin(focus_clean)].reset_index(drop=True)
                     if focus_clean else pd.DataFrame(columns=profile.columns))
    focus_membership = (membership[membership["Ticker"].isin(focus_clean)].reset_index(drop=True)
                        if focus_clean else pd.DataFrame(columns=membership.columns))

    generated = _dt.datetime.now(_dt.timezone.utc)
    metadata = {
        "generated_utc": generated.isoformat(timespec="seconds"),
        "generated_date": generated.date().isoformat(),
        "funds": fund_order,
        "fund_count": n_funds,
        "union_tickers": int(len(matrix)),
        "held_by_all": int((holders == n_funds).sum()),
        "membership_exceptions": int(len(membership)),
        "tolerance_bp": tol,
        "tolerance_source": ("explicit" if tolerance_bp is not None
                             else f"coarsest resolution floor ({floor:.3f}bp)"),
        "mean_over": mean_over,
        "weight_bases": bases,
        "holdings_as_of_min": min(dates).isoformat() if dates else None,
        "holdings_as_of_max": max(dates).isoformat() if dates else None,
        "focus_ticker_count": len(focus_clean),
        "focus_tickers": focus_clean,
        "excluded_rows_total": int(sum(len(e) for e in excluded_all)),
        "date_alignment_ok": (bool(date_alignment["Same_Date"].all())
                              if len(date_alignment) else None),
        "warning_count": len(warnings),
    }

    excluded_df = (pd.concat(excluded_all, ignore_index=True) if excluded_all
                   else pd.DataFrame(columns=["Fund", "Ticker", "Name",
                                              "Weight_Pct", "Reason"]))

    return ConsensusResult(
        membership=membership, profile=profile, matrix=matrix,
        delta_matrix=delta, by_fund=by_fund, focus_profile=focus_profile,
        focus_membership=focus_membership, fund_meta=pd.DataFrame(metas),
        excluded_rows=excluded_df, date_alignment=date_alignment,
        metadata=metadata, warnings=warnings)


# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------

def _stamp(res: ConsensusResult) -> str:
    lo = res.metadata.get("holdings_as_of_min")
    hi = res.metadata.get("holdings_as_of_max")
    run = res.metadata["generated_date"]
    if not hi:
        return f"asof_UNKNOWN_run_{run}"
    return f"asof_{hi}_run_{run}" if lo == hi else f"asof_{lo}_to_{hi}_run_{run}"


def _provenance(res: ConsensusResult) -> str:
    m = res.metadata
    lines = [
        "ETF CROSS-FUND CONSENSUS PROFILE",
        "=" * 72,
        f"Generated (UTC):     {m['generated_utc']}",
        f"Funds:               {m['fund_count']} ({', '.join(m['funds'])})",
        f"Holdings dates:      {m['holdings_as_of_min'] or 'UNKNOWN'}"
        + (f" -> {m['holdings_as_of_max']}" if m['holdings_as_of_min'] != m['holdings_as_of_max'] else ""),
        f"Union of tickers:    {m['union_tickers']}",
        f"Held by all funds:   {m['held_by_all']}",
        f"Membership flags:    {m['membership_exceptions']}",
        f"TRUE band:           +/- {m['tolerance_bp']:.3f} bp [{m['tolerance_source']}]",
        f"Mean taken over:     {m['mean_over']}",
        f"Weight bases:        {json.dumps(m['weight_bases'])}",
        "",
        "WHAT THIS MEASURES",
        "-" * 72,
        "The reference is the cross-fund mean weight, not an external index. A",
        "fund marked OVER holds more of a name than its peers do, which is a",
        "statement about these funds only -- it says nothing about whether any of",
        "them tracks its benchmark. No AUM is used and no dollar figures are",
        "produced; everything here is percentage weight.",
        "",
        "Delta_bp is measured against the mean including the fund itself, so it is",
        "damped when funds are few. Peer_Delta_bp compares each fund to the mean of",
        "the others and is the better column when one fund is the outlier.",
        "",
    ]
    if res.warnings:
        lines.append(f"WARNINGS ({len(res.warnings)})")
        lines.append("-" * 72)
        lines.extend(f"  [{i+1}] {w}" for i, w in enumerate(res.warnings))
    else:
        lines.append("No warnings raised.")
    lines.append("")
    return "\n".join(lines)


def write_reports(res: ConsensusResult, outdir: str = "consensus_output") -> Dict[str, str]:
    """Write the general and focused reports as dated CSVs."""
    os.makedirs(outdir, exist_ok=True)
    s = _stamp(res)
    paths: Dict[str, str] = {}

    def _w(df: pd.DataFrame, key: str, index: bool = False):
        p = os.path.join(outdir, f"{s}__{key}.csv")
        df.to_csv(p, index=index)
        paths[key] = p

    _w(res.membership, "01_membership_exceptions")
    _w(res.by_fund, "02_fund_summary")
    _w(res.profile, "03_general_profile")
    _w(res.matrix.reset_index().rename(columns={"index": "Ticker"}), "04_weight_matrix")
    _w(res.delta_matrix.reset_index().rename(columns={"index": "Ticker"}), "05_delta_bp_matrix")
    if len(res.focus_profile):
        _w(res.focus_profile, "06_focus_profile")
    if len(res.focus_membership):
        _w(res.focus_membership, "07_focus_membership")
    _w(res.fund_meta, "08_load_diagnostics")
    if len(res.date_alignment):
        _w(res.date_alignment, "00_date_alignment")
    if len(res.excluded_rows):
        _w(res.excluded_rows, "09_excluded_rows")

    with open(os.path.join(outdir, f"{s}__manifest.json"), "w", encoding="utf-8") as fh:
        man = dict(res.metadata); man["warnings"] = res.warnings
        json.dump(man, fh, indent=2, default=str)
    paths["manifest"] = os.path.join(outdir, f"{s}__manifest.json")

    with open(os.path.join(outdir, f"{s}__READ_ME_FIRST.txt"), "w", encoding="utf-8") as fh:
        fh.write(_provenance(res))
    paths["readme"] = os.path.join(outdir, f"{s}__READ_ME_FIRST.txt")
    return paths


def print_report(res: ConsensusResult, top_n: int = 20) -> None:
    """Print the report to the notebook, membership exceptions first."""
    print(_provenance(res))

    if len(res.date_alignment):
        print("[0] SNAPSHOT-DATE ALIGNMENT (implied prices, pairwise)")
        print("-" * 72)
        _display(res.date_alignment.round(3))
        print()

    print("[1] MEMBERSHIP EXCEPTIONS — tickers not held by every fund")
    print("-" * 72)
    if len(res.membership):
        _display(res.membership.head(50).round(4))
    else:
        print(f"None. All {res.metadata['union_tickers']} tickers are held by "
              f"all {res.metadata['fund_count']} funds.\n")

    if len(res.excluded_rows):
        print("\n[1b] NON-EQUITY ROWS EXCLUDED before renormalization")
        print("-" * 72)
        _display(res.excluded_rows.round(6))

    print("\n[2] PER-FUND TALLY vs the cross-fund mean")
    print("-" * 72)
    _display(res.by_fund.round(3))

    print(f"\n[3] LARGEST DEVIATIONS (top {top_n} by absolute delta)")
    print("-" * 72)
    p = res.profile[res.profile["Held"]].copy()
    p["abs"] = p["Delta_bp"].abs()
    cols = ["Ticker", "Company", "Fund", "Weight_Pct", "Mean_Weight_Pct",
            "Delta_bp", "Peer_Delta_bp", "Delta_Pct_of_Mean", "Classification"]
    _display(p.sort_values("abs", ascending=False)[cols].head(top_n).round(4))

    if len(res.focus_profile):
        print(f"\n[4] FOCUS SET — {res.metadata['focus_ticker_count']} tickers")
        print("-" * 72)
        if len(res.focus_membership):
            print("Focus membership exceptions:")
            _display(res.focus_membership.round(4))
        f = res.focus_profile.pivot_table(index=["Ticker", "Company"],
                                          columns="Fund", values="Delta_bp")
        f = f.reindex(columns=res.metadata["funds"])
        f["MEAN_wt_%"] = res.focus_profile.groupby(["Ticker", "Company"])["Mean_Weight_Pct"].first()
        print("Delta vs cross-fund mean, in basis points:")
        _display(f.sort_values("MEAN_wt_%", ascending=False).round(3))


# ---------------------------------------------------------------------------
# Example usage
# ---------------------------------------------------------------------------

