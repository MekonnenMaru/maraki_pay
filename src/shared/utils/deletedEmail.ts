/** Deleted users. End of the placeholder email a deleted account gets. */
export const DELETED_DOMAIN = '@deleted.invalid';

/** Deleted users. True for a placeholder email. Real accounts may not use one. */
export function isDeletedEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith(DELETED_DOMAIN);
}
