"""Train and save scikit-learn demo classification models from data/training CSVs."""

import csv
import json
import pickle
from pathlib import Path

import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, f1_score
from sklearn.model_selection import train_test_split

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
DATA_DIR = REPO_ROOT / "data" / "training"
ARTIFACTS_DIR = BACKEND_DIR / "ml" / "artifacts"


def _load_csv(path: Path, feature_cols: list[str], label_col: str) -> tuple[np.ndarray, np.ndarray]:
    rows_x: list[list[float]] = []
    rows_y: list[int] = []
    with path.open("r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            rows_x.append([float(row[col]) for col in feature_cols])
            rows_y.append(int(row[label_col]))
    return np.asarray(rows_x, dtype=float), np.asarray(rows_y, dtype=int)


def train_all() -> dict[str, dict[str, float | int | list[str]]]:
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    specs = [
        (
            "vehicle_maintenance",
            DATA_DIR / "vehicle_maintenance.csv",
            ["age_months", "odometer_km", "last_service_days", "breakdowns"],
            "vehicle_maintenance_rf.pkl",
        ),
        (
            "customer_churn",
            DATA_DIR / "customer_churn.csv",
            ["lifetime_value_aed", "tenure_months", "late_payments", "open_complaints"],
            "customer_churn_rf.pkl",
        ),
        (
            "payment_delay",
            DATA_DIR / "payment_delay.csv",
            ["invoice_total_aed", "credit_utilization_pct", "prior_overdue_count", "contract_days"],
            "payment_delay_rf.pkl",
        ),
    ]

    metrics_summary: dict[str, dict[str, float | int | list[str]]] = {}
    for model_name, csv_path, feature_cols, artifact_name in specs:
        x, y = _load_csv(csv_path, feature_cols, "label")
        x_train, x_test, y_train, y_test = train_test_split(
            x, y, test_size=0.2, random_state=42, stratify=y
        )
        clf = RandomForestClassifier(n_estimators=60, max_depth=6, random_state=42)
        clf.fit(x_train, y_train)
        preds = clf.predict(x_test)

        artifact_path = ARTIFACTS_DIR / artifact_name
        with artifact_path.open("wb") as f:
            pickle.dump({"model": clf, "features": feature_cols, "version": "1.7.0"}, f)

        metrics_summary[model_name] = {
            "rows": int(len(y)),
            "features": feature_cols,
            "accuracy": round(float(accuracy_score(y_test, preds)), 4),
            "f1": round(float(f1_score(y_test, preds)), 4),
        }

    (ARTIFACTS_DIR / "training_metrics.json").write_text(
        json.dumps(metrics_summary, indent=2), encoding="utf-8"
    )
    return metrics_summary


if __name__ == "__main__":
    summary = train_all()
    print(json.dumps(summary, indent=2))
