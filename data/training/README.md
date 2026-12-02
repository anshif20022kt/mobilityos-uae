# Synthetic ML Training Datasets

All CSVs in `data/training/` are deterministic (`random.Random(42)`), synthetic 1,000-row datasets for training Release 1.7 scikit-learn baseline classifiers.

- `vehicle_maintenance.csv`: `age_months, odometer_km, last_service_days, breakdowns, label`
- `customer_churn.csv`: `lifetime_value_aed, tenure_months, late_payments, open_complaints, label`
- `payment_delay.csv`: `invoice_total_aed, credit_utilization_pct, prior_overdue_count, contract_days, label`

Train artifacts from repository root or `backend/`:
```bash
cd backend && .venv/bin/python ml/train_demo_models.py
```
