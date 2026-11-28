import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleHelp, Moon, Printer, RefreshCw, ShieldCheck, Sun, WifiOff } from "lucide-react";
import { predictClinical, predictVoice } from "./api";
import { DEMO_CASES, NEW_PATIENT, validate } from "./lib/fields";
import { useBackendHealth, useDebounced, useTheme } from "./lib/hooks";
import { pct, tierOf } from "./lib/risk";
import { useToast } from "./lib/toast";
import { ToastProvider } from "./components/Toasts";
import { ExamplePicker, ExamSections, PatientDetails } from "./components/Intake";
import VoiceCheck from "./components/VoiceCheck";
import { Assessment, BulbarAlert, Drivers, Recommendations, ResultsSkeleton, WhatIf } from "./components/Results";
import { HowItWorksModal, ValidationModal } from "./components/InfoModals";
import Report from "./components/Report";

const EMPTY_META = { name: "", mrn: "", clinician: "", sex: null };
const STATUS_TEXT = { online: "Models loaded", checking: "Connecting", offline: "Backend offline" };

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
    };
    const newPatient = () => {
        setPatient({ ...NEW_PATIENT });
        setMeta((m) => ({ ...EMPTY_META, clinician: m.clinician }));
        setCaseId(null);
        setVoice(null);
        setOrdered([]);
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
        toast.success("Exam updated", "The simulated findings were applied to the exam.");
    };
    const printReport = () => {
        if (!res) return toast.error("Nothing to print yet", "Wait for the assessment to finish.");
        window.print();
    };

    const tier = res ? tierOf(res.final_risk) : null;

    return (
        <>
            <header className="topbar">
                <div className="topbar-inner">
                    <div className="wordmark">
                        <b>NeuroTriage</b>
                        <span>Early ALS referral support</span>
                    </div>
                    {res && (
                        <a href="#results" className="top-verdict" style={{ "--tc": tier.color }}>
                            <i aria-hidden />
                            <span>{tier.short}</span>
                            <b>{pct(res.final_risk)}</b>
                        </a>
                    )}
                    <nav className="top-actions" aria-label="Main">
                        <span className={"status " + health.status} role="status">{STATUS_TEXT[health.status]}</span>
                        <button className="btn-text" onClick={() => setModal("how")} aria-label="How it works">
                            <CircleHelp size={18} aria-hidden /><span>How it works</span>
                        </button>
                        <button className="btn-text" onClick={() => setModal("validation")} aria-label="Model validation">
                            <ShieldCheck size={18} aria-hidden /><span>Validation</span>
                        </button>
                        <button className="btn-text" onClick={printReport} disabled={!res} aria-label="Print referral letter">
                            <Printer size={18} aria-hidden /><span>Print letter</span>
                        </button>
                        <button className="icon-btn" onClick={toggleTheme}
                                aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}>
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
                            <b>The backend is not running.</b> Start it from <code>backend/</code> with{" "}
                            <code>.venv/Scripts/python -m uvicorn app.main:app --port 8000</code>
                        </span>
                        <button className="btn sm" onClick={health.retry}><RefreshCw size={14} aria-hidden /> Try again</button>
                    </div>
                )}

                <div className="toolbar">
                    <ExamplePicker activeId={caseId} onPick={loadCase} onNew={newPatient} />
                    <p className="disclaimer">Decision support only. It does not diagnose ALS; a specialist makes the final call.</p>
                </div>

                <main className="workspace">
                    <div className="sheet" aria-labelledby="exam-h">
                        <div className="sheet-head">
                            <h2 id="exam-h">Examination</h2>
                            <p>The assessment updates as you edit.</p>
                        </div>
                        <PatientDetails meta={meta} setMeta={setMeta} onSexChange={changeSex} />
                        <ExamSections patient={patient} setField={setField} errors={errors} />
                        <VoiceCheck sex={meta.sex} voice={voice} setVoice={setVoice} />
                    </div>

                    <aside className="report-pane" id="results" aria-label="Assessment" aria-live="polite">
                        {apiErr && apiErr.status !== 0 && (
                            <p className="inline-error" role="alert"><b>The assessment failed.</b> {apiErr.message}</p>
                        )}
                        {!valid && (
                            <p className="inline-warn" role="status">Correct the highlighted exam values to update the assessment.</p>
                        )}
                        {!res ? (
                            health.status === "offline" ? (
                                <div className="pane-empty">
                                    <h2>No assessment yet</h2>
                                    <p>Start the backend and the assessment appears here.</p>
                                </div>
                            ) : (
                                <ResultsSkeleton />
                            )
                        ) : (
                            <>
                                <Assessment res={res} emgDone={patient.emg_findings != null} updating={updating || !valid} />
                                {res.subclinical_bulbar_alert && <BulbarAlert />}
                                <Drivers res={res} patient={dPatient} />
                                <Recommendations recs={res.next_test_recommendations} ordered={ordered} setOrdered={setOrdered} />
                                <WhatIf patient={patient} voiceRisk={voiceRisk} onApply={applyWhatIf} toast={toast} />
                                <button className="btn primary block" onClick={printReport}>
                                    <Printer size={16} aria-hidden /> Print referral letter
                                </button>
                            </>
                        )}
                    </aside>
                </main>

                <footer className="foot">
                    <span>NeuroTriage is a hackathon prototype and is not for clinical use.</span>
                    <span>Clinical model trained on simulated cohorts. Voice model trained on real VOC-ALS recordings.</span>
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
