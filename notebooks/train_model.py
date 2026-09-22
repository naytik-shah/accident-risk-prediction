# %% [markdown]
# # Accident severity model — training
# Dataset: Kaggle "India Road Accident Dataset (Predictive Analysis)" — 3,000 rows.
# Maharashtra has only 89 rows (< ~100 threshold in TRD §2), so the model is
# trained on the full national set.
#
# Target: 3-class severity (Minor=Low, Serious=Medium, Fatal=High).
# Score:  risk_score = P(Medium)*50 + P(High)*100

# %%
import json
from pathlib import Path

import joblib
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_val_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

ROOT = Path.cwd() if (Path.cwd() / "accident_prediction_india.csv").exists() else Path.cwd().parent
df = pd.read_csv(ROOT / "accident_prediction_india.csv")
print(df.shape)
print("Maharashtra rows:", (df["State Name"] == "Maharashtra").sum())

# %% [markdown]
# ## Feature selection
# Only features the live app can actually supply per location are kept.
# Driver/vehicle fields (age, gender, licence, alcohol, vehicle type) are not
# knowable before an accident happens, so they are dropped.

# %%
RENAME = {
    "Weather Conditions": "weather_condition",
    "Lighting Conditions": "lighting",
    "Road Type": "road_type",
    "Road Condition": "road_condition",
    "Traffic Control Presence": "traffic_control",
    "Accident Location Details": "location_detail",
    "Speed Limit (km/h)": "speed_limit",
}
CATEGORICAL = ["weather_condition", "lighting", "road_type", "road_condition",
               "traffic_control", "location_detail"]
NUMERIC = ["speed_limit"]
FEATURES = CATEGORICAL + NUMERIC

data = df.rename(columns=RENAME)[FEATURES + ["Accident Severity"]].copy()
data["traffic_control"] = data["traffic_control"].fillna("None")
SEVERITY_TO_CLASS = {"Minor": "Low", "Serious": "Medium", "Fatal": "High"}
y = data["Accident Severity"].map(SEVERITY_TO_CLASS)
X = data[FEATURES]
print(y.value_counts())
for c in CATEGORICAL:
    print(c, sorted(X[c].unique()))

# %% [markdown]
# ## Signal check
# Severity is almost perfectly uniform across every weather category — the
# dataset carries very little weather→severity signal. Expect near-chance
# accuracy (~0.33). This is why the app applies a disclosed, rule-based
# live-conditions multiplier after /predict (see TRD §4a).

# %%
print(pd.crosstab(X["weather_condition"], y, normalize="index").round(3))

# %%
def make_pipeline(clf):
    pre = ColumnTransformer([
        ("cat", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL),
        ("num", StandardScaler(), NUMERIC),
    ])
    return Pipeline([("pre", pre), ("clf", clf)])

candidates = {
    "logreg": make_pipeline(LogisticRegression(max_iter=2000, C=0.5)),
    "random_forest": make_pipeline(RandomForestClassifier(
        n_estimators=300, max_depth=8, min_samples_leaf=10, random_state=42)),
}
cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
scores = {}
for name, pipe in candidates.items():
    s = cross_val_score(pipe, X, y, cv=cv, scoring="accuracy")
    scores[name] = float(s.mean())
    print(f"{name}: accuracy {s.mean():.3f} ± {s.std():.3f}  (chance ≈ 0.333)")

# %%
best_name = max(scores, key=scores.get)
model = candidates[best_name].fit(X, y)
print("Selected:", best_name, "classes:", list(model.classes_))

out_dir = ROOT / "ml-service"
joblib.dump(model, out_dir / "risk_model.pkl")
meta = {
    "model": best_name,
    "cv_accuracy": round(scores[best_name], 4),
    "trained_rows": int(len(X)),
    "features": FEATURES,
    "categorical": CATEGORICAL,
    "numeric": NUMERIC,
    "categories": {c: sorted(X[c].unique().tolist()) for c in CATEGORICAL},
    "classes": list(model.classes_),
    "score_formula": "P(Medium)*50 + P(High)*100",
}
(out_dir / "model_meta.json").write_text(json.dumps(meta, indent=2))
print(json.dumps(meta, indent=2))

# %% [markdown]
# ## Example prediction

# %%
sample = pd.DataFrame([{
    "weather_condition": "Rainy", "lighting": "Dark", "road_type": "State Highway",
    "road_condition": "Wet", "traffic_control": "None", "location_detail": "Curve",
    "speed_limit": 60,
}])
p = dict(zip(model.classes_, model.predict_proba(sample)[0]))
print(p, "→ risk_score", round(p["Medium"] * 50 + p["High"] * 100, 1))
