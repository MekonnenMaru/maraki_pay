import { Request, Response } from 'express';
import { loginUser, registerUser, startSignUp } from '../auth/auth.service';
import {
  listVerifications,
  getVerificationDetail,
  deleteVerification,
} from '../verification/verification.service';
import {
  executeWebVerify,
  loadVerifyProviders,
  verifyWantsJson,
} from '../verification/verify-web.handler';
import {
  createApiKey,
  listApiKeys,
  lockApiKey,
  enableApiKey,
  disableApiKey,
  deleteApiKey,
} from '../api-keys/apiKey.service';
import { AppError } from '../../shared/utils/errors';
import { logger } from '../../shared/utils/logger';
import { getRequestMeta } from '../../shared/utils/requestMeta';
import {
  getSubscriberProfile,
  getSubscriberOverview,
  updateOwnAccount,
} from '../admin/admin.service';
import {
  listCreditTransactions,
  getQuotaStatus,
  purchaseVerificationPack,
  changeOwnPlan,
} from '../credits/credit.service';
import { getUsageAnalytics } from '../usage/usage.service';
import { listProvidersFromDb } from '../providers/provider.service';
import { attachProviderLogos } from '../providers/provider-logos';
import { loginSchema, registerSchema } from '../auth/auth.schema';
import { renderLogin, renderRegister, setSessionCookie } from '../auth/auth.pages';
import { rememberCode } from '../auth/email-code.controller';
import { isMailEnabled } from '../../shared/mail/mailer';
import { getRadarStatus, updateRadarSettings } from '../radar/radar.service';
import {
  listPlans,
  listCreditPacks,
  getPlanByCode,
  requireActivePlan,
  requireActiveCreditPack,
  formatPlanPrice,
  formatTermPrice,
  planDisplayFromTerms,
  pickPlanTermForPeriod,
  yearlySavingsPercent,
  formatYearlySavingsOffer,
  yearlySavingsBreakdown,
  getDefaultPlan,
  listPlanTerms,
} from '../catalog/catalog.service';
import { getSubscriptionSnapshot } from '../subscription/subscription.service';
import { getSiteContent } from '../cms/cms.service';
import {
  listPaymentMethods,
  createPlanPaymentOrder,
  createPackPaymentOrder,
  getPaymentOrderForUser,
  listMyPaymentOrders,
  submitPaymentReference,
  cancelPaymentOrder,
} from '../payments/payment.service';
import { buildDocsContext } from '../../shared/utils/docsExamples';
import { getPublicAppUrl } from '../../shared/utils/publicUrl';

function flash(req: Request) {
  return {
    message: typeof req.query.message === 'string' ? req.query.message : null,
    error: typeof req.query.error === 'string' ? req.query.error : null,
  };
}

async function labelForPlan(planCode: string) {
  const plan = await getPlanByCode(planCode);
  return plan?.label ?? planCode;
}

function safeReturnTo(value: unknown, fallback = '/dashboard') {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  return trimmed;
}

function redirectWithFlash(res: Response, path: string, kind: 'message' | 'error', text: string) {
  const sep = path.includes('?') ? '&' : '?';
  return res.redirect(`${path}${sep}${kind}=${encodeURIComponent(text)}`);
}

function subscriberLocals(req: Request, extra: Record<string, unknown> = {}) {
  return {
    user: req.user,
    layoutRole: 'subscriber',
    ...flash(req),
    ...extra,
  };
}

/** Pages. Public homepage. */
export async function home(req: Request, res: Response) {
  const [providers, site] = await Promise.all([
    listProvidersFromDb({ activeOnly: true }),
    getSiteContent(),
  ]);
  res.render('pages/home', {
    title: 'Home',
    user: req.user ?? null,
    providers: attachProviderLogos(providers),
    site,
    apiBase: getPublicAppUrl(req),
    host: getPublicAppUrl(req),
  });
}

function signedInHome(req: Request): string | null {
  if (!req.user?.isActive) return null;
  return req.user.role === 'ADMIN' ? '/admin' : '/dashboard';
}

function typedValues(req: Request) {
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  return { name: text(req.body.name), email: text(req.body.email) };
}

/** Pages. Sign-in form. */
export function loginPage(req: Request, res: Response) {
  const home = signedInHome(req);
  if (home) return res.redirect(home);
  return renderLogin(res);
}

/** Pages. Create-account form. */
export async function registerPage(req: Request, res: Response) {
  const home = signedInHome(req);
  if (home) return res.redirect(home);
  return renderRegister(res);
}

/** Pages. Signs in and opens the dashboard. */
export async function loginAction(req: Request, res: Response) {
  try {
    const result = await loginUser(loginSchema.parse(req.body));
    setSessionCookie(res, result.token);
    res.redirect(result.user.role === 'ADMIN' ? '/admin' : '/dashboard');
  } catch {
    renderLogin(res, { status: 401, error: 'Invalid email or password', values: typedValues(req) });
  }
}

/** Pages. Emails a sign-up code, or creates the account at once when outgoing email is not set up. */
export async function registerAction(req: Request, res: Response) {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    const error = parsed.error.errors[0]?.message ?? 'Check the form and try again.';
    return renderRegister(res, { status: 400, error, values: typedValues(req) });
  }
  try {
    if (isMailEnabled()) {
      rememberCode(res, 'SIGN_UP', await startSignUp(parsed.data));
      return res.redirect('/register/verify');
    }
    const result = await registerUser(parsed.data);
    setSessionCookie(res, result.token);
    return res.redirect('/dashboard');
  } catch (err) {
    const known = err instanceof AppError;
    if (!known) logger.error(err);
    return renderRegister(res, {
      status: known ? err.statusCode : 500,
      error: known ? err.message : 'Registration failed',
      values: typedValues(req),
    });
  }
}

/** Pages. Signs out. */
export function logoutAction(_req: Request, res: Response) {
  res.clearCookie('token');
  res.redirect('/');
}

/** Pages. Subscriber home. */
export async function dashboard(req: Request, res: Response) {
  const [overview, quota, radar, packs, plans] = await Promise.all([
    getSubscriberOverview(req.user!.id),
    getQuotaStatus(req.user!.id),
    getRadarStatus(req.user!.id),
    listCreditPacks({ activeOnly: true }),
    listPlans({ activeOnly: true }),
  ]);
  res.render('pages/dashboard', {
    ...subscriberLocals(req, {
      title: 'Overview',
      pageTitle: 'Overview',
      pageSubtitle: 'Your verification workspace',
      activeNav: 'overview',
      planLabel: await labelForPlan(overview.profile.plan),
    }),
    ...overview,
    quota,
    radar,
    packs,
    plans,
  });
}

/** Pages. This account’s verification log. */
export async function verificationsPage(req: Request, res: Response) {
  const profile = await getSubscriberProfile(req.user!.id);
  const [result, providers] = await Promise.all([
    listVerifications(req.query as Record<string, unknown>, req.user!.id),
    listProvidersFromDb({ activeOnly: true }),
  ]);
  res.render('pages/verifications', {
    ...subscriberLocals(req, {
      title: 'Verification Logs',
      pageTitle: 'Verification Logs',
      pageSubtitle: 'Your payment check history',
      activeNav: 'verifications',
      planLabel: await labelForPlan(profile.plan),
    }),
    ...result,
    providers,
    filters: req.query,
  });
}

/** Pages. One verification check. */
export async function verificationDetailPage(req: Request, res: Response) {
  const profile = await getSubscriberProfile(req.user!.id);
  const record = await getVerificationDetail(String(req.params.id), req.user!.id);
  res.render('pages/verification-detail', {
    ...subscriberLocals(req, {
      title: 'Verification Log',
      pageTitle: record.reference,
      pageSubtitle: record.requestId,
      activeNav: 'verifications',
      planLabel: await labelForPlan(profile.plan),
    }),
    record,
    isAdmin: false,
  });
}

/** Pages. Check detail for the dialog. */
export async function verificationDetailModal(req: Request, res: Response) {
  try {
    const id = String(req.params.id);
    const record = await getVerificationDetail(id, req.user!.id);
    res.render('partials/verification-detail-modal', {
      record,
      showUser: false,
      detailPageUrl: `/verifications/${record.id}`,
    });
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Verification not found';
    const status = err instanceof AppError ? err.statusCode : 404;
    res.status(status).send(`<p class="empty">${message}</p>`);
  }
}

/** Pages. Deletes one of this account’s checks. */
export async function deleteVerificationAction(req: Request, res: Response) {
  const back =
    typeof req.body.back === 'string' && req.body.back.startsWith('/') && !req.body.back.startsWith('//')
      ? req.body.back
      : '/verifications';
  try {
    const meta = getRequestMeta(req);
    await deleteVerification(String(req.params.id), {
      userId: req.user!.id,
      actorUserId: req.user!.id,
      ...meta,
    });
    return res.redirect(`${back}${back.includes('?') ? '&' : '?'}message=${encodeURIComponent('Verification log deleted')}`);
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Delete failed';
    return res.redirect(`${back}${back.includes('?') ? '&' : '?'}error=${encodeURIComponent(message)}`);
  }
}

/** Pages. This account’s API usage. */
export async function usagePage(req: Request, res: Response) {
  const profile = await getSubscriberProfile(req.user!.id);
  const query = req.query as Record<string, unknown>;
  const [analytics, quota, requestLog] = await Promise.all([
    getUsageAnalytics(query, req.user!.id),
    getQuotaStatus(req.user!.id),
    listVerifications(query, req.user!.id),
  ]);
  res.render('pages/usage', {
    ...subscriberLocals(req, {
      title: 'API Usage',
      pageTitle: 'API Usage',
      pageSubtitle: 'How your keys are being used',
      activeNav: 'usage',
      planLabel: await labelForPlan(profile.plan),
    }),
    analytics,
    profile,
    quota,
    remainingLimit: quota.remaining,
    requestLogs: requestLog.items,
    requestLogPagination: requestLog.pagination,
    requestLogDetailPath: '/verifications',
    showRequestLogUser: false,
    filters: req.query,
  });
}

/** Pages. Plan, credits, and payment history. */
export async function subscriptionPage(req: Request, res: Response) {
  const userId = req.user!.id;
  const query = req.query as Record<string, unknown>;
  const tab = typeof query.tab === 'string' ? query.tab : 'subscription';
  const creditQuery = { ...query };
  const paymentQuery = { ...query };
  if (tab !== 'credits') delete creditQuery.page;
  if (tab !== 'payments') delete paymentQuery.page;

  const [profile, quota, plans, creditResult, paymentResult, packs, subscription] = await Promise.all([
    getSubscriberProfile(userId),
    getQuotaStatus(userId),
    listPlans({ activeOnly: true, withTerms: true }),
    listCreditTransactions(creditQuery, { userId }),
    listMyPaymentOrders(userId, paymentQuery),
    listCreditPacks({ activeOnly: true }),
    getSubscriptionSnapshot(userId),
  ]);
  const current = plans.find((p) => p.code === profile.plan) ?? null;
  const defaultPlan = await getDefaultPlan();
  res.render('pages/subscription', {
    ...subscriberLocals(req, {
      title: 'Billing',
      pageTitle: 'Billing',
      pageSubtitle: 'Subscription, credits, and payments',
      activeNav: 'billing',
      planLabel: current?.label ?? profile.plan,
    }),
    profile,
    quota,
    plans,
    currentPlan: current,
    packs,
    formatPlanPrice,
    formatTermPrice,
    planDisplayFromTerms,
    pickPlanTermForPeriod,
    yearlySavingsPercent,
    formatYearlySavingsOffer,
    yearlySavingsBreakdown,
    subscription,
    defaultPlanCode: defaultPlan.code,
    tab,
    creditItems: creditResult.items,
    creditPagination: creditResult.pagination,
    summary: creditResult.summary,
    paymentItems: paymentResult.items,
    paymentPagination: paymentResult.pagination,
    filters: query,
  });
}

/** Pages. Sends the old credits address to the subscription page. */
export function creditsRedirect(req: Request, res: Response) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(req.query)) {
    if (typeof value === 'string') params.set(key, value);
  }
  params.set('tab', 'credits');
  return res.redirect(`/subscription?${params.toString()}`);
}

/** Pages. Sends the old payments address to the subscription page. */
export function paymentsListRedirect(req: Request, res: Response) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(req.query)) {
    if (typeof value === 'string') params.set(key, value);
  }
  params.set('tab', 'payments');
  return res.redirect(`/subscription?${params.toString()}`);
}

/** Pages. Starts checkout for a credit pack. */
export async function purchaseCreditsAction(req: Request, res: Response) {
  try {
    const packId = String(req.body.packId || '');
    const methodId = String(req.body.methodId || '');
    const meta = { actorUserId: req.user!.id, ...getRequestMeta(req) };

    if (req.user!.role === 'ADMIN') {
      const result = await purchaseVerificationPack(req.user!.id, packId, meta);
      return res.redirect(
        `/subscription?tab=credits&message=${encodeURIComponent(`Added ${result.amount} verifications`)}`,
      );
    }

    if (!methodId) {
      const pack = await requireActiveCreditPack(packId);
      if (pack.priceEtb <= 0) {
        const result = await purchaseVerificationPack(req.user!.id, packId, meta);
        return res.redirect(
          `/subscription?tab=credits&message=${encodeURIComponent(`Added ${result.amount} verifications`)}`,
        );
      }
      return res.redirect(`/checkout/pack/${packId}`);
    }

    const created = await createPackPaymentOrder(req.user!.id, packId, methodId, meta);
    if (created.immediate) {
      return res.redirect(
        `/subscription?tab=credits&message=${encodeURIComponent(`Added ${created.result.amount} verifications`)}`,
      );
    }
    return res.redirect(`/payments/${created.order.id}`);
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Purchase failed';
    return res.redirect(`/subscription?tab=credits&error=${encodeURIComponent(message)}`);
  }
}

/** Pages. Daily and monthly verification caps. */
export async function radarPage(req: Request, res: Response) {
  const [profile, radar, quota] = await Promise.all([
    getSubscriberProfile(req.user!.id),
    getRadarStatus(req.user!.id),
    getQuotaStatus(req.user!.id),
  ]);
  res.render('pages/radar', {
    ...subscriberLocals(req, {
      title: 'Radar',
      pageTitle: 'Radar',
      pageSubtitle: 'Monitoring and verification guardrails',
      activeNav: 'radar',
      planLabel: await labelForPlan(profile.plan),
    }),
    profile,
    radar,
    quota,
  });
}

/** Pages. Saves Radar caps or pauses checks. */
export async function radarAction(req: Request, res: Response) {
  try {
    await updateRadarSettings(req.user!.id, {
      radarDailyLimit: req.body.radarDailyLimit,
      radarMonthlyLimit: req.body.radarMonthlyLimit,
      radarWarnPercent: req.body.radarWarnPercent,
      verificationsPaused: req.body.verificationsPaused,
    });
    return res.redirect('/radar?message=Radar%20settings%20saved');
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Failed to save Radar settings';
    return res.redirect(`/radar?error=${encodeURIComponent(message)}`);
  }
}

/** Pages. Saves the signed-in user’s name or email. */
export async function profileAction(req: Request, res: Response) {
  const returnTo = safeReturnTo(req.body.returnTo);
  try {
    await updateOwnAccount(req.user!.id, {
      name: req.body.name,
      email: req.body.email,
    });
    return redirectWithFlash(res, returnTo, 'message', 'Profile updated');
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Update failed';
    return redirectWithFlash(res, returnTo, 'error', message);
  }
}

/** Pages. Changes the signed-in user’s password. */
export async function passwordAction(req: Request, res: Response) {
  const returnTo = safeReturnTo(req.body.returnTo);
  try {
    const next = String(req.body.password || '');
    const confirm = String(req.body.confirmPassword || '');
    if (next !== confirm) throw new AppError('Passwords do not match', 400);
    await updateOwnAccount(req.user!.id, {
      password: next,
      currentPassword: req.body.currentPassword,
    });
    return redirectWithFlash(res, returnTo, 'message', 'Password changed');
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Password change failed';
    return redirectWithFlash(res, returnTo, 'error', message);
  }
}

/** @deprecated Account page replaced by Radar + profile modal */
export async function accountPage(_req: Request, res: Response) {
  return res.redirect('/radar');
}

/** Pages. Saves account settings. */
export async function accountAction(req: Request, res: Response) {
  return profileAction(req, res);
}

/** Pages. Starts checkout for a different plan, or switches to free. */
export async function changePlanAction(req: Request, res: Response) {
  try {
    const planCode = String(req.body.plan || '');
    const planTermId = String(req.body.planTermId || '').trim() || undefined;
    const methodId = String(req.body.methodId || '');
    const meta = getRequestMeta(req);

    if (req.user!.role === 'ADMIN') {
      const result = await changeOwnPlan(req.user!.id, planCode, meta);
      return res.redirect(
        `/subscription?tab=subscription&message=${encodeURIComponent(`Plan changed to ${result.planLabel}.`)}`,
      );
    }

    if (!methodId) {
      const plan = await requireActivePlan(planCode);
      const defaultPlan = await getDefaultPlan();
      if (plan.code === defaultPlan.code) {
        const result = await changeOwnPlan(req.user!.id, planCode, meta);
        return res.redirect(
          `/subscription?tab=subscription&message=${encodeURIComponent(`Plan changed to ${result.planLabel}.`)}`,
        );
      }
      const q = planTermId ? `?term=${encodeURIComponent(planTermId)}` : '';
      return res.redirect(`/checkout/plan/${encodeURIComponent(planCode)}${q}`);
    }

    const created = await createPlanPaymentOrder(
      req.user!.id,
      planCode,
      methodId,
      { actorUserId: req.user!.id, ...meta },
      planTermId,
    );
    if (created.immediate) {
      return res.redirect(
        `/subscription?tab=subscription&message=${encodeURIComponent(`Plan changed to ${created.result.planLabel}.`)}`,
      );
    }
    return res.redirect(`/payments/${created.order.id}`);
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Plan change failed';
    return res.redirect(`/subscription?tab=subscription&error=${encodeURIComponent(message)}`);
  }
}

/** Pages. Manual verify form. */
export async function verifyPage(req: Request, res: Response) {
  const [profile, providers] = await Promise.all([
    getSubscriberProfile(req.user!.id),
    loadVerifyProviders(),
  ]);
  res.render('pages/verify', {
    ...subscriberLocals(req, {
      title: 'Verify',
      pageTitle: 'Verify a payment',
      pageSubtitle: 'Test a transaction against a live provider adapter',
      activeNav: 'verify',
      planLabel: await labelForPlan(profile.plan),
    }),
    providers,
    result: null,
    error: null,
  });
}

/** Pages. Runs one check from the form. */
export async function verifyAction(req: Request, res: Response) {
  const wantsJson = verifyWantsJson(req);

  try {
    const result = await executeWebVerify(req, '/app/verify');

    if (wantsJson) {
      return res.json({ success: true, data: result });
    }

    const [profile, providers] = await Promise.all([
      getSubscriberProfile(req.user!.id),
      loadVerifyProviders(),
    ]);
    return res.render('pages/verify', {
      ...subscriberLocals(req, {
        title: 'Verify',
        pageTitle: 'Verify a payment',
        pageSubtitle: 'Test a transaction against a live provider adapter',
        activeNav: 'verify',
        planLabel: await labelForPlan(profile.plan),
      }),
      providers,
      result,
      error: null,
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

    const [profile, providers] = await Promise.all([
      getSubscriberProfile(req.user!.id),
      loadVerifyProviders(),
    ]);
    return res.render('pages/verify', {
      ...subscriberLocals(req, {
        title: 'Verify',
        pageTitle: 'Verify a payment',
        pageSubtitle: 'Test a transaction against a live provider adapter',
        activeNav: 'verify',
        planLabel: await labelForPlan(profile.plan),
      }),
      providers,
      result: { verified: false, status: code, errorCode: code, errorMessage: message },
      error: message,
    });
  }
}

function autoKeyName(): string {
  const now = new Date();
  const date = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const time = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `API Key ${date} ${time}`;
}

function parseExpiry(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

async function renderApiKeysPage(
  req: Request,
  res: Response,
  opts: { newKey?: Awaited<ReturnType<typeof createApiKey>> | null; message?: string | null; error?: string | null },
) {
  const [keys, profile] = await Promise.all([
    listApiKeys(req.user!.id),
    getSubscriberProfile(req.user!.id),
  ]);
  res.render('pages/api-keys', {
    ...subscriberLocals(req, {
      title: 'API Keys',
      pageTitle: 'API Keys',
      pageSubtitle: 'Credentials for your applications',
      activeNav: 'api-keys',
      planLabel: await labelForPlan(profile.plan),
    }),
    keys,
    profile,
    newKey: opts.newKey ?? null,
    message: opts.message ?? flash(req).message,
    error: opts.error ?? flash(req).error,
  });
}

/** Pages. This account’s API keys. */
export async function apiKeysPage(req: Request, res: Response) {
  return renderApiKeysPage(req, res, {});
}

/** Pages. Creates a key and shows the secret once. */
export async function generateApiKeyAction(req: Request, res: Response) {
  try {
    const meta = getRequestMeta(req);
    const name = String(req.body.name || '').trim() || autoKeyName();
    const newKey = await createApiKey(req.user!.id, name, {
      expiresAt: parseExpiry(req.body.expiresAt),
      actorUserId: req.user!.id,
      ...meta,
    });
    return renderApiKeysPage(req, res, { newKey });
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Failed to create key';
    return renderApiKeysPage(req, res, { error: message });
  }
}

/** Pages. Creates a named API key. */
export async function createApiKeyAction(req: Request, res: Response) {
  return generateApiKeyAction(req, res);
}

async function keyActionRedirect(_req: Request, res: Response, action: () => Promise<unknown>) {
  try {
    await action();
    return res.redirect('/api-keys?message=Updated%20successfully');
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Action failed';
    return res.redirect(`/api-keys?error=${encodeURIComponent(message)}`);
  }
}

/** Pages. Locks one of this account’s keys. */
export function lockApiKeyAction(req: Request, res: Response) {
  const meta = getRequestMeta(req);
  return keyActionRedirect(req, res, () =>
    lockApiKey(req.user!.id, String(req.params.id), { actorUserId: req.user!.id, ...meta }),
  );
}

/** Pages. Enables one of this account’s keys. */
export function enableApiKeyAction(req: Request, res: Response) {
  const meta = getRequestMeta(req);
  return keyActionRedirect(req, res, () =>
    enableApiKey(req.user!.id, String(req.params.id), { actorUserId: req.user!.id, ...meta }),
  );
}

/** Pages. Disables one of this account’s keys. */
export function disableApiKeyAction(req: Request, res: Response) {
  const meta = getRequestMeta(req);
  return keyActionRedirect(req, res, () =>
    disableApiKey(req.user!.id, String(req.params.id), { actorUserId: req.user!.id, ...meta }),
  );
}

/** Pages. Deletes one of this account’s keys. */
export function deleteApiKeyAction(req: Request, res: Response) {
  return keyActionRedirect(req, res, () => deleteApiKey(req.user!.id, String(req.params.id)));
}

/** Pages. API documentation. */
export async function docsPage(req: Request, res: Response) {
  const [providers, site] = await Promise.all([
    listProvidersFromDb({ activeOnly: true }),
    getSiteContent(),
  ]);
  const docsContext = buildDocsContext(req, providers, site);

  if (req.user) {
    const docsAuthenticated = true;
    if (req.user.role === 'ADMIN') {
      return res.render('pages/docs-app', {
        user: req.user,
        layoutRole: 'admin',
        title: 'API Docs',
        pageTitle: 'Developer documentation',
        pageSubtitle: 'Integrate Maraki Pay into your backend',
        activeNav: 'docs',
        ...flash(req),
        ...docsContext,
        docsAuthenticated,
      });
    }
    const profile = await getSubscriberProfile(req.user.id);
    return res.render('pages/docs-app', {
      ...subscriberLocals(req, {
        title: 'API Docs',
        pageTitle: 'Developer documentation',
        pageSubtitle: 'Integrate Maraki Pay into your backend',
        activeNav: 'docs',
        planLabel: await labelForPlan(profile.plan),
      }),
      ...docsContext,
      docsAuthenticated,
    });
  }

  res.render('pages/docs', {
    title: 'API Docs',
    user: null,
    activePublicNav: 'docs',
    docsPublic: true,
    ...docsContext,
  });
}

/** Pages. Plans and prices. */
export async function pricingPage(req: Request, res: Response) {
  const [plans, packs, site] = await Promise.all([
    listPlans({ activeOnly: true, withTerms: true }),
    listCreditPacks({ activeOnly: true }),
    getSiteContent(),
  ]);
  res.render('pages/pricing', {
    title: 'Pricing',
    user: req.user ?? null,
    plans,
    packs,
    site,
    formatPlanPrice,
    formatTermPrice,
    planDisplayFromTerms,
    pickPlanTermForPeriod,
    yearlySavingsPercent,
    formatYearlySavingsOffer,
    yearlySavingsBreakdown,
    activePublicNav: 'pricing',
  });
}

/** Pages. Pay for a plan. */
export async function checkoutPlanPage(req: Request, res: Response) {
  const profile = await getSubscriberProfile(req.user!.id);
  const planCode = String(req.params.code || '');
  const plan = await requireActivePlan(planCode);
  const [methods, terms, defaultPlan] = await Promise.all([
    listPaymentMethods({ activeOnly: true }),
    listPlanTerms(plan.id, { activeOnly: true }),
    getDefaultPlan(),
  ]);
  if (plan.code === defaultPlan.code) {
    return res.redirect(`/subscription?message=${encodeURIComponent('This plan is free — switch from Subscription.')}`);
  }
  if (!terms.length) {
    return res.redirect(`/subscription?error=${encodeURIComponent('No billing terms configured for this plan.')}`);
  }
  if (!methods.length) {
    return res.redirect(`/subscription?error=${encodeURIComponent('No payment methods are available yet.')}`);
  }
  const selectedTermId =
    typeof req.query.term === 'string' && req.query.term.trim()
      ? req.query.term.trim()
      : terms.find((t) => t.isDefault)?.id ?? terms[0].id;
  res.render('pages/checkout', {
    ...subscriberLocals(req, {
      title: 'Checkout',
      pageTitle: 'Checkout',
      pageSubtitle: `Subscribe to ${plan.label}`,
      activeNav: 'billing',
      planLabel: await labelForPlan(profile.plan),
    }),
    kind: 'PLAN',
    plan,
    pack: null,
    terms,
    selectedTermId,
    methods,
    formatPlanPrice,
    formatTermPrice,
  });
}

/** Pages. Pay for a credit pack. */
export async function checkoutPackPage(req: Request, res: Response) {
  const profile = await getSubscriberProfile(req.user!.id);
  const packId = String(req.params.id || '');
  const [pack, methods] = await Promise.all([
    requireActiveCreditPack(packId),
    listPaymentMethods({ activeOnly: true }),
  ]);
  if (pack.priceEtb <= 0) {
    return res.redirect(`/subscription?tab=credits&message=${encodeURIComponent('This pack is free — claim it from Credits.')}`);
  }
  if (!methods.length) {
    return res.redirect(`/subscription?tab=credits&error=${encodeURIComponent('No payment methods are available yet.')}`);
  }
  res.render('pages/checkout', {
    ...subscriberLocals(req, {
      title: 'Checkout',
      pageTitle: 'Checkout',
      pageSubtitle: `Buy ${pack.label}`,
      activeNav: 'billing',
      planLabel: await labelForPlan(profile.plan),
    }),
    kind: 'CREDIT_PACK',
    plan: null,
    pack,
    methods,
    formatPlanPrice,
  });
}

/** Pages. One payment order for this account. */
export async function paymentDetailPage(req: Request, res: Response) {
  const profile = await getSubscriberProfile(req.user!.id);
  const order = await getPaymentOrderForUser(String(req.params.id), req.user!.id);
  res.render('pages/payment-detail', {
    ...subscriberLocals(req, {
      title: 'Payment',
      pageTitle: order.label,
      pageSubtitle: `${order.amountEtb.toLocaleString()} ETB · ${order.status.replace(/_/g, ' ')}`,
      activeNav: 'billing',
      planLabel: await labelForPlan(profile.plan),
    }),
    order,
  });
}

/** Pages. Submits the transaction number for an order. */
export async function submitPaymentAction(req: Request, res: Response) {
  const id = String(req.params.id);
  try {
    const result = await submitPaymentReference(id, req.user!.id, String(req.body.reference || ''), {
      actorUserId: req.user!.id,
      ...getRequestMeta(req),
    });
    const message = result.autoPaid
      ? 'Payment verified — your purchase is active'
      : 'duplicateSubmit' in result && result.duplicateSubmit
        ? 'This reference is already being verified — refresh in a moment'
        : result.autoVerifyNote
          ? 'Reference submitted — auto verify could not confirm, waiting for admin review'
          : 'Reference submitted — waiting for confirmation';
    return res.redirect(`/payments/${id}?message=${encodeURIComponent(message)}`);
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Could not submit reference';
    return res.redirect(`/payments/${id}?error=${encodeURIComponent(message)}`);
  }
}

/** Pages. Cancels an open order. */
export async function cancelPaymentAction(req: Request, res: Response) {
  const id = String(req.params.id);
  try {
    await cancelPaymentOrder(id, req.user!.id, {
      actorUserId: req.user!.id,
      ...getRequestMeta(req),
    });
    return res.redirect(`/subscription?tab=payments&message=${encodeURIComponent('Payment cancelled')}`);
  } catch (err) {
    const message = err instanceof AppError ? err.message : 'Cancel failed';
    return res.redirect(`/payments/${id}?error=${encodeURIComponent(message)}`);
  }
}
