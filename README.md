# Explainable ML-Based Early ALS Clinical Triage

This is a React UI (repo root, Vite) plus a FastAPI backend (`backend/`). The backend runs late fusion of a clinical model and a voice model.

```
UI (React, :5173) ──► FastAPI (:8000) ──► clinical model (XGBoost + SHAP)   ┐
                                    └──► voice model (VOC-ALS, "aaah")      ┴─► 0.75·clinical + 0.25·voice
```

## Run the demo
```bash
# 1) backend
cd backend
uv venv --python 3.12 .venv && uv pip install -r requirements.txt
.venv/Scripts/python -m uvicorn app.main:app --port 8000

# 2) frontend (new terminal, repo root)
npm install
npm run dev            # open http://localhost:5173
```
For the voice check, either click **Record 5 seconds** and allow the microphone (the patient says a steady "aaah"), or upload or drag in an audio file.

**UI features:** demo cases, live results as you type, an animated risk gauge, SHAP explanations by domain or by finding, a guided voice check (live level meter, playback, healthy vs ALS reference values), a what-if simulator, a next-test checklist, a printable referral letter (PDF), light/dark theme, and a mobile layout.

> If `npm run dev` was already running before you pulled, restart it once, because new dependencies were added.

See [backend/README.md](backend/README.md) for the API, the models, validation results and limitations.
