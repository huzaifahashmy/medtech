import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Pause, Play, Upload } from "lucide-react";
import { predictVoice } from "../api";
import { record, toWav } from "../lib/recorder";
import { VOICE_METRICS } from "../lib/fields";
import { pct, signed, VOICE_BAND } from "../lib/risk";
import { InfoTip, RangeScale, Segmented, Term } from "./ui";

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

const VOICE_ZONES = [
    { from: 0, to: 0.4, key: "routine" },
    { from: 0.4, to: 0.5, key: "refer" },
    { from: 0.5, to: 1, key: "urgent" },
];
const VOICE_TICKS = [{ at: 0.4, text: "40" }, { at: 0.5, text: "50" }];

function Waveform({ peaks, progress = 0 }) {
    if (!peaks) return <div className="wave-box" />;
    const w = 2, gap = 1, h = 44;
    return (
        <div className="wave-box">
            <svg className="wave" viewBox={`0 0 ${peaks.length * (w + gap)} ${h}`} preserveAspectRatio="none" aria-hidden>
                {peaks.map((p, i) => {
                    const bh = Math.max(1.5, p * h);
                    return (
                        <rect key={i} x={i * (w + gap)} y={(h - bh) / 2} width={w} height={bh}
                              className={i / peaks.length <= progress ? "played" : ""} />
                    );
                })}
            </svg>
        </div>
    );
}

function Player({ clip }) {
    const audio = useRef(null);
    const [playing, setPlaying] = useState(false);
    const [prog, setProg] = useState(0);
    return (
        <div className="player">
            <button type="button" className="play-btn" aria-label={playing ? "Pause recording" : "Play recording"}
                    onClick={() => (playing ? audio.current.pause() : audio.current.play())}>
                {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <Waveform peaks={clip.peaks} progress={prog} />
            <span className="player-time">{clip.duration ? `${clip.duration.toFixed(1)} s` : ""}</span>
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

function VoiceScore({ score, band }) {
    const b = VOICE_BAND[band];
    return (
        <div className="vscore" style={{ "--bc": b.color }}>
            <div className="vscore-top">
                <span className="vscore-num">{pct(score)}</span>
                <span className="vband">{b.label}</span>
                <InfoTip align="end" text="Probability of an ALS-like voice under an even 50/50 prior, so 50% is neutral. Healthy speakers' median is about 41% and ALS speakers' about 55%. Validated AUC 0.73 on 153 real speakers." />
            </div>
            <RangeScale value={score} zones={VOICE_ZONES} ticks={VOICE_TICKS}
                        label={`Voice score ${pct(score)}, ${b.label}. Typical below 40, borderline 40 to 50, ALS-like above 50.`} />
            <p className="vscore-text">{b.text}</p>
        </div>
    );
}

function Metrics({ v }) {
    const ref = v.reference_values || {};
    return (
        <div className="table-wrap">
            <table className="metrics">
                <thead>
                    <tr>
                        <th>Measure</th>
                        <th className="n">Patient</th>
                        <th className="n">Healthy median</th>
                        <th className="n">ALS median</th>
                        <th>Nearer to</th>
                    </tr>
                </thead>
                <tbody>
                    {VOICE_METRICS.map((m) => {
                        const val = v[m.key], r = ref[m.ref];
                        const closer = val == null || !r ? null
                            : Math.abs(val - r.HC_median) <= Math.abs(val - r.ALS_median) ? "healthy" : "als";
                        return (
                            <tr key={m.key}>
                                <td><span className="with-tip">{m.label} <InfoTip align="start" text={m.help} /></span></td>
                                <td className="n"><b>{val ?? "—"}</b> <span className="unit">{m.unit}</span></td>
                                <td className="n mut">{r ? r.HC_median.toFixed(2) : "—"}</td>
                                <td className="n mut">{r ? r.ALS_median.toFixed(2) : "—"}</td>
                                <td>{closer && <span className={closer === "als" ? "near-als" : "near-hc"}>{closer === "als" ? "ALS" : "Healthy"}</span>}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

const SEX_OPTIONS = [["F", "Female"], ["M", "Male"], [null, "Not set"]];

export default function VoiceCheck({ sex, onSexChange, voice, setVoice }) {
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

    const analyse = async (clip) => {
        setPhase("analysing");
        setErr(null);
        try {
            const result = await predictVoice(clip.file, sex);
            setVoice({ clip, result });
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
                setErr("This file could not be read as audio. Upload a WAV, FLAC or MP3 recording.");
                return;
            }
            clip = { file, url: URL.createObjectURL(file), peaks: null, duration: null, name: file.name };
        }
        await analyse(clip);
    };

    return (
        <section
            className={"sheet-sect voice" + (drag ? " dragging" : "")}
            aria-labelledby="sect-voice"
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
            <div className="sheet-margin">
                <h3 id="sect-voice">Voice check</h3>
                <p>Optional. A 5-second sustained vowel, scored for bulbar involvement.</p>
            </div>

            <div className="sheet-body">
                {phase === "idle" && (
                    <div className="field voice-sex">
                        <div className="field-label">
                            <Term text="Used only by the voice analysis: it sets the pitch range used to measure the voice and is one of the voice model's inputs. The clinical model does not use it.">
                                Sex
                            </Term>
                        </div>
                        <div className="field-control">
                            <Segmented label="Sex" value={sex} options={SEX_OPTIONS} onChange={onSexChange} />
                        </div>
                    </div>
                )}

                {phase === "recording" && (
                    <div className="rec-live" ref={meter} style={{ "--p": 1 - left / RECORD_SECONDS }}>
                        <div className="rec-top">
                            <span><span className="rec-dot" aria-hidden /> Recording. Keep saying “aaah”.</span>
                            <span className="rec-left" aria-live="polite">{Math.ceil(left)} s</span>
                        </div>
                        <div className="meter-row">
                            <span>Time</span>
                            <span className="meter time" aria-hidden><i /></span>
                        </div>
                        <div className="meter-row">
                            <span>Input level</span>
                            <span className="meter level" aria-hidden><i /></span>
                        </div>
                        <p className={"rec-hint" + (quiet ? " warn-text" : "")}>
                            {quiet ? "Very quiet. Move closer to the microphone." : "Steady pitch and loudness at a comfortable volume."}
                        </p>
                        <div>
                            <button type="button" className="btn sm" onClick={() => session.current?.cancel()}>
                                Cancel recording
                            </button>
                        </div>
                    </div>
                )}

                {phase === "analysing" && (
                    <p className="analysing" role="status">
                        <Loader2 className="spin" size={18} aria-hidden /> Analysing the recording
                    </p>
                )}

                {phase === "idle" && !voice && (
                    <>
                        <ol className="steps">
                            <li>Quiet room, microphone about 20 cm from the mouth.</li>
                            <li>Take a breath, then say a steady “aaah” at a comfortable pitch.</li>
                            <li>Hold it for the full {RECORD_SECONDS} seconds.</li>
                        </ol>
                        <div className="voice-actions">
                            <button type="button" className="btn primary" onClick={start}>
                                <Mic size={16} aria-hidden /> Record {RECORD_SECONDS} seconds
                            </button>
                            <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
                                <Upload size={16} aria-hidden /> Upload a recording
                            </button>
                            <input ref={fileInput} type="file" accept={ACCEPT} hidden
                                   onChange={(e) => {
                                       onFile(e.target.files?.[0]);
                                       e.target.value = "";
                                   }} />
                        </div>
                        <p className="note">You can also drop an audio file onto this section.</p>
                    </>
                )}

                {err && phase === "idle" && (
                    <p className="inline-error" role="alert">
                        <b>Recording not usable.</b> {err}
                    </p>
                )}

                {phase === "idle" && voice && (
                    <div className="voice-result">
                        <Player clip={voice.clip} />
                        <VoiceScore score={voice.result.voice_risk_score} band={voice.result.band} />
                        <Metrics v={voice.result} />
                        <details className="contrib">
                            <summary>What drove the voice score</summary>
                            <ul>
                                {voice.result.top_contributions.map((c) => (
                                    <li key={c.feature}>
                                        <span>{humanFeature(c.feature)}</span>
                                        <span className={c.impact > 0 ? "up" : "down"}>{signed(c.impact)}</span>
                                    </li>
                                ))}
                            </ul>
                            <p className="note">Log-odds contribution of each acoustic feature. Positive values point towards ALS, negative towards healthy.</p>
                        </details>
                        <p className="note">
                            Recording quality: {voice.result.duration_s} s, {Math.round(voice.result.voiced_fraction * 100)}% voiced.{" "}
                            {voice.result.sex_used ? `Analysed as ${voice.result.sex_used === "M" ? "male" : "female"}.` : "Sex not set."}
                        </p>
                        <div className="voice-actions">
                            <button type="button" className="btn" onClick={start}>Record again</button>
                            <button type="button" className="btn" onClick={() => setVoice(null)}>Remove recording</button>
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
}
