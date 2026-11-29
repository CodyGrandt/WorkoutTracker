"""Input-feature definitions shared by training (train_pipeline.py, experiments.py) and the inference service."""
import pandas as pd

HISTORY_LEN = 3
NO_SESSION_DAYS_AGO = 14.0  # stand-in for a missing prior session: old enough that its fatigue has decayed

CURRENT_FEATURES = [
    "bodyweight_kg",
    "age",
    "sex_binary",
    "bench_1rm_baseline",
    "session_volume_kg",
    "mean_rpe",
    "fatigue_drop_off",
]
HISTORY_FEATURES = ["load_kg", "days_until_next", "n_prior_sessions"] + [
    f"prev{k}_{name}" for k in range(1, HISTORY_LEN + 1) for name in ("volume_kg", "mean_rpe", "days_ago")
]
FEATURES = CURRENT_FEATURES + HISTORY_FEATURES


def history_columns(prior: list[tuple[float, float, float]]) -> dict[str, float]:
    """prior: (days_ago, session_volume_kg, mean_rpe) for earlier sessions, most recent first."""
    prior = sorted(prior)[:HISTORY_LEN]
    cols = {"n_prior_sessions": float(len(prior))}
    for k in range(HISTORY_LEN):
        days_ago, volume, rpe = prior[k] if k < len(prior) else (NO_SESSION_DAYS_AGO, 0.0, 0.0)
        cols[f"prev{k + 1}_volume_kg"] = float(volume)
        cols[f"prev{k + 1}_mean_rpe"] = float(rpe)
        cols[f"prev{k + 1}_days_ago"] = min(float(days_ago), NO_SESSION_DAYS_AGO)
    return cols


def add_history_features(sessions: pd.DataFrame) -> pd.DataFrame:
    """Vectorised equivalent of history_columns() over each lifter's simulated log."""
    df = sessions.sort_values(["lifter_id", "day"]).copy()
    by_lifter = df.groupby("lifter_id")
    df["n_prior_sessions"] = by_lifter.cumcount().clip(upper=HISTORY_LEN).astype(float)
    for k in range(1, HISTORY_LEN + 1):
        df[f"prev{k}_volume_kg"] = by_lifter["session_volume_kg"].shift(k).fillna(0.0)
        df[f"prev{k}_mean_rpe"] = by_lifter["mean_rpe"].shift(k).fillna(0.0)
        days_ago = df["day"] - by_lifter["day"].shift(k)
        df[f"prev{k}_days_ago"] = days_ago.fillna(NO_SESSION_DAYS_AGO).clip(upper=NO_SESSION_DAYS_AGO)
    return df
