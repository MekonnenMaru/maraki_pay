import { Request, Response } from 'express';
import { CreditTransactionType } from '@prisma/client';
import { logger } from '../../shared/utils/logger';
import { deleteUser } from './deleted-user';
import { AppError } from '../../shared/utils/errors';
import { getRequestMeta } from '../../shared/utils/requestMeta';
import { env } from '../../config/env';
import {
  getAdminOverview,
  listUsers,
  getUserDetail,
  adminUpdateUser,
  adminSetUserPassword,
  updateUserPlan,
  toggleUserActive,
  adminLockKey,
  adminEnableKey,
  adminDisableKey,
  getSubscriberProfile,
} from './admin.service';
import { addCredits, removeCredits, listCreditTransactions } from '../credits/credit.service';
import {
  listProvidersFromDb,
  createProvider,
  updateProvider,
} from '../providers/provider.service';
import { listVerifications, getVerificationDetail, deleteVerification } from '../verification/verification.service';
import { getUsageAnalytics } from '../usage/usage.service';
import {
  createApiKey,
  listApiKeys,
  listPlatformApiKeys,
  revealApiKeySecretForAdmin,
} from '../api-keys/apiKey.service';
import {
  executeWebVerify,
  loadVerifyProviders,
  verifyWantsJson,
} from '../verification/verify-web.handler';
import { listAuditLogs } from '../audit/audit.service';
import { listWebhookEvents, getWebhookEvent } from '../webhooks/webhook.service';
import {
  listPlans,
  getDefaultPlan,
  listCreditPacks,
  createPlan,
  updatePlan,
  deletePlan,
  createCreditPack,
  updateCreditPack,
  deleteCreditPack,
  formatPlanPrice,
  formatTermPrice,
  listAllPlanTerms,
  createPlanTerm,
  updatePlanTerm,
  deletePlanTerm,
} from '../catalog/catalog.service';
import {
  getSiteContent,
  updateSiteContent,
  listSiteMedia,
  createSiteMedia,
  deleteSiteMedia,
} from '../cms/cms.service';
import {
  listPaymentMethods,
  createPaymentMethod,
  updatePaymentMethod,
  deletePaymentMethod,
  listAdminPaymentOrders,
  getPaymentOrderAdmin,
  confirmPaymentOrder,
  rejectPaymentOrder,
  countOpenPayments,
} from '../payments/payment.service';

function flash(req: Request) {
  return {
    message: typeof req.query.message === 'string' ? req.query.message : null,
    error: typeof req.query.error === 'string' ? req.query.error : null,
  };
}

function actor(req: Request) {
  const meta = getRequestMeta(req);
  return { actorUserId: req.user!.id, ipAddress: meta.ipAddress, userAgent: meta.userAgent };
}

function adminLocals(req: Request, extra: Record<string, unknown> = {}) {
  return {
    user: req.user,
    layoutRole: 'admin',
    planLabel: 'Administrator',
    ...flash(req),
    ...extra,
  };
}

function planLabelFn(plans: Awaited<ReturnType<typeof listPlans>>) {
  const map = new Map(plans.map((p) => [p.code, p.label]));
  return (code: string) => map.get(code) ?? code;
}

/** Admin. Home counts and recent activity. */
export async function overview(req: Request, res: Response) {
  const [data, plans] = await Promise.all([getAdminOverview(), listPlans()]);
  res.render('pages/admin/overview', {
    ...adminLocals(req, {
      title: 'Admin Dashboard',
      pageTitle: 'Dashboard',
      pageSubtitle: 'Platform health and recent activity',
      activeNav: 'overview',
    }),
    ...data,
    planLabelFn: planLabelFn(plans),
  });
}

/** Admin. Subscriber list. */
export async function usersPage(req: Request, res: Response) {
  const [result, plans] = await Promise.all([
    listUsers(req.query as Record<string, unknown>),
    listPlans(),
  ]);
  res.render('pages/admin/users', {
    ...adminLocals(req, {
      title: 'Users',
      pageTitle: 'Users',
      pageSubtitle: 'Admins and subscribers, with this month’s remaining verifications',
      activeNav: 'users',
    }),
    ...result,
    filters: req.query,
    plans,
    planLabelFn: planLabelFn(plans),
  });
}

/** Admin. One subscriber. */
export async function userDetailPage(req: Request, res: Response) {
  const [detail, plans] = await Promise.all([
    getUserDetail(String(req.params.id)),
    listPlans({ activeOnly: true }),
  ]);
  res.render('pages/admin/user-detail', {
    ...adminLocals(req, {
      title: detail.user.name,
      pageTitle: detail.user.name,
      pageSubtitle: detail.user.email,
      activeNav: 'users',
    }),
    account: detail.user,
    stats: detail.stats,
    credits: detail.credits,
    usage: detail.usage,
    recentVerifications: detail.recentVerifications,
    plans,
    planLabelFn: planLabelFn(plans),
  });
}

/** Admin. Form for editing a subscriber. */
export async function userEditPage(req: Request, res: Response) {
  const [detail, plans] = await Promise.all([
    getUserDetail(String(req.params.id)),
    listPlans({ activeOnly: true }),
  ]);
  res.render('pages/admin/user-edit', {
    ...adminLocals(req, {
      title: 'Edit user',
      pageTitle: 'Edit user',
      pageSubtitle: detail.user.email,
      activeNav: 'users',
    }),
    account: detail.user,
    plans,
  });
}

/** Only same-site admin paths are allowed as redirect targets (no //host or absolute URLs). */
function safeAdminPath(value: string, fallback: string) {
  const trimmed = value.trim();
  if (!trimmed.startsWith('/admin') || trimmed.startsWith('//') || /[\\\r\n]/.test(trimmed)) return fallback;
  return trimmed;
}

async function adminAction(_req: Request, res: Response, rawPath: string, action: () => Promise<unknown>) {
  const path = safeAdminPath(rawPath, '/admin');
  try {
    await action();
    return res.redirect(`${path}${path.includes('?') ? '&' : '?'}message=${encodeURIComponent('Updated successfully')}`);
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Action failed';
    return res.redirect(`${path}${path.includes('?') ? '&' : '?'}error=${encodeURIComponent(message)}`);
  }
}

/** Admin. Saves a subscriber edit. */
export function updateUserAction(req: Request, res: Response) {
  const id = String(req.params.id);
  return adminAction(req, res, `/admin/users/${id}`, () =>
    adminUpdateUser(id, {
      name: req.body.name,
      email: req.body.email,
      isActive: req.body.isActive === 'true' || req.body.isActive === 'on' ? true : req.body.isActive === 'false' ? false : undefined,
    }, actor(req)),
  );
}

/** Admin. Sets a new password for an account. */
export function resetUserPasswordAction(req: Request, res: Response) {
  const id = String(req.params.id);
  return adminAction(req, res, `/admin/users/${id}/edit`, () =>
    adminSetUserPassword(id, {
      password: req.body.password,
      confirmPassword: req.body.confirmPassword,
    }, actor(req)),
  );
}

/** Admin. Pauses or restores a subscriber. */
export function toggleUserAction(req: Request, res: Response) {
  const id = String(req.params.id);
  const back = typeof req.body.back === 'string' ? req.body.back : `/admin/users/${id}`;
  return adminAction(req, res, back, () => toggleUserActive(id, actor(req)));
}

/** Admin. Deletes a subscriber for good. */
export async function deleteUserAction(req: Request, res: Response) {
  const id = String(req.params.id);
  try {
    await deleteUser(id, actor(req));
    return res.redirect(`/admin/users?message=${encodeURIComponent('User deleted')}`);
  } catch (err) {
    if (!(err instanceof AppError)) logger.error(err);
    const message = err instanceof AppError ? err.message : 'Could not delete the user';
    return res.redirect(`/admin/users?error=${encodeURIComponent(message)}`);
  }
}

/** Admin. Changes the plan on a subscriber. */
export function updatePlanAction(req: Request, res: Response) {
  const id = String(req.params.id);
  const back = typeof req.body.back === 'string' ? req.body.back : `/admin/users/${id}`;
  return adminAction(req, res, back, () =>
    updateUserPlan(id, String(req.body.plan || ''), actor(req)),
  );
}

/** Admin. Adds verification credits to a subscriber. */
export function addCreditsAction(req: Request, res: Response) {
  const id = String(req.params.id);
  const back = typeof req.body.back === 'string' ? req.body.back : `/admin/users/${id}`;
  const type = (req.body.type as CreditTransactionType) || 'BONUS';
  return adminAction(req, res, back, () =>
    addCredits(id, Number(req.body.amount), {
      type,
      description: String(req.body.description || 'Admin credit adjustment'),
      ...actor(req),
    }),
  );
}

/** Admin. Removes verification credits from a subscriber. */
export function removeCreditsAction(req: Request, res: Response) {
  const id = String(req.params.id);
  const back = typeof req.body.back === 'string' ? req.body.back : `/admin/users/${id}`;
  return adminAction(req, res, back, () =>
    removeCredits(id, Number(req.body.amount), {
      type: 'ADJUSTMENT',
      description: String(req.body.description || 'Admin credit deduction'),
      ...actor(req),
    }),
  );
}

/** Admin. Banks stored in the database. */
export async function providersPage(req: Request, res: Response) {
  const providers = await listProvidersFromDb();
  res.render('pages/admin/providers', {
    ...adminLocals(req, {
      title: 'Providers',
      pageTitle: 'Providers',
      pageSubtitle: 'Payment networks available for verification',
      activeNav: 'providers',
    }),
    providers,
  });
}

/** Admin. Adds a bank row. */
export function createProviderAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/providers', () =>
    createProvider({
      code: String(req.body.code || ''),
      name: String(req.body.name || ''),
      priority: req.body.priority ? Number(req.body.priority) : undefined,
      timeoutMs: req.body.timeoutMs ? Number(req.body.timeoutMs) : undefined,
    }, actor(req)),
  );
}

/** Admin. Saves a bank name, priority, or timeout. */
export function updateProviderAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/providers', () =>
    updateProvider(String(req.params.id), {
      name: req.body.name,
      priority: req.body.priority ? Number(req.body.priority) : undefined,
      timeoutMs: req.body.timeoutMs ? Number(req.body.timeoutMs) : undefined,
    }, actor(req)),
  );
}

/** Admin. Turns a bank on or off. */
export function toggleProviderAction(req: Request, res: Response) {
  const enable = req.body.enable === 'true' || req.body.enable === '1';
  return adminAction(req, res, '/admin/providers', () =>
    updateProvider(String(req.params.id), { isActive: enable }, actor(req)),
  );
}

/** Admin. Every verification check. */
export async function verificationsPage(req: Request, res: Response) {
  const [result, providers] = await Promise.all([
    listVerifications(req.query as Record<string, unknown>),
    listProvidersFromDb(),
  ]);
  res.render('pages/admin/verifications', {
    ...adminLocals(req, {
      title: 'Verification Logs',
      pageTitle: 'Verification Logs',
      pageSubtitle: 'Payment check history across the platform',
      activeNav: 'verifications',
    }),
    ...result,
    providers,
    filters: req.query,
  });
}

/** Admin. One verification check. */
export async function verificationDetailPage(req: Request, res: Response) {
  const record = await getVerificationDetail(String(req.params.id));
  res.render('pages/admin/verification-detail', {
    ...adminLocals(req, {
      title: 'Verification Log',
      pageTitle: record.reference,
      pageSubtitle: record.requestId,
      activeNav: 'verifications',
    }),
    record,
  });
}

/** Admin. Check detail for the dialog. */
export async function verificationDetailModal(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const record = await getVerificationDetail(id);
    res.render('partials/verification-detail-modal', {
      record,
      showUser: true,
      detailPageUrl: `/admin/verifications/${record.id}`,
    });
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Verification not found';
    const status = err instanceof AppError ? err.statusCode : 404;
    res.status(status).send(`<p class="empty">${message}</p>`);
  }
}

/** Admin. Deletes a stored check. */
export function deleteVerificationAction(req: Request, res: Response) {
  const id = String(req.params.id);
  const back =
    typeof req.body.back === 'string' && req.body.back.startsWith('/')
      ? req.body.back
      : '/admin/verifications';
  return adminAction(req, res, back, () =>
    deleteVerification(id, actor(req)),
  );
}

/** Admin. API usage across accounts. */
export async function usagePage(req: Request, res: Response) {
  const query = req.query as Record<string, unknown>;
  const [analytics, requestLog] = await Promise.all([
    getUsageAnalytics(query),
    listVerifications(query),
  ]);
  res.render('pages/admin/usage', {
    ...adminLocals(req, {
      title: 'API Usage',
      pageTitle: 'API Usage',
      pageSubtitle: 'Request volume, latency, and endpoints',
      activeNav: 'usage',
    }),
    analytics,
    requestLogs: requestLog.items,
    requestLogPagination: requestLog.pagination,
    requestLogDetailPath: '/admin/verifications',
    showRequestLogUser: true,
    filters: req.query,
  });
}

/** Admin. Credit ledger. */
export async function creditsPage(req: Request, res: Response) {
  const result = await listCreditTransactions(req.query as Record<string, unknown>);
  const users = await listUsers({ limit: 100 });
  res.render('pages/admin/credits', {
    ...adminLocals(req, {
      title: 'Credits',
      pageTitle: 'Credits',
      pageSubtitle: 'Ledger of every credit movement',
      activeNav: 'credits',
    }),
    ...result,
    users: users.items,
    filters: req.query,
  });
}

/** Admin. Adds or removes credits on any account. */
export function platformCreditAction(req: Request, res: Response) {
  const userId = String(req.body.userId || '');
  const amount = Number(req.body.amount);
  const direction = String(req.body.direction || 'add');
  return adminAction(req, res, '/admin/credits', () =>
    direction === 'remove'
      ? removeCredits(userId, amount, {
          type: 'ADJUSTMENT',
          description: String(req.body.description || 'Admin deduction'),
          ...actor(req),
        })
      : addCredits(userId, amount, {
          type: (req.body.type as CreditTransactionType) || 'BONUS',
          description: String(req.body.description || 'Admin grant'),
          ...actor(req),
        }),
  );
}

function parseKeyExpiry(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function adminAutoKeyName(): string {
  const now = new Date();
  const date = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const time = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `Admin API Key ${date} ${time}`;
}

/** Admin. Live verify (same flow as subscribers). */
export async function adminVerifyPage(req: Request, res: Response) {
  const providers = await loadVerifyProviders();
  res.render('pages/admin/verify', {
    ...adminLocals(req, {
      title: 'Verify',
      pageTitle: 'Verify a payment',
      pageSubtitle: 'Run a live check using your admin account quota and credits',
      activeNav: 'verify',
    }),
    providers,
  });
}

/** Admin. POST handler for the verify workbench. */
export async function adminVerifyAction(req: Request, res: Response) {
  const wantsJson = verifyWantsJson(req);

  try {
    const result = await executeWebVerify(req, '/admin/verify');
    if (wantsJson) {
      return res.json({ success: true, data: result });
    }
    const providers = await loadVerifyProviders();
    return res.render('pages/admin/verify', {
      ...adminLocals(req, {
        title: 'Verify',
        pageTitle: 'Verify a payment',
        pageSubtitle: 'Run a live check using your admin account quota and credits',
        activeNav: 'verify',
      }),
      providers,
    });
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Verification failed';
    const code = err instanceof AppError ? err.code : 'VERIFICATION_FAILED';
    const status = err instanceof AppError ? err.statusCode : 500;

    if (wantsJson) {
      return res.status(status).json({
        success: false,
        error: { message, code },
      });
    }

    const providers = await loadVerifyProviders();
    return res.render('pages/admin/verify', {
      ...adminLocals(req, {
        title: 'Verify',
        pageTitle: 'Verify a payment',
        pageSubtitle: 'Run a live check using your admin account quota and credits',
        activeNav: 'verify',
        error: message,
      }),
      providers,
    });
  }
}

/** Admin. Every API key plus this admin’s own keys. */
export async function apiKeysPage(req: Request, res: Response) {
  const query = req.query as Record<string, unknown>;
  const [result, myKeys] = await Promise.all([
    listPlatformApiKeys(query, { limit: 50, maxLimit: 500 }),
    listApiKeys(req.user!.id),
  ]);
  res.render('pages/admin/api-keys', {
    ...adminLocals(req, {
      title: 'API Keys',
      pageTitle: 'API Keys',
      pageSubtitle: 'All platform keys and your admin credentials',
      activeNav: 'api-keys',
    }),
    ...result,
    myKeys,
    newKey: null,
    filters: req.query,
  });
}

/** Admin. Creates an API key for the signed-in admin (secret shown once). */
export async function adminCreateApiKeyAction(req: Request, res: Response) {
  try {
    const name = String(req.body.name || '').trim() || adminAutoKeyName();
    const newKey = await createApiKey(req.user!.id, name, {
      expiresAt: parseKeyExpiry(req.body.expiresAt),
      ...actor(req),
    });
    const query = req.query as Record<string, unknown>;
    const [result, myKeys] = await Promise.all([
      listPlatformApiKeys(query, { limit: 50, maxLimit: 500 }),
      listApiKeys(req.user!.id),
    ]);
    return res.render('pages/admin/api-keys', {
      ...adminLocals(req, {
        title: 'API Keys',
        pageTitle: 'API Keys',
        pageSubtitle: 'All platform keys and your admin credentials',
        activeNav: 'api-keys',
        message: 'API key created — copy the secret now',
      }),
      ...result,
      myKeys,
      newKey,
      filters: req.query,
    });
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Failed to create key';
    const query = req.query as Record<string, unknown>;
    const [result, myKeys] = await Promise.all([
      listPlatformApiKeys(query, { limit: 50, maxLimit: 500 }),
      listApiKeys(req.user!.id),
    ]);
    return res.render('pages/admin/api-keys', {
      ...adminLocals(req, {
        title: 'API Keys',
        pageTitle: 'API Keys',
        pageSubtitle: 'All platform keys and your admin credentials',
        activeNav: 'api-keys',
        error: message,
      }),
      ...result,
      myKeys,
      newKey: null,
      filters: req.query,
    });
  }
}

/** Admin. Returns full API key secret for copy (audited). */
export async function revealApiKeySecretAction(req: Request, res: Response) {
  try {
    const data = await revealApiKeySecretForAdmin(String(req.params.id), actor(req));
    return res.json({ success: true, data });
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Could not load key';
    const code = err instanceof AppError ? err.code : 'REVEAL_FAILED';
    const status = err instanceof AppError ? err.statusCode : 500;
    return res.status(status).json({ success: false, error: { message, code } });
  }
}

/** Admin. Locks an API key. */
export function lockKeyAction(req: Request, res: Response) {
  const back = typeof req.body.back === 'string' ? req.body.back : '/admin/api-keys';
  return adminAction(req, res, back, () => adminLockKey(String(req.params.id), actor(req)));
}

/** Admin. Enables an API key. */
export function enableKeyAction(req: Request, res: Response) {
  const back = typeof req.body.back === 'string' ? req.body.back : '/admin/api-keys';
  return adminAction(req, res, back, () => adminEnableKey(String(req.params.id), actor(req)));
}

/** Admin. Disables an API key. */
export function disableKeyAction(req: Request, res: Response) {
  const back = typeof req.body.back === 'string' ? req.body.back : '/admin/api-keys';
  return adminAction(req, res, back, () => adminDisableKey(String(req.params.id), actor(req)));
}

/** Admin. Audit log. */
export async function auditPage(req: Request, res: Response) {
  const result = await listAuditLogs(req.query as Record<string, unknown>);
  res.render('pages/admin/audit', {
    ...adminLocals(req, {
      title: 'Audit Logs',
      pageTitle: 'Audit Logs',
      pageSubtitle: 'Administrative actions across the platform',
      activeNav: 'audit',
    }),
    ...result,
    filters: req.query,
  });
}

/** Admin. Webhook deliveries. */
export async function webhooksPage(req: Request, res: Response) {
  const result = await listWebhookEvents(req.query as Record<string, unknown>);
  res.render('pages/admin/webhooks', {
    ...adminLocals(req, {
      title: 'Webhooks',
      pageTitle: 'Webhooks',
      pageSubtitle: 'Inbound provider callbacks',
      activeNav: 'webhooks',
    }),
    ...result,
  });
}

/** Admin. One webhook delivery. */
export async function webhookDetailPage(req: Request, res: Response) {
  const event = await getWebhookEvent(String(req.params.id));
  res.render('pages/admin/webhook-detail', {
    ...adminLocals(req, {
      title: 'Webhook event',
      pageTitle: event.eventId,
      pageSubtitle: event.provider.name,
      activeNav: 'webhooks',
    }),
    event,
  });
}

/** Admin. Plans, credit packs, and registration. */
export async function settingsPage(req: Request, res: Response) {
  const { getPlatformSettings } = await import('../platform/platform.service');
  const [profile, plans, packs, planTerms, defaultPlan, platform] = await Promise.all([
    getSubscriberProfile(req.user!.id),
    listPlans(),
    listCreditPacks(),
    listAllPlanTerms(),
    getDefaultPlan(),
    getPlatformSettings(),
  ]);
  res.render('pages/admin/settings', {
    ...adminLocals(req, {
      title: 'Settings',
      pageTitle: 'Settings',
      pageSubtitle: 'Catalog, plans, credit packs, and platform config',
      activeNav: 'settings',
    }),
    profile,
    plans,
    packs,
    planTerms,
    tab: typeof req.query.tab === 'string' ? req.query.tab : 'plans',
    formatPlanPrice,
    formatTermPrice,
    envInfo: {
      nodeEnv: env.NODE_ENV,
      port: env.PORT,
      signupCredits: defaultPlan.monthlyLimit,
      jwtExpiresIn: env.JWT_EXPIRES_IN,
      rateLimitMax: env.RATE_LIMIT_MAX,
    },
    platform,
  });
}

/** Admin. Opens or closes public registration. */
export function updateRegistrationSettingsAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/settings?tab=signup', async () => {
    const { updatePlatformRegistration } = await import('../platform/platform.service');
    await updatePlatformRegistration(req.body);
  });
}

/** Admin. Adds a plan. */
export function createPlanAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/settings?tab=plans', () =>
    createPlan({
      ...req.body,
      isActive: req.body.isActive === 'true' || req.body.isActive === 'on',
      isDefault: req.body.isDefault === 'true' || req.body.isDefault === 'on',
    }),
  );
}

/** Admin. Saves a plan. */
export function updatePlanCatalogAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/settings?tab=plans', () =>
    updatePlan(String(req.params.id), {
      ...req.body,
      isActive: req.body.isActive === 'true' || req.body.isActive === 'on',
      isDefault: req.body.isDefault === 'true' || req.body.isDefault === 'on',
    }),
  );
}

/** Admin. Deletes a plan. */
export function deletePlanAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/settings?tab=plans', () => deletePlan(String(req.params.id)));
}

/** Admin. Adds a monthly or yearly price. */
export function createPlanTermAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/settings?tab=terms', () =>
    createPlanTerm(String(req.params.planId), {
      ...req.body,
      isActive: req.body.isActive === 'true' || req.body.isActive === 'on',
      isDefault: req.body.isDefault === 'true' || req.body.isDefault === 'on',
    }),
  );
}

/** Admin. Saves a plan price. */
export function updatePlanTermAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/settings?tab=terms', () =>
    updatePlanTerm(String(req.params.id), {
      ...req.body,
      isActive: req.body.isActive === 'true' || req.body.isActive === 'on',
      isDefault: req.body.isDefault === 'true' || req.body.isDefault === 'on',
    }),
  );
}

/** Admin. Deletes a plan price. */
export function deletePlanTermAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/settings?tab=terms', () => deletePlanTerm(String(req.params.id)));
}

/** Admin. Adds a credit pack. */
export function createPackAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/settings?tab=packs', () =>
    createCreditPack({
      ...req.body,
      isActive: req.body.isActive === 'true' || req.body.isActive === 'on',
    }),
  );
}

/** Admin. Saves a credit pack. */
export function updatePackAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/settings?tab=packs', () =>
    updateCreditPack(String(req.params.id), {
      ...req.body,
      isActive: req.body.isActive === 'true' || req.body.isActive === 'on',
    }),
  );
}

/** Admin. Deletes a credit pack. */
export function deletePackAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/settings?tab=packs', () => deleteCreditPack(String(req.params.id)));
}

/** Admin. Homepage text and images. */
export async function globalPage(req: Request, res: Response) {
  const [site, media] = await Promise.all([getSiteContent(), listSiteMedia()]);
  res.render('pages/admin/global-page', {
    ...adminLocals(req, {
      title: 'Global Page',
      pageTitle: 'Global Page',
      pageSubtitle: 'Manage landing content, brand, and images',
      activeNav: 'global-page',
    }),
    site,
    media,
  });
}

/** Admin. Saves homepage text. */
export function updateGlobalPageAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/global-page', () => updateSiteContent(req.body));
}

/** Admin. Uploads an image for the site. */
export async function uploadGlobalMediaAction(req: Request, res: Response) {
  try {
    const file = req.file;
    if (!file) throw new AppError('Choose an image to upload', 400);
    const url = `/uploads/${file.filename}`;
    await createSiteMedia({
      filename: file.filename,
      originalName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      url,
      alt: typeof req.body.alt === 'string' ? req.body.alt : null,
    });
    if (req.body.useAsHero === 'true' || req.body.useAsHero === 'on') {
      await updateSiteContent({ heroImageUrl: url });
    }
    return res.redirect(`/admin/global-page?message=${encodeURIComponent('Image uploaded')}`);
  } catch (err) {
    const message = err instanceof AppError ? err.message : err instanceof Error ? err.message : 'Upload failed';
    return res.redirect(`/admin/global-page?error=${encodeURIComponent(message)}`);
  }
}

/** Admin. Deletes an uploaded image. */
export function deleteGlobalMediaAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/global-page', () => deleteSiteMedia(String(req.params.id)));
}

/** Admin. Chooses the homepage photo. */
export function setHeroImageAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/global-page', () =>
    updateSiteContent({ heroImageUrl: String(req.body.url || '') }),
  );
}

/** Admin. Sends the old payment-methods address to settings. */
export function paymentMethodsRedirect(_req: Request, res: Response) {
  return res.redirect('/admin/payments?tab=methods');
}

/** Admin. Adds a way customers can pay. */
export function createPaymentMethodAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/payments?tab=methods', () => createPaymentMethod(req.body));
}

/** Admin. Saves a payment method. */
export function updatePaymentMethodAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/payments?tab=methods', () =>
    updatePaymentMethod(String(req.params.id), {
      ...req.body,
      isActive: req.body.isActive === 'true' || req.body.isActive === 'on',
    }),
  );
}

/** Admin. Deletes a payment method. */
export function deletePaymentMethodAction(req: Request, res: Response) {
  return adminAction(req, res, '/admin/payments?tab=methods', () =>
    deletePaymentMethod(String(req.params.id)),
  );
}

/** Admin. Payment orders. */
export async function paymentsPage(req: Request, res: Response) {
  const [result, openCount, methods, providers] = await Promise.all([
    listAdminPaymentOrders(req.query as Record<string, unknown>),
    countOpenPayments(),
    listPaymentMethods(),
    listProvidersFromDb(),
  ]);
  res.render('pages/admin/payments', {
    ...adminLocals(req, {
      title: 'Payments',
      pageTitle: 'Payments',
      pageSubtitle: 'Review orders and manage checkout methods',
      activeNav: 'payments',
    }),
    ...result,
    openCount,
    methods,
    providers,
    tab: typeof req.query.tab === 'string' ? req.query.tab : 'queue',
    filters: req.query,
  });
}

/** Admin. One payment order. */
export async function paymentDetailAdminPage(req: Request, res: Response) {
  const order = await getPaymentOrderAdmin(String(req.params.id));
  res.render('pages/admin/payment-detail', {
    ...adminLocals(req, {
      title: `Payment ${order.label}`,
      pageTitle: order.label,
      pageSubtitle: `${order.user.name} · ${order.user.email}`,
      activeNav: 'payments',
    }),
    order,
  });
}

/** Admin. Marks an order paid. */
export function confirmPaymentAction(req: Request, res: Response) {
  const id = String(req.params.id);
  return adminAction(req, res, `/admin/payments/${id}`, () =>
    confirmPaymentOrder(id, req.user!.id, actor(req)),
  );
}

/** Admin. Rejects an order. */
export function rejectPaymentAction(req: Request, res: Response) {
  const id = String(req.params.id);
  return adminAction(req, res, `/admin/payments/${id}`, () =>
    rejectPaymentOrder(id, req.user!.id, String(req.body.note || ''), actor(req)),
  );
}
