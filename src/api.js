// Client for the FastAPI backend (backend/). Override the URL with VITE_API_URL in .env.local.
export const API = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/$/, "");

export class ApiError extends Error {
    constructor(message, status = 0) {
        super(message);
        this.status = status; // 0 = network / backend unreachable
    }
}

async function call(path, options = {}) {
    let r;
    try {
        r = await fetch(API + path, options);
    } catch {
        throw new ApiError(`Backend not reachable at ${API}`, 0);
    }
    const body = await r.json().catch(() => ({}));
    if (!r.ok) {
        const d = body.detail;
        const msg = typeof d === "string"
            ? d
            : Array.isArray(d)
              ? d.map((e) => `${(e.loc || []).slice(-1)[0] ?? "input"}: ${e.msg}`).join("; ")
              : `Request failed (${r.status})`;
        throw new ApiError(msg, r.status);
    }
    return body;
}

const postJSON = (path, data, signal) =>
    call(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        signal,
    });

export const getHealth = () => call("/health");
export const getBenchmarks = () => call("/benchmarks");

export const predictClinical = (patient, voiceRisk = null) =>
    postJSON("/predict/clinical", { patient, voice_risk: voiceRisk });

export const whatIf = (patient, voiceRisk, overrides) =>
    postJSON("/what-if", { patient, voice_risk: voiceRisk ?? null, overrides });

export function predictVoice(file, sex = null) {
    const fd = new FormData();
    fd.append("file", file, file.name || "voice.wav");
    if (sex === "M" || sex === "F") fd.append("sex", sex);
    return call("/predict/voice", { method: "POST", body: fd });
}
