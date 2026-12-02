# MOBILITYOS UAE — Demo ML Training

Trains scikit-learn `RandomForestClassifier` models from the synthetic CSVs in `../data/training/` and saves model artifacts to `backend/ml/artifacts/` for `/api/v1/ai/ml-models`.

## Run Locally (from repository root or `backend/`)

```bash
cd backend
.venv/bin/python ml/train_demo_models.py
```

Inside the running `mobilityos_backend` Docker container (when `data/` is copied or mounted):

```bash
python ml/train_demo_models.py
```

## Outputs

- `backend/ml/artifacts/vehicle_maintenance_rf.pkl`
- `backend/ml/artifacts/customer_churn_rf.pkl`
- `backend/ml/artifacts/payment_delay_rf.pkl`
- `backend/ml/artifacts/training_metrics.json`
