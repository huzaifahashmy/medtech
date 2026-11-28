"""FastAPI backend: Explainable early-ALS clinical triage (clinical model + VOC-ALS voice model, late fusion).

Run:  uvicorn app.main:app --reload --port 8000      (from the backend/ folder)
Docs: http://localhost:8000/docs
"""
from __future__ import annotations

import json
import os
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal, Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import ValidationError

from .engine import TriageEngine, VoiceQualityError
from .schemas import (AssessResponse, ClinicalRequest, Patient, TriageResponse, VoiceResponse, WhatIfRequest,
                      WhatIfResponse)

MODELS_DIR = Path(os.getenv("MODELS_DIR", Path(__file__).resolve().parents[1] / "models"))
MAX_AUDIO_BYTES = 15 * 1024 * 1024
AUDIO_EXT = {".wav", ".flac", ".mp3", ".aiff", ".aif"}
ORIGINS = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,"
                                    "http://localhost:4173,http://127.0.0.1:4173").split(",")
ENGINE: TriageEngine | None = None


@asynccontextmanager
async def lifespan(_: FastAPI):
    global ENGINE
    ENGINE = TriageEngine(MODELS_DIR)
    yield


app = FastAPI(title="ALS Early Triage API", version="1.0.0", lifespan=lifespan,
              description="Decision support for referral only — not a diagnosis.")
app.add_middleware(CORSMiddleware, allow_origins=[o.strip() for o in ORIGINS if o.strip()],
                   allow_methods=["*"], allow_headers=["*"])


def _engine() -> TriageEngine:
    if ENGINE is None:
        raise HTTPException(503, "models not loaded")
    return ENGINE


async def _voice(file: UploadFile, sex: Optional[str]) -> dict:
    data = await file.read()
    if not data:
        raise VoiceQualityError("empty audio file")
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(413, f"audio larger than {MAX_AUDIO_BYTES // 2**20} MB")
    suffix = Path(file.filename or "").suffix.lower() or ".wav"
    if suffix not in AUDIO_EXT:
        raise HTTPException(415, f"unsupported audio type '{suffix}'; send WAV (or FLAC/MP3/AIFF)")
    fd, tmp = tempfile.mkstemp(suffix=suffix)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        return _engine().voice_from_wav(tmp, sex)
    finally:
        os.remove(tmp)


@app.get("/health")
def health():
    e = _engine()
    return {"status": "ok", "clinical_model": "fusion_model.joblib (XGBoost + isotonic)",
            "voice_model": f"{e.vcfg['model_file']} (VOC-ALS, LogReg, sustained /a/)",
            "referral_threshold": e.referral_threshold, "voice_alert_threshold": e.vcfg["alert_threshold"]}


@app.get("/benchmarks")
def benchmarks():
    return _engine().benchmarks()


@app.post("/predict/clinical", response_model=AssessResponse)
def predict_clinical(req: ClinicalRequest):
    """Clinical risk (+ late fusion when `voice_risk` from /predict/voice is supplied)."""
    return _engine().assess(req.patient.model_dump(), req.voice_risk)


@app.post("/predict/voice", response_model=VoiceResponse)
async def predict_voice(file: UploadFile = File(..., description="sustained 'aaah', ~4 s, WAV"),
                        sex: Optional[Literal["M", "F"]] = Form(None)):
    try:
        return await _voice(file, sex)
    except VoiceQualityError as e:
        raise HTTPException(422, str(e))


@app.post("/what-if", response_model=WhatIfResponse)
def what_if(req: WhatIfRequest):
    try:
        changed = Patient(**{**req.patient.model_dump(), **req.overrides}).model_dump()
    except ValidationError as e:
        raise HTTPException(422, json.loads(e.json()))
    return _engine().what_if(req.patient.model_dump(), req.voice_risk,
                             {k: changed[k] for k in req.overrides})


@app.post("/triage", response_model=TriageResponse)
async def triage(patient: str = Form(..., description="Patient JSON"),
                 file: Optional[UploadFile] = File(None), sex: Optional[Literal["M", "F"]] = Form(None)):
    """One call: clinical JSON + optional recording. A rejected recording falls back to clinical-only."""
    try:
        p = Patient(**json.loads(patient)).model_dump()
    except (ValidationError, json.JSONDecodeError, TypeError) as e:
        raise HTTPException(422, f"invalid patient JSON: {e}")
    voice, err = None, None
    if file is not None and file.filename:
        try:
            voice = await _voice(file, sex)
        except VoiceQualityError as e:
            err = str(e)
    return {"assessment": _engine().assess(p, voice["voice_risk_score"] if voice else None),
            "voice": voice, "voice_error": err}
