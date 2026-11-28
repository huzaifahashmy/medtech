// Live API client for the FastAPI backend (backend/). Override the URL with VITE_API_URL in .env.local.
export const API = import.meta.env.VITE_API_URL || "http://localhost:8000";

export const CASES = [
    {
        age: 62,
        symptom_duration_months: 8,
        progressive_weakness: 1,
        affected_regions_count: 2,
        muscle_twitching: 1,
        muscle_atrophy: 1,
        reflex_abnormalities: 2,
        muscle_stiffness: 1,
        speech_changes: 1,
        swallowing_difficulties: 0,
        shortness_of_breath: 0,
        emg_findings: null,
        sensory_loss_or_pain: 0,
    },
    {
        age: 64,
        symptom_duration_months: 14,
        progressive_weakness: 1,
        affected_regions_count: 2,
        muscle_twitching: 1,
        muscle_atrophy: 1,
        reflex_abnormalities: 2,
        muscle_stiffness: 0,
        speech_changes: 0,
        swallowing_difficulties: 0,
        shortness_of_breath: 0,
        emg_findings: null,
        sensory_loss_or_pain: 1,
    },
    {
        age: 34,
        symptom_duration_months: 3,
        progressive_weakness: 0,
        affected_regions_count: 1,
        muscle_twitching: 1,
        muscle_atrophy: 0,
        reflex_abnormalities: 0,
        muscle_stiffness: 0,
        speech_changes: 0,
        swallowing_difficulties: 0,
        shortness_of_breath: 0,
        emg_findings: 0,
        sensory_loss_or_pain: 0,
    },
];

// Same cut-offs as the backend: 0.65 = high priority, 0.286 = model referral threshold.
export const REFERRAL_THRESHOLD = 0.286;
export const tierOf = (r) =>
    r >= 0.65
        ? ["High Priority — Expedited Neurology Specialist Referral", "#ef5b5b"]
        : r >= REFERRAL_THRESHOLD
          ? [
                "Moderate Risk — Targeted Workup & Short-Interval Re-evaluation",
                "#e5a23a",
            ]
          : ["Low Risk — Routine Primary Care Follow-up", "#34c38f"];

async function call(path, options) {
    let r;
    try {
        r = await fetch(API + path, options);
    } catch {
        throw new Error(`Backend not reachable at ${API}. Start it: cd backend && uvicorn app.main:app --port 8000`);
    }
    const body = await r.json().catch(() => ({}));
    if (!r.ok) {
        const d = body.detail;
        throw new Error(typeof d === "string" ? d : JSON.stringify(d ?? body));
    }
    return body;
}

const postJSON = (path, data) =>
    call(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
    });

export const predictClinical = (patient, voiceRisk = null) =>
    postJSON("/predict/clinical", { patient, voice_risk: voiceRisk });

export const whatIf = (patient, voiceRisk, overrides) =>
    postJSON("/what-if", { patient, voice_risk: voiceRisk ?? null, overrides });

export function predictVoice(file, sex = null) {
    const fd = new FormData();
    fd.append("file", file, file.name || "voice.wav");
    if (sex) fd.append("sex", sex);
    return call("/predict/voice", { method: "POST", body: fd });
}

export const getBenchmarks = () => call("/benchmarks");

// ---------------------------------------------------------------------------
// Microphone -> WAV (the backend reads WAV; browsers record webm/mp4, so decode and re-encode here).
export async function recordWav(seconds = 4) {
    if (!navigator.mediaDevices?.getUserMedia)
        throw new Error("Microphone not available (use http://localhost or https).");
    const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    try {
        const rec = new MediaRecorder(stream);
        const chunks = [];
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        const done = new Promise((res) => (rec.onstop = res));
        rec.start();
        await new Promise((res) => setTimeout(res, seconds * 1000));
        rec.stop();
        await done;
        const blob = new Blob(chunks, { type: rec.mimeType });
        const ctx = new AudioContext();
        try {
            const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
            return new File([encodeWav(audio)], "voice.wav", { type: "audio/wav" });
        } finally {
            ctx.close();
        }
    } finally {
        stream.getTracks().forEach((t) => t.stop());
    }
}

function encodeWav(audio) {
    // mono 16-bit PCM at the context sample rate (backend resamples to 8 kHz)
    const n = audio.length;
    const sr = audio.sampleRate;
    const mono = new Float32Array(n);
    for (let c = 0; c < audio.numberOfChannels; c++) {
        const d = audio.getChannelData(c);
        for (let i = 0; i < n; i++) mono[i] += d[i] / audio.numberOfChannels;
    }
    const buf = new ArrayBuffer(44 + n * 2);
    const v = new DataView(buf);
    const str = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
    str(0, "RIFF");
    v.setUint32(4, 36 + n * 2, true);
    str(8, "WAVE");
    str(12, "fmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 1, true);
    v.setUint32(24, sr, true);
    v.setUint32(28, sr * 2, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);
    str(36, "data");
    v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
        const s = Math.max(-1, Math.min(1, mono[i]));
        v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buf;
}
