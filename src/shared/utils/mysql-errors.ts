/** True when MySQL rejected a write (managed replica, maintenance, or read-only user). */
export function isMysqlReadOnlyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  if (/read-only option/i.test(msg) || /1290/.test(msg)) return true;
  if (err && typeof err === 'object' && 'meta' in err) {
    const meta = (err as { meta?: { code?: string | number } }).meta;
    if (meta?.code === 1290 || meta?.code === '1290') return true;
  }
  return false;
}
