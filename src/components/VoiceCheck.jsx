import { useEffect, useRef, useState } from "react";
import { AudioLines, Loader2, Mic, Pause, Play, RefreshCw, Square, Trash2, Upload } from "lucide-react";
import { predictVoice } from "../api";
import { record, toWav } from "../lib/recorder";
import { VOICE_METRICS } from "../lib/fields";
import { pct, VOICE_BAND } from "../lib/risk";
import { InfoTip } from "./ui";

export const RECORD_SECONDS = 5;
const ACCEPT = ".wav,.flac,.mp3,.m4a,.ogg,.webm,.aiff,audio/*";

const humanFeature = (f) => {
    let m;
    if ((m = f.match(/^dmfcc(\d+)_(mean|std)$/))) return `Spectral change ΔMFCC-${m[1]} (${m[2] === "std" ? "variability" : "level"})`;
    if ((m = f.match(/^mfcc(\d+)_(mean|std)$/))) return `Spectral shape MFCC-${m[1]} (${m[2] === "std" ? "variability" : "level"})`;
    const names = {
        jitter_local: "Jitter (local)", jitter_rap: "Jitter (RAP)", jitter_ppq5: "Jitter (PPQ5)", jitter_ppq55: "Jitter (PPQ55)",
        shimmer_local: "Shimmer (local)", shimmer_db: "Shimmer (dB)", shimmer_apq3: "Shimmer (APQ3)", shimmer_apq5: "Shimmer (APQ5)",
        shimmer_apq11: "Shimmer (APQ11)", hnr_db: "Harmonics-to-noise ratio", cpps_db: "Cepstral peak prominence",
        f0_mean_hz: "Mean pitch", f0_std_hz: "Pitch SD (Hz)", f0_std_st: "Pitch variability", f0_range_st: "Pitch range",
        ppe: "Pitch period entropy", f0_tremor_st: "Pitch tremor", f0_fluct_rate: "Pitch fluctuation rate",
        f0_absdiff_st: "Pitch step size", f1_mean: "Formant F1", f2_mean: "Formant F2", f1_std: "F1 variability",
        f2_std: "F2 variability", sex_male: "Sex",
    };
    return names[f] || f.replace(/_/g, " ");
};

function Waveform({ peaks, progress = 0 }) {
    if (!peaks) return null;
    const w = 3, gap = 1.5, h = 44;
    return (
        <svg className="wave" viewBox={`0 0 ${peaks.length * (w + gap)} ${h}`} preserveAspectRatio="none" aria-hidden>
            {peaks.map((p, i) => {
                const bh = Math.max(2, p * h);
                return (
                    <rect key={i} x={i * (w + gap)} y={(h - bh) / 2} width={w} height={bh} rx={1.5}
                          className={i / peaks.length <= progress ? "played" : ""} />
                );
            })}
        </svg>
    );
}

function Player({ clip }) {
    const audio = useRef(null);
    const [playing, setPlaying] = useState(false);
    const [prog, setProg] = useState(0);
    return (
        <div className="player">
            <button type="button" className="icon-btn round" aria-label={playing ? "Pause recording" : "Play recording"}
                    onClick={() => (playing ? audio.current.pause() : audio.current.play())}>
                {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <Waveform peaks={clip.peaks} progress={prog} />
            <span className="mut small mono">{clip.duration ? `${clip.duration.toFixed(1)} s` : ""}</span>
            <audio
                ref={audio}
                src={clip.url}
                preload="metadata"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => {
                    setPlaying(false);
                    setProg(0);
                }}
                onTimeUpdate={(e) => setProg(e.target.currentTime / (e.target.duration || 1))}
            />
        </div>
    );
}

function ScoreBar({ score, band }) {
    const b = VOICE_BAND[band];
    return (
        <div className="vscore">
            <div className="vscore-top">
                <span className="vscore-num" style={{ color: b.color }}>{pct(score)}</span>
                <span className="pill" style={{ background: b.color }}>{b.label}</span>
                <InfoTip text="Probability of an ALS-like voice under an even 50/50 prior (50% = neutral). Healthy speakers' median is about 41%, ALS speakers' about 55%. Validated AUC 0.73 on 153 real speakers." />
            </div>
            <div className="vscale" aria-hidden>
                <span className="z z-low" style={{ width: "40%" }} />
                <span className="z z-mid" style={{ width: "10%" }} />
                <span className="z z-high" style={{ width: "50%" }} />
                <span className="vmark" style={{ left: `${score * 100}%` }} />
            </div>
            <div className="vscale-labels mut small" aria-hidden>
                <span>0</span><span style={{ left: "40%" }}>40</span><span style={{ left: "50%" }}>50</span><span style={{ left: "100%" }}>100</span>
            </div>
            <p className="small">{b.text}</p>
        </div>
    );
}

function Metrics({ v }) {
    const ref = v.reference_values || {};
    return (
        <table className="metrics">
            <thead>
                <tr><th>Measure</th><th>Patient</th><th>Healthy</th><th>ALS</th><th aria-label="Closer to" /></tr>
            </thead>
            <tbody>
                {VOICE_METRICS.map((m) => {
                    const val = v[m.key], r = ref[m.ref];
                    const closer = val == null || !r ? null
                        : Math.abs(val - r.HC_median) <= Math.abs(val - r.ALS_median) ? "healthy" : "als";
                    return (
                        <tr key={m.key}>
                            <td>{m.label} <InfoTip text={m.help} /></td>
                            <td className="mono"><b>{val ?? "—"}</b> <span className="mut">{m.unit}</span></td>
                            <td className="mono mut">{r ? r.HC_median.toFixed(2) : "—"}</td>
                            <td className="mono mut">{r ? r.ALS_median.toFixed(2) : "—"}</td>
                            <td>{closer && <span className={"dot-tag " + closer}>{closer === "als" ? "ALS-like" : "typical"}</span>}</td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}

export default function VoiceCheck({ sex, voice, setVoice, toast }) {
    const [phase, setPhase] = useState("idle"); // idle | recording | analysing
    const [left, setLeft] = useState(RECORD_SECONDS);
    const [quiet, setQuiet] = useState(false);
    const [err, setErr] = useState(null);
    const [drag, setDrag] = useState(false);
    const meter = useRef(null);
    const session = useRef(null);
    const fileInput = useRef(null);
    const clipUrl = voice?.clip?.url;

    useEffect(() => () => clipUrl && URL.revokeObjectURL(clipUrl), [clipUrl]);
    useEffect(() => () => session.current?.cancel(), []);

    const analyse = async (clip, silent = false) => {
        setPhase("analysing");
        setErr(null);
        try {
            const result = await predictVoice(clip.file, sex);
            setVoice({ clip, result });
            if (!silent) toast.success("Voice analysed", `Voice biomarker score ${pct(result.voice_risk_score)}`);
        } catch (e) {
            setVoice(null);
            setErr(e.message);
            URL.revokeObjectURL(clip.url);
        } finally {
            setPhase("idle");
        }
    };


    const start = async () => {
        setErr(null);
        setQuiet(false);
        setLeft(RECORD_SECONDS);
        setPhase("recording");
        let loud = 0, n = 0;
        const s = record(RECORD_SECONDS, {
            onLevel: (l) => {
                if (meter.current) meter.current.style.setProperty("--lvl", l.toFixed(3));
                n++;
                loud = Math.max(loud * 0.995, l);
                if (n === 60) setQuiet(loud < 0.06);
                if (n > 60 && n % 30 === 0) setQuiet(loud < 0.06);
            },
            onTick: (t) => setLeft(t),
        });
        session.current = s;
        try {
            const clip = await s.promise;
            session.current = null;
            await analyse(clip);
        } catch (e) {
            session.current = null;
            setPhase("idle");
            if (e?.name !== "AbortError") setErr(e.message);
        }
    };

    const onFile = async (file) => {
        if (!file) return;
        setErr(null);
        setPhase("analysing");
        let clip;
        try {
            clip = { ...(await toWav(file, (file.name || "voice").replace(/\.[^.]+$/, "") + ".wav")), name: file.name };
        } catch {
            if (!/\.(wav|flac|mp3|aiff?)$/i.test(file.name || "")) {
                setPhase("idle");
                setErr("This file could not be read as audio. Please upload a WAV, FLAC or MP3 recording.");
                return;
            }
            clip = { file, url: URL.createObjectURL(file), peaks: null, duration: null, name: file.name };
        }
        await analyse(clip);
    };

    const ring = 2 * Math.PI * 34;
    return (
        <div
            className={"card voice" + (drag ? " dragging" : "")}
            onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                if (phase === "idle") onFile(e.dataTransfer.files?.[0]);
            }}
        >
            <div className="card-head">
                <h2><AudioLines size={18} aria-hidden /> Voice check <span className="mut small">optional</span></h2>
                {voice && phase === "idle" && (
                    <button type="button" className="btn ghost sm" onClick={() => setVoice(null)}>
                        <Trash2 size={14} /> Remove
                    </button>
                )}
            </div>

            {phase === "recording" && (
                <div className="rec-live" ref={meter}>
                    <div className="ring">
                        <svg viewBox="0 0 80 80" aria-hidden>
                            <circle cx="40" cy="40" r="34" className="ring-bg" />
                            <circle cx="40" cy="40" r="34" className="ring-fg" strokeDasharray={ring}
                                    strokeDashoffset={ring * (left / RECORD_SECONDS)} />
                        </svg>
                        <span className="ring-num" aria-live="polite">{Math.ceil(left)}</span>
                    </div>
                    <div className="rec-side">
                        <b><span className="rec-dot" /> Recording… keep saying “aaah”</b>
                        <div className="level" aria-hidden><i /></div>
                        <span className={"small " + (quiet ? "warn-text" : "mut")}>
                            {quiet ? "Very quiet: move closer to the microphone." : "Steady pitch and loudness, comfortable volume."}
                        </span>
                        <button type="button" className="btn sm" onClick={() => session.current?.cancel()}>
                            <Square size={14} /> Cancel
                        </button>
                    </div>
                </div>
            )}

            {phase === "analysing" && (
                <div className="analysing" role="status">
                    <Loader2 className="spin" size={22} aria-hidden /> Analysing voice acoustics…
                </div>
            )}

            {phase === "idle" && !voice && (
                <>
                    <ol className="steps">
                        <li>Quiet room, microphone about 20 cm from the mouth.</li>
                        <li>Take a breath, then say a steady <b>“aaah”</b> at a comfortable pitch.</li>
                        <li>Hold it for the full {RECORD_SECONDS} seconds.</li>
                    </ol>
                    <div className="voice-actions">
                        <button type="button" className="btn primary" onClick={start}>
                            <Mic size={16} /> Record {RECORD_SECONDS} seconds
                        </button>
                        <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
                            <Upload size={16} /> Upload recording
                        </button>
                        <input ref={fileInput} type="file" accept={ACCEPT} hidden
                               onChange={(e) => {
                                   onFile(e.target.files?.[0]);
                                   e.target.value = "";
                               }} />
                    </div>
                    <p className="drop-hint mut small">or drag an audio file onto this card</p>
                </>
            )}

            {err && phase === "idle" && (
                <div className="inline-error" role="alert">
                    <b>Recording not usable.</b> {err}
                </div>
            )}

            {phase === "idle" && voice && (
                <div className="voice-result">
                    <Player clip={voice.clip} />
                    <ScoreBar score={voice.result.voice_risk_score} band={voice.result.band} />
                    <Metrics v={voice.result} />
                    <details className="contrib">
                        <summary>What drove the voice score</summary>
                        <ul>
                            {voice.result.top_contributions.map((c) => (
                                <li key={c.feature}>
                                    <span>{humanFeature(c.feature)}</span>
                                    <span className={"mono " + (c.impact > 0 ? "up" : "down")}>
                                        {c.impact > 0 ? "▲" : "▼"} {Math.abs(c.impact).toFixed(2)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                        <p className="mut small">Log-odds contribution of each acoustic feature (▲ towards ALS, ▼ towards healthy).</p>
                    </details>
                    <p className="mut small">
                        Quality: {voice.result.duration_s}s, {Math.round(voice.result.voiced_fraction * 100)}% voiced
                        {voice.result.sex_used ? ` · analysed as ${voice.result.sex_used === "M" ? "male" : "female"}` : " · sex not set"}
                    </p>
                    <button type="button" className="btn" onClick={start}>
                        <RefreshCw size={14} /> Record again
                    </button>
                </div>
            )}
        </div>
    );
}
