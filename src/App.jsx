import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, CircleHelp, Moon, Printer, RefreshCw, ShieldCheck, Sun, WifiOff } from "lucide-react";
import { predictClinical, predictVoice } from "./api";
import { DEMO_CASES, NEW_PATIENT, validate } from "./lib/fields";
import { useBackendHealth, useDebounced, useTheme } from "./lib/hooks";
import { pct, tierOf } from "./lib/risk";
import { useToast } from "./lib/toast";
import { ToastProvider } from "./components/Toasts";
import { CasePicker, IntakeForm, PatientDetails } from "./components/Intake";
import VoiceCheck from "./components/VoiceCheck";
import { BulbarAlert, Drivers, Recommendations, ResultsSkeleton, RiskCard, WhatIf } from "./components/Results";
import { HowItWorksModal, ValidationModal } from "./components/InfoModals";
import Report from "./components/Report";

const EMPTY_META = { name: "", mrn: "", clinician: "", sex: null };

function Shell() {
    const toast = useToast();
    const [theme, toggleTheme] = useTheme();
    const health = useBackendHealth();
    const first = DEMO_CASES[0];
    const [patient, setPatient] = useState({ ...first.patient });
    const [meta, setMeta] = useState({ ...EMPTY_META, sex: first.sex });
    const [caseId, setCaseId] = useState(first.id);
    const [voice, setVoice] = useState(null); // { clip, result } | null
    const [res, setRes] = useState(null);
    const [doneKey, setDoneKey] = useState(null);
    const [apiErr, setApiErr] = useState(null);
    const [ordered, setOrdered] = useState([]);
    const [modal, setModal] = useState(null); // "validation" | "how" | null

    const errors = useMemo(() => validate(patient), [patient]);
    const valid = Object.keys(errors).length === 0;
    const voiceRisk = voice ? voice.result.voice_risk_score : null;
    const dPatient = useDebounced(patient, 250);
    const online = health.status === "online";

    // live assessment: debounced, skips invalid input, ignores out-of-order responses
    const reqKey = JSON.stringify([dPatient, voiceRisk]);
    useEffect(() => {
        if (Object.keys(validate(dPatient)).length) return;
        let stale = false;
        predictClinical(dPatient, voiceRisk)
            .then((r) => {
                if (stale) return;
                setRes(r);
                setApiErr(null);
                setDoneKey(reqKey);
            })
            .catch((e) => {
                if (stale) return;
                setApiErr(e);
                setDoneKey(reqKey);
            });
        return () => {
            stale = true;
        };
    }, [reqKey, dPatient, voiceRisk, online]);
    const updating = doneKey !== reqKey || dPatient !== patient;

    const setField = useCallback((k, v) => {
        setPatient((p) => ({ ...p, [k]: v }));
        setCaseId(null);
    }, []);
    const loadCase = (c) => {
        setPatient({ ...c.patient });
        setMeta((m) => ({ ...m, sex: c.sex }));
        setCaseId(c.id);
        setVoice(null);
        setOrdered([]);
        toast.info(`Loaded: ${c.title}`, c.blurb);
    };
    const newPatient = () => {
        setPatient({ ...NEW_PATIENT });
        setMeta((m) => ({ ...EMPTY_META, clinician: m.clinician }));
        setCaseId(null);
        setVoice(null);
        setOrdered([]);
        toast.info("New patient", "Baseline exam loaded. Enter the findings.");
    };
    // the voice model uses sex (pitch range + a feature): re-score the same recording when it changes
    const changeSex = (sex) => {
        setMeta((m) => ({ ...m, sex }));
        if (!voice) return;
        const clip = voice.clip;
        predictVoice(clip.file, sex)
            .then((result) => {
                setVoice((v) => (v && v.clip === clip ? { clip, result } : v));
                toast.info("Voice re-scored", `Analysed as ${sex === "M" ? "male" : sex === "F" ? "female" : "sex not set"}.`);
            })
            .catch((e) => toast.error("Voice re-score failed", e.message));
    };
    const applyWhatIf = (changes) => {
        setPatient((p) => ({ ...p, ...changes }));
        setCaseId(null);
        toast.success("Applied to patient", "The exam was updated with the simulated findings.");
    };
    const printReport = () => {
        if (!res) return toast.error("Nothing to print yet", "Wait for the assessment to finish.");
        window.print();
    };

    const tier = res ? tierOf(res.final_risk) : null;
    const showResults = !!res;

    return (
        <>
            <header className="topbar">
                <div className="topbar-inner">
                    <div className="brand">
                        <span className="logo" aria-hidden><Activity size={18} /></span>
                        <div>
                            <b>NeuroTriage</b>
                            <span>Early ALS decision support</span>
                        </div>
                    </div>
                    {res && (
                        <a href="#results" className="live-risk" style={{ "--tc": tier.color }} title="Jump to results">
                            <span className="lr-num">{pct(res.final_risk)}</span>
                            <span className="lr-tier">{tier.short}</span>
                        </a>
                    )}
                    <nav className="top-actions" aria-label="Main">
                        <span className={"status " + health.status} title={health.status === "online" ? "Models loaded" : "Backend offline"}>
                            <i aria-hidden /> {health.status === "online" ? "Models online" : health.status === "checking" ? "Connecting…" : "Offline"}
                        </span>
                        <button className="btn ghost" onClick={() => setModal("how")} aria-label="How it works" title="How it works">
                            <CircleHelp size={16} /> <span className="hide-sm">How it works</span>
                        </button>
                        <button className="btn ghost" onClick={() => setModal("validation")} aria-label="Model validation" title="Model validation">
                            <ShieldCheck size={16} /> <span className="hide-sm">Validation</span>
                        </button>
                        <button className="btn ghost" onClick={printReport} disabled={!res} aria-label="Download referral PDF" title="Download referral PDF">
                            <Printer size={16} /> <span className="hide-sm">Referral PDF</span>
                        </button>
                        <button className="icon-btn" onClick={toggleTheme}
                                aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}>
                            {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
                        </button>
                    </nav>
                </div>
            </header>
            <div className="app">

                {health.status === "offline" && (
                    <div className="offline" role="alert">
                        <WifiOff size={18} aria-hidden />
                        <span>
                            <b>Backend not reachable.</b> Start it in <code>backend/</code>:{" "}
                            <code>.venv/Scripts/python -m uvicorn app.main:app --port 8000</code>
                        </span>
                        <button className="btn sm" onClick={health.retry}><RefreshCw size={14} /> Retry</button>
                    </div>
                )}

                <div className="disclaimer-strip">
                    Clinical decision support only. This is not a definitive diagnosis; specialist judgement is required.
                </div>

                <section className="cases-wrap" aria-label="Demo cases">
                    <h2 className="eyebrow">Start with a demo case</h2>
                    <CasePicker activeId={caseId} onPick={loadCase} onNew={newPatient} />
                </section>

                <main className="grid">
                    <div className="col">
                        <PatientDetails meta={meta} setMeta={setMeta} onSexChange={changeSex} />
                        <IntakeForm patient={patient} setField={setField} errors={errors} />
                        <VoiceCheck sex={meta.sex} voice={voice} setVoice={setVoice} toast={toast} />
                    </div>

                    <div className="col" id="results" aria-live="polite">
                        {apiErr && apiErr.status !== 0 && (
                            <div className="inline-error" role="alert"><b>Assessment error:</b> {apiErr.message}</div>
                        )}
                        {!valid && (
                            <div className="inline-warn" role="status">Fix the highlighted exam values to update the result.</div>
                        )}
                        {!showResults ? (
                            health.status === "offline" ? (
                                <div className="card empty">
                                    <WifiOff size={28} aria-hidden />
                                    <p>Results appear here once the backend is running.</p>
                                </div>
                            ) : (
                                <ResultsSkeleton />
                            )
                        ) : (
                            <>
                                {res.subclinical_bulbar_alert && <BulbarAlert />}
                                <RiskCard res={res} voice={voice} emgDone={patient.emg_findings != null}
                                          updating={updating || !valid} />
                                <Drivers res={res} patient={dPatient} />
                                <WhatIf patient={patient} voiceRisk={voiceRisk} onApply={applyWhatIf} toast={toast} />
                                <Recommendations recs={res.next_test_recommendations} ordered={ordered} setOrdered={setOrdered} />
                                <button className="btn primary block" onClick={printReport}>
                                    <Printer size={16} /> Download referral letter (PDF)
                                </button>
                            </>
                        )}
                    </div>
                </main>

                <footer className="foot">
                    <span>NeuroTriage · hackathon prototype</span>
                    <span>Clinical model on simulated cohorts · voice model on VOC-ALS (real) · not for clinical use</span>
                </footer>
            </div>

            <Report res={res} patient={dPatient} meta={meta} voice={voice} ordered={ordered} />
            <ValidationModal open={modal === "validation"} onClose={() => setModal(null)} />
            <HowItWorksModal open={modal === "how"} onClose={() => setModal(null)} />
        </>
    );
}

export default function App() {
    return (
        <ToastProvider>
            <Shell />
        </ToastProvider>
    );
}
