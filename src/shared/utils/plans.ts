/** Thin helpers kept for labels — catalog data lives in the database. */

export function roleLabel(role: string) {
  return role === 'ADMIN' ? 'Admin' : 'Subscriber';
}

/** Plans. Word shown for a plan. */
export function planLabelFrom(plan: { label: string } | string | null | undefined) {
  if (!plan) return '—';
  if (typeof plan === 'string') return plan;
  return plan.label;
}
