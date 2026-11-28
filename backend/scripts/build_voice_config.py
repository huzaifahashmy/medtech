"""One-off: derive models/voice_config.json from the VOC-ALS training outputs (run on the training machine).

    python backend/scripts/build_voice_config.py --voc D:/ai_ml/medtech/als_dataset/voc_als

Everything in the config is computed from out-of-fold (nested-CV) predictions or healthy/ALS medians of the
real VOC-ALS cohort, so nothing is hand-tuned:
  * prior correction: the model is calibrated on a 2:1 ALS:HC cohort, so its raw probability is shifted up.
    The backend reports P(ALS-like voice) under an even 1:1 prior: odds' = odds * (1 - prev) / prev.
  * alert threshold = 90th percentile of healthy speakers' out-of-fold (prior-corrected) scores
    (= 90% specificity on healthy voices) -> "subclinical bulbar alert".
  * reference values = healthy / ALS medians of the key Praat metrics (sustained /a/).
"""
import argparse
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

ap = argparse.ArgumentParser()
ap.add_argument("--voc", required=True, help="path to als_dataset/voc_als")
ap.add_argument("--out", default=str(Path(__file__).resolve().parents[1] / "models" / "voice_config.json"))
a = ap.parse_args()
voc = Path(a.voc)

art = joblib.load(voc / "artifacts" / "voc_voice_model_A.joblib")
prev = float(art["decision_threshold_balanced"])                       # 102 / 153 = 0.667
cv = pd.read_csv(voc / "out" / "voc_cv_predictions.csv")
raw = cv["A (/a/ only)"].to_numpy()                                    # nested-CV out-of-fold scores
k = (1 - prev) / prev


def correct(p):
    o = p / (1 - p) * k
    return o / (1 + o)


adj = correct(raw)
y = cv.label_als.to_numpy()
hc, als = adj[y == 0], adj[y == 1]
alert = float(np.quantile(hc, 0.90))
normal_speech = adj[(y == 1) & (cv.alsfrs_speech == 4).to_numpy()]

vw = pd.read_csv(voc / "out" / "voc_vowels.csv")
meta = pd.read_csv(voc / "out" / "voc_meta.csv")
a_ = vw[vw.vowel == "A"].merge(meta[["speaker_id", "label_als"]], on="speaker_id")
keys = {"vf_jitter_local": "Jitter (local, %)", "vf_shimmer_local": "Shimmer (local, %)", "vf_hnr_db": "HNR (dB)",
        "vf_cpps_db": "CPPS (dB)", "vf_f0_std_st": "Pitch variability (semitones)"}
ref = {k_: {"label": lab, "HC_median": round(float(a_[a_.label_als == 0][k_].median()), 3),
            "ALS_median": round(float(a_[a_.label_als == 1][k_].median()), 3)} for k_, lab in keys.items()}

cfg = {
    "model_file": "voc_voice_model_A.joblib",
    "training_prevalence": prev,
    "prior_correction_factor": k,
    "neutral_score": 0.5,
    "bands": {"low_below": 0.4, "elevated_from": 0.5},
    "alert_threshold": round(alert, 4),
    "alert_threshold_basis": "90th percentile of healthy speakers' nested-CV scores (90% specificity)",
    "alert_sensitivity_all_als": round(float((als >= alert).mean()), 3),
    "alert_sensitivity_als_normal_speech": round(float((normal_speech >= alert).mean()), 3),
    "median_score": {"HC": round(float(np.median(hc)), 3), "ALS": round(float(np.median(als)), 3)},
    "reference_values": ref,
    "nested_cv": {k_: round(float(v), 4) for k_, v in art["nested_cv"].items()},
    "quality_gate": {"min_duration_s": 1.0, "min_voiced_frac": 0.5},
    "sample_rate": 8000,
}
Path(a.out).write_text(json.dumps(cfg, indent=2))
print(json.dumps(cfg, indent=2))
