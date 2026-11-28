"""Request / response models (validated; ranges match the clinical model's training schema)."""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

Bin = Literal[0, 1]
Tri = Literal[0, 1, 2]


class Patient(BaseModel):
    model_config = ConfigDict(extra="forbid", json_schema_extra={"example": {
        "age": 62, "symptom_duration_months": 8, "progressive_weakness": 1, "affected_regions_count": 2,
        "muscle_twitching": 1, "muscle_atrophy": 1, "reflex_abnormalities": 2, "muscle_stiffness": 1,
        "speech_changes": 1, "swallowing_difficulties": 0, "shortness_of_breath": 0, "emg_findings": None,
        "sensory_loss_or_pain": 0}})

    age: float = Field(..., ge=18, le=100, description="years")
    symptom_duration_months: float = Field(..., ge=0, le=240, description="months since first symptom")
    progressive_weakness: Bin
    affected_regions_count: int = Field(..., ge=0, le=4, description="of bulbar, cervical, thoracic, lumbosacral")
    muscle_twitching: Bin = Field(..., description="fasciculations (LMN)")
    muscle_atrophy: Bin = Field(..., description="wasting (LMN)")
    reflex_abnormalities: Tri = Field(..., description="0 normal / 1 reduced (LMN) / 2 brisk (UMN)")
    muscle_stiffness: Bin = Field(..., description="spasticity (UMN)")
    speech_changes: Tri = Field(..., description="0 none / 1 mild / 2 severe dysarthria")
    swallowing_difficulties: Tri = Field(..., description="0 none / 1 mild / 2 severe dysphagia")
    shortness_of_breath: Bin
    emg_findings: Optional[Bin] = Field(None, description="0 normal / 1 denervation / null = not done")
    sensory_loss_or_pain: Bin = Field(..., description="key ALS-mimic filter")


class ClinicalRequest(BaseModel):
    patient: Patient
    voice_risk: Optional[float] = Field(None, ge=0, le=1, description="voice_risk_score from POST /predict/voice")


class WhatIfRequest(BaseModel):
    patient: Patient
    voice_risk: Optional[float] = Field(None, ge=0, le=1)
    overrides: dict = Field(..., description="clinical fields to change, e.g. {\"emg_findings\": 1}")


class ShapRow(BaseModel):
    domain: str
    impact: float


class Recommendation(BaseModel):
    test: str
    reason: str


class AssessResponse(BaseModel):
    final_risk: float
    clinical_risk: float
    voice_risk: Optional[float]
    mode: Literal["clinical_only", "clinical+voice"]
    risk_tier: str
    refer: bool
    referral_threshold: float
    confidence_score: int
    subclinical_bulbar_alert: bool
    domain_shap: list[ShapRow]
    feature_shap: dict[str, float]
    shap_units: str
    flags: dict[str, int]
    clinical_summary: str
    next_test_recommendations: list[Recommendation]
    disclaimer: str


class VoiceContribution(BaseModel):
    feature: str
    impact: float
    direction: str


class VoiceResponse(BaseModel):
    status: Literal["ok"]
    voice_risk_score: float = Field(..., description="P(ALS-like voice), even prior; 0.5 = neutral")
    voice_risk_raw: float = Field(..., description="model output under the 2:1 training prior")
    band: Literal["low", "borderline", "elevated"]
    jitter_pct: Optional[float]
    shimmer_pct: Optional[float]
    hnr_db: Optional[float]
    f0_std: Optional[float] = Field(None, description="F0 standard deviation, Hz")
    cpps_db: Optional[float]
    f0_std_st: Optional[float]
    duration_s: float
    voiced_fraction: float
    top_contributions: list[VoiceContribution]
    reference_values: dict
    sex_used: Optional[str]


class TriageResponse(BaseModel):
    assessment: AssessResponse
    voice: Optional[VoiceResponse]
    voice_error: Optional[str] = Field(None, description="why the recording was rejected (assessment is clinical-only)")


class WhatIfResponse(BaseModel):
    original_risk: float
    simulated_risk: float
    delta: float
    updated_risk_tier: str
    original_risk_tier: str
