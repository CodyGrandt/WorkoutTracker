"""FastAPI inference microservice: MLP regressor + MLP classifier behind POST /predict."""
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

import joblib
import pandas as pd
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, model_validator

from features import HISTORY_LEN, NO_SESSION_DAYS_AGO, history_columns

MODELS_DIR = Path(__file__).parent / "models"
CLASS_LABELS = {0: "Under-Stimulated", 1: "Optimal Hypertrophy", 2: "Excessive Fatigue / Junk Volume"}


# Bounds follow the training domain (OpenPowerlifting filter + simulator ranges) so the MLP is
# never asked to extrapolate far outside the data it was fit on.
MAX_RELATIVE_VOLUME = 50.0  # session volume / 1RM; training max is ~46


class PriorSession(BaseModel):
    days_ago: int = Field(ge=1, le=int(NO_SESSION_DAYS_AGO), description="days before the current session")
    session_volume_kg: float = Field(gt=0, le=10000)
    mean_rpe: float = Field(ge=6.0, le=10.0)


class WorkoutPayload(BaseModel):
    bodyweight_kg: float = Field(ge=40, le=200)
    age: float = Field(ge=16, le=80)
    sex_binary: Literal[0, 1] = Field(description="1 = male, 0 = female")
    bench_1rm_baseline: float = Field(ge=20, le=330)
    session_volume_kg: float = Field(gt=0, le=10000)
    mean_rpe: float = Field(ge=6.0, le=10.0)
    fatigue_drop_off: float = Field(ge=0, le=100, description="% rep drop, set 1 to final set")
    load_kg: float = Field(ge=1, le=330, description="working weight used in the current session")
    days_until_next: int = Field(ge=1, le=7, description="planned rest before the next bench session")
    history: list[PriorSession] = Field(default_factory=list, max_length=HISTORY_LEN,
                                        description="up to 3 earlier sessions; empty for a new lifter")

    @model_validator(mode="after")
    def volume_within_training_domain(self) -> "WorkoutPayload":
        if self.session_volume_kg / self.bench_1rm_baseline > MAX_RELATIVE_VOLUME:
            raise ValueError(
                f"session_volume_kg must be at most {MAX_RELATIVE_VOLUME:g} x bench_1rm_baseline"
            )
        return self


class ClassProbability(BaseModel):
    volume_class_id: int
    volume_class_label: str
    probability: float


class PredictResponse(BaseModel):
    prescribed_load_kg: float
    volume_class_id: int
    volume_class_label: str
    class_probabilities: list[ClassProbability]
    inference_time_ms: float


class HealthResponse(BaseModel):
    status: Literal["ok"]
    models_loaded: bool


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.scaler = joblib.load(MODELS_DIR / "scaler.pkl")
    app.state.regressor = joblib.load(MODELS_DIR / "mlp_regressor.pkl")
    app.state.classifier = joblib.load(MODELS_DIR / "mlp_classifier.pkl")
    yield


app = FastAPI(title="Inference Microservice", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1):\d+",  # any local dev port
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", response_model=HealthResponse)
async def health(request: Request) -> HealthResponse:
    return HealthResponse(status="ok", models_loaded=hasattr(request.app.state, "regressor"))


@app.post("/predict", response_model=PredictResponse)
async def predict(payload: WorkoutPayload, request: Request) -> PredictResponse:
    start = time.perf_counter()
    scaler = request.app.state.scaler
    features = payload.model_dump(exclude={"history"})
    features |= history_columns([(h.days_ago, h.session_volume_kg, h.mean_rpe) for h in payload.history])
    # Column order comes from the fitted scaler, guaranteeing it matches training.
    row = pd.DataFrame([features])[scaler.feature_names_in_]
    x = scaler.transform(row)
    load = float(request.app.state.regressor.predict(x)[0])
    classifier = request.app.state.classifier
    probabilities = classifier.predict_proba(x)[0]
    class_id = int(classifier.classes_[probabilities.argmax()])
    return PredictResponse(
        prescribed_load_kg=round(load, 2),
        volume_class_id=class_id,
        volume_class_label=CLASS_LABELS[class_id],
        class_probabilities=[
            ClassProbability(volume_class_id=int(c), volume_class_label=CLASS_LABELS[int(c)], probability=round(float(p), 4))
            for c, p in zip(classifier.classes_, probabilities)
        ],
        inference_time_ms=round((time.perf_counter() - start) * 1000, 3),
    )
