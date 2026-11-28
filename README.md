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
For the voice check, either click **Record 4 seconds** and allow the microphone (it records an "aaah"), or upload a `.wav`.

See [backend/README.md](backend/README.md) for the API, the models, validation results and limitations.
