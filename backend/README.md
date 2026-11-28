# Backend: ALS Early Triage API (FastAPI)

This backend runs late fusion over two separately trained models:

| part | model | trained on | validation |
|---|---|---|---|
| clinical | `models/fusion_model.joblib`: XGBoost + isotonic calibration, 15 inputs (13 clinical fields + 2 Gold-Coast flags) | **simulated** Gold-Coast cohorts (ALS, 6 mimic types, healthy) | held-out test AUC 0.986, sensitivity 0.95 at the referral threshold |
| voice | `models/voc_voice_model_A.joblib`: L2 logistic regression on 60 Praat/MFCC features of a sustained **"aaah"** | **real** VOC-ALS recordings, 153 speakers (102 ALS / 51 HC) | nested 5×5-fold CV AUC 0.73 |

```
final_risk = clinical_risk                               (no voice / recording rejected)
final_risk = 0.75 * clinical_risk + 0.25 * voice_risk    (voice available)
refer      = final_risk >= 0.286                         (clinical model's referral threshold)
tier       = high >= 0.65 | moderate >= 0.286 | low
subclinical_bulbar_alert = speech_changes == 0 and voice_risk >= 0.613   (90% specificity on healthy voices)
```

**`voice_risk_score`** is the voice model's calibrated probability, re-expressed under an even 1:1 prior. The model
was trained on a 2:1 ALS:healthy cohort, so its raw output (`voice_risk_raw`) is shifted upwards. After the correction,
50% means neutral, the median healthy score is 41% and the median ALS score is 55%.
Bands: low < 40%, borderline 40–50%, elevated ≥ 50%. All values in `models/voice_config.json` come from the nested-CV
out-of-fold results (see `scripts/build_voice_config.py`).

## Run

```bash
cd backend
uv venv --python 3.12 .venv            # or: python -m venv .venv
uv pip install -r requirements.txt     # or: .venv/Scripts/pip install -r requirements.txt
.venv/Scripts/python -m uvicorn app.main:app --port 8000      # macOS/Linux: .venv/bin/python
```
Interactive docs are at http://localhost:8000/docs. The React UI (repo root, `npm run dev`) calls `http://localhost:8000`.
To change the backend address, set `VITE_API_URL`. To allow other UI origins, set `CORS_ORIGINS` (comma-separated).

The versions in `requirements.txt` are pinned to the ones the models were pickled with. Keep `scikit-learn` and `xgboost` at exactly those versions.

## Endpoints

| method | path | body | returns |
|---|---|---|---|
| GET | `/health` | none | model status and thresholds |
| GET | `/benchmarks` | none | validation metrics for both models (for the UI dialog) |
| POST | `/predict/clinical` | `{"patient": {...13 fields}, "voice_risk": 0.42 \| null}` | risk, tier, refer, SHAP by domain and by feature, summary, next tests |
| POST | `/predict/voice` | multipart `file` (WAV, ~4 s "aaah"), optional `sex` = `M`/`F` | `voice_risk_score`, band, jitter, shimmer, HNR, CPPS, F0 SD, top feature contributions |
| POST | `/what-if` | `{"patient", "voice_risk", "overrides": {"emg_findings": 1}}` | original vs simulated risk |
| POST | `/triage` | multipart `patient` (JSON string), optional `file` and `sex` | everything in one call; a rejected recording falls back to clinical-only and sets `voice_error` |

**Patient fields:** `age` (18–100), `symptom_duration_months` (0–240), `progressive_weakness` 0/1,
`affected_regions_count` 0–4, `muscle_twitching` 0/1, `muscle_atrophy` 0/1, `reflex_abnormalities` 0 normal /
1 reduced / 2 brisk, `muscle_stiffness` 0/1, `speech_changes` 0/1/2, `swallowing_difficulties` 0/1/2,
`shortness_of_breath` 0/1, `emg_findings` 0/1/`null` (= not done), `sensory_loss_or_pain` 0/1.
Out-of-range values and unknown fields return **422**.

**Voice quality gate:** a recording must be at least 1 s long and at least 50% voiced. Otherwise the API returns **422** with the reason
(for example "not enough steady voice"). Recordings are downsampled to 8 kHz to match the VOC-ALS phones.

```bash
curl -X POST localhost:8000/predict/voice -F "file=@aaah.wav" -F sex=F
curl -X POST localhost:8000/predict/clinical -H "Content-Type: application/json" \
     -d '{"patient": {"age":62,"symptom_duration_months":8,"progressive_weakness":1,"affected_regions_count":2,"muscle_twitching":1,"muscle_atrophy":1,"reflex_abnormalities":2,"muscle_stiffness":1,"speech_changes":1,"swallowing_difficulties":0,"shortness_of_breath":0,"emg_findings":null,"sensory_loss_or_pain":0}, "voice_risk":0.55}'
```

## Explainability
* **Clinical:** exact TreeSHAP on the XGBoost model, in log-odds. Values are summed into 8 clinical domains (UMN, LMN, bulbar,
  Gold-Coast flags, and so on). Positive values push towards ALS.
* **Voice:** per-feature contribution (coefficient × standardised value) of the logistic regression, averaged over its
  5 calibration folds, together with the jitter/shimmer/HNR/CPPS values and healthy vs ALS reference medians.

## Tests
```bash
uv pip install -r requirements-dev.txt
.venv/Scripts/python -m pytest -q
# optional: also check that live feature extraction reproduces the training features on real VOC-ALS files
VOC_ALS_DIR=D:/ai_ml/medtech/als_dataset/voc_als .venv/Scripts/python -m pytest -q
```
The tests use a synthetic vowel. No patient recordings are stored in this repo: VOC-ALS is access-controlled on Synapse.

## Limits (say these in the demo)
* The clinical model is trained on **simulated** data. Its accuracy shows that the pipeline works, not that it works clinically.
* The voice model is real but modest (AUC 0.73). It was trained on one phone model and one Italian clinic, so it may
  shift with other microphones and languages.
* This is decision support for referral only. It is not a diagnosis.
