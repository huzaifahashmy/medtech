// Microphone recording -> 16-bit mono WAV (the backend reads WAV; browsers record webm/mp4,
// so the recording is decoded and re-encoded here). Also exposes a live input level for the UI meter.

export function micSupported() {
    return !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && window.AudioContext);
}

const abortError = () => new DOMException("Recording cancelled", "AbortError");

/**
 * Record `seconds` of audio.
 * onLevel(0..1) ~60x/s with the input level; onTick(remainingSeconds) every 100 ms.
 * Returns { promise, cancel }. promise -> { file (WAV), url, peaks, duration }; rejects with AbortError on cancel.
 */
export function record(seconds, { onLevel, onTick } = {}) {
    let cancelled = false;
    let wake = () => {};
    const promise = (async () => {
        if (!micSupported())
            throw new Error("This browser cannot record audio. Use a recent Chrome, Edge, Firefox or Safari on localhost or https.");
        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
            });
        } catch (e) {
            throw new Error(
                e?.name === "NotAllowedError"
                    ? "Microphone permission was denied. Allow it from the browser's address bar and try again."
                    : e?.name === "NotFoundError"
                      ? "No microphone was found."
                      : `Microphone error: ${e?.message || e}`,
            );
        }
        const ctx = new AudioContext();
        let raf = 0, ticker = 0, timer = 0, rec = null;
        try {
            if (cancelled) throw abortError();
            rec = new MediaRecorder(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 1024;
            ctx.createMediaStreamSource(stream).connect(analyser);
            const buf = new Float32Array(analyser.fftSize);
            const meter = () => {
                analyser.getFloatTimeDomainData(buf);
                let s = 0;
                for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
                onLevel?.(Math.min(1, Math.sqrt(s / buf.length) * 6));
                raf = requestAnimationFrame(meter);
            };
            meter();

            const chunks = [];
            rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
            const stopped = new Promise((res) => (rec.onstop = res));
            const t0 = performance.now();
            rec.start();
            ticker = setInterval(() => onTick?.(Math.max(0, seconds - (performance.now() - t0) / 1000)), 100);
            await new Promise((res) => {
                wake = res;
                timer = setTimeout(res, seconds * 1000);
            });
            rec.stop();
            await stopped;
            if (cancelled) throw abortError();
            return await toWav(new Blob(chunks, { type: rec.mimeType || "audio/webm" }));
        } finally {
            cancelAnimationFrame(raf);
            clearInterval(ticker);
            clearTimeout(timer);
            if (rec && rec.state !== "inactive") rec.stop();
            stream.getTracks().forEach((t) => t.stop());
            ctx.close().catch(() => {});
            onLevel?.(0);
        }
    })();
    return {
        promise,
        cancel: () => {
            cancelled = true;
            wake();
        },
    };
}

/** Decode any browser-playable audio Blob/File to { file (WAV), url, peaks, duration }. */
export async function toWav(blob, name = "voice.wav") {
    const ctx = new AudioContext();
    try {
        const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
        const mono = mixdown(audio);
        const file = new File([encodeWav(mono, audio.sampleRate)], name, { type: "audio/wav" });
        return { file, url: URL.createObjectURL(file), peaks: peaksOf(mono, 96), duration: audio.duration };
    } finally {
        ctx.close().catch(() => {});
    }
}

function mixdown(audio) {
    const n = audio.length, ch = audio.numberOfChannels, mono = new Float32Array(n);
    for (let c = 0; c < ch; c++) {
        const d = audio.getChannelData(c);
        for (let i = 0; i < n; i++) mono[i] += d[i] / ch;
    }
    return mono;
}

function peaksOf(x, bins) {
    const out = new Array(bins).fill(0), step = Math.max(1, Math.floor(x.length / bins));
    for (let b = 0; b < bins; b++) {
        let m = 0;
        const end = Math.min(x.length, (b + 1) * step);
        for (let i = b * step; i < end; i++) m = Math.max(m, Math.abs(x[i]));
        out[b] = m;
    }
    const max = Math.max(...out, 1e-6);
    return out.map((v) => v / max);
}

function encodeWav(mono, sr) {
    const n = mono.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const str = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
    str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, "data"); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
        const s = Math.max(-1, Math.min(1, mono[i]));
        v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buf;
}
