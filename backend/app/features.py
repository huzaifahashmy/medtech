"""Shared feature code used by dataset building, validation AND the live backend.

Import from here everywhere so training and serving can never drift apart.
"""
from __future__ import annotations

import numpy as np

VOICE_COLS = [
    "voice_jitter_pct",
    "voice_shimmer_pct",
    "voice_hnr_db",
    "voice_f0_std",
    "voice_mfcc1_mean",
]
# Extra, more robust voice features (recommended for Phase 2 live-mic use).
VOICE_EXTRA_COLS = ["voice_f0_std_st", "voice_cpps_db"]
ALL_VOICE_COLS = VOICE_COLS + VOICE_EXTRA_COLS

CLINICAL_COLS = [
    "age",
    "symptom_duration_months",
    "progressive_weakness",
    "affected_regions_count",
    "muscle_twitching",
    "muscle_atrophy",
    "reflex_abnormalities",
    "muscle_stiffness",
    "speech_changes",
    "swallowing_difficulties",
    "shortness_of_breath",
    "emg_findings",
    "sensory_loss_or_pain",
]
FLAG_COLS = ["umn_lmn_coexistence", "gold_coast_flag"]
FUSION_FEATURES = CLINICAL_COLS + FLAG_COLS  # clinical model inputs (no voice)
MFCC_SR = 16000

# Clinical SHAP domains: per-feature SHAP values are summed within each domain.
CLINICAL_DOMAINS = {
    "History & demographics": ["age", "symptom_duration_months"],
    "Progression & spread": ["progressive_weakness", "affected_regions_count"],
    "LMN signs": ["muscle_twitching", "muscle_atrophy", "emg_findings"],
    "UMN signs": ["reflex_abnormalities", "muscle_stiffness"],
    "Bulbar": ["speech_changes", "swallowing_difficulties"],
    "Respiratory": ["shortness_of_breath"],
    "Sensory (mimic filter)": ["sensory_loss_or_pain"],
    "Gold Coast flags": ["umn_lmn_coexistence", "gold_coast_flag"],
}
assert sorted(sum(CLINICAL_DOMAINS.values(), [])) == sorted(FUSION_FEATURES)

# Expanded acoustic feature set for the standalone voice model.
VF_PERTURB = ["vf_jitter_local", "vf_jitter_rap", "vf_jitter_ppq5",
              "vf_shimmer_local", "vf_shimmer_db", "vf_shimmer_apq3", "vf_shimmer_apq5", "vf_shimmer_apq11"]
VF_NOISE = ["vf_hnr_db", "vf_cpps_db"]
VF_F0 = ["vf_f0_mean_st", "vf_f0_std_st", "vf_f0_range_st", "vf_f0_std_hz"]
VF_FORMANT = ["vf_f1_mean", "vf_f1_std", "vf_f2_mean", "vf_f2_std"]
# Pitch-dynamics features (inspired by J55/PPE/PFR/PVI in Vashkevich & Rushkevich 2021;
# own implementations, not exact reproductions).
VF_DYN = ["vf_jitter_ppq55", "vf_ppe", "vf_f0_fluct_rate", "vf_f0_tremor_st", "vf_f0_absdiff_st"]
VF_MFCC = ([f"vf_mfcc{i}_mean" for i in range(1, 13)] + [f"vf_mfcc{i}_std" for i in range(1, 13)]
           + [f"vf_dmfcc{i}_std" for i in range(1, 13)])
VF_CLASSIC = VF_PERTURB + VF_NOISE + VF_F0 + VF_FORMANT + VF_DYN
VF_ALL = VF_CLASSIC + VF_MFCC
# Shown to the clinician next to voice_risk_score.
VF_KEY_METRICS = ["vf_jitter_local", "vf_shimmer_local", "vf_hnr_db", "vf_cpps_db", "vf_f0_std_st"]


def _pitch_range(sex: str | None) -> tuple[float, float]:
    if sex is not None and str(sex).lower().startswith("m"):
        return 75.0, 300.0
    if sex is not None and str(sex).lower().startswith("f"):
        return 100.0, 500.0
    return 75.0, 500.0


def extract_voice_features(wav_path: str, sex: str | None = None) -> dict:
    """Extract voice biomarkers from a sustained vowel recording (/a/ preferred).

    Returns a dict with VOICE_COLS + VOICE_EXTRA_COLS (+ 'voice_duration_s').
    Any feature that cannot be computed is NaN.
    """
    import librosa
    import parselmouth
    from parselmouth.praat import call

    snd = parselmouth.Sound(str(wav_path))
    if snd.n_channels > 1:
        snd = snd.convert_to_mono()
    dur = snd.get_total_duration()
    # Analyse the stable middle of the phonation (drop onset/offset transients).
    trim = 0.25 if dur >= 2.0 else 0.1 * dur
    snd = snd.extract_part(from_time=trim, to_time=dur - trim, preserve_times=False)

    fmin, fmax = _pitch_range(sex)
    out = {c: np.nan for c in ALL_VOICE_COLS}
    out["voice_duration_s"] = float(dur)

    pitch = call(snd, "To Pitch", 0.0, fmin, fmax)
    f0 = pitch.selected_array["frequency"]
    f0 = f0[f0 > 0]
    if len(f0) >= 10:
        out["voice_f0_std"] = float(np.std(f0))
        st = 12.0 * np.log2(f0 / np.median(f0))
        out["voice_f0_std_st"] = float(np.std(st))

    pp = call(snd, "To PointProcess (periodic, cc)", fmin, fmax)
    try:
        out["voice_jitter_pct"] = 100.0 * call(pp, "Get jitter (local)", 0, 0, 0.0001, 0.02, 1.3)
        out["voice_shimmer_pct"] = 100.0 * call(
            [snd, pp], "Get shimmer (local)", 0, 0, 0.0001, 0.02, 1.3, 1.6
        )
    except Exception:
        pass

    harm = call(snd, "To Harmonicity (cc)", 0.01, fmin, 0.1, 1.0)
    out["voice_hnr_db"] = call(harm, "Get mean", 0, 0)

    try:
        cep = call(snd, "To PowerCepstrogram", 60.0, 0.002, 5000.0, 50.0)
        out["voice_cpps_db"] = call(
            cep, "Get CPPS", "no", 0.02, 0.0005, 60.0, 330.0, 0.05,
            "parabolic", 0.001, 0.05, "Straight", "Robust",
        )
    except Exception:
        pass

    y = snd.values[0].astype(np.float32)
    y = librosa.resample(y, orig_sr=int(snd.sampling_frequency), target_sr=MFCC_SR)
    mfcc = librosa.feature.mfcc(y=y, sr=MFCC_SR, n_mfcc=13)
    out["voice_mfcc1_mean"] = float(mfcc[1].mean())  # index 1 = 1st cepstral coef (c0 = energy)

    for k, v in out.items():
        if v is None or (isinstance(v, float) and not np.isfinite(v)):
            out[k] = np.nan
    return out


def compute_flags(df):
    """Gold-Coast-inspired flags from what the clinician has *at inference time*.

    NaN EMG (not done) counts as 'no EMG evidence', never as abnormal.
    """
    import pandas as pd

    emg_abn = df["emg_findings"].fillna(0) == 1
    umn = (df["reflex_abnormalities"] == 2) | (df["muscle_stiffness"] == 1)
    lmn = (df["muscle_atrophy"] == 1) | (df["muscle_twitching"] == 1) | emg_abn
    coexist = (umn & lmn).astype(int)
    gc = ((df["progressive_weakness"] == 1) & ((coexist == 1) | ((df["affected_regions_count"] >= 2) & lmn))).astype(int)
    return pd.DataFrame({"umn_lmn_coexistence": coexist, "gold_coast_flag": gc}, index=df.index)


def _ppq55(period_times: np.ndarray) -> float:
    """Long-term jitter: mean |T_i - mean(T_{i-27..i+27})| / mean(T), %, on plausible periods."""
    T = np.diff(period_times)
    T = T[(T > 1e-4) & (T < 0.02)]
    if len(T):
        T = T[np.abs(T / np.median(T) - 1) < 0.3]  # drop octave jumps / missed periods
    if len(T) < 60:
        return np.nan
    k = np.ones(55) / 55
    local = np.convolve(T, k, mode="valid")  # centred 55-point means
    return float(100.0 * np.mean(np.abs(T[27:-27] - local)) / np.mean(T))


def _pitch_dynamics(st: np.ndarray, dt: float) -> dict:
    """st: contiguous voiced pitch contour in semitones, frame step dt seconds."""
    out = {k: np.nan for k in ["vf_ppe", "vf_f0_fluct_rate", "vf_f0_tremor_st", "vf_f0_absdiff_st"]}
    if len(st) < 30:
        return out
    # PPE-style: entropy of AR(2)-whitened pitch residual (Little et al. 2009 idea)
    X = np.c_[st[1:-1], st[:-2], np.ones(len(st) - 2)]
    coef, *_ = np.linalg.lstsq(X, st[2:], rcond=None)
    e = st[2:] - X @ coef
    h, _ = np.histogram(e, bins=30, range=tuple(np.percentile(e, [1, 99])))
    q = h[h > 0] / h.sum()
    out["vf_ppe"] = float(-(q * np.log(q)).sum() / np.log(30))
    # slow trend (250 ms moving average) vs fluctuation around it
    w = max(3, int(round(0.25 / dt)) | 1)
    trend = np.convolve(np.pad(st, w // 2, mode="edge"), np.ones(w) / w, mode="valid")
    resid = st - trend
    out["vf_f0_tremor_st"] = float(np.std(resid))
    sm = np.convolve(resid, np.ones(3) / 3, mode="same")
    changes = np.sum(np.diff(np.sign(np.diff(sm))) != 0)
    out["vf_f0_fluct_rate"] = float(changes / (len(st) * dt))  # direction changes per second
    out["vf_f0_absdiff_st"] = float(np.mean(np.abs(np.diff(st))))
    return out


def extract_voice_features_full(wav_path: str, sex: str | None = None, target_sr: int | None = None) -> dict:
    """Expanded acoustic features (VF_ALL) for the standalone voice model.

    Sustained /a/ expected. Returns {feature: float}, NaN where not computable,
    plus 'vf_duration_s' and 'vf_voiced_frac' for quality gating.
    target_sr: optionally downsample first (e.g. 8000 to match VOC-ALS phone recordings).
    """
    import librosa
    import parselmouth
    from parselmouth.praat import call

    snd = parselmouth.Sound(str(wav_path))
    if snd.n_channels > 1:
        snd = snd.convert_to_mono()
    if target_sr and snd.sampling_frequency > target_sr:
        snd = snd.resample(target_sr)
    dur = snd.get_total_duration()
    trim = 0.25 if dur >= 2.0 else 0.1 * dur
    snd = snd.extract_part(from_time=trim, to_time=dur - trim, preserve_times=False)
    fmin, fmax = _pitch_range(sex)
    out = {c: np.nan for c in VF_ALL}
    out["vf_duration_s"] = float(dur)

    pitch = call(snd, "To Pitch", 0.0, fmin, fmax)
    f0_all = pitch.selected_array["frequency"]
    times = pitch.xs()
    voiced = f0_all > 0
    out["vf_voiced_frac"] = float(voiced.mean()) if len(f0_all) else 0.0
    f0 = f0_all[voiced]
    if len(f0) >= 10:
        st = 12.0 * np.log2(f0 / 100.0)  # semitones re 100 Hz
        out["vf_f0_mean_st"] = float(np.mean(st))
        out["vf_f0_std_st"] = float(np.std(st))
        out["vf_f0_range_st"] = float(np.percentile(st, 95) - np.percentile(st, 5))
        out["vf_f0_std_hz"] = float(np.std(f0))
        # longest contiguous voiced run for contour dynamics
        runs = np.split(np.arange(len(f0_all)), np.where(np.diff(voiced.astype(int)) != 0)[0] + 1)
        run = max((r for r in runs if voiced[r[0]]), key=len)
        out.update(_pitch_dynamics(12.0 * np.log2(f0_all[run] / 100.0), float(pitch.time_step)))

    pp = call(snd, "To PointProcess (periodic, cc)", fmin, fmax)
    jit = {"vf_jitter_local": "Get jitter (local)", "vf_jitter_rap": "Get jitter (rap)",
           "vf_jitter_ppq5": "Get jitter (ppq5)"}
    for k, cmd in jit.items():
        try:
            out[k] = 100.0 * call(pp, cmd, 0, 0, 0.0001, 0.02, 1.3)
        except Exception:
            pass
    shim = {"vf_shimmer_local": ("Get shimmer (local)", 100.0), "vf_shimmer_db": ("Get shimmer (local_dB)", 1.0),
            "vf_shimmer_apq3": ("Get shimmer (apq3)", 100.0), "vf_shimmer_apq5": ("Get shimmer (apq5)", 100.0),
            "vf_shimmer_apq11": ("Get shimmer (apq11)", 100.0)}
    for k, (cmd, scale) in shim.items():
        try:
            out[k] = scale * call([snd, pp], cmd, 0, 0, 0.0001, 0.02, 1.3, 1.6)
        except Exception:
            pass

    n_pts = int(call(pp, "Get number of points"))
    pts = np.array([call(pp, "Get time from index", i) for i in range(1, n_pts + 1)])
    out["vf_jitter_ppq55"] = _ppq55(pts)

    harm = call(snd, "To Harmonicity (cc)", 0.01, fmin, 0.1, 1.0)
    out["vf_hnr_db"] = call(harm, "Get mean", 0, 0)
    try:
        cep = call(snd, "To PowerCepstrogram", 60.0, 0.002, 5000.0, 50.0)
        out["vf_cpps_db"] = call(cep, "Get CPPS", "no", 0.02, 0.0005, 60.0, 330.0, 0.05,
                                 "parabolic", 0.001, 0.05, "Straight", "Robust")
    except Exception:
        pass

    fmax_formant = 5000.0 if (sex is not None and str(sex).upper().startswith("M")) else 5500.0
    formant = snd.to_formant_burg(time_step=0.01, max_number_of_formants=5,
                                  maximum_formant=fmax_formant, window_length=0.025, pre_emphasis_from=50.0)
    for n in (1, 2):
        vals = np.array([formant.get_value_at_time(n, t) for t in times[voiced]], float)
        vals = vals[np.isfinite(vals)]
        if len(vals) >= 10:
            out[f"vf_f{n}_mean"] = float(np.mean(vals))
            out[f"vf_f{n}_std"] = float(np.std(vals))

    y = snd.values[0].astype(np.float32)
    y = librosa.resample(y, orig_sr=int(snd.sampling_frequency), target_sr=MFCC_SR)
    mfcc = librosa.feature.mfcc(y=y, sr=MFCC_SR, n_mfcc=13)[1:13]  # c1..c12 (c0 = energy, dropped)
    width = min(9, mfcc.shape[1] - (1 - mfcc.shape[1] % 2))
    d = librosa.feature.delta(mfcc, width=max(3, width))
    for i in range(12):
        out[f"vf_mfcc{i + 1}_mean"] = float(mfcc[i].mean())
        out[f"vf_mfcc{i + 1}_std"] = float(mfcc[i].std())
        out[f"vf_dmfcc{i + 1}_std"] = float(d[i].std())

    for k, v in out.items():
        if v is None or not np.isfinite(v):
            out[k] = np.nan
    return out


DDK_FEATS = ["ddk_rate", "ddk_interval_cv", "ddk_n_syllables", "ddk_duration_s", "ddk_peak_db_sd", "ddk_slowdown",
             "ddk_env_rate_hz"]


def extract_ddk_features(wav_path: str) -> dict:
    """Diadochokinetic (/pa/ /ta/ /ka/ repetition) features from the intensity envelope.

    ddk_rate: syllables per second; ddk_interval_cv: irregularity of syllable timing;
    ddk_peak_db_sd: loudness variability; ddk_slowdown: 2nd-half / 1st-half mean interval (fatigue).
    """
    import librosa
    from scipy.signal import find_peaks

    y, sr = librosa.load(str(wav_path), sr=None, mono=True)
    hop = int(0.005 * sr)
    rms = librosa.feature.rms(y=y, frame_length=int(0.02 * sr), hop_length=hop)[0]
    db = librosa.amplitude_to_db(rms + 1e-10, ref=np.max)
    db = np.convolve(db, np.ones(5) / 5, mode="same")
    out = {k: np.nan for k in DDK_FEATS}
    active = np.where(db > -35)[0]
    if len(active) < 10:
        return out
    seg = db[active[0]: active[-1] + 1]
    e = rms[active[0]: active[-1] + 1]
    if len(e) > 100:  # dominant envelope modulation (1-12 Hz): rhythm estimate independent of peak picking
        spec = np.abs(np.fft.rfft((e - e.mean()) * np.hanning(len(e)), n=8192))
        fr = np.fft.rfftfreq(8192, 0.005)
        band = (fr > 1) & (fr < 12)
        out["ddk_env_rate_hz"] = float(fr[band][np.argmax(spec[band])])
    pk, _ = find_peaks(seg, distance=int(0.07 / 0.005), prominence=5)
    if len(pk) < 4:
        out["ddk_n_syllables"] = float(len(pk))
        return out
    t = pk * 0.005
    iv = np.diff(t)
    half = len(iv) // 2
    out.update(ddk_rate=float((len(pk) - 1) / (t[-1] - t[0])), ddk_interval_cv=float(np.std(iv) / np.mean(iv)),
               ddk_n_syllables=float(len(pk)), ddk_duration_s=float(t[-1] - t[0]),
               ddk_peak_db_sd=float(np.std(seg[pk])),
               ddk_slowdown=float(np.mean(iv[half:]) / np.mean(iv[:half])) if half >= 2 else np.nan)
    return out
