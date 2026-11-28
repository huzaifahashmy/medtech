import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { getBenchmarks } from "../api";
import { Modal } from "./ui";

export function ValidationModal({ open, onClose }) {
    const [data, setData] = useState(null);
    const [err, setErr] = useState(null);
    useEffect(() => {
        if (!open) return;
        let stale = false;
        getBenchmarks()
            .then((d) => {
                if (stale) return;
                setData(d);
                setErr(null);
            })
            .catch((e) => !stale && setErr(e.message));
        return () => {
            stale = true;
        };
    }, [open]);
    const block = (title, sub, rows) => (
        <section className="bench">
            <h3>{title}</h3>
            <p>{sub}</p>
            <table>
                <tbody>
                    {rows.map(([k, v]) => (
                        <tr key={k}><td>{k}</td><td>{v}</td></tr>
                    ))}
                </tbody>
            </table>
        </section>
    );
    return (
        <Modal open={open} onClose={onClose} title="Model validation" wide>
            {err && <p className="inline-error">{err}</p>}
            {!data && !err && <p className="analysing"><Loader2 className="spin" size={16} aria-hidden /> Loading the current figures</p>}
            {data && (
                <div className="bench-grid">
                    {block("Voice model", "Real recordings from VOC-ALS: 102 ALS and 51 healthy speakers.", data.voice)}
                    {block("Clinical triage model", "XGBoost with isotonic calibration, built on Gold Coast criteria logic.", data.clinical)}
                </div>
            )}
            <section className="limits">
                <h3>Limitations</h3>
                <ul>
                    <li>The clinical model was trained on <b>simulated</b> cohorts. Its accuracy shows that the pipeline works, not that it works clinically.</li>
                    <li>The voice model is real but modest (AUC 0.73). It was recorded on one phone model in one Italian clinic, so other microphones and languages may shift its scores.</li>
                    <li>This is decision support for referral prioritisation, not a diagnosis.</li>
                </ul>
            </section>
        </Modal>
    );
}

export function HowItWorksModal({ open, onClose }) {
    const steps = [
        ["Clinical exam", "13 findings across history, upper and lower motor neuron signs, bulbar signs, EMG and sensory symptoms, plus two Gold Coast flags derived from them."],
        ["Clinical model", "A calibrated XGBoost model gives the probability of ALS. TreeSHAP shows how much each finding pushed that probability up or down."],
        ["Voice biomarker", "A sustained “aaah” is analysed for jitter, shimmer, HNR, CPPS and MFCCs at 8 kHz, then scored by a logistic regression trained on VOC-ALS."],
        ["Late fusion", "Final risk = 0.75 × clinical + 0.25 × voice. Without a usable recording, the clinical score is used alone."],
        ["Triage", "65% or more is an urgent referral. 29% or more is a referral, which catches about 95% of ALS cases. Below that, routine follow-up. Each result comes with suggested next tests."],
    ];
    return (
        <Modal open={open} onClose={onClose} title="How NeuroTriage works" wide>
            <ol className="how">
                {steps.map(([t, d]) => (
                    <li key={t}>
                        <div>
                            <b>{t}</b>
                            <p>{d}</p>
                        </div>
                    </li>
                ))}
            </ol>
            <p className="note">
                Hover or focus any underlined term to see its definition. Use “What if” to see which test would change the assessment most.
            </p>
        </Modal>
    );
}
