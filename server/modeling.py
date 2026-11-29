"""Data loading, lifter-grouped splitting, MLP fitting and metrics shared by train_pipeline.py and experiments.py."""
import copy
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import log_loss, mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import GroupShuffleSplit

from features import add_history_features
from simulate import score_session, simulate

ROOT = Path(__file__).parent
BASELINE_CSV = ROOT / "data" / "opl_raw_bench.csv"  # produced by prepare_data.py
N_LIFTERS = 3000
CLASSES = np.array([0, 1, 2])
CLASS_LABELS = ["Under-Stimulated", "Optimal Hypertrophy", "Excessive Fatigue / Junk Volume"]


def load_baseline(seed: int, n: int = N_LIFTERS) -> pd.DataFrame:
    if BASELINE_CSV.exists():
        lifters = pd.read_csv(BASELINE_CSV)
        print(f"OpenPowerlifting: sampling {n:,} of {len(lifters):,} Raw bench lifters")
        return lifters.sample(n=n, random_state=seed).reset_index(drop=True)
    print(f"{BASELINE_CSV.name} not found (run prepare_data.py); using synthetic baseline")
    rng = np.random.default_rng(seed)
    sex = rng.integers(0, 2, n)
    bw = np.where(sex == 1, rng.normal(88, 15, n), rng.normal(64, 11, n)).clip(45, 160)
    age = rng.gamma(9.0, 3.0, n).clip(16, 70)
    ratio = np.where(sex == 1, rng.normal(1.25, 0.25, n), rng.normal(0.75, 0.18, n)).clip(0.3, 2.2)
    return pd.DataFrame({"bodyweight_kg": bw, "age": age, "sex_binary": sex, "bench_1rm_baseline": bw * ratio})


def load_sessions(seed: int) -> pd.DataFrame:
    return add_history_features(simulate(load_baseline(seed), seed=seed)).reset_index(drop=True)


def lifter_split(df: pd.DataFrame, test_size: float, seed: int) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Split so that no lifter's sessions appear on both sides."""
    a, b = next(GroupShuffleSplit(n_splits=1, test_size=test_size, random_state=seed).split(df, groups=df["lifter_id"]))
    return df.iloc[a], df.iloc[b]


def fit_with_lifter_early_stopping(model, X, y, groups, seed: int, classify: bool = False,
                                   max_epochs: int = 500, patience: int = 25):
    """Train epoch by epoch, stopping on a validation set of *held-out lifters*.

    sklearn's built-in early_stopping validates on random rows, which leaks a lifter's
    other sessions into validation; this keeps validation lifters unseen.
    """
    fit_idx, val_idx = next(GroupShuffleSplit(n_splits=1, test_size=0.15, random_state=seed).split(X, groups=groups))
    best, best_loss, stale = None, np.inf, 0
    curve = {"train_loss": [], "val_loss": []}
    for _ in range(max_epochs):
        if classify:
            model.partial_fit(X[fit_idx], y[fit_idx], classes=CLASSES)
            val = log_loss(y[val_idx], model.predict_proba(X[val_idx]), labels=CLASSES)
        else:
            model.partial_fit(X[fit_idx], y[fit_idx])
            val = mean_squared_error(y[val_idx], model.predict(X[val_idx])) / 2  # same scale as sklearn's loss_
        curve["train_loss"].append(float(model.loss_))
        curve["val_loss"].append(float(val))
        if val < best_loss - 1e-6:
            best, best_loss, stale = copy.deepcopy(model), val, 0
        else:
            stale += 1
            if stale >= patience:
                break
    best.epochs_trained_ = len(curve["val_loss"]) - stale
    return best, curve


def regression_metrics(y_true: np.ndarray, y_pred: np.ndarray, one_rm: np.ndarray) -> dict[str, float]:
    # The target scales with 1RM, so absolute R² is inflated; relative (load / 1RM) metrics are the honest ones.
    return {
        "mae_kg": float(mean_absolute_error(y_true, y_pred)),
        "rmse_kg": float(np.sqrt(mean_squared_error(y_true, y_pred))),
        "mae_pct_1rm": float(100 * np.mean(np.abs(y_true - y_pred) / one_rm)),
        "r2_relative": float(r2_score(y_true / one_rm, y_pred / one_rm)),
    }


def rule_baseline(df: pd.DataFrame) -> np.ndarray:
    """The simulator's labeling rule applied to observable features only (hidden fatigue withheld)."""
    rel_volume = df["session_volume_kg"] / df["bench_1rm_baseline"]
    return np.array(
        [score_session(r, d, v, 0.0) for r, d, v in zip(df["mean_rpe"], df["fatigue_drop_off"], rel_volume)]
    )


def bootstrap_mae_gap(y, pred_a, pred_b, one_rm, groups, n_boot: int = 1000, seed: int = 0) -> dict[str, float]:
    """95% CI for MAE%1RM(a) - MAE%1RM(b), resampling whole lifters (sessions within a lifter are correlated)."""
    err_a = 100 * np.abs(y - pred_a) / one_rm
    err_b = 100 * np.abs(y - pred_b) / one_rm
    frame = pd.DataFrame({"g": groups, "diff": err_a - err_b}).groupby("g")["diff"].agg(["sum", "count"])
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(frame), size=(n_boot, len(frame)))
    sums, counts = frame["sum"].to_numpy()[idx].sum(1), frame["count"].to_numpy()[idx].sum(1)
    gaps = sums / counts
    return {"gap": float(np.mean(err_a - err_b)), "ci_low": float(np.percentile(gaps, 2.5)),
            "ci_high": float(np.percentile(gaps, 97.5))}
