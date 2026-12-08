# MOBILITYOS UAE Portal Assistant ML Pipeline

Lightweight supervised intent classifier trained offline and loaded lazily in `backend/app/modules/portal/assistant.py` without external LLM calls.

## Training Data & Reproducibility

- Source CSV: `data/training/assistant_intents.csv` (`>= 1,700` labelled utterances across 10 balanced intents in English, Arabic, Arabizi transliterations, and spelling typo variants).
- Features: `FeatureUnion` combining `TfidfVectorizer` word 1–2 n-grams + `char_wb` 3–5 character n-grams (resilient to typos and Arabic prefixes).
- Classifier: `LogisticRegression(max_iter=1500, C=4.0, class_weight="balanced")`.
- Gate: Stratified 80/20 held-out test split must achieve `>= 92.0%` accuracy and `>= 92.0%` macro-F1 before serialization.
- Outputs:
  - `backend/app/modules/portal/assistant_model.joblib`
  - `backend/ml/metrics.json`

## Rebuild Command

```bash
backend/.venv/bin/python backend/ml/train_assistant_intents.py
```
