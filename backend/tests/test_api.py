"""End-to-end API tests.   Run from backend/:  .venv/Scripts/python -m pytest -q

Audio tests use a synthetic sustained vowel (no patient data in the repo). If the VOC-ALS dataset is available
locally, set VOC_ALS_DIR=<...>/voc_als to also check that live extraction reproduces the training features.
"""
import io
import json
import os
import wave
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.main import app

ALS = dict(age=62, symptom_duration_months=8, progressive_weakness=1, affected_regions_count=2, muscle_twitching=1,
           muscle_atrophy=1, reflex_abnormalities=2, muscle_stiffness=1, speech_changes=1, swallowing_difficulties=0,
           shortness_of_breath=0, emg_findings=None, sensory_loss_or_pain=0)
MIMIC = {**ALS, "age": 64, "symptom_duration_months": 14, "muscle_stiffness": 0, "speech_changes": 0,
         "sensory_loss_or_pain": 1}
BFS = dict(age=34, symptom_duration_months=3, progressive_weakness=0, affected_regions_count=1, muscle_twitching=1,
           muscle_atrophy=0, reflex_abnormalities=0, muscle_stiffness=0, speech_changes=0, swallowing_difficulties=0,
           shortness_of_breath=0, emg_findings=0, sensory_loss_or_pain=0)


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:      # runs lifespan -> loads models
        yield c


def wav_bytes(seconds=4.0, sr=16000, f0=125.0, silent=False, seed=0):
    """Synthetic sustained /a/: glottal-like harmonic source with mild jitter, shaped by /a/ formants."""
    rng = np.random.default_rng(seed)
    n = int(seconds * sr)
    if silent:
        y = rng.normal(0, 1e-4, n)
    else:
        f = f0 * (1 + 0.004 * rng.standard_normal(n).cumsum() / np.sqrt(n) + 0.01 * np.sin(2 * np.pi * 5 * np.arange(n) / sr))
        phase = 2 * np.pi * np.cumsum(f) / sr
        y = sum((1 / h) * np.sin(h * phase) * sum(np.exp(-((h * f0 - F) / B) ** 2) for F, B in
                                                    [(700, 150), (1200, 200), (2600, 300)]) for h in range(1, 30))
        y = y / np.abs(y).max() * 0.6 + rng.normal(0, 0.003, n)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes((np.clip(y, -1, 1) * 32767).astype("<i2").tobytes())
    return buf.getvalue()


# ------------------------------------------------------------------ basics
def test_health(client):
    r = client.get("/health").json()
    assert r["status"] == "ok" and 0 < r["referral_threshold"] < 1


def test_benchmarks(client):
    r = client.get("/benchmarks").json()
    assert {"voice", "clinical"} <= r.keys() and all(len(row) == 2 for row in r["voice"] + r["clinical"])


# ---------------------------------------------------------------- clinical
def test_clinical_ranking_and_shape(client):
    res = {k: client.post("/predict/clinical", json={"patient": p}).json() for k, p in
           [("als", ALS), ("mimic", MIMIC), ("bfs", BFS)]}
    for r in res.values():
        assert 0.01 <= r["final_risk"] <= 0.99 and r["mode"] == "clinical_only" and r["voice_risk"] is None
        assert r["final_risk"] == r["clinical_risk"]
        assert {d["domain"] for d in r["domain_shap"]} >= {"UMN signs", "LMN signs", "Bulbar"}
        assert r["disclaimer"] and r["clinical_summary"]
    assert res["als"]["final_risk"] > res["mimic"]["final_risk"] > res["bfs"]["final_risk"]
    assert res["als"]["refer"] and not res["bfs"]["refer"]
    assert res["als"]["confidence_score"] == 70 and res["bfs"]["confidence_score"] == 88   # EMG done for BFS


def test_late_fusion_rule(client):
    c = client.post("/predict/clinical", json={"patient": MIMIC}).json()
    f = client.post("/predict/clinical", json={"patient": MIMIC, "voice_risk": 0.9}).json()
    assert f["mode"] == "clinical+voice" and f["confidence_score"] == 82
    assert abs(f["final_risk"] - (0.75 * c["clinical_risk"] + 0.25 * 0.9)) < 1e-3
    assert f["subclinical_bulbar_alert"] is True                  # speech_changes == 0 and voice >= alert
    g = client.post("/predict/clinical", json={"patient": ALS, "voice_risk": 0.9}).json()
    assert g["subclinical_bulbar_alert"] is False                 # speech already affected -> no "subclinical"


@pytest.mark.parametrize("bad", [{"reflex_abnormalities": 3}, {"age": 5}, {"emg_findings": 2}, {"unknown_field": 1}])
def test_validation(client, bad):
    assert client.post("/predict/clinical", json={"patient": {**ALS, **bad}}).status_code == 422


def test_missing_field(client):
    p = dict(ALS); p.pop("age")
    assert client.post("/predict/clinical", json={"patient": p}).status_code == 422


def test_what_if(client):
    r = client.post("/what-if", json={"patient": BFS, "overrides": {"emg_findings": 1, "progressive_weakness": 1}}).json()
    assert r["simulated_risk"] > r["original_risk"] and abs(r["delta"] - (r["simulated_risk"] - r["original_risk"])) < 1e-3
    assert client.post("/what-if", json={"patient": BFS, "overrides": {"emg_findings": 5}}).status_code == 422
    assert client.post("/what-if", json={"patient": BFS, "overrides": {"nope": 1}}).status_code == 422


# ------------------------------------------------------------------- voice
def test_voice_ok(client):
    r = client.post("/predict/voice", files={"file": ("a.wav", wav_bytes(), "audio/wav")}, data={"sex": "M"})
    assert r.status_code == 200, r.text
    v = r.json()
    assert 0 <= v["voice_risk_score"] <= 1 and v["band"] in {"low", "borderline", "elevated"}
    assert v["duration_s"] == pytest.approx(4.0, abs=0.05) and v["voiced_fraction"] > 0.5
    assert v["jitter_pct"] is not None and v["hnr_db"] is not None and len(v["top_contributions"]) == 5


def test_voice_without_sex(client):
    assert client.post("/predict/voice", files={"file": ("a.wav", wav_bytes(f0=210), "audio/wav")}).status_code == 200


@pytest.mark.parametrize("audio,code", [(wav_bytes(silent=True), 422), (wav_bytes(seconds=0.6), 422), (b"", 422),
                                        (b"not audio at all", 422)])
def test_voice_rejected(client, audio, code):
    assert client.post("/predict/voice", files={"file": ("a.wav", audio, "audio/wav")}).status_code == code


def test_voice_bad_type(client):
    assert client.post("/predict/voice", files={"file": ("a.txt", b"x", "text/plain")}).status_code == 415
    assert client.post("/predict/voice", files={"file": ("a.wav", wav_bytes(), "audio/wav")},
                       data={"sex": "X"}).status_code == 422


# ------------------------------------------------------------------ triage
def test_triage_with_voice(client):
    r = client.post("/triage", data={"patient": json.dumps(MIMIC), "sex": "F"},
                    files={"file": ("a.wav", wav_bytes(f0=200), "audio/wav")}).json()
    a, v = r["assessment"], r["voice"]
    assert r["voice_error"] is None and a["mode"] == "clinical+voice"
    assert abs(a["final_risk"] - (0.75 * a["clinical_risk"] + 0.25 * v["voice_risk_score"])) < 1e-3


def test_triage_bad_voice_falls_back(client):
    r = client.post("/triage", data={"patient": json.dumps(ALS)},
                    files={"file": ("a.wav", wav_bytes(silent=True), "audio/wav")}).json()
    assert r["voice"] is None and r["voice_error"] and r["assessment"]["mode"] == "clinical_only"


def test_triage_clinical_only_and_bad_json(client):
    assert client.post("/triage", data={"patient": json.dumps(BFS)}).json()["assessment"]["mode"] == "clinical_only"
    assert client.post("/triage", data={"patient": "{broken"}).status_code == 422


# ------------------------------------------- optional: real VOC-ALS recordings
VOC = os.getenv("VOC_ALS_DIR")


@pytest.mark.skipif(not VOC, reason="set VOC_ALS_DIR to run against the real VOC-ALS recordings")
def test_live_extraction_matches_training(client):
    import pandas as pd
    from app.main import ENGINE
    vw, meta = pd.read_csv(Path(VOC) / "out/voc_vowels.csv"), pd.read_csv(Path(VOC) / "out/voc_meta.csv").set_index("raw_id")
    m = ENGINE.voice
    for raw in ["PZ001", "CT001", "PZ050", "CT020"]:
        sex = meta.sex[raw]
        row = vw[(vw.speaker_id == "VOC_" + raw) & (vw.vowel == "A")].iloc[0]
        X = pd.DataFrame([{c: (int(sex == "M") if c == "sex_male" else row[c[2:]]) for c in m["features"]}])
        with open(Path(VOC) / f"data/{raw}_phonationA.wav", "rb") as fh:
            v = client.post("/predict/voice", files={"file": ("a.wav", fh.read(), "audio/wav")}, data={"sex": sex}).json()
        assert abs(v["voice_risk_raw"] - m["model"].predict_proba(X)[0, 1]) < 1e-3
