import { useEffect, useState } from "react";
import { AudioLines, BarChart3, BrainCircuit, ClipboardList, GitMerge, Loader2, ShieldCheck } from "lucide-react";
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
            <p className="mut small">{sub}</p>
            <table>
                <tbody>
                    {rows.map(([k, v]) => (
                        <tr key={k}><td>{k}</td><td className="mono">{v}</td></tr>
                    ))}
                </tbody>
            </table>
        </section>
    );
    return (
        <Modal open={open} onClose={onClose} title="Model validation" icon={<ShieldCheck size={20} aria-hidden />} wide>
            {err && <p className="inline-error">{err}</p>}
            {!data && !err && <p className="mut"><Loader2 className="spin" size={16} /> Loading live figures…</p>}
            {data && (
                <div className="bench-grid">
                    {block("Voice model", "Real recordings · VOC-ALS · 102 ALS / 51 healthy speakers", data.voice)}
                    {block("Clinical triage model", "XGBoost + isotonic calibration · Gold-Coast logic", data.clinical)}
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
        [ClipboardList, "1 · Clinical exam", "13 findings (UMN, LMN, bulbar, course, EMG, sensory) plus two Gold-Coast flags derived from them."],
        [BrainCircuit, "2 · Clinical model", "Calibrated XGBoost gives P(ALS). TreeSHAP explains every finding's push up or down."],
        [AudioLines, "3 · Voice biomarker", "A sustained “aaah” is analysed for jitter, shimmer, HNR, CPPS and MFCCs at 8 kHz; a logistic regression trained on VOC-ALS scores it."],
        [GitMerge, "4 · Late fusion", "Final risk = 0.75 × clinical + 0.25 × voice. Without a usable recording the clinical score is used alone."],
        [BarChart3, "5 · Triage", "≥ 65% high priority · ≥ 29% refer (≈95% sensitivity) · otherwise routine follow-up, with suggested next tests."],
    ];
    return (
        <Modal open={open} onClose={onClose} title="How NeuroTriage works" icon={<GitMerge size={20} aria-hidden />} wide>
            <ol className="how">
                {steps.map(([I, t, d]) => (
                    <li key={t}>
                        <span className="how-icon"><I size={20} aria-hidden /></span>
                        <div>
                            <b>{t}</b>
                            <p>{d}</p>
                        </div>
                    </li>
                ))}
            </ol>
            <p className="mut small">
                Tip: every <b>ⓘ</b> icon explains a finding or a number. Use the what-if simulator to see which test would change the triage most.
            </p>
        </Modal>
    );
}
