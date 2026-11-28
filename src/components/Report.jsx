import { useEffect, useState } from "react";
import { SECTIONS, formatValue, VOICE_METRICS } from "../lib/fields";
import { pct, signed, tierOf, VOICE_BAND } from "../lib/risk";

export default function Report({ res, patient, meta, voice, ordered }) {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const on = () => setNow(new Date());
        window.addEventListener("beforeprint", on);
        return () => window.removeEventListener("beforeprint", on);
    }, []);
    if (!res) return null;
    const tier = tierOf(res.final_risk);
    const v = voice?.result;
    const top = [...res.domain_shap].sort((a, b) => b.impact - a.impact);
    return (
        <article className="report" aria-hidden>
            <header className="rp-head">
                <div>
                    <h1>Neurology referral brief</h1>
                    <p>Prepared with NeuroTriage, early ALS referral support</p>
                </div>
                <div className="rp-meta">
                    <span>{now.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}</span>
                    <span>{now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</span>
                </div>
            </header>

            <table className="rp-patient">
                <tbody>
                    <tr>
                        <th>Patient</th><td>{meta.name || "—"}</td>
                        <th>ID / MRN</th><td>{meta.mrn || "—"}</td>
                    </tr>
                    <tr>
                        <th>Age</th><td>{patient.age} years</td>
                        <th>Sex</th><td>{meta.sex === "M" ? "Male" : meta.sex === "F" ? "Female" : "—"}</td>
                    </tr>
                    <tr>
                        <th>Referring clinician</th><td colSpan={3}>{meta.clinician || "—"}</td>
                    </tr>
                </tbody>
            </table>

            <section className="rp-result" style={{ borderColor: tier.color }}>
                <div className="rp-score">
                    <b>{pct(res.final_risk)}</b>
                    <span>Final ALS risk</span>
                </div>
                <div>
                    <h2>{tier.label}</h2>
                    <p>
                        {res.refer ? "Meets" : "Does not meet"} the referral threshold ({pct(res.referral_threshold)}).
                        Clinical exam {pct(res.clinical_risk)}
                        {res.voice_risk != null ? `, voice biomarker ${pct(res.voice_risk)} (combined 75% / 25%)` : ", no voice check"}.
                        Data completeness {res.confidence_score}%.
                    </p>
                    {res.subclinical_bulbar_alert && (
                        <p><b>Subclinical bulbar signal:</b> voice acoustics ALS-like without reported speech change.</p>
                    )}
                </div>
            </section>

            <h3>Summary</h3>
            <p>{res.clinical_summary}</p>

            <div className="rp-cols">
                <div>
                    <h3>Examination findings</h3>
                    <table className="rp-table">
                        <tbody>
                            {SECTIONS.map((s) => (
                                <FragmentRows key={s.id} title={s.title}
                                              rows={s.fields.map((f) => [f.label, formatValue(f.key, patient[f.key])])} />
                            ))}
                        </tbody>
                    </table>
                </div>
                <div>
                    <h3>Main drivers (SHAP, log-odds)</h3>
                    <table className="rp-table">
                        <tbody>
                            {top.map((d) => (
                                <tr key={d.domain}>
                                    <td>{d.domain}</td>
                                    <td className="rp-num">{signed(d.impact)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    {v && (
                        <>
                            <h3>Voice biomarker (sustained /a/)</h3>
                            <table className="rp-table">
                                <tbody>
                                    <tr><td>Voice score</td><td className="rp-num">{pct(v.voice_risk_score)} ({VOICE_BAND[v.band]?.label.toLowerCase() ?? v.band})</td></tr>
                                    {VOICE_METRICS.map((m) => (
                                        <tr key={m.key}>
                                            <td>{m.label}</td>
                                            <td className="rp-num">{v[m.key] ?? "—"} {m.unit}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </>
                    )}
                </div>
            </div>

            <h3>Recommended pre-visit work-up</h3>
            {res.next_test_recommendations.length ? (
                <ul className="rp-recs">
                    {res.next_test_recommendations.map((r) => (
                        <li key={r.test}>
                            <span className="box">{ordered.includes(r.test) ? "✓" : ""}</span>
                            <span><b>{r.test}</b>: {r.reason} {ordered.includes(r.test) && <i>(ordered)</i>}</span>
                        </li>
                    ))}
                </ul>
            ) : (
                <p>None additional.</p>
            )}

            <div className="rp-sign">
                <div><span /> Signature</div>
                <div><span /> Date</div>
            </div>

            <footer className="rp-foot">
                <b>{res.disclaimer}.</b> Clinical model: XGBoost with isotonic calibration, trained on simulated Gold-Coast
                cohorts. Voice model: logistic regression trained on the real VOC-ALS recordings (153 speakers, nested-CV
                AUC 0.73). This brief supports, and does not replace, specialist judgement.
            </footer>
        </article>
    );
}

function FragmentRows({ title, rows }) {
    return (
        <>
            <tr className="rp-sec"><td colSpan={2}>{title}</td></tr>
            {rows.map(([l, v]) => (
                <tr key={l}><td>{l}</td><td className="rp-num">{v}</td></tr>
            ))}
        </>
    );
}
