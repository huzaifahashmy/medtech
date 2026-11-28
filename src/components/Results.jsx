import { useEffect, useRef, useState } from "react";
import {
    AlertTriangle, ArrowRight, BrainCircuit, Check, ChevronDown, FlaskConical, GitCompareArrows, Lightbulb,
    ListChecks, Loader2, Sparkles, Wand2,
} from "lucide-react";
import { whatIf } from "../api";
import { ALL_FIELDS, FEATURE_LABEL, FIELD, formatValue, validate } from "../lib/fields";
import { HIGH, pct, REFERRAL, tierOf, W_CLINICAL, W_VOICE } from "../lib/risk";
import { useDebounced } from "../lib/hooks";
import { InfoTip, NumberField, Segmented, Skeleton, Toggle } from "./ui";

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function useAnimated(target, ms = 600) {
    const [v, setV] = useState(target);
    const from = useRef(target);
    useEffect(() => {
        const a = from.current, t0 = performance.now(), dur = reduceMotion() ? 0 : ms;
        let raf = 0;
        const step = (t) => {
            const k = dur ? Math.min(1, (t - t0) / dur) : 1, e = 1 - Math.pow(1 - k, 3);
            const x = a + (target - a) * e;
            from.current = x;
            setV(x);
            if (k < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
        return () => cancelAnimationFrame(raf);
    }, [target, ms]);
    return v;
}

// ------------------------------------------------------------------ gauge
const CX = 110, CY = 105, R = 86;
const pt = (t) => [CX + R * Math.cos(Math.PI * (1 - t)), CY - R * Math.sin(Math.PI * (1 - t))];
const arc = (a, b) => {
    const [x0, y0] = pt(a), [x1, y1] = pt(b);
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${R} ${R} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

export function RiskGauge({ risk }) {
    const v = useAnimated(risk);
    const tier = tierOf(risk);
    const tick = (t, label) => {
        const [x0, y0] = [CX + (R - 14) * Math.cos(Math.PI * (1 - t)), CY - (R - 14) * Math.sin(Math.PI * (1 - t))];
        const [x1, y1] = [CX + (R + 13) * Math.cos(Math.PI * (1 - t)), CY - (R + 13) * Math.sin(Math.PI * (1 - t))];
        const [lx, ly] = [CX + (R + 26) * Math.cos(Math.PI * (1 - t)), CY - (R + 26) * Math.sin(Math.PI * (1 - t))];
        return (
            <g className="g-tick">
                <line x1={x0} y1={y0} x2={x1} y2={y1} />
                <text x={lx} y={ly} textAnchor="middle">{label}</text>
            </g>
        );
    };
    return (
        <div className="gauge" role="img" aria-label={`Final ALS risk ${pct(risk)}, ${tier.short}`}>
            <svg viewBox="0 -12 220 130">
                <path d={arc(0, REFERRAL)} className="g-zone z-low" />
                <path d={arc(REFERRAL, HIGH)} className="g-zone z-mid" />
                <path d={arc(HIGH, 1)} className="g-zone z-high" />
                <path d={arc(0, 1)} className="g-track" />
                <path d={arc(0, 1)} className="g-fill" pathLength="100" strokeDasharray="100"
                      strokeDashoffset={100 - Math.max(0.5, v * 100)} style={{ stroke: tier.color }} />
                {tick(REFERRAL, "29%")}
                {tick(HIGH, "65%")}
            </svg>
            <div className="gauge-center">
                <span className="gauge-num">{Math.round(v * 100)}<small>%</small></span>
                <span className="gauge-cap">final ALS risk</span>
            </div>
        </div>
    );
}

// ------------------------------------------------------------- risk card
export function RiskCard({ res, voice, emgDone, updating }) {
    const tier = tierOf(res.final_risk);
    return (
        <div className={"card risk-card tier-" + tier.key}>
            <div className="card-head">
                <h2><BrainCircuit size={18} aria-hidden /> Triage result</h2>
                {updating && <span className="updating"><Loader2 size={14} className="spin" /> updating</span>}
            </div>
            <div className="risk-top">
                <RiskGauge risk={res.final_risk} />
                <div className="risk-verdict">
                    <span className="tier-badge" style={{ background: tier.color }}>{tier.short}</span>
                    <p className="tier-label">{tier.label}</p>
                    <p className={"refer " + (res.refer ? "yes" : "no")}>
                        {res.refer ? <ArrowRight size={16} /> : <Check size={16} />}
                        {res.refer ? "Refer to neurology" : "Below referral threshold"}
                        <InfoTip text={`Referral threshold ${Math.round(res.referral_threshold * 100)}%: chosen for about 95% sensitivity on the clinical test set (missing early ALS is costlier than an extra referral).`} />
                    </p>
                </div>
            </div>

            <div className="fusion">
                <div className="fusion-part">
                    <span className="mut small">Clinical exam</span>
                    <b>{pct(res.clinical_risk)}</b>
                    <span className="mut small">× {W_CLINICAL}</span>
                </div>
                <span className="fusion-op">+</span>
                <div className={"fusion-part" + (res.voice_risk == null ? " missing" : "")}>
                    <span className="mut small">Voice biomarker</span>
                    <b>{res.voice_risk == null ? "—" : pct(res.voice_risk)}</b>
                    <span className="mut small">{res.voice_risk == null ? "not recorded" : `× ${W_VOICE}`}</span>
                </div>
                <span className="fusion-op">=</span>
                <div className="fusion-part total">
                    <span className="mut small">Final risk</span>
                    <b>{pct(res.final_risk)}</b>
                    <span className="mut small">{res.mode === "clinical+voice" ? "late fusion" : "clinical only"}</span>
                </div>
            </div>

            <div className="complete">
                <div className="complete-row">
                    <span>Data completeness <InfoTip text="70% for the core exam, +18% when EMG is done, +12% with a voice check. More data means a more reliable estimate." /></span>
                    <b>{res.confidence_score}%</b>
                </div>
                <div className="bar"><i style={{ width: `${res.confidence_score}%` }} /></div>
                <div className="complete-items small">
                    <span className="ok"><Check size={13} /> Core exam</span>
                    <span className={emgDone ? "ok" : "todo"}>
                        {emgDone ? <Check size={13} /> : "○"} EMG
                    </span>
                    <span className={voice ? "ok" : "todo"}>{voice ? <Check size={13} /> : "○"} Voice check</span>
                </div>
            </div>
        </div>
    );
}

export function BulbarAlert() {
    return (
        <div className="alert-banner" role="alert">
            <AlertTriangle size={20} aria-hidden />
            <div>
                <b>Subclinical bulbar signal</b>
                <p>The voice acoustics look ALS-like even though no speech change was reported. Consider a formal speech and swallow assessment.</p>
            </div>
        </div>
    );
}

// ------------------------------------------------------------ drivers
function Diverging({ rows, max }) {
    return (
        <ul className="div-bars">
            {rows.map((r) => (
                <li key={r.name}>
                    <span className="db-label">
                        {r.name}
                        {r.value != null && <small className="mut"> · {r.value}</small>}
                    </span>
                    <span className="db-track" aria-hidden>
                        <i className={r.impact >= 0 ? "up" : "down"}
                           style={{ width: `${(Math.abs(r.impact) / max) * 50}%`, [r.impact >= 0 ? "left" : "right"]: "50%" }} />
                    </span>
                    <span className={"db-val mono " + (r.impact >= 0 ? "up" : "down")}>
                        {r.impact > 0 ? "+" : ""}{r.impact.toFixed(2)}
                    </span>
                </li>
            ))}
        </ul>
    );
}

export function Drivers({ res, patient }) {
    const [detail, setDetail] = useState(false);
    const dom = res.domain_shap.map((d) => ({ name: d.domain, impact: d.impact }));
    const feats = Object.entries(res.feature_shap).map(([k, v]) => ({
        name: FEATURE_LABEL[k] || k, impact: v,
        value: k in patient ? formatValue(k, patient[k]) : res.flags?.[k] != null ? (res.flags[k] ? "Yes" : "No") : null,
    }));
    const rows = detail ? feats : dom;
    const max = Math.max(0.5, ...rows.map((r) => Math.abs(r.impact)));
    return (
        <div className="card">
            <div className="card-head">
                <h2><Lightbulb size={18} aria-hidden /> Why this score</h2>
                <Segmented label="Detail level" value={detail} onChange={setDetail}
                           options={[[false, "Domains"], [true, "Findings"]]} />
            </div>
            <div className="legend small">
                <span><i className="sw up" /> raises ALS risk</span>
                <span><i className="sw down" /> lowers ALS risk</span>
                <InfoTip text="Exact TreeSHAP values of the clinical model in log-odds. Domains are the sum of their findings. Values show how much each item moved this patient's score away from the average patient." />
            </div>
            <Diverging rows={rows} max={max} />
            <p className="summary"><Sparkles size={16} aria-hidden /> {res.clinical_summary}</p>
        </div>
    );
}

// ------------------------------------------------------- recommendations
export function Recommendations({ recs, ordered, setOrdered }) {
    return (
        <div className="card">
            <div className="card-head">
                <h2><ListChecks size={18} aria-hidden /> Recommended next steps</h2>
            </div>
            {recs.length === 0 && <p className="mut">No additional work-up suggested by the model.</p>}
            <ul className="recs">
                {recs.map((r) => {
                    const on = ordered.includes(r.test);
                    return (
                        <li key={r.test} className={on ? "done" : ""}>
                            <button type="button" role="checkbox" aria-checked={on} className="check"
                                    aria-label={`Mark "${r.test}" as ordered`}
                                    onClick={() => setOrdered((o) => (on ? o.filter((x) => x !== r.test) : [...o, r.test]))}>
                                {on && <Check size={14} />}
                            </button>
                            <div>
                                <b><FlaskConical size={14} aria-hidden /> {r.test}</b>
                                <span>{r.reason}</span>
                            </div>
                        </li>
                    );
                })}
            </ul>
            {recs.length > 0 && <p className="mut small">Tick items as ordered; they are listed in the referral letter.</p>}
        </div>
    );
}

// --------------------------------------------------------------- what-if
const PRESETS = [
    ["EMG shows denervation", { emg_findings: 1 }],
    ["EMG normal", { emg_findings: 0 }],
    ["Sensory loss present", { sensory_loss_or_pain: 1 }],
    ["Speech changes develop", { speech_changes: 1 }],
    ["Spread to 3 regions", { affected_regions_count: 3 }],
];

function ValueControl({ f, value, onChange }) {
    if (f.type === "tog") return <Toggle checked={value} onChange={onChange} label={f.label} />;
    if (f.type === "seg") return <Segmented value={value} options={f.options} onChange={onChange} label={f.label} />;
    return <NumberField value={value} onChange={onChange} min={f.min} max={f.max} step={f.step} unit={f.unit} label={f.label} />;
}

export function WhatIf({ patient, voiceRisk, onApply, toast }) {
    const [ov, setOv] = useState({});
    const [result, setResult] = useState({ key: null, data: null }); // response tagged with the request it answers
    const [pick, setPick] = useState("emg_findings");
    const changes = Object.fromEntries(Object.entries(ov).filter(([k, v]) => patient[k] !== v));
    const dChanges = useDebounced(JSON.stringify(changes), 250);
    const dPatient = useDebounced(JSON.stringify(patient), 250);
    const reqKey = JSON.stringify([dPatient, dChanges, voiceRisk]);
    useEffect(() => {
        const o = JSON.parse(dChanges), p = JSON.parse(dPatient);
        if (!Object.keys(o).length || Object.keys(validate({ ...p, ...o })).length) return;
        let stale = false;
        whatIf(p, voiceRisk, o)
            .then((r) => !stale && setResult({ key: reqKey, data: r }))
            .catch((e) => {
                if (stale) return;
                setResult({ key: reqKey, data: null });
                toast.error("What-if failed", e.message);
            });
        return () => {
            stale = true;
        };
    }, [reqKey, dChanges, dPatient, voiceRisk, toast]);
    const out = result.key === reqKey ? result.data : null;
    const busy = result.key !== reqKey;

    const n = Object.keys(changes).length;
    const f = FIELD[pick];
    return (
        <div className="card">
            <div className="card-head">
                <h2><GitCompareArrows size={18} aria-hidden /> What-if simulator</h2>
                {n > 0 && <button type="button" className="btn ghost sm" onClick={() => setOv({})}>Reset</button>}
            </div>
            <p className="mut small">Explore how one more test result or finding would change the triage.</p>
            <div className="chips">
                {PRESETS.map(([label, o]) => {
                    const active = Object.entries(o).every(([k, v]) => changes[k] === v);
                    return (
                        <button key={label} type="button" className={"chip-btn" + (active ? " on" : "")} aria-pressed={active}
                                onClick={() => setOv((c) => {
                                    const next = { ...c };
                                    for (const [k, v] of Object.entries(o)) {
                                        if (active) delete next[k];
                                        else next[k] = v;
                                    }
                                    return next;
                                })}>
                            {label}
                        </button>
                    );
                })}
            </div>
            <details className="custom-wi">
                <summary><Wand2 size={14} aria-hidden /> Change any finding <ChevronDown size={14} className="chev" aria-hidden /></summary>
                <div className="custom-row">
                    <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Finding to change">
                        {ALL_FIELDS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                    </select>
                    <ValueControl f={f} value={pick in ov ? ov[pick] : patient[pick]}
                                  onChange={(v) => setOv((c) => ({ ...c, [pick]: v }))} />
                </div>
            </details>

            {n > 0 && (
                <div className="wi-result">
                    <ul className="wi-changes small">
                        {Object.entries(changes).map(([k, v]) => (
                            <li key={k}>
                                {FIELD[k].label}: <s className="mut">{formatValue(k, patient[k])}</s> → <b>{formatValue(k, v)}</b>
                            </li>
                        ))}
                    </ul>
                    {!out || busy ? (
                        <Skeleton h={58} />
                    ) : (
                        <>
                            <div className="wi-bars">
                                {[["Now", out.original_risk], ["If changed", out.simulated_risk]].map(([l, r]) => (
                                    <div key={l} className="wi-bar">
                                        <span className="small mut">{l}</span>
                                        <span className="wi-track"><i style={{ width: `${r * 100}%`, background: tierOf(r).color }} /></span>
                                        <b className="mono">{pct(r)}</b>
                                    </div>
                                ))}
                            </div>
                            <p className="wi-delta">
                                <b className={out.delta > 0.005 ? "up" : out.delta < -0.005 ? "down" : ""}>
                                    {out.delta > 0 ? "+" : ""}{Math.round(out.delta * 100)} points
                                </b>
                                {out.updated_risk_tier !== out.original_risk_tier
                                    ? <> · tier changes to <b>{tierOf(out.simulated_risk).short}</b></>
                                    : <> · tier unchanged</>}
                            </p>
                            <button type="button" className="btn sm" onClick={() => {
                                onApply(changes);
                                setOv({});
                            }}>
                                Apply to patient
                            </button>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}

export function ResultsSkeleton() {
    return (
        <div className="card">
            <Skeleton h={22} w="40%" />
            <div style={{ height: 14 }} />
            <Skeleton h={130} r={12} />
            <div style={{ height: 14 }} />
            <Skeleton h={14} />
            <div style={{ height: 8 }} />
            <Skeleton h={14} w="70%" />
        </div>
    );
}
