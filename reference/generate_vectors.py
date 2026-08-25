#!/usr/bin/env python3
"""Freeze the oracle's numbers into vectors/consensus_oracle.json.

`v2_consensus_oracle.py` is the Python this port was made from. It is a Colab
export and carries the module twice; the second copy is the later one — it adds
the shares vocabulary, the non-equity classifier and the implied-price date
check that the first lacks — so that is the revision loaded here, and it is
loaded by slicing the file rather than by editing it, because the oracle stays
byte-identical to what was handed over.

Run it from the repository root:

    python3 reference/generate_vectors.py > vectors/consensus_oracle.json

FF D-14's pattern: run once, freeze, port against the numbers, retire the
oracle rather than maintaining a second implementation. It stays in the tree so
the claim can be rechecked, and this is how it is rechecked. Needs pandas and
numpy, which is why it is not part of `npm test`.
"""

import json
import os
import sys
import types

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORACLE = os.path.join(ROOT, "reference", "v2_consensus_oracle.py")
FIXTURES = os.path.join(ROOT, "fixtures")

# The three sets. Two must reproduce exactly; the third is the documented
# divergence, where the oracle counts a FLEX option contract as a holding
# because it reads only a ticker and a name.
CASES = {
    "three_fund": [
        ("DOT", "squash_dotted_style.csv"),
        ("JND", "squash_joined_style.csv"),
        ("CCC", "consensus_c_style.csv"),
    ],
    "clean_pair": [
        ("CLN", "clean_style.csv"),
        ("STK", "stacked_tables_style.csv"),
    ],
    "issuer_pair": [
        ("ISHQ1", "ishares_style_q1.csv"),
        ("ISHQ2", "ishares_style_q2.csv"),
    ],
}


def load_oracle():
    """Import the later of the two module copies, without touching the file."""
    source = open(ORACLE, encoding="utf-8").read()

    # The second copy begins at the second occurrence of the module docstring's
    # first line; the example block at the end is dropped so importing runs
    # nothing.
    marker = "etf_consensus_profile.py"
    first = source.find(marker)
    second = source.find(marker, first + 1)
    if second < 0:
        raise SystemExit("expected two copies of the module in the oracle export")
    body = source[source.rfind("# -*- coding", 0, second):]
    end = body.find('if __name__ == "__main__":')
    if end > 0:
        body = body[:end]

    module = types.ModuleType("oracle")
    module.__dict__["__file__"] = ORACLE
    # Registered before executing: @dataclass resolves a class's own module out
    # of sys.modules while it is being defined, and finds None without this.
    sys.modules["oracle"] = module
    exec(compile(body, ORACLE, "exec"), module.__dict__)
    return module


def main() -> None:
    o = load_oracle()
    out = {}

    for case, specs in CASES.items():
        funds = [o.FundSpec(t, os.path.join(FIXTURES, f), name=t) for t, f in specs]
        try:
            res = o.build_consensus(funds)
        except Exception as exc:  # noqa: BLE001 - recorded, not raised
            out[case] = {"error": f"{type(exc).__name__}: {exc}"}
            continue

        rows = []
        for _, r in res.profile.iterrows():
            if not r["Held"]:
                continue
            peer = r["Peer_Delta_bp"]
            rows.append({
                "ticker": r["Ticker"],
                "fund": r["Fund"],
                "weight": round(float(r["Weight_Pct"]), 10),
                "mean": round(float(r["Mean_Weight_Pct"]), 10),
                "delta_bp": round(float(r["Delta_bp"]), 8),
                "peer_delta_bp": None if peer != peer else round(float(peer), 8),
                "classification": r["Classification"],
            })

        def floor_of(v):
            return None if v is None or v != v else float(v)

        out[case] = {
            "funds": [t for t, _ in specs],
            "tolerance_bp": float(res.metadata["tolerance_bp"]),
            "union_tickers": int(res.metadata["union_tickers"]),
            "held_by_all": int(res.metadata["held_by_all"]),
            "membership": [
                {
                    "ticker": r["Ticker"],
                    "missing_from": r["MISSING_FROM"].split(", "),
                    "mean_among_holders": round(float(r["Mean_Weight_Pct_Among_Holders"]), 10),
                }
                for _, r in res.membership.iterrows()
            ],
            "by_fund": [
                {
                    "fund": r["Fund"],
                    "positions": int(r["Positions"]),
                    "basis": r["Weight_Basis"],
                    "resolution_floor_bp": floor_of(r["Resolution_Floor_bp"]),
                }
                for _, r in res.by_fund.iterrows()
            ],
            "rows": rows,
        }

    json.dump(out, sys.stdout, indent=2, default=str)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
