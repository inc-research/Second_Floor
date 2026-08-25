import json, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import oracle_mod as o

FX = "/home/iancarleton82/2f_stadium/fixtures"

CASES = {
  "three_fund": [("DOT","squash_dotted_style.csv"),("JND","squash_joined_style.csv"),("CCC","consensus_c_style.csv")],
  "clean_pair": [("CLN","clean_style.csv"),("STK","stacked_tables_style.csv")],
  "issuer_pair": [("ISHQ1","ishares_style_q1.csv"),("ISHQ2","ishares_style_q2.csv")],
}

out = {}
for case, specs in CASES.items():
    funds = [o.FundSpec(t, os.path.join(FX, f), name=t) for t, f in specs]
    try:
        res = o.build_consensus(funds)
    except Exception as e:
        out[case] = {"error": f"{type(e).__name__}: {e}"}
        continue
    prof = res.profile
    rows = []
    for _, r in prof.iterrows():
        if not r["Held"]:
            continue
        rows.append({
            "ticker": r["Ticker"], "fund": r["Fund"],
            "weight": round(float(r["Weight_Pct"]), 10),
            "mean": round(float(r["Mean_Weight_Pct"]), 10),
            "delta_bp": round(float(r["Delta_bp"]), 8),
            "peer_delta_bp": (None if r["Peer_Delta_bp"] != r["Peer_Delta_bp"]
                              else round(float(r["Peer_Delta_bp"]), 8)),
            "classification": r["Classification"],
        })
    out[case] = {
        "funds": [t for t, _ in specs],
        "tolerance_bp": float(res.metadata["tolerance_bp"]),
        "union_tickers": int(res.metadata["union_tickers"]),
        "held_by_all": int(res.metadata["held_by_all"]),
        "membership": [
            {"ticker": r["Ticker"], "missing_from": r["MISSING_FROM"].split(", "),
             "mean_among_holders": round(float(r["Mean_Weight_Pct_Among_Holders"]), 10)}
            for _, r in res.membership.iterrows()
        ],
        "by_fund": [
            {"fund": r["Fund"], "positions": int(r["Positions"]),
             "basis": r["Weight_Basis"],
             "resolution_floor_bp": (None if r["Resolution_Floor_bp"] is None
                                     or r["Resolution_Floor_bp"] != r["Resolution_Floor_bp"]
                                     else float(r["Resolution_Floor_bp"]))}
            for _, r in res.by_fund.iterrows()
        ],
        "rows": rows,
    }

print(json.dumps(out, indent=2, default=str))
