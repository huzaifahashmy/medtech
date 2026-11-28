// Cut-offs mirror the backend (backend/app/engine.py): 0.65 high priority, 0.286 referral threshold.
export const HIGH = 0.65;
export const REFERRAL = 0.286;
export const W_CLINICAL = 0.75;
export const W_VOICE = 0.25;

export const pct = (x) => (x == null || Number.isNaN(x) ? "—" : `${Math.round(x * 100)}%`);

export function tierOf(r) {
    if (r >= HIGH) return { key: "high", short: "High priority", color: "var(--risk-high)",
        label: "High Priority — Expedited Neurology Specialist Referral" };
    if (r >= REFERRAL) return { key: "moderate", short: "Moderate risk", color: "var(--risk-mod)",
        label: "Moderate Risk — Targeted Workup & Short-Interval Re-evaluation" };
    return { key: "low", short: "Low risk", color: "var(--risk-low)",
        label: "Low Risk — Routine Primary Care Follow-up" };
}

export const VOICE_BAND = {
    low: { label: "Low", color: "var(--risk-low)", text: "Voice acoustics look typical of healthy speakers." },
    borderline: { label: "Borderline", color: "var(--risk-mod)", text: "Voice acoustics are in the overlap zone." },
    elevated: { label: "Elevated", color: "var(--risk-high)", text: "Voice acoustics resemble ALS speakers in the training data." },
};
