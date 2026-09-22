"""FastAPI model service — loads the trained pipeline once, exposes POST /predict.

Stateless: features in, score out. No DB access (TRD §1).
"""
import json
from pathlib import Path
from typing import Literal

import joblib
import pandas as pd
from fastapi import FastAPI
from pydantic import BaseModel, Field

HERE = Path(__file__).parent
model = joblib.load(HERE / "risk_model.pkl")
meta = json.loads((HERE / "model_meta.json").read_text())
FEATURES = meta["features"]

app = FastAPI(title="Accident Risk Model", version="1.0")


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


@app.get("/health")
def health():
    return {"status": "ok", "model": meta["model"], "cv_accuracy": meta["cv_accuracy"],
            "features": FEATURES}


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
