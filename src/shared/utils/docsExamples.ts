import type { Request } from 'express';
import { getPublicAppUrl, getRequestOrigin, isDocsPlaceholderHost } from './publicUrl';

/** Fictional values for documentation — never use real customer data in docs. */
export const DOCS_EXAMPLES = {
  telebirrTx: 'DF79O7F16B',
  amount: 100,
  merchantPhone: '2519XXXXXXXX',
  senderName: 'Alex B.',
  receiverName: 'Merchant Name',
  accountMask: '2519****0000',
  cbeRef: 'FT1234567890',
  accountSuffix: '12345678',
  dashenRef: '001ABCDEFGHIJKLM',
  boaRef: 'FT1234AB5678',
  boaSuffix: '12345',
  cbeBirrRef: 'CBB1234567',
  mpesaRef: 'TXN12345678',
  awashRef: '-AWASH123456',
  requestId: '550e8400-e29b-41d4-a716-446655440000',
  txDate: '2026-01-01T09:00:00.000Z',
  smsDate: '01/01/2026 12:00:00',
} as const;

/** Docs. Values the documentation page renders, including this server’s base URL. */
export function buildDocsContext(req: Request, providers: unknown[], site: unknown) {
  return {
    apiBase: getPublicAppUrl(req),
    docsPlaceholder: isDocsPlaceholderHost(req),
    liveOrigin: getRequestOrigin(req),
    providers,
    site,
    ex: DOCS_EXAMPLES,
  };
}
