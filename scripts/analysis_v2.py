"""
Analysis v2 (docs/analysis-v2/README.md explains every output in plain language).
Run with the ml-service venv:   ml-service/.venv/bin/python scripts/analysis_v2.py [--skip-cv]

  2a  highway-only baseline vs the full model (same spatial cross-validation as notebooks/train_mmr_model.py)
  2b  colour split, old vs new, over a year of sampled hours and weather
  2c  sensitivity: every multiplier +-50%

Never retrains or overwrites the served MMR model: it only reads mmr_model.pkl and mmr_model_meta.json.
The scoring itself is NOT re-implemented here: scripts/analysis_v2_engine.mjs calls the real server code.
"""
import json
import subprocess
import sys
import urllib.request
import warnings
from pathlib import Path

import joblib
import matplotlib
import numpy as np
import pandas as pd
import sklearn
from scipy.stats import spearmanr
from sklearn.base import clone
from sklearn.calibration import CalibratedClassifierCV
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import FunctionTransformer, StandardScaler

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

warnings.filterwarnings("ignore")
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "analysis-v2"
OUT.mkdir(parents=True, exist_ok=True)
SEED = 42
YEAR = 2025
HOURS = [3, 8, 13, 18, 21]  # IST hours sampled on every day of the year
COLORS = ["#30d158", "#ffd60a", "#ff9f0a", "#ff453a"]
NAMES = ["green", "yellow", "orange", "red"]
BANDS_X = [1, 2, 4]  # road / live multiple edges: <1 green, 1-2 yellow, 2-4 orange, >=4 red

data = json.loads((ROOT / "server/data/mmr/cells.json").read_text())
meta, C = data["meta"], data["cells"]
mmeta = json.loads((ROOT / "ml-service/mmr_model_meta.json").read_text())
FEATURES = meta["features"]
X_all = pd.DataFrame(C["X"])[FEATURES]
y_all = np.array(C["label"])
exclude = np.array(C["exclude"]).astype(bool)
holdout = np.array(C["holdout"]).astype(bool)
lat, lng = np.array(C["lat"]), np.array(C["lng"])
BASE = mmeta["base_rate"]


def band_of(x):
    return np.digitize(x, BANDS_X)  # 0 green .. 3 red


# ---------------------------------------------------------------- road multiple per cell (read-only use of the served model)
model = joblib.load(ROOT / "ml-service/mmr_model.pkl")
probs = model.predict_proba(X_all[mmeta["features"]])[:, 1]
road = probs / BASE
q = np.array(mmeta["score"]["quantiles"])
risk_pct = np.interp(probs, q, np.linspace(0, 100, len(q)))
print(f"cells {len(road):,} · base rate {BASE:.5f} · road colours "
      + " / ".join(f"{np.mean(band_of(road) == k) * 100:.1f}%" for k in range(4)))


# ================================================================ 2a  highway-only baseline
def part_2a():
    HW = ["len_trunk", "len_motorway", "trunk_km"]
    train = ~exclude & ~holdout
    X, y = X_all[train][HW].reset_index(drop=True), y_all[train]
    BLOCK, OFFSETS = 0.045, [(0.0, 0.0), (0.015, 0.015), (0.03, 0.03)]
    blocks = lambda off: (np.floor((lat[train] + off[0]) / BLOCK).astype(int) * 1000
                          + np.floor((lng[train] + off[1]) / BLOCK).astype(int))
    sklearn.set_config(enable_metadata_routing=False)
    est = Pipeline([("log", FunctionTransformer(np.log1p)), ("scale", StandardScaler()),
                    ("clf", LogisticRegression(class_weight="balanced", max_iter=4000))])
    grid = [{"clf__C": c} for c in (0.002, 0.005, 0.015, 0.05, 0.15, 0.5)]  # the same grid as the full logreg

    def pick(Xf, yf, gf):
        cv, sc = StratifiedGroupKFold(n_splits=3, shuffle=True, random_state=SEED), []
        for p in grid:
            s = [average_precision_score(yf[va], clone(est).set_params(**p).fit(Xf.iloc[tr], yf[tr]).predict_proba(Xf.iloc[va])[:, 1])
                 for tr, va in cv.split(Xf, yf, gf) if yf[va].sum()]
            sc.append(np.mean(s))
        return grid[int(np.argmax(sc))]

    def metrics(yt, p):
        n10 = max(1, int(round(0.10 * len(p))))
        return {"roc_auc": roc_auc_score(yt, p), "pr_auc": average_precision_score(yt, p),
                "recall_top10": yt[np.argsort(-p)[:n10]].sum() / max(1, yt.sum())}

    rows = []
    for oi, off in enumerate(OFFSETS):
        g, oof = blocks(off), np.zeros(len(y))
        for tr, te in StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=SEED + oi).split(X, y, g):
            params = pick(X.iloc[tr], y[tr], g[tr])
            inner = list(StratifiedGroupKFold(n_splits=3, shuffle=True, random_state=SEED).split(X.iloc[tr], y[tr], g[tr]))
            cal = CalibratedClassifierCV(clone(est).set_params(**params), method="sigmoid", cv=inner).fit(X.iloc[tr], y[tr])
            oof[te] = cal.predict_proba(X.iloc[te])[:, 1]
        rows.append(metrics(y, oof))
        print(f"  highway-only offset {oi}: " + " · ".join(f"{k} {v:.3f}" for k, v in rows[-1].items()))
    full = mmeta["cv"]["results"][mmeta["model"]]
    out = []
    for name, get in (("Highway-only (len_trunk, len_motorway, trunk_km)", lambda k: (np.mean([r[k] for r in rows]), np.std([r[k] for r in rows]))),
                      (f"Full model ({mmeta['model']}, {len(FEATURES)} road features)", lambda k: tuple(full[k]))):
        out.append({"model": name, **{f"{k}": round(get(k)[0], 4) for k in ("roc_auc", "pr_auc", "recall_top10")},
                    **{f"{k}_sd": round(get(k)[1], 4) for k in ("roc_auc", "pr_auc", "recall_top10")}})
    df = pd.DataFrame(out)
    df.to_csv(OUT / "highway_baseline.csv", index=False)
    print(df.to_string(index=False))
    fig, ax = plt.subplots(1, 3, figsize=(10, 3.4))
    for a, (k, t) in zip(ax, (("roc_auc", "ROC-AUC"), ("pr_auc", "PR-AUC"), ("recall_top10", "Recall in top 10%"))):
        a.bar(["Highway-only", "Full model"], df[k], yerr=df[f"{k}_sd"], color=["#8e8e93", "#0a84ff"], capsize=3)
        a.set_title(t, fontsize=11)
        for i, v in enumerate(df[k]):
            a.text(i, v / 2, f"{v:.2f}", ha="center", color="white", fontsize=11, fontweight="bold")
        a.spines[["top", "right"]].set_visible(False)
    fig.suptitle("Spatial cross-validation: how well each model ranks black-spot roads", fontsize=11)
    fig.tight_layout()
    fig.savefig(OUT / "highway_baseline.png", dpi=150)
    plt.close(fig)


# ================================================================ weather + the real scoring code
def weather_samples():
    cache = OUT / f"openmeteo_mumbai_{YEAR}.json"
    if not cache.exists():
        url = ("https://archive-api.open-meteo.com/v1/archive?latitude=19.07&longitude=72.88"
               f"&start_date={YEAR}-01-01&end_date={YEAR}-12-31&hourly=precipitation,weather_code,wind_gusts_10m,is_day"
               "&timezone=Asia%2FKolkata")
        cache.write_bytes(urllib.request.urlopen(url, timeout=60).read())
    h = json.loads(cache.read_text())["hourly"]
    samples = []
    for i, t in enumerate(h["time"]):
        hour = int(t[11:13])
        if hour not in HOURS:
            continue
        code = h["weather_code"][i]
        samples.append({"ts": int(pd.Timestamp(t + "+05:30").timestamp() * 1000), "date": t[:10], "hour": hour,
                        "w": {"precipitationRate": h["precipitation"][i] or 0,
                              "rainLast3h": sum((h["precipitation"][j] or 0) for j in range(max(0, i - 3), i)),
                              # The archive has no visibility, so fog is taken from the WMO fog codes (45, 48).
                              "visibility": 500 if code in (45, 48) else 10000, "weatherCode": code,
                              "windGusts": h["wind_gusts_10m"][i] or 0, "lighting": "Day" if h["is_day"][i] else "Dark"}})
    return samples


def run_engine(samples):
    payload = json.dumps({"risk": [round(float(v), 1) for v in risk_pct], "samples": [{"ts": s["ts"], "w": s["w"]} for s in samples]})
    r = subprocess.run(["node", str(ROOT / "scripts/analysis_v2_engine.mjs")], input=payload, capture_output=True, text=True, check=True)
    return json.loads(r.stdout)["samples"]


# ================================================================ 2b  colour split
def part_2b(samples, eng):
    month = np.array([int(s["date"][5:7]) for s in samples])
    monsoon = (month >= 6) & (month <= 9)
    legacy = np.array([e["legacy"] for e in eng], dtype=float)
    legacy = legacy / legacy.sum(1, keepdims=True) * 100
    tw = np.array([e["timeX"] * e["weatherX"] for e in eng])
    live = np.array([np.bincount(band_of(road * f), minlength=4) for f in tw], dtype=float)
    live = live / live.sum(1, keepdims=True) * 100
    static = np.bincount(band_of(road), minlength=4) / len(road) * 100
    sets = {"all year": np.ones(len(samples), bool), "monsoon (Jun-Sep)": monsoon, "rest of year (mostly dry)": ~monsoon}
    rows = []
    for nm, m in sets.items():
        rows.append({"system": "Old: 0-100 score, whole map", "when": nm, **{f"{NAMES[k]}_%": round(legacy[m, k].mean(), 1) for k in range(4)},
                     "red_% min": round(legacy[m, 3].min(), 1), "red_% max": round(legacy[m, 3].max(), 1), "samples": int(m.sum())})
    rows.append({"system": "New: map colour (road only)", "when": "always (does not change)", **{f"{NAMES[k]}_%": round(static[k], 1) for k in range(4)},
                 "red_% min": round(static[3], 1), "red_% max": round(static[3], 1), "samples": len(samples)})
    for nm, m in sets.items():
        rows.append({"system": "New: live colour (road x time x weather)", "when": nm, **{f"{NAMES[k]}_%": round(live[m, k].mean(), 1) for k in range(4)},
                     "red_% min": round(live[m, 3].min(), 1), "red_% max": round(live[m, 3].max(), 1), "samples": int(m.sum())})
    df = pd.DataFrame(rows)
    df.to_csv(OUT / "colour_split.csv", index=False)
    print(df.to_string(index=False))
    # per-sample table too (one row per sampled hour), for the curious
    pd.DataFrame({"date": [s["date"] for s in samples], "hour_ist": [s["hour"] for s in samples],
                  "rain_mm_h": [s["w"]["precipitationRate"] for s in samples], "time_x": [e["timeX"] for e in eng],
                  "weather_x": [e["weatherX"] for e in eng], "weather_label": [e["weatherLabel"] for e in eng],
                  **{f"old_{NAMES[k]}_%": legacy[:, k].round(2) for k in range(4)},
                  **{f"live_{NAMES[k]}_%": live[:, k].round(2) for k in range(4)}}).to_csv(OUT / "colour_split_by_hour.csv", index=False)
    fig, ax = plt.subplots(figsize=(10, 4.2))
    labels, vals = [], []
    for nm in sets:
        m = sets[nm]
        labels.append(f"Old score\n{nm}"); vals.append(legacy[m].mean(0))
    labels.append("New map colour\n(road only)"); vals.append(static)
    for nm in sets:
        labels.append(f"New live colour\n{nm}"); vals.append(live[sets[nm]].mean(0))
    vals = np.array(vals)
    left = np.zeros(len(vals))
    for k in range(4):
        ax.barh(range(len(vals)), vals[:, k], left=left, color=COLORS[k], label=NAMES[k])
        for i, v in enumerate(vals[:, k]):
            if v >= 3:
                ax.text(left[i] + v / 2, i, f"{v:.0f}%", ha="center", va="center", fontsize=8)
        left += vals[:, k]
    ax.set_yticks(range(len(vals)), labels, fontsize=8)
    ax.invert_yaxis()
    ax.set_xlabel("share of the 13,642 road stretches")
    ax.legend(ncol=4, loc="lower center", bbox_to_anchor=(0.5, 1.0), frameon=False)
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(OUT / "colour_split.png", dpi=150)
    plt.close(fig)
    return tw


# ================================================================ 2c  sensitivity
def part_2c(samples, eng):
    rng = np.random.default_rng(SEED)
    cells = np.arange(0, len(road), 7)  # every 7th road stretch keeps the pooled ranking fast
    r = road[cells]
    n, m = len(samples), len(cells)
    tx = np.array([e["timeX"] for e in eng])[:, None]
    wx = np.array([e["weatherX"] for e in eng])[:, None]
    # WHAT-IF only: we hold no traffic or report history, so these are drawn from stated shares, not measured.
    trx = rng.choice([1.0, 1.2, 1.6, 1.8], size=(n, m), p=[0.80, 0.12, 0.06, 0.02])
    rpx = np.where(rng.random((n, m)) < 0.005, 1.5, 1.0)
    parts = {"time": np.broadcast_to(tx, (n, m)), "weather": np.broadcast_to(wx, (n, m)), "traffic": trx, "reports": rpx}
    live = lambda p: r[None, :] * p["time"] * p["weather"] * p["traffic"] * p["reports"]
    base = live(parts)
    base_band = band_of(base)
    hours = rng.choice(n, size=min(200, n), replace=False)
    rows = []
    for name in parts:
        for pct in (-50, 50):
            f = 1 + pct / 100
            p2 = dict(parts)
            p2[name] = 1 + f * (parts[name] - 1)  # scale the multiplier's EFFECT: x1.6 at -50% becomes x1.3
            new = live(p2)
            pooled = spearmanr(base.ravel(), new.ravel()).statistic
            within = np.mean([spearmanr(base[i], new[i]).statistic for i in hours])
            rows.append({"multiplier": name, "change": f"{pct:+d}%", "spearman_all_road_hours": round(pooled, 4),
                         "spearman_within_one_hour": round(float(within), 4),
                         "roads_changing_colour_%": round(float(np.mean(band_of(new) != base_band) * 100), 2)})
    df = pd.DataFrame(rows)
    df.to_csv(OUT / "sensitivity.csv", index=False)
    print(df.to_string(index=False))
    fig, ax = plt.subplots(1, 2, figsize=(10, 3.6))
    x = np.arange(4)
    for a, col, t in zip(ax, ("spearman_all_road_hours", "roads_changing_colour_%"), ("Rank agreement with baseline (1.0 = same order)", "Road-hours that change live colour (%)")):
        for j, pct in enumerate(("-50%", "+50%")):
            s = df[df.change == pct]
            a.bar(x + (j - 0.5) * 0.38, s[col], 0.38, label=pct, color=["#5ac8fa", "#ff9f0a"][j])
        a.set_xticks(x, list(parts), fontsize=9)
        a.set_title(t, fontsize=10)
        a.spines[["top", "right"]].set_visible(False)
    ax[0].set_ylim(0.9, 1.001)
    ax[0].legend(frameon=False)
    fig.tight_layout()
    fig.savefig(OUT / "sensitivity.png", dpi=150)
    plt.close(fig)


if __name__ == "__main__":
    if "--skip-cv" not in sys.argv:
        print("2a highway-only baseline (spatial CV) ...")
        part_2a()
    print("weather + scoring over a year of sampled hours ...")
    S = weather_samples()
    E = run_engine(S)
    print(f"{len(S)} sampled hours")
    print("2b colour split")
    part_2b(S, E)
    print("2c sensitivity")
    part_2c(S, E)
