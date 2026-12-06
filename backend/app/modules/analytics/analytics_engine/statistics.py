import math
from typing import Any

from app.modules.analytics.schemas.analytics import (
    AnomalyPoint,
    DescriptiveStatRow,
    ForecastPoint,
    ParetoItem,
    RegressionSummary,
)


def compute_descriptive_stats(values: list[float], variable: str) -> DescriptiveStatRow:
    if not values:
        return DescriptiveStatRow(
            variable=variable,
            count=0,
            mean=0.0,
            median=0.0,
            std_dev=0.0,
            min_val=0.0,
            q25=0.0,
            q75=0.0,
            iqr=0.0,
            max_val=0.0,
            skewness=0.0,
        )

    import numpy as np
    from scipy import stats

    arr = np.asarray(values, dtype=float)
    q25 = float(np.percentile(arr, 25))
    q75 = float(np.percentile(arr, 75))
    std_val = float(np.std(arr, ddof=1)) if len(arr) > 1 else 0.0
    skew_val = float(stats.skew(arr, bias=False)) if len(arr) > 2 and std_val > 1e-12 else 0.0
    if math.isnan(skew_val):
        skew_val = 0.0

    return DescriptiveStatRow(
        variable=variable,
        count=int(len(arr)),
        mean=round(float(np.mean(arr)), 3),
        median=round(float(np.median(arr)), 3),
        std_dev=round(std_val, 3),
        min_val=round(float(np.min(arr)), 3),
        q25=round(q25, 3),
        q75=round(q75, 3),
        iqr=round(q75 - q25, 3),
        max_val=round(float(np.max(arr)), 3),
        skewness=round(skew_val, 3),
    )


def compute_correlation_matrix(variables: dict[str, list[float]]) -> list[dict[str, Any]]:
    names = list(variables.keys())
    if not names:
        return []

    import numpy as np

    matrix_rows: list[dict[str, Any]] = []
    for row_name in names:
        row_dict: dict[str, Any] = {"variable": row_name}
        x = np.asarray(variables[row_name], dtype=float)
        for col_name in names:
            y = np.asarray(variables[col_name], dtype=float)
            if len(x) < 2 or np.std(x) < 1e-12 or np.std(y) < 1e-12:
                corr = 1.0 if row_name == col_name else 0.0
            else:
                corr = float(np.corrcoef(x, y)[0, 1])
                if math.isnan(corr):
                    corr = 0.0
            row_dict[col_name] = round(corr, 3)
        matrix_rows.append(row_dict)
    return matrix_rows


def compute_linear_regression(
    labels: list[str],
    x_vals: list[float],
    y_vals: list[float],
    x_name: str,
    y_name: str,
) -> RegressionSummary:
    import numpy as np
    from scipy import stats

    if len(x_vals) < 2 or np.std(x_vals) < 1e-12:
        points = [
            {
                "label": lbl,
                "x": round(float(xv), 3),
                "y": round(float(yv), 3),
                "fitted": round(float(np.mean(y_vals)) if y_vals else 0.0, 3),
            }
            for lbl, xv, yv in zip(labels, x_vals, y_vals, strict=False)
        ]
        return RegressionSummary(
            x_variable=x_name,
            y_variable=y_name,
            slope=0.0,
            intercept=round(float(np.mean(y_vals)) if y_vals else 0.0, 3),
            r_squared=0.0,
            p_value=1.0,
            interpretation="Insufficient variance in the selected predictor variable to fit a meaningful OLS slope.",
            points=points,
        )

    res = stats.linregress(x_vals, y_vals)
    r_sq = float(res.rvalue**2)
    p_val = float(res.pvalue) if not math.isnan(res.pvalue) else 1.0
    slope = float(res.slope)
    intercept = float(res.intercept)

    strength = "strong" if r_sq >= 0.7 else ("moderate" if r_sq >= 0.35 else "weak")
    direction = "positive" if slope >= 0 else "negative"
    sig_note = "statistically significant (p < 0.05)" if p_val < 0.05 else "not statistically significant (p >= 0.05)"
    interpretation = (
        f"OLS shows a {strength} {direction} linear relationship between {x_name} and {y_name} "
        f"(R² = {r_sq:.3f}, slope = {slope:.3f}), {sig_note}."
    )

    points = [
        {
            "label": lbl,
            "x": round(float(xv), 3),
            "y": round(float(yv), 3),
            "fitted": round(intercept + slope * float(xv), 3),
        }
        for lbl, xv, yv in zip(labels, x_vals, y_vals, strict=False)
    ]

    return RegressionSummary(
        x_variable=x_name,
        y_variable=y_name,
        slope=round(slope, 4),
        intercept=round(intercept, 4),
        r_squared=round(r_sq, 4),
        p_value=round(p_val, 4),
        interpretation=interpretation,
        points=points,
    )


def compute_moving_averages(
    labels: list[str],
    values: list[float],
    window: int = 3,
) -> list[dict[str, Any]]:
    if not values:
        return []

    import numpy as np

    alpha = 2.0 / (window + 1)
    ema = float(values[0])
    result: list[dict[str, Any]] = []
    for idx, (lbl, val) in enumerate(zip(labels, values, strict=False)):
        start = max(0, idx - window + 1)
        sma = float(np.mean(values[start : idx + 1]))
        ema = alpha * float(val) + (1.0 - alpha) * ema
        result.append(
            {
                "period": lbl,
                "actual": round(float(val), 2),
                "sma": round(sma, 2),
                "ema": round(ema, 2),
            }
        )
    return result


def compute_time_series_decomposition(
    labels: list[str],
    values: list[float],
    window: int = 3,
) -> list[dict[str, Any]]:
    if not values:
        return []
    import numpy as np

    n = len(values)
    arr = np.asarray(values, dtype=float)
    half = window // 2
    trends: list[float] = []
    for i in range(n):
        lo = max(0, i - half)
        hi = min(n, i + half + 1)
        trends.append(float(np.mean(arr[lo:hi])))

    detrended = arr - np.asarray(trends)
    period_means = [
        float(np.mean(detrended[i::window])) if len(detrended[i::window]) > 0 else 0.0
        for i in range(window)
    ]
    rows: list[dict[str, Any]] = []
    for i, lbl in enumerate(labels):
        trend_v = trends[i]
        seasonal_v = period_means[i % window]
        residual_v = float(arr[i] - trend_v - seasonal_v)
        rows.append(
            {
                "period": lbl,
                "observed": round(float(arr[i]), 2),
                "trend": round(trend_v, 2),
                "seasonal": round(seasonal_v, 2),
                "residual": round(residual_v, 2),
            }
        )
    return rows


def compute_pareto_analysis(labels: list[str], values: list[float]) -> list[ParetoItem]:
    pairs = sorted(zip(labels, values, strict=False), key=lambda item: item[1], reverse=True)
    total = sum(max(0.0, float(v)) for _, v in pairs)
    if total <= 0:
        return [
            ParetoItem(label=lbl, value=0.0, share_pct=0.0, cumulative_pct=0.0, vital_few=False)
            for lbl, _ in pairs
        ]

    cumulative = 0.0
    items: list[ParetoItem] = []
    for lbl, raw_val in pairs:
        val = max(0.0, float(raw_val))
        share = (val / total) * 100.0
        prev_cum = cumulative
        cumulative += share
        items.append(
            ParetoItem(
                label=lbl,
                value=round(val, 2),
                share_pct=round(share, 2),
                cumulative_pct=round(min(100.0, cumulative), 2),
                vital_few=prev_cum < 80.0,
            )
        )
    return items


def detect_anomalies(labels: list[str], values: list[float]) -> list[AnomalyPoint]:
    if not values:
        return []
    import numpy as np
    from sklearn.ensemble import IsolationForest

    arr = np.asarray(values, dtype=float)
    mean_v = float(np.mean(arr))
    std_v = float(np.std(arr, ddof=1)) if len(arr) > 1 else 0.0

    if len(arr) >= 5 and std_v > 1e-12:
        clf = IsolationForest(contamination=0.15, random_state=42)
        preds = clf.fit_predict(arr.reshape(-1, 1))
        scores = -clf.decision_function(arr.reshape(-1, 1))
    else:
        preds = np.ones(len(arr), dtype=int)
        scores = np.zeros(len(arr), dtype=float)

    points: list[AnomalyPoint] = []
    for lbl, val, pred, iso_score in zip(labels, arr, preds, scores, strict=False):
        z = (float(val) - mean_v) / std_v if std_v > 1e-12 else 0.0
        is_anom = bool(abs(z) >= 1.75 or (pred == -1 and abs(z) >= 1.15))
        if is_anom:
            reason = (
                "Positive spike above expected band"
                if z > 0
                else "Drop below normal operating threshold"
            )
        else:
            reason = "Within normal statistical envelope"
        points.append(
            AnomalyPoint(
                period=lbl,
                metric_value=round(float(val), 2),
                z_score=round(z, 3),
                isolation_score=round(float(iso_score), 3),
                is_anomaly=is_anom,
                reason=reason,
            )
        )
    return points


def forecast_series_sklearn(
    historical_labels: list[str],
    historical_values: list[float],
    future_labels: list[str],
) -> list[ForecastPoint]:
    n = len(historical_values)
    if n < 3:
        return []

    import numpy as np
    from sklearn.linear_model import Ridge

    def _features(idx: int) -> list[float]:
        return [
            float(idx),
            math.sin(2.0 * math.pi * idx / 6.0),
            math.cos(2.0 * math.pi * idx / 6.0),
        ]

    x_train = np.asarray([_features(i) for i in range(n)], dtype=float)
    y_train = np.asarray(historical_values, dtype=float)

    model = Ridge(alpha=1.0)
    model.fit(x_train, y_train)
    fitted = model.predict(x_train)
    residuals = y_train - fitted
    rmse = float(np.sqrt(np.mean(residuals**2))) if n > 0 else 0.0
    band = max(rmse * 1.96, float(np.mean(y_train)) * 0.04)

    points: list[ForecastPoint] = []
    for i, lbl in enumerate(historical_labels):
        pred_v = max(0.0, float(fitted[i]))
        points.append(
            ForecastPoint(
                period=lbl,
                actual=round(float(historical_values[i]), 2),
                predicted=round(pred_v, 2),
                lower_bound=round(max(0.0, pred_v - band), 2),
                upper_bound=round(pred_v + band, 2),
                is_forecast=False,
            )
        )

    for step, lbl in enumerate(future_labels):
        idx = n + step
        pred_v = max(0.0, float(model.predict(np.asarray([_features(idx)], dtype=float))[0]))
        horizon_band = band * (1.0 + 0.15 * (step + 1))
        points.append(
            ForecastPoint(
                period=lbl,
                actual=None,
                predicted=round(pred_v, 2),
                lower_bound=round(max(0.0, pred_v - horizon_band), 2),
                upper_bound=round(pred_v + horizon_band, 2),
                is_forecast=True,
            )
        )
    return points


def score_risk_with_sklearn(
    training_features: list[list[float]],
    training_labels: list[int],
    target_features: list[list[float]],
) -> list[float]:
    if not target_features:
        return []
    import numpy as np
    from sklearn.ensemble import RandomForestClassifier

    clf = RandomForestClassifier(n_estimators=60, max_depth=4, random_state=42)
    clf.fit(np.asarray(training_features, dtype=float), np.asarray(training_labels, dtype=int))
    probs = clf.predict_proba(np.asarray(target_features, dtype=float))
    return [round(float(p[1]) * 100.0, 1) for p in probs]
