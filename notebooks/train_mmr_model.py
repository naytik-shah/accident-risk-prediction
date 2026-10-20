# %% [markdown]
# # MMR hotspot model — training and honest evaluation
#
# **Question:** is this ~500 m stretch of road the kind of place where serious crashes concentrate?
#
# * **Cells:** ~500 m squares over the Mumbai Metropolitan Region that contain road (`server/data/mmr/cells.json`,
#   built by `server/data/mmr/build_cells.py`).
# * **Labels:** a cell is positive when an official, exactly located black spot (Highway Traffic Police,
#   *Black Spot 2021-2023*) falls in it. Black spots with only an approximate location are excluded.
# * **Features:** ~37 road features from OpenStreetMap (road class, lanes, speed limits, junctions, signals,
#   crossings, bus stops, shops, land use, distance to highways and stations, slope) — no weather, traffic or time.
# * **Evaluation:** spatial cross-validation only. Cells are grouped into ~5 km blocks and whole blocks are held out,
#   so the model can't score well by memorising its neighbours. Hyper-parameters are tuned inside the training folds.
# * **Independent check:** Mumbai Traffic Police high-risk junctions that are *not* on the black-spot list never enter
#   training; we report where the model ranks them.
#
# See `docs/TRD.md` §13.

# %%
import json
import time
import warnings
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.base import clone
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.inspection import partial_dependence, permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import FunctionTransformer, PolynomialFeatures, StandardScaler

warnings.filterwarnings("ignore", category=UserWarning)
ROOT = Path.cwd() if (Path.cwd() / "server").exists() else Path.cwd().parent
CELLS = ROOT / "server" / "data" / "mmr" / "cells.json"
OUT = ROOT / "ml-service"
SEED = 42
# Round settings come from the environment so rounds can be scripted: MMR_NOTE (history entry), MMR_CANDIDATES
# (comma list; default the three main ones), MMR_BUFFER (label buffer), MMR_WEIGHTS (1 = weight black spots by deaths),
# MMR_FORCE (1 = keep the model regardless). The defaults are the served configuration (round 5 in the history).
import os
import re
ROUND_NOTE = re.sub(r"^Round \d+:\s*", "", os.environ.get("MMR_NOTE", "Full run with the default configuration"))  # the history numbers rounds itself
ONLY = [c for c in os.environ.get("MMR_CANDIDATES", "").split(",") if c]
USE_WEIGHTS = os.environ.get("MMR_WEIGHTS", "0") == "1"

# %%
data = json.loads(CELLS.read_text())
meta, C = data["meta"], data["cells"]
FEATURES = meta["features"]
X_all = pd.DataFrame(C["X"])[FEATURES]
y_all = np.array(C["label"])
w_all = np.array(C["weight"], dtype=float)
exclude = np.array(C["exclude"]).astype(bool)
holdout = np.array(C["holdout"]).astype(bool)
lat, lng = np.array(C["lat"]), np.array(C["lng"])
unit = np.array(C["unit"])
# Black-spot coordinates are good to a few hundred metres, so the 8 cells around a black spot are
# ambiguous: they may hold the real spot. LABEL_BUFFER = 1 keeps them out of the negatives.
LABEL_BUFFER = int(os.environ.get("MMR_BUFFER", "0"))
ids = np.array(C["id"])
if LABEL_BUFFER:
    ncols = meta["nCols"]
    pos_ids = set(ids[y_all == 1].tolist())
    near = {p + dr * ncols + dc for p in pos_ids for dr in range(-LABEL_BUFFER, LABEL_BUFFER + 1)
            for dc in range(-LABEL_BUFFER, LABEL_BUFFER + 1)} - pos_ids
    ambiguous = np.isin(ids, list(near)) & (y_all == 0)
else:
    ambiguous = np.zeros(len(ids), dtype=bool)
# Evaluation always covers every non-excluded, non-holdout cell (the same set every round, so rounds
# compare fairly); `fit_ok` marks the rows models may train on.
train = ~exclude & ~holdout
X, y, w = X_all[train].reset_index(drop=True), y_all[train], w_all[train]
fit_ok = ~ambiguous[train]
print(f"ambiguous neighbours left out of model fitting (still scored as negatives): {ambiguous.sum()}")
print(f"cells {len(y_all):,} · training {train.sum():,} · positives {y.sum()} ({y.mean():.2%}) · "
      f"excluded {exclude.sum()} · holdout {holdout.sum()}")

# %% [markdown]
# ## Spatial blocks
# ~5 km blocks; three offsets of the block grid so the result doesn't hinge on one way of cutting the map.

# %%
BLOCK = 0.045
OFFSETS = [(0.0, 0.0), (0.015, 0.015), (0.03, 0.03)]


def blocks(off):
    b = np.floor((lat[train] + off[0]) / BLOCK).astype(int) * 1000 + np.floor((lng[train] + off[1]) / BLOCK).astype(int)
    return b


def sample_weight(yv, wv):
    # Positives weighted by deaths (1 + deaths 2021-23), rescaled so the mean positive weight is 1.
    sw = np.ones(len(yv))
    pos = yv == 1
    if USE_WEIGHTS and pos.any():
        sw[pos] = wv[pos] / wv[pos].mean()
    return sw


# %% [markdown]
# ## Candidates
# Logistic regression (on log-scaled features) is the simple baseline; random forest and histogram gradient
# boosting can capture interactions (e.g. a junction *on* a highway). All are class-weighted for the rare positives.

# %%
# Metadata routing lets sample weights reach the classifier inside the pipeline and inside calibration.
sklearn.set_config(enable_metadata_routing=True)
log1p = FunctionTransformer(np.log1p, feature_names_out="one-to-one")
CANDIDATES = {
    "logreg": (Pipeline([("log", log1p), ("scale", StandardScaler().set_fit_request(sample_weight=False)),
                         ("clf", LogisticRegression(class_weight="balanced", max_iter=4000)
                          .set_fit_request(sample_weight=True))]),
               [{"clf__C": c} for c in (0.002, 0.005, 0.015, 0.05, 0.15, 0.5)]),
    # Pairwise interactions (e.g. junctions x bus stops) on top of the log-scaled features, very strongly regularised.
    "logreg_inter": (Pipeline([("log", log1p), ("scale", StandardScaler().set_fit_request(sample_weight=False)),
                               ("poly", PolynomialFeatures(2, interaction_only=True, include_bias=False)),
                               ("scale2", StandardScaler().set_fit_request(sample_weight=False)),
                               ("clf", LogisticRegression(class_weight="balanced", max_iter=3000)
                                .set_fit_request(sample_weight=True))]),
                     [{"clf__C": c} for c in (0.00005, 0.0002, 0.001)]),
    "random_forest": (RandomForestClassifier(n_estimators=300, max_features="sqrt", class_weight="balanced_subsample",
                                             n_jobs=-1, random_state=SEED).set_fit_request(sample_weight=True),
                      [{"min_samples_leaf": m} for m in (3, 15)]),
    "gradient_boosting": (HistGradientBoostingClassifier(learning_rate=0.05, max_iter=250, class_weight="balanced",
                                                         random_state=SEED).set_fit_request(sample_weight=True),
                          [{"max_leaf_nodes": m, "l2_regularization": l} for m in (8, 24) for l in (1.0,)]),
}


if ONLY:
    CANDIDATES = {k: v for k, v in CANDIDATES.items() if k in ONLY}
else:
    CANDIDATES.pop("logreg_inter", None)  # exploratory; enable with MMR_CANDIDATES=logreg_inter


def fit(est, params, Xf, yf, wf):
    return clone(est).set_params(**params).fit(Xf, yf, sample_weight=sample_weight(yf, wf))


def inner_select(est, grid, Xf, yf, wf, gf):
    """Pick hyper-parameters by mean PR-AUC over inner spatial folds (training data only)."""
    if len(grid) == 1:
        return grid[0]
    cv = StratifiedGroupKFold(n_splits=3, shuffle=True, random_state=SEED)
    scores = []
    for params in grid:
        s = []
        for tr, va in cv.split(Xf, yf, gf):
            if yf[va].sum() == 0:
                continue
            m = fit(est, params, Xf.iloc[tr], yf[tr], wf[tr])
            s.append(average_precision_score(yf[va], m.predict_proba(Xf.iloc[va])[:, 1]))
        scores.append(np.mean(s))
    return grid[int(np.argmax(scores))]


def ranking_metrics(yt, p):
    order = np.argsort(-p)
    n10 = max(1, int(round(0.10 * len(p))))
    k = int(yt.sum())
    return {
        "roc_auc": roc_auc_score(yt, p),
        "pr_auc": average_precision_score(yt, p),
        "recall_top10": yt[order[:n10]].sum() / max(1, yt.sum()),
        "precision_at_k": yt[order[:k]].sum() / max(1, k),
    }


# %% [markdown]
# ## Nested spatial cross-validation
# Outer: 5 spatial folds × 3 block offsets. Inner: 3 spatial folds on the training part to tune, then a
# calibrated (sigmoid, inner spatial folds) model is fitted and scored on the untouched outer fold.

# %%
t0 = time.time()
results, oof_store = {}, {}
for name, (est, grid) in CANDIDATES.items():
    per_offset = []
    for oi, off in enumerate(OFFSETS):
        g = blocks(off)
        outer = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=SEED + oi)
        oof = np.zeros(len(y))
        chosen = []
        for tr, te in outer.split(X, y, g):
            tr = tr[fit_ok[tr]]  # fit without the ambiguous neighbours; score every test cell
            params = inner_select(est, grid, X.iloc[tr], y[tr], w[tr], g[tr])
            chosen.append(params)
            inner = list(StratifiedGroupKFold(n_splits=3, shuffle=True, random_state=SEED).split(X.iloc[tr], y[tr], g[tr]))
            cal = CalibratedClassifierCV(clone(est).set_params(**params), method="sigmoid", cv=inner)
            cal.fit(X.iloc[tr], y[tr], sample_weight=sample_weight(y[tr], w[tr]))
            oof[te] = cal.predict_proba(X.iloc[te])[:, 1]
        m = ranking_metrics(y, oof)
        m["brier"] = brier_score_loss(y, oof)
        m["params"] = chosen
        per_offset.append(m)
        if oi == 0:
            oof_store[name] = oof
        print(f"{name:18} offset {oi}: ROC-AUC {m['roc_auc']:.3f} · PR-AUC {m['pr_auc']:.3f} · "
              f"top-10% recall {m['recall_top10']:.2f} · P@k {m['precision_at_k']:.2f} · Brier {m['brier']:.4f}")
        # Harder: among main-road cells only (secondary road or bigger) — does it do more than
        # "black spots are on main roads"?
        main = X["top_class"].values >= 2
        mm = ranking_metrics(y[main], oof[main])
        per_offset[-1].update({f"main_{k}": v for k, v in mm.items()})
        per_offset[-1]["main_base_rate"] = float(y[main].mean())
        print(f"{'':18} main roads only ({main.sum()} cells, base {y[main].mean():.3f}): ROC-AUC {mm['roc_auc']:.3f} · "
              f"PR-AUC {mm['pr_auc']:.3f} · top-10% recall {mm['recall_top10']:.2f}")
    summary = {k: (float(np.mean([p[k] for p in per_offset])), float(np.std([p[k] for p in per_offset])))
               for k in ("roc_auc", "pr_auc", "recall_top10", "precision_at_k", "brier", "main_roc_auc", "main_pr_auc",
                         "main_recall_top10", "main_base_rate")}
    summary["params"] = [p["params"] for p in per_offset]
    results[name] = summary
print(f"nested CV took {time.time() - t0:.0f}s · base rate (PR-AUC of a coin flip) {y.mean():.4f}")

# %%
table = pd.DataFrame({n: {k: f"{v[0]:.3f} ± {v[1]:.3f}" for k, v in r.items() if k != "params"} for n, r in results.items()}).T
table

# %%
best = max(results, key=lambda n: results[n]["pr_auc"][0])
print("Selected:", best)

# %% [markdown]
# ## Harder check: leave one police unit out
# Train on every other police unit, test on the one left out — can the model find black spots in a
# part of MMR it has never seen?

# %%
est, grid = CANDIDATES[best]
units_train = unit[train]
louo = {}
for u in sorted(set(units_train)):
    te = units_train == u
    if y[te].sum() < 5:
        continue
    ok = ~te & fit_ok
    params = inner_select(est, grid, X[ok], y[ok], w[ok], blocks(OFFSETS[0])[ok])
    m = fit(est, params, X[ok], y[ok], w[ok])
    p = m.predict_proba(X[te])[:, 1]
    louo[u] = {**{k: float(v) for k, v in ranking_metrics(y[te], p).items()}, "positives": int(y[te].sum()),
               "cells": int(te.sum())}
    print(f"{u:12} positives {y[te].sum():3} · ROC-AUC {louo[u]['roc_auc']:.3f} · PR-AUC {louo[u]['pr_auc']:.3f} · "
          f"top-10% recall {louo[u]['recall_top10']:.2f}")

# %% [markdown]
# ## Final model
# Hyper-parameters chosen by spatial CV on all training cells, then a calibrated model (sigmoid, spatial folds)
# fitted on all of them.

# %%
g0 = blocks(OFFSETS[0])
Xf, yf, wf, gf = X[fit_ok], y[fit_ok], w[fit_ok], g0[fit_ok]
params = inner_select(est, grid, Xf, yf, wf, gf)
splits = list(StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=SEED).split(Xf, yf, gf))
final = CalibratedClassifierCV(clone(est).set_params(**params), method="sigmoid", cv=splits)
final.fit(Xf, yf, sample_weight=sample_weight(yf, wf))
p_all = final.predict_proba(X_all)[:, 1]
quantiles = np.quantile(p_all, np.linspace(0, 1, 201)).tolist()
print("params:", params)

# %% [markdown]
# ## Independent check: Mumbai Traffic Police junctions the model never saw
# Percentile = share of MMR road cells the model ranks *below* the junction's cell (100 = riskiest).

# %%
pct = (np.searchsorted(np.sort(p_all), p_all, side="right") / len(p_all)) * 100
hold_pct = pct[holdout]
hold = {
    "n": int(holdout.sum()),
    "median_percentile": float(np.median(hold_pct)) if holdout.any() else None,
    "share_top10": float((hold_pct >= 90).mean()) if holdout.any() else None,
    "share_top20": float((hold_pct >= 80).mean()) if holdout.any() else None,
    "percentiles": [round(float(v), 1) for v in sorted(hold_pct)],
}
print(hold)

# %% [markdown]
# ## What the model learned
# Permutation importance on held-out spatial folds (drop in PR-AUC when a feature is shuffled), and partial
# dependence for the strongest features.

# %%
imp = np.zeros(len(FEATURES))
for tr, te in StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=SEED).split(X, y, g0):
    tr = tr[fit_ok[tr]]
    m = fit(est, params, X.iloc[tr], y[tr], w[tr])
    r = permutation_importance(m, X.iloc[te], y[te], scoring="average_precision", n_repeats=5, random_state=SEED, n_jobs=-1)
    imp += r.importances_mean / 5
importance = sorted(({"feature": f, "importance": float(v), "desc": meta["featureDesc"][f]} for f, v in zip(FEATURES, imp)),
                    key=lambda d: -d["importance"])
pd.DataFrame(importance).head(15)

# %%
base_model = fit(est, params, Xf, yf, wf)
pdp = []
for d in importance[:6]:
    f = d["feature"]
    r = partial_dependence(base_model, X, [f], kind="average", grid_resolution=20,
                           percentiles=(0.02, 0.98))
    pdp.append({"feature": f, "desc": d["desc"], "x": [float(v) for v in r["grid_values"][0]],
                "y": [float(v) for v in r["average"][0]]})

# %%
oof = oof_store[best]
order = np.argsort(-oof)
lift = [{"cells_pct": q, "blackspots_pct": float(y[order[:max(1, int(len(y) * q / 100))]].sum() / y.sum() * 100)}
        for q in (1, 2, 5, 10, 15, 20, 30, 40, 50, 75, 100)]
lift

# %% [markdown]
# ## Save

# %% [markdown]
# A round's model replaces the served one only if its held-out PR-AUC is higher AND it generalises to unseen
# police units no worse (leave-one-unit-out ROC-AUC within 0.01): a tiny PR-AUC gain from a model that is
# less robust is not an improvement. FORCE overrides. Every round is logged in the history either way.

# %%
FORCE = os.environ.get("MMR_FORCE", "0") == "1"
meta_path = OUT / "mmr_model_meta.json"
previous = json.loads(meta_path.read_text()) if meta_path.exists() else {}
history = previous.get("history", [])
prev_best = max((h["pr_auc"] for h in history if h.get("kept", True)), default=-1)
louo_mean = float(np.mean([v["roc_auc"] for v in louo.values()])) if louo else None
prev_louo = float(np.mean([v["roc_auc"] for v in previous.get("leave_one_unit_out", {}).values()] or [0]))
better = results[best]["pr_auc"][0] > prev_best
robust = louo_mean is None or louo_mean >= prev_louo - 0.01
keep = FORCE or (better and robust)
round_entry = {"kept": keep, "round": len(history) + 1, "date": time.strftime("%Y-%m-%d %H:%M"), "note": ROUND_NOTE, "model": best,
               "pr_auc": results[best]["pr_auc"][0], "roc_auc": results[best]["roc_auc"][0],
               "recall_top10": results[best]["recall_top10"][0],
               "main_pr_auc": results[best].get("main_pr_auc", (None,))[0],
               "main_roc_auc": results[best].get("main_roc_auc", (None,))[0],
               "holdout_median_percentile": hold["median_percentile"], "louo_mean_roc": louo_mean}
history.append(round_entry)
if not keep:
    why = "PR-AUC not higher than the best so far" if not better else f"less robust on unseen police units (leave-one-unit-out ROC-AUC {louo_mean:.3f} vs {prev_louo:.3f})"
    history[-1]["reason"] = why
    previous["history"] = history
    meta_path.write_text(json.dumps(previous, indent=1))
    print(f"NOT kept: {why} (PR-AUC {results[best]['pr_auc'][0]:.3f} vs best {prev_best:.3f}); served model unchanged")
else:
    joblib.dump(final, OUT / "mmr_model.pkl")
    out = {
        "model": best,
        "params": {k: (v if isinstance(v, (int, float, str)) else str(v)) for k, v in params.items()},
        "features": FEATURES,
        "featureDesc": meta["featureDesc"],
        "trained_cells": int(len(y)), "positives": int(y.sum()), "base_rate": float(y.mean()),
        "excluded_cells": int(exclude.sum()), "holdout_cells": int(holdout.sum()),
        "label_buffer": LABEL_BUFFER, "ambiguous_cells": int(ambiguous.sum()),
        "cv": {"scheme": "nested StratifiedGroupKFold, 5 outer x 3 block offsets, 3 inner; ~5 km blocks",
               "results": {n: {k: v for k, v in r.items() if k != "params"} for n, r in results.items()}},
        "leave_one_unit_out": louo,
        "holdout_check": hold,
        "importance": importance,
        "partial_dependence": pdp,
        "lift": lift,
        "score": {"risk_score": "percentile of hotspot_prob among all MMR road cells (0-100)", "quantiles": quantiles},
        "data": {"cells": str(CELLS.relative_to(ROOT)), "built": meta["built"], "sources": meta["sources"]},
        "history": history,
    }
    meta_path.write_text(json.dumps(out, indent=1))
    print(f"saved {best}: PR-AUC {results[best]['pr_auc'][0]:.3f} (base {y.mean():.4f}), "
          f"ROC-AUC {results[best]['roc_auc'][0]:.3f}, top-10% recall {results[best]['recall_top10'][0]:.2f}")
