/**
 * Carries a name and style from the home page to the contact form.
 * It is written only when someone presses "Plan a tournament", stays in their own
 * browser tab, and is removed as soon as the form has read it. It never goes in the
 * address, where analytics or server logs would pick it up.
 */
const KEY = 'hafagolf:plan';

export interface PlanDraft {
  name: string;
  style: string;
}

let current: PlanDraft = { name: '', style: '' };

export const setPlan = (plan: PlanDraft) => { current = plan; };

export function carryPlan() {
  try {
    if (current.name || current.style) sessionStorage.setItem(KEY, JSON.stringify(current));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage can be blocked. The form just opens empty.
  }
}

export function readPlan(): PlanDraft | null {
  try {
    const plan = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    return plan && typeof plan.name === 'string' && typeof plan.style === 'string' ? { name: plan.name, style: plan.style } : null;
  } catch {
    return null;
  }
}

export function clearPlan() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}

export function planMessage({ name, style }: PlanDraft): string {
  const lines = [name ? `We’re planning ${name}.` : '', style ? `We like the ${style} style.` : ''];
  return lines.filter(Boolean).join(' ');
}
