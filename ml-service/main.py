"""FastAPI model service — loads the trained models once and serves them. Stateless: features in,
score out. No DB access (TRD §1).

  POST /predict, /predict/batch          v1 severity model (statewide view, TRD §3)
  POST /predict/mmr, /predict/mmr/batch  v2 MMR hotspot model (TRD §13)
  GET  /mmr/meta                         the MMR model's evaluation, importances and history
"""
import json
from pathlib import Path
from typing import Literal

import joblib
import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

HERE = Path(__file__).parent
model = joblib.load(HERE / "risk_model.pkl")
meta = json.loads((HERE / "model_meta.json").read_text())
FEATURES = meta["features"]

# The MMR model is optional at start-up so the statewide view keeps working without it.
mmr_model, mmr_meta = None, None
if (HERE / "mmr_model.pkl").exists():
    mmr_model = joblib.load(HERE / "mmr_model.pkl")
    mmr_meta = json.loads((HERE / "mmr_model_meta.json").read_text())
    MMR_FEATURES = mmr_meta["features"]
    MMR_QUANTILES = np.array(mmr_meta["score"]["quantiles"])

app = FastAPI(title="Accident Risk Models", version="2.0")


class Features(BaseModel):
    # Order matches model_meta.json "features" field-for-field.
    weather_condition: Literal["Clear", "Foggy", "Hazy", "Rainy", "Stormy"]
    lighting: Literal["Dawn", "Dark", "Daylight", "Dusk"]
    road_type: Literal["National Highway", "State Highway", "Urban Road", "Village Road"]
    road_condition: Literal["Damaged", "Dry", "Under Construction", "Wet"]
    traffic_control: Literal["None", "Police Checkpost", "Signals", "Signs"]
    location_detail: Literal["Bridge", "Curve", "Intersection", "Straight Road"]
    speed_limit: float = Field(ge=0, le=200)


class Prediction(BaseModel):
    risk_score: float
    predicted_class: str
    class_probs: dict[str, float]


class MmrRows(BaseModel):
    """Cell feature rows in the order of mmr_model_meta.json "features"."""
    features: list[str]
    rows: list[list[float]]


class MmrPrediction(BaseModel):
    hotspot_prob: list[float]
    risk_score: list[float]


@app.get("/health")
def health():
    out = {"status": "ok", "model": meta["model"], "cv_accuracy": meta["cv_accuracy"], "features": FEATURES}
    if mmr_meta:
        best = mmr_meta["cv"]["results"][mmr_meta["model"]]
        out["mmr"] = {"model": mmr_meta["model"], "features": len(MMR_FEATURES), "positives": mmr_meta["positives"],
                      "pr_auc": best["pr_auc"][0], "roc_auc": best["roc_auc"][0], "base_rate": mmr_meta["base_rate"]}
    else:
        out["mmr"] = None
    return out


def _predict_rows(items: list[Features]) -> list[Prediction]:
    rows = pd.DataFrame([f.model_dump() for f in items])[FEATURES]
    out = []
    for p in model.predict_proba(rows):
        probs = dict(zip(model.classes_, p.tolist()))
        score = probs.get("Medium", 0) * 50 + probs.get("High", 0) * 100
        out.append(Prediction(
            risk_score=round(score, 2),
            predicted_class=max(probs, key=probs.get),
            class_probs={k: round(v, 4) for k, v in probs.items()},
        ))
    return out


@app.post("/predict", response_model=Prediction)
def predict(f: Features):
    return _predict_rows([f])[0]


@app.post("/predict/batch", response_model=list[Prediction])
def predict_batch(items: list[Features]):
    """Same model, many rows — used for the statewide weather grid."""
    return _predict_rows(items) if items else []


@app.post("/predict/mmr/batch", response_model=MmrPrediction)
def predict_mmr(body: MmrRows):
    """MMR hotspot model: calibrated hotspot probability and its percentile among all MMR road cells."""
    if mmr_model is None:
        raise HTTPException(503, "MMR model not trained yet (run npm run train:mmr)")
    if body.features != MMR_FEATURES:
        raise HTTPException(422, "feature list does not match mmr_model_meta.json")
    if not body.rows:
        return MmrPrediction(hotspot_prob=[], risk_score=[])
    X = pd.DataFrame(np.asarray(body.rows, dtype=float), columns=MMR_FEATURES)
    p = mmr_model.predict_proba(X)[:, 1]
    pct = np.interp(p, MMR_QUANTILES, np.linspace(0, 100, len(MMR_QUANTILES)))
    return MmrPrediction(hotspot_prob=[round(float(v), 6) for v in p], risk_score=[round(float(v), 1) for v in pct])


@app.post("/predict/mmr", response_model=MmrPrediction)
def predict_mmr_one(body: MmrRows):
    return predict_mmr(body)


@app.get("/mmr/meta")
def mmr_model_meta():
    if mmr_meta is None:
        raise HTTPException(503, "MMR model not trained yet")
    return {k: v for k, v in mmr_meta.items() if k != "score"}
