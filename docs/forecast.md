# The forecast, and why its error can be trusted

Most dashboards built on this dataset draw a trend line into the future and leave it there. This one measures how wrong the line is, says so on the page, and marks a forecast it cannot back.

![The forecasting page, with the model's measured error, its margin over the baseline and the projection](forecasting-validation.jpg)

## Results

Monthly revenue, scored on 57 forecasts for 2017 that the model never saw while it was being chosen:

| | Selected model | Same month last year | Linear trend |
|---|---|---|---|
| **Average percentage error (MAPE)** | **18.8%** | 23.6% | 35.2% |
| Average error (MAE) | $12,667 | $16,442 | $21,396 |
| Scaled error (MASE) | 1.23 | 1.60 | 2.08 |

The selected model is Holt-Winters, which tracks a level, a trend and a yearly season. This one adds the season on and flattens the trend over time. It cuts the average error by **23.0%** against repeating last year, and by **41%** against a linear trend.

MASE compares the error with the usual change from one year to the next. Above 1 means a typical miss is larger than that change, so there is room to improve.

Monthly **profit** is a different story: 74.6% average error, about the same as repeating last year (74.7%). In dollars the model misses by less than last year's figures ($2,645 against $4,989), but a plain linear trend misses by less still ($2,123). The page flags profit in red. At that error the monthly line is mostly noise.

Reproduce every figure above:

```bash
cd webapp && npm ci && npm run validate:forecast
```

That runs `src/lib/forecaster.ts`, the same code the browser runs. CI runs it on every change, and fails if the revenue model stops beating last year's figures.

## Three rules it follows

**1. Error is measured on months the model has not seen.** The model gets the history up to some month, predicts the next six, and is scored on what happened. This repeats from every starting month with enough history.

**2. Choosing a model and scoring it never use the same months.** 75 candidates compete on early starting points. The winner is then measured on 12 later ones that were held back. Choosing stops at the last month before the held-back ones, so it never sees them. A test checks this by changing the held-back months and confirming that the same model wins.

**3. The shaded bands come from real past errors.** The 80% and 95% bands are taken from how far earlier forecasts missed, grouped by how many months ahead they looked. Past six months ahead, the bands are widened by a rule instead of measured, and the page says so.

The page also shows the error at each distance ahead, the losing models, the held-back months, and what the forecast cannot know.

## Verdicts

The code gives each forecast a verdict:

- **Strong**: under 15% error and better than last year's figures.
- **Moderate**: under 30% and better than last year's figures. Trust the seasonal shape, not single months.
- **Weak**: too noisy to act on, or no better than last year's figures. It is still shown, in red.

Revenue is moderate. Profit is weak.

## Limits

- 48 months is a short series, and the final score rests on 12 starting points. The error itself is an estimate.
- The model extends level, trend and season. It knows nothing about prices, stock, marketing or competitors.
- The figures belong to this dataset. Load another file and the choosing and scoring run again.
