import { useEffect, useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { whatIf } from "../api";
import { ALL_FIELDS, FEATURE_LABEL, FIELD, formatValue, validate } from "../lib/fields";
import { HIGH, pct, REFERRAL, signed, tierOf, W_CLINICAL, W_VOICE } from "../lib/risk";
import { useAnimated, useDebounced } from "../lib/hooks";
import { InfoTip, NumberField, RangeScale, Segmented, Skeleton, Toggle } from "./ui";

const RISK_ZONES = [
    { from: 0, to: REFERRAL, key: "routine" },
    { from: REFERRAL, to: HIGH, key: "refer" },
    { from: HIGH, to: 1, key: "urgent" },
];
const RISK_TICKS = [
    { at: REFERRAL, text: `Refer ${Math.round(REFERRAL * 100)}` },
    { at: HIGH, text: `Urgent ${Math.round(HIGH * 100)}` },
];

// ------------------------------------------------------------- assessment
export function Assessment({ res, emgDone, updating }) {
    const tier = tierOf(res.final_risk);
    const v = useAnimated(res.final_risk);
    const voiceDone = res.voice_risk != null;
    return (
        <section className={"assess tier-" + tier.key} style={{ "--tc": tier.color }} aria-labelledby="verdict">
            <div className="assess-head">
                <h2 id="verdict" className="verdict">{tier.verdict}</h2>
                {updating && (
                    <span className="updating" role="status"><Loader2 size={14} className="spin" aria-hidden /> Updating</span>
                )}
            </div>
            <p className="advice">{tier.advice}</p>

            <div className="score-row">
                <p className="score">
                    <span className="score-num">{Math.round(v * 100)}<small>%</small></span>
                    <span className="score-cap">
                        Final ALS risk
                        <InfoTip align="start" label="About the thresholds"
                                 text={`Refer at ${Math.round(res.referral_threshold * 100)}% or more: chosen for about 95% sensitivity on the clinical test set, because missing early ALS costs more than an extra referral. Urgent at ${Math.round(HIGH * 100)}% or more.`} />
                    </span>
                </p>
                <RangeScale value={v} zones={RISK_ZONES} ticks={RISK_TICKS}
                            label={`Final ALS risk ${pct(res.final_risk)}: ${tier.short}. Referral threshold ${Math.round(REFERRAL * 100)}%, urgent threshold ${Math.round(HIGH * 100)}%.`} />
            </div>

            <table className="basis">
                <caption className="sr-only">What the score is based on</caption>
                <tbody>
                    <tr>
                        <th scope="row">Clinical exam</th>
                        <td>{pct(res.clinical_risk)}</td>
                        <td className="w">{voiceDone ? `weight ${W_CLINICAL}` : "used alone"}</td>
                    </tr>
                    <tr>
                        <th scope="row">Voice biomarker</th>
                        <td>{voiceDone ? pct(res.voice_risk) : "Not recorded"}</td>
                        <td className="w">{voiceDone ? `weight ${W_VOICE}` : ""}</td>
                    </tr>
                    <tr>
                        <th scope="row">EMG</th>
                        <td colSpan={2}>{emgDone ? "Done" : "Not done"}</td>
                    </tr>
                    <tr>
                        <th scope="row">
                            <span className="with-tip">
                                Data completeness
                                <InfoTip align="start" text="70% for the core exam, plus 18% when EMG is done and 12% with a voice check. More data gives a more reliable estimate." />
                            </span>
                        </th>
                        <td colSpan={2}>{res.confidence_score}%</td>
                    </tr>
                </tbody>
            </table>
        </section>
    );
}

export function BulbarAlert() {
    return (
        <div className="bulbar" role="alert">
            <b>Possible early bulbar involvement</b>
            <p>The voice acoustics look ALS-like although no speech change was reported. Consider a formal speech and swallow assessment.</p>
        </div>
    );
}

// ------------------------------------------------------------ drivers
function Diverging({ rows, max }) {
    return (
        <ul className="div-bars">
            {rows.map((r) => (
                <li key={r.name}>
                    <span className="db-label" title={r.value != null ? `${r.name}: ${r.value}` : r.name}>
                        {r.name}
                        {r.value != null && <small>{r.value}</small>}
                    </span>
                    <span className="db-track" aria-hidden>
                        <i className={r.impact >= 0 ? "up" : "down"}
                           style={{ width: `${(Math.abs(r.impact) / max) * 50}%`, [r.impact >= 0 ? "left" : "right"]: "50%" }} />
                    </span>
                    <span className={"db-val " + (r.impact >= 0 ? "up" : "down")}>{signed(r.impact)}</span>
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
        <section className="rsect" aria-labelledby="drivers-h">
            <div className="rsect-head">
                <h3 id="drivers-h">What moved the score</h3>
                <Segmented label="Group by" value={detail} onChange={setDetail}
                           options={[[false, "By domain"], [true, "By finding"]]} />
            </div>
            <p className="legend">
                <span><i className="sw up" /> Raises risk</span>
                <span><i className="sw down" /> Lowers risk</span>
                <InfoTip text="Exact TreeSHAP values of the clinical model, in log-odds. A domain is the sum of its findings. Each value shows how far that item moved this patient's score away from the average patient." />
            </p>
            <Diverging rows={rows} max={max} />
            <p className="summary">{res.clinical_summary}</p>
        </section>
    );
}

// ------------------------------------------------------- recommendations
export function Recommendations({ recs, ordered, setOrdered }) {
    return (
        <section className="rsect" aria-labelledby="recs-h">
            <div className="rsect-head">
                <h3 id="recs-h">Suggested work-up</h3>
            </div>
            {recs.length === 0 && <p className="mut">The model suggests no further tests.</p>}
            <ul className="recs">
                {recs.map((r) => {
                    const on = ordered.includes(r.test);
                    return (
                        <li key={r.test}>
                            <label className="rec">
                                <input type="checkbox" checked={on}
                                       onChange={() => setOrdered((o) => (on ? o.filter((x) => x !== r.test) : [...o, r.test]))} />
                                <span>
                                    <b>{r.test}{on && <em className="ordered">Ordered</em>}</b>
                                    <span className="rec-why">{r.reason}</span>
                                </span>
                            </label>
                        </li>
                    );
                })}
            </ul>
            {recs.length > 0 && <p className="note">Tick a test once it is ordered. The referral letter lists it as ordered.</p>}
        </section>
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
        <section className="rsect" aria-labelledby="whatif-h">
            <div className="rsect-head">
                <h3 id="whatif-h">What if</h3>
                {n > 0 && <button type="button" className="btn sm" onClick={() => setOv({})}>Clear changes</button>}
            </div>
            <p className="note">See how one more test result or finding would change the assessment. The exam is not changed until you apply it.</p>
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
                <summary>Change any finding <ChevronDown size={15} className="chev" aria-hidden /></summary>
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
                    <ul className="wi-changes">
                        {Object.entries(changes).map(([k, v]) => (
                            <li key={k}>
                                {FIELD[k].label}: <s>{formatValue(k, patient[k])}</s> <b>{formatValue(k, v)}</b>
                            </li>
                        ))}
                    </ul>
                    {!out || busy ? (
                        <Skeleton h={58} />
                    ) : (
                        <>
                            <div className="wi-bars">
                                {[["Now", out.original_risk], ["With changes", out.simulated_risk]].map(([l, r]) => (
                                    <div key={l} className="wi-bar">
                                        <span>{l}</span>
                                        <span className="wi-track"><i style={{ width: `${r * 100}%`, background: tierOf(r).color }} /></span>
                                        <b>{pct(r)}</b>
                                    </div>
                                ))}
                            </div>
                            <p className="wi-delta">
                                <b className={out.delta > 0.005 ? "up" : out.delta < -0.005 ? "down" : ""}>
                                    {signed(Math.round(out.delta * 100), 0)} points
                                </b>
                                {out.updated_risk_tier !== out.original_risk_tier
                                    ? <>, which changes the category to <b>{tierOf(out.simulated_risk).short.toLowerCase()}</b>.</>
                                    : <>. The category stays the same.</>}
                            </p>
                            <button type="button" className="btn sm" onClick={() => {
                                onApply(changes);
                                setOv({});
                            }}>
                                Apply to exam
                            </button>
                        </>
                    )}
                </div>
            )}
        </section>
    );
}

export function ResultsSkeleton() {
    return (
        <div className="pane-loading" aria-label="Loading assessment">
            <Skeleton h={28} w="70%" />
            <Skeleton h={16} w="90%" />
            <Skeleton h={52} />
            <Skeleton h={14} />
            <Skeleton h={14} w="60%" />
        </div>
    );
}
