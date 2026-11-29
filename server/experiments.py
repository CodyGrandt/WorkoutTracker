"""Preliminary Results 2 experiments: feature ablation, seed robustness, and a small hyperparameter sweep.

Writes reports/experiments.json and reports/ablation.png. Takes several minutes; train_pipeline.py
(the model actually served) does not depend on it.
"""
import json

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from sklearn.linear_model import LinearRegression
from sklearn.metrics import accuracy_score
from sklearn.neural_network import MLPClassifier, MLPRegressor
from sklearn.preprocessing import StandardScaler

from features import CURRENT_FEATURES, FEATURES
from modeling import ROOT, fit_with_lifter_early_stopping, lifter_split, load_sessions, regression_metrics

REPORTS_DIR = ROOT / "reports"
SEEDS = [42, 7, 123, 2024, 31337]
LAYER_GRID = [(32, 16), (64, 32), (128, 64)]
ALPHA_GRID = [1e-4, 1e-3, 1e-2]


def evaluate(train, test, features, seed, layers=(64, 32), alpha=1e-4, with_classifier=True):
    scaler = StandardScaler().fit(train[features])
    X_tr, X_te = scaler.transform(train[features]), scaler.transform(test[features])
    y_tr, y_te = train["next_target_load_kg"].to_numpy(), test["next_target_load_kg"].to_numpy()
    rm_te, groups = test["bench_1rm_baseline"].to_numpy(), train["lifter_id"].to_numpy()

    mlp, _ = fit_with_lifter_early_stopping(
        MLPRegressor(hidden_layer_sizes=layers, alpha=alpha, solver="adam", random_state=seed),
        X_tr, y_tr, groups, seed=seed,
    )
    out = {
        "mlp": regression_metrics(y_te, mlp.predict(X_te), rm_te)["mae_pct_1rm"],
        "linear": regression_metrics(y_te, LinearRegression().fit(X_tr, y_tr).predict(X_te), rm_te)["mae_pct_1rm"],
    }
    if with_classifier:
        clf, _ = fit_with_lifter_early_stopping(
            MLPClassifier(hidden_layer_sizes=(32, 16), solver="adam", random_state=seed),
            X_tr, train["volume_class"].to_numpy(), groups, seed=seed, classify=True,
        )
        out["classifier_accuracy"] = float(accuracy_score(test["volume_class"], clf.predict(X_te)))
    return out


def main() -> None:
    results = {}

    # 1. Ablation: does training history (not just the current session) let the MLP pull ahead?
    sessions = load_sessions(SEEDS[0])
    train, test = lifter_split(sessions, test_size=0.2, seed=SEEDS[0])
    results["ablation"] = {
        "current_session_only": evaluate(train, test, CURRENT_FEATURES, SEEDS[0]),
        "with_history": evaluate(train, test, FEATURES, SEEDS[0]),
    }
    print("ablation:", json.dumps(results["ablation"], indent=2))

    # 2. Robustness: re-simulate with different lifters, splits and initialisations.
    per_seed = []
    for seed in SEEDS:
        s = load_sessions(seed)
        tr, te = lifter_split(s, test_size=0.2, seed=seed)
        per_seed.append({"seed": seed, **evaluate(tr, te, FEATURES, seed)})
        print("seed", per_seed[-1])
    summary = {
        key: {"mean": float(np.mean([r[key] for r in per_seed])), "sd": float(np.std([r[key] for r in per_seed], ddof=1))}
        for key in ("mlp", "linear", "classifier_accuracy")
    }
    results["seeds"] = {"runs": per_seed, "summary": summary}
    print("seed summary:", json.dumps(summary, indent=2))

    # 3. Hyperparameter sweep, scored on held-out *validation* lifters (the test set stays untouched).
    fit, val = lifter_split(train, test_size=0.2, seed=SEEDS[0])
    sweep = []
    for layers in LAYER_GRID:
        for alpha in ALPHA_GRID:
            score = evaluate(fit, val, FEATURES, SEEDS[0], layers=layers, alpha=alpha, with_classifier=False)["mlp"]
            sweep.append({"layers": list(layers), "alpha": alpha, "val_mae_pct_1rm": score})
            print("sweep", sweep[-1])
    results["sweep"] = sorted(sweep, key=lambda r: r["val_mae_pct_1rm"])

    REPORTS_DIR.mkdir(exist_ok=True)
    (REPORTS_DIR / "experiments.json").write_text(json.dumps(results, indent=2))

    a = results["ablation"]
    labels = ["Current session only", "With training history"]
    x = np.arange(2)
    fig, ax = plt.subplots(figsize=(7, 4.5))
    for offset, model, color in ((-0.18, "linear", "#94A3B8"), (0.18, "mlp", "#0E9F6E")):
        vals = [a["current_session_only"][model], a["with_history"][model]]
        bars = ax.bar(x + offset, vals, width=0.36, color=color, label="Linear regression" if model == "linear" else "MLP regressor")
        ax.bar_label(bars, fmt="%.2f%%", padding=3)
    ax.set_xticks(x, labels)
    ax.set_ylabel("MAE, % of 1RM (lower is better)")
    ax.set_title("Held-out lifters: adding training history")
    ax.legend()
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(REPORTS_DIR / "ablation.png", dpi=150)
    print("wrote reports/experiments.json and reports/ablation.png")


if __name__ == "__main__":
    main()
