"""Simulate 30-day fatigue logs on OpenPowerlifting baselines, train + evaluate both MLPs, serialize artifacts."""
import json

import joblib
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from sklearn.linear_model import LinearRegression
from sklearn.metrics import ConfusionMatrixDisplay, accuracy_score, f1_score, recall_score
from sklearn.neural_network import MLPClassifier, MLPRegressor
from sklearn.preprocessing import StandardScaler

from features import CURRENT_FEATURES, FEATURES
from modeling import (
    CLASS_LABELS,
    ROOT,
    bootstrap_mae_gap,
    fit_with_lifter_early_stopping,
    lifter_split,
    load_sessions,
    regression_metrics,
    rule_baseline,
)
from simulate import REPS_IN_RESERVE_TARGET, TARGET_REPS, load_for_reps

MODELS_DIR = ROOT / "models"
REPORTS_DIR = ROOT / "reports"
SEED = 42
REGRESSOR_LAYERS = (64, 32)
CLASSIFIER_LAYERS = (32, 16)


def save_plots(reg_curve, y_true, y_pred, classifier, X_te, yc_te) -> None:
    fig, ax = plt.subplots(figsize=(7, 4))
    ax.plot(reg_curve["train_loss"], label="training lifters")
    ax.plot(reg_curve["val_loss"], label="validation lifters (early stopping)")
    ax.set_xlabel("epoch")
    ax.set_ylabel("loss (MSE / 2)")
    ax.set_yscale("log")
    ax.legend()
    ax.set_title("MLPRegressor training curve")
    fig.tight_layout()
    fig.savefig(REPORTS_DIR / "regressor_loss_curve.png", dpi=150)
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(5, 5))
    ax.scatter(y_true, y_pred, s=4, alpha=0.3)
    lims = [min(y_true.min(), y_pred.min()), max(y_true.max(), y_pred.max())]
    ax.plot(lims, lims, "k--", linewidth=1)
    ax.set_xlabel("simulator target load (kg)")
    ax.set_ylabel("MLP prescribed load (kg)")
    ax.set_title("Held-out lifters: prescribed vs target")
    fig.tight_layout()
    fig.savefig(REPORTS_DIR / "prescribed_vs_target.png", dpi=150)
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(7, 6))
    ConfusionMatrixDisplay.from_estimator(
        classifier, X_te, yc_te, display_labels=["Under", "Optimal", "Excessive"], ax=ax, colorbar=False
    )
    ax.set_title("MLPClassifier confusion matrix (held-out lifters)")
    fig.tight_layout()
    fig.savefig(REPORTS_DIR / "confusion_matrix.png", dpi=150)
    plt.close(fig)


def main() -> None:
    sessions = load_sessions(SEED)
    sessions.to_csv(ROOT / "data" / "simulated_sessions.csv", index=False)
    print(f"Simulated {len(sessions):,} sessions (30 days x {sessions['lifter_id'].nunique():,} lifters)")

    train, test = lifter_split(sessions, test_size=0.2, seed=SEED)
    scaler = StandardScaler().fit(train[FEATURES])
    X_tr, X_te = scaler.transform(train[FEATURES]), scaler.transform(test[FEATURES])
    yr_tr, yr_te = train["next_target_load_kg"].to_numpy(), test["next_target_load_kg"].to_numpy()
    yc_tr, yc_te = train["volume_class"].to_numpy(), test["volume_class"].to_numpy()
    groups = train["lifter_id"].to_numpy()

    regressor, reg_curve = fit_with_lifter_early_stopping(
        MLPRegressor(hidden_layer_sizes=REGRESSOR_LAYERS, activation="relu", solver="adam", random_state=SEED),
        X_tr, yr_tr, groups, seed=SEED,
    )
    classifier, _ = fit_with_lifter_early_stopping(
        MLPClassifier(hidden_layer_sizes=CLASSIFIER_LAYERS, activation="relu", solver="adam", random_state=SEED),
        X_tr, yc_tr, groups, seed=SEED, classify=True,
    )

    # Regression baselines:
    #   static Epley        - 5 reps @ RPE 8 from the competition 1RM, ignoring fatigue (the classical formula)
    #   1RM x k             - single fitted ratio of target to 1RM (what scale alone explains)
    #   linear (current)    - linear regression on the 7 current-session inputs (the Prelim 1 feature set)
    #   linear (+ history)  - linear regression on the same full feature set the MLP sees
    rm_tr, rm_te = train["bench_1rm_baseline"].to_numpy(), test["bench_1rm_baseline"].to_numpy()
    epley = np.array([load_for_reps(rm, TARGET_REPS + REPS_IN_RESERVE_TARGET) for rm in rm_te])
    k = float(np.sum(yr_tr * rm_tr) / np.sum(rm_tr**2))
    current_cols = [FEATURES.index(c) for c in CURRENT_FEATURES]
    linear_current = LinearRegression().fit(X_tr[:, current_cols], yr_tr).predict(X_te[:, current_cols])
    linear_full = LinearRegression().fit(X_tr, yr_tr).predict(X_te)
    mlp_pred = regressor.predict(X_te)

    cls_pred = classifier.predict(X_te)
    rule_pred = rule_baseline(test)
    majority = np.bincount(yc_tr).argmax()

    metrics = {
        "data": {
            "lifters": int(sessions["lifter_id"].nunique()),
            "sessions": len(sessions),
            "features": len(FEATURES),
            "train_sessions": len(train),
            "test_sessions": len(test),
            "class_balance": sessions["volume_class"].value_counts(normalize=True).sort_index().round(3).tolist(),
        },
        "regression": {
            "static_epley": regression_metrics(yr_te, epley, rm_te),
            "1rm_times_k": regression_metrics(yr_te, k * rm_te, rm_te),
            "linear_current_only": regression_metrics(yr_te, linear_current, rm_te),
            "linear_with_history": regression_metrics(yr_te, linear_full, rm_te),
            "mlp_regressor": regression_metrics(yr_te, mlp_pred, rm_te),
            # Targets carry N(0, 1 kg) label noise, so no model can beat MAE = sqrt(2/pi) kg.
            "noise_floor_mae_kg": float(np.sqrt(2 / np.pi)),
            "mlp_minus_linear_pct_1rm_95ci": bootstrap_mae_gap(
                yr_te, mlp_pred, linear_full, rm_te, test["lifter_id"].to_numpy()
            ),
            "mlp_epochs": regressor.epochs_trained_,
        },
        "classification": {
            "majority_class_accuracy": float(np.mean(yc_te == majority)),
            "feature_rule_accuracy": float(accuracy_score(yc_te, rule_pred)),
            "feature_rule_macro_f1": float(f1_score(yc_te, rule_pred, average="macro")),
            "mlp_accuracy": float(accuracy_score(yc_te, cls_pred)),
            "mlp_macro_f1": float(f1_score(yc_te, cls_pred, average="macro")),
            "mlp_recall_per_class": dict(
                zip(CLASS_LABELS, recall_score(yc_te, cls_pred, average=None).round(3).tolist())
            ),
            "mlp_epochs": classifier.epochs_trained_,
        },
    }

    r = metrics["regression"]
    print(f"\nPrescribed next-session load, {len(test):,} sessions from held-out lifters:")
    print(f"  {'model':<22}{'MAE (kg)':>10}{'MAE (%1RM)':>12}{'R2 (load/1RM)':>15}")
    for name in ("static_epley", "1rm_times_k", "linear_current_only", "linear_with_history", "mlp_regressor"):
        m = r[name]
        print(f"  {name:<22}{m['mae_kg']:>10.2f}{m['mae_pct_1rm']:>11.2f}%{m['r2_relative']:>15.3f}")
    print(f"  {'label-noise floor':<22}{r['noise_floor_mae_kg']:>10.2f}")
    ci = r["mlp_minus_linear_pct_1rm_95ci"]
    print(f"  MLP - linear (with history): {ci['gap']:+.3f} %1RM, 95% CI [{ci['ci_low']:+.3f}, {ci['ci_high']:+.3f}]")

    c = metrics["classification"]
    print("\nWorkout score, held-out lifters:")
    print(f"  {'model':<22}{'accuracy':>10}{'macro F1':>10}")
    print(f"  {'majority class':<22}{c['majority_class_accuracy']:>10.3f}")
    print(f"  {'feature-only rule':<22}{c['feature_rule_accuracy']:>10.3f}{c['feature_rule_macro_f1']:>10.3f}")
    print(f"  {'mlp_classifier':<22}{c['mlp_accuracy']:>10.3f}{c['mlp_macro_f1']:>10.3f}")
    print(f"  MLP recall per class: {c['mlp_recall_per_class']}")

    MODELS_DIR.mkdir(exist_ok=True)
    REPORTS_DIR.mkdir(exist_ok=True)
    joblib.dump(scaler, MODELS_DIR / "scaler.pkl")
    joblib.dump(regressor, MODELS_DIR / "mlp_regressor.pkl")
    joblib.dump(classifier, MODELS_DIR / "mlp_classifier.pkl")
    (REPORTS_DIR / "metrics.json").write_text(json.dumps(metrics, indent=2))
    save_plots(reg_curve, yr_te, mlp_pred, classifier, X_te, yc_te)
    print(f"\nSaved models to {MODELS_DIR.name}/ and metrics + plots to {REPORTS_DIR.name}/")


if __name__ == "__main__":
    main()
