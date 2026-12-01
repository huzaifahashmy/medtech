"""Late-fusion triage engine: clinical XGBoost model + VOC-ALS voice model.

Rules
  final_risk = clinical_risk                               (no voice / voice failed the quality gate)
  final_risk = 0.75 * clinical_risk + 0.25 * voice_risk    (voice available)
  refer      = final_risk >= referral_threshold (0.286; chosen for ~95% sensitivity on the clinical test set)
  subclinical bulbar alert = speech_changes == 0 and voice_risk >= alert_threshold (90% specificity on healthy voices)

voice_risk is the VOC-ALS model's calibrated probability, re-expressed under an even 1:1 ALS:healthy prior
(the model was trained on a 2:1 cohort, so its raw output is shifted upwards; 0.5 = neutral).
"""
from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from .features import CLINICAL_COLS, compute_flags, extract_voice_features_full

W_CLINICAL, W_VOICE = 0.75, 0.25
HIGH_TIER = 0.65
DISCLAIMER = "Clinical Decision Support Only — Not a Definitive Diagnosis"
TIERS = {
    "high": "High Priority — Expedited Neurology Specialist Referral",
    "moderate": "Moderate Risk — Targeted Workup & Short-Interval Re-evaluation",
    "low": "Low Risk — Routine Primary Care Follow-up",
}


class VoiceQualityError(ValueError):
    """Recording unusable (too short / not enough voiced sound / unreadable)."""


class TriageEngine:
    def __init__(self, models_dir: str | Path):
        m = Path(models_dir)
        self.clin = joblib.load(m / "fusion_model.joblib")
        self.vcfg = json.loads((m / "voice_config.json").read_text())
        self.voice = joblib.load(m / self.vcfg["model_file"])
        self.referral_threshold = float(self.clin["referral_threshold"])
        import shap
        self._explainer = shap.TreeExplainer(self.clin["base_model"])

    # ================================================================ clinical
    def _frame(self, patient: dict) -> pd.DataFrame:
        missing = [c for c in CLINICAL_COLS if c not in patient]
        if missing:
            raise ValueError(f"missing clinical fields: {missing}")
        df = pd.DataFrame([{c: patient[c] for c in CLINICAL_COLS}]).astype(float)   # None -> NaN (EMG not done)
        df[["umn_lmn_coexistence", "gold_coast_flag"]] = compute_flags(df)
        return df

    def clinical(self, patient: dict) -> dict:
        df = self._frame(patient)
        X = df[self.clin["features"]]
        # isotonic calibration has flat top/bottom bins (exactly 0 or 1); never present certainty
        risk = float(np.clip(self.clin["model"].predict_proba(X)[0, 1], 0.01, 0.99))
        sv =pd.Series(self._explainer.shap_values(X)[0], index=X.columns)
        domains = {d: float(sv[c].sum()) for d, c in self.clin["domains"].items()}
        return {
            "clinical_risk": risk,
            "flags": {k: int(df[k].iloc[0]) for k in ["umn_lmn_coexistence", "gold_coast_flag"]},
            "domain_shap": sorted(({"domain": d, "impact": round(v, 2)} for d, v in domains.items()),
                                  key=lambda r: -abs(r["impact"])),
            "feature_shap": {k: round(float(v), 3) for k, v in sv.sort_values(key=abs, ascending=False).items()},
        }

    # =================================================================== voice
    def _prior_correct(self, p: float) -> float:
        p = min(max(p, 1e-6), 1 - 1e-6)
        o = p / (1 - p) * self.vcfg["prior_correction_factor"]
        return o / (1 + o)

    def voice_band(self, score: float) -> str:
        b = self.vcfg["bands"]
        return "elevated" if score >= b["elevated_from"] else "borderline" if score >= b["low_below"] else "low"

    def _voice_contributions(self, X: pd.DataFrame, top: int = 5) -> list[dict]:
        """Per-feature log-odds contributions of the logistic-regression voice model, averaged over its 5
        calibration folds (feature value standardised x coefficient; 0 where a fold did not select it)."""
        total = pd.Series(0.0, index=X.columns)
        ccs = self.voice["model"].calibrated_classifiers_
        for cc in ccs:
            pipe = cc.estimator
            xs = pipe.named_steps["sc"].transform(pipe.named_steps["imp"].transform(X))[0]
            mask = pipe.named_steps["kb"].get_support()
            contrib = np.zeros(len(X.columns))
            contrib[mask] = pipe.named_steps["clf"].coef_[0] * xs[mask]
            total += contrib
        total /= len(ccs)
        out = []
        for k, v in total.sort_values(key=abs, ascending=False).head(top).items():
            out.append({"feature": k.removeprefix("A_vf_").removeprefix("A_"), "impact": round(float(v), 3),
                        "direction": "towards ALS" if v > 0 else "towards healthy"})
        return out

    def voice_from_wav(self, wav_path: str | Path, sex: str | None = None) -> dict:
        gate = self.vcfg["quality_gate"]
        try:
            f = extract_voice_features_full(str(wav_path), sex=sex, target_sr=self.vcfg["sample_rate"])
        except Exception as e:  # unreadable / corrupt / unsupported audio
            raise VoiceQualityError(f"could not read audio: {e}") from e
        if f["vf_duration_s"] < gate["min_duration_s"]:
            raise VoiceQualityError(f"recording too short ({f['vf_duration_s']:.1f}s); sustain 'aaah' for ~4 s")
        if not np.isfinite(f.get("vf_voiced_frac", np.nan)) or f["vf_voiced_frac"] < gate["min_voiced_frac"]:
            raise VoiceQualityError(f"not enough steady voice ({f.get('vf_voiced_frac', 0):.0%} voiced); "
                                    "sustain 'aaah' in a quiet room")
        row = {f"A_{k}": f.get(k, np.nan) for k in f}
        row["sex_male"] = (1 if str(sex).upper().startswith("M") else 0) if sex else np.nan
        X = pd.DataFrame([{c: row.get(c, np.nan) for c in self.voice["features"]}]).astype(float)
        raw = float(self.voice["model"].predict_proba(X)[0, 1])
        score = self._prior_correct(raw)
        r2 = lambda k: round(float(f[k]), 2) if np.isfinite(f.get(k, np.nan)) else None
        return {
            "status": "ok",
            "voice_risk_score": round(score, 4),
            "voice_risk_raw": round(raw, 4),
            "band": self.voice_band(score),
            "jitter_pct": r2("vf_jitter_local"),
            "shimmer_pct": r2("vf_shimmer_local"),
            "hnr_db": r2("vf_hnr_db"),
            "f0_std": r2("vf_f0_std_hz"),
            "cpps_db": r2("vf_cpps_db"),
            "f0_std_st": r2("vf_f0_std_st"),
            "duration_s": round(float(f["vf_duration_s"]), 2),
            "voiced_fraction": round(float(f["vf_voiced_frac"]), 3),
            "top_contributions": self._voice_contributions(X),
            "reference_values": self.vcfg["reference_values"],
            "sex_used": sex,
        }

    # ============================================================ late fusion
    def tier(self, risk: float) -> str:
        return TIERS["high"] if risk >= HIGH_TIER else TIERS["moderate"] if risk >= self.referral_threshold else TIERS["low"]

    def assess(self, patient: dict, voice_risk: float | None = None) -> dict:
        c = self.clinical(patient)
        cr = c["clinical_risk"]
        final = cr if voice_risk is None else W_CLINICAL * cr + W_VOICE * voice_risk
        alert = bool(voice_risk is not None and patient.get("speech_changes", 0) == 0
                     and voice_risk >= self.vcfg["alert_threshold"])
        return {
            "final_risk": round(final, 4),
            "clinical_risk": round(cr, 4),
            "voice_risk": None if voice_risk is None else round(voice_risk, 4),
            "mode": "clinical+voice" if voice_risk is not None else "clinical_only",
            "risk_tier": self.tier(final),
            "refer": bool(final >= self.referral_threshold),
            "referral_threshold": round(self.referral_threshold, 4),
            "confidence_score": 70 + (18 if patient.get("emg_findings") is not None else 0)
                                + (12 if voice_risk is not None else 0),
            "subclinical_bulbar_alert": alert,
            "domain_shap": c["domain_shap"],
            "feature_shap": c["feature_shap"],
            "shap_units": "log-odds (TreeSHAP on the clinical model)",
            "flags": c["flags"],
            "clinical_summary": self._summary(patient, c["domain_shap"], final, voice_risk, alert),
            "next_test_recommendations": self._recommendations(patient, final, voice_risk),
            "disclaimer": DISCLAIMER,
        }

    def what_if(self, patient: dict, voice_risk: float | None, overrides: dict) -> dict:
        a = self.assess(patient, voice_risk)
        b = self.assess({**patient, **overrides}, voice_risk)
        return {"original_risk": a["final_risk"], "simulated_risk": b["final_risk"],
                "delta": round(b["final_risk"] - a["final_risk"], 4), "updated_risk_tier": b["risk_tier"],
                "original_risk_tier": a["risk_tier"]}

    # ---------------------------------------------------------------- text
    @staticmethod
    def _summary(p, shap_rows, final, voice_risk, alert) -> str:
        up = [r["domain"] for r in sorted(shap_rows, key=lambda r: -r["impact"]) if r["impact"] > 0.1][:2]
        down = [r["domain"] for r in sorted(shap_rows, key=lambda r: r["impact"]) if r["impact"] < -0.1][:1]
        s = (f"The main risk drivers are {' and '.join(up)}." if len(up) > 1
             else f"The main risk driver is {up[0]}." if up
             else "No single clinical domain strongly raises risk.")
        if down:
            s += f" {down[0]} lowers the score."
        if p.get("sensory_loss_or_pain"):
            s += " Sensory symptoms point toward an ALS mimic."
        if voice_risk is not None:
            s += f" The voice biomarker score is {round(voice_risk * 100)}%."
        if alert:
            s += " Voice acoustics suggest subclinical bulbar involvement despite no reported speech change."
        return s + f" Overall risk is {round(final * 100)}%; this supports, but does not replace, specialist judgment."

    @staticmethod
    def _recommendations(p, final, voice_risk) -> list[dict]:
        recs = []
        if p.get("emg_findings") is None:
            recs.append({"test": "Order EMG / Nerve Conduction Study",
                         "reason": "Highest impact to resolve uncertainty between ALS and mimics."})
        if voice_risk is None:
            recs.append({"test": "Run Voice Check (sustained “aaah”)",
                         "reason": "Adds acoustic evidence of subclinical bulbar involvement."})
        if final >= HIGH_TIER or p.get("shortness_of_breath"):
            recs.append({"test": "Baseline FVC Spirometry",
                         "reason": "Recommended before the neurology consult for high-priority referrals."})
        if p.get("sensory_loss_or_pain"):
            recs.append({"test": "Cervical/lumbar MRI",
                         "reason": "Sensory findings raise concern for myelopathy or neuropathy mimics."})
        return recs

    # ------------------------------------------------------------ benchmarks
    def benchmarks(self) -> dict:
        t = self.clin["test_metrics"]["calibrated @referral thr 0.29"]
        v = self.vcfg["nested_cv"]
        return {
            "voice": [["AUROC", f"{v['AUC']:.3f} ± {v['AUC_sd']:.3f}"],
                      ["Sensitivity", f"{v['Sensitivity@prev']:.2f}"],
                      ["Specificity", f"{v['Specificity@prev']:.2f}"],
                      ["Validation", "nested 5×5-fold CV, 153 real speakers (VOC-ALS)"]],
            "clinical": [["AUROC", f"{t['auc']:.3f}"],
                         ["Brier score", f"{t['brier']:.3f}"],
                         ["Calibration error (ECE)", f"{t['ece']:.3f}"],
                         ["Sensitivity @ referral threshold", f"{t['recall']:.2f}"],
                         ["Specificity @ referral threshold", f"{t['specificity']:.2f}"],
                         ["Validation", "held-out test set, simulated Gold Coast cohorts"]],
        }
