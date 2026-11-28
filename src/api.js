// Mock API. To go live, replace each body with fetch("http://localhost:8000/<endpoint>", ...)
const sig = (x) => 1 / (1 + Math.exp(-x));

export const CASES = [
    {
        age: 62,
        symptom_duration_months: 8,
        progressive_weakness: 1,
        affected_regions_count: 2,
        muscle_twitching: 1,
        muscle_atrophy: 1,
        reflex_abnormalities: 2,
        muscle_stiffness: 1,
        speech_changes: 1,
        swallowing_difficulties: 0,
        shortness_of_breath: 0,
        emg_findings: null,
        sensory_loss_or_pain: 0,
    },
    {
        age: 64,
        symptom_duration_months: 14,
        progressive_weakness: 1,
        affected_regions_count: 2,
        muscle_twitching: 1,
        muscle_atrophy: 1,
        reflex_abnormalities: 2,
        muscle_stiffness: 0,
        speech_changes: 0,
        swallowing_difficulties: 0,
        shortness_of_breath: 0,
        emg_findings: null,
        sensory_loss_or_pain: 1,
    },
    {
        age: 34,
        symptom_duration_months: 3,
        progressive_weakness: 0,
        affected_regions_count: 1,
        muscle_twitching: 1,
        muscle_atrophy: 0,
        reflex_abnormalities: 0,
        muscle_stiffness: 0,
        speech_changes: 0,
        swallowing_difficulties: 0,
        shortness_of_breath: 0,
        emg_findings: 0,
        sensory_loss_or_pain: 0,
    },
];

export const tierOf = (r) =>
    r >= 0.65
        ? ["High Priority — Expedited Neurology Specialist Referral", "#d23b3b"]
        : r >= 0.3
          ? [
                "Moderate Risk — Targeted Workup & Short-Interval Re-evaluation",
                "#d98a0b",
            ]
          : ["Low Risk — Routine Primary Care Follow-up", "#0f9d6b"];

function domains(p) {
    return {
        "Upper Motor Neuron":
            (p.reflex_abnormalities == 2
                ? 0.9
                : p.reflex_abnormalities == 1
                  ? 0.2
                  : 0) + (p.muscle_stiffness ? 0.8 : 0),
        "Lower Motor Neuron":
            (p.muscle_twitching ? 0.7 : 0) +
            (p.muscle_atrophy ? 0.9 : 0) +
            (p.emg_findings === 1 ? 1.2 : 0),
        "Bulbar & Voice":
            0.5 * p.speech_changes + 0.5 * p.swallowing_difficulties,
        "Course & Respiratory":
            (p.progressive_weakness ? 0.8 : 0) +
            0.4 * (p.affected_regions_count - 1) +
            (p.symptom_duration_months < 24 ? 0.3 : 0) +
            (p.shortness_of_breath ? 0.5 : 0) +
            (p.age > 50 ? 0.2 : 0),
        "Mimic & Sensory Check":
            (p.sensory_loss_or_pain ? -1.6 : 0) +
            (p.emg_findings === 0 ? -1 : 0),
    };
}

export async function predictClinical(p, voiceRisk = null) {
    const d = domains(p);
    const cr = sig(Object.values(d).reduce((a, b) => a + b, 0) - 2.8);
    const fr = voiceRisk == null ? cr : 0.75 * cr + 0.25 * voiceRisk;
    const shap = Object.entries(d).map(([domain, v]) => ({
        domain,
        impact: +(v / 4).toFixed(2),
    }));
    const top = [...shap]
        .sort((a, b) => b.impact - a.impact)
        .filter((s) => s.impact > 0.05)
        .slice(0, 2)
        .map((s) => s.domain);
    const recs = [];
    if (p.emg_findings == null)
        recs.push({
            test: "Order EMG / Nerve Conduction Study",
            reason: "Highest impact to resolve uncertainty between ALS and mimics.",
        });
    if (voiceRisk == null)
        recs.push({
            test: "Run 4-Second Voice Check",
            reason: "Adds acoustic evidence of subclinical bulbar involvement.",
        });
    if (fr >= 0.65 || p.shortness_of_breath)
        recs.push({
            test: "Baseline FVC Spirometry",
            reason: "Recommended before the neurology consult for high-priority referrals.",
        });
    if (p.sensory_loss_or_pain)
        recs.push({
            test: "Cervical/lumbar MRI",
            reason: "Sensory findings raise concern for myelopathy or neuropathy mimics.",
        });
    return {
        final_risk: fr,
        clinical_risk: cr,
        voice_risk: voiceRisk,
        risk_tier: tierOf(fr)[0],
        confidence_score:
            70 +
            (p.emg_findings != null ? 18 : 0) +
            (voiceRisk != null ? 12 : 0),
        subclinical_bulbar_alert:
            p.speech_changes == 0 && voiceRisk != null && voiceRisk >= 0.65,
        domain_shap: shap,
        clinical_summary:
            (top.length
                ? `Risk is driven mainly by ${top.join(" and ")} findings.`
                : "No single domain strongly raises risk.") +
            (p.sensory_loss_or_pain
                ? " Sensory symptoms point toward an ALS mimic and lower the score."
                : "") +
            ` Overall risk is ${Math.round(fr * 100)}%; this supports, but does not replace, specialist judgment.`,
        next_test_recommendations: recs,
        disclaimer:
            "Clinical Decision Support Only — Not a Definitive Diagnosis",
    };
}

export async function whatIf(base, voiceRisk, overrides) {
    const a = await predictClinical(base, voiceRisk);
    const b = await predictClinical({ ...base, ...overrides }, voiceRisk);
    return {
        original_risk: a.final_risk,
        simulated_risk: b.final_risk,
        delta: b.final_risk - a.final_risk,
        updated_risk_tier: b.risk_tier,
    };
}

export async function predictVoice(/* file */) {
    return {
        voice_risk_score: 0.78,
        jitter_pct: 1.42,
        shimmer_pct: 5.9,
        hnr_db: 14.2,
        f0_std: 7.8,
    };
}

export async function getBenchmarks() {
    return {
        voice: [
            ["AUROC", "0.00 (mock)"],
            ["Sensitivity", "0.00 (mock)"],
            ["Specificity", "0.00 (mock)"],
        ],
        clinical: [
            ["AUROC", "0.00 (mock)"],
            ["Brier score", "0.00 (mock)"],
            ["Calibration slope", "0.00 (mock)"],
        ],
    };
}
