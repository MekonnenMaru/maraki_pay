import { prisma } from '../../config/database';
import { AppError, ForbiddenError } from '../../shared/utils/errors';
import { startOfDay, startOfMonth } from '../../shared/utils/requestMeta';
import { getPurchasedTopUpThisMonth } from '../credits/credit.service';

/** Radar. Daily cap, monthly cap, and whether checks are paused. */
export type RadarSettingsInput = {
  radarDailyLimit?: string | number | null;
  radarMonthlyLimit?: string | number | null;
  radarWarnPercent?: string | number | null;
  verificationsPaused?: string | boolean | null;
};

function parseOptionalLimit(value: unknown, label: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number.parseInt(String(value), 10);
  if (!Number.isFinite(n) || n < 1) {
    throw new AppError(`${label} must be a positive number, or left blank to disable`, 400);
  }
  return Math.floor(n);
}

function parseWarnPercent(value: unknown): number {
  if (value === undefined || value === null || value === '') return 80;
  const n = typeof value === 'number' ? value : Number.parseInt(String(value), 10);
  if (!Number.isFinite(n) || n < 1 || n > 100) {
    throw new AppError('Warn threshold must be between 1 and 100', 400);
  }
  return Math.floor(n);
}

function isPausedFlag(value: unknown): boolean {
  return value === true || value === 'true' || value === 'on' || value === '1';
}

/** Radar. Caps and whether this account may verify right now. */
export async function getRadarStatus(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      plan: true,
      monthlyLimit: true,
      credits: true,
      radarDailyLimit: true,
      radarMonthlyLimit: true,
      radarWarnPercent: true,
      verificationsPaused: true,
    },
  });
  if (!user) throw new AppError('User not found', 404);

  const [usedToday, usedThisMonth, topUpThisMonth] = await Promise.all([
    prisma.verification.count({
      where: { userId, createdAt: { gte: startOfDay() } },
    }),
    prisma.verification.count({
      where: { userId, createdAt: { gte: startOfMonth() } },
    }),
    getPurchasedTopUpThisMonth(userId),
  ]);

  const planEffective = user.monthlyLimit + topUpThisMonth;
  const monthlyCeiling =
    user.radarMonthlyLimit != null
      ? Math.min(user.radarMonthlyLimit, planEffective)
      : planEffective;

  const dailyCeiling = user.radarDailyLimit;
  const warnPercent = user.radarWarnPercent;

  const monthPct = monthlyCeiling > 0 ? Math.round((usedThisMonth / monthlyCeiling) * 100) : 0;
  const dayPct =
    dailyCeiling != null && dailyCeiling > 0
      ? Math.round((usedToday / dailyCeiling) * 100)
      : 0;

  const nearDaily = dailyCeiling != null && dayPct >= warnPercent;
  const nearMonthly = monthPct >= warnPercent;
  const dailyHit = dailyCeiling != null && usedToday >= dailyCeiling;
  const monthlyHit = usedThisMonth >= monthlyCeiling;

  return {
    plan: user.plan,
    credits: user.credits,
    planLimit: user.monthlyLimit,
    topUpThisMonth,
    planEffective,
    usedToday,
    usedThisMonth,
    radarDailyLimit: user.radarDailyLimit,
    radarMonthlyLimit: user.radarMonthlyLimit,
    radarWarnPercent: warnPercent,
    verificationsPaused: user.verificationsPaused,
    dailyCeiling,
    monthlyCeiling,
    dayPct,
    monthPct,
    nearDaily,
    nearMonthly,
    dailyHit,
    monthlyHit,
    warning: !user.verificationsPaused && (nearDaily || nearMonthly) && !dailyHit && !monthlyHit,
    blocked: user.verificationsPaused || dailyHit || monthlyHit,
  };
}

/** Radar. Saves caps or pauses checks for one account. */
export async function updateRadarSettings(userId: string, input: RadarSettingsInput) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw new ForbiddenError('Account is suspended');

  const topUp = await getPurchasedTopUpThisMonth(userId);
  const planEffective = user.monthlyLimit + topUp;

  const radarDailyLimit = parseOptionalLimit(input.radarDailyLimit, 'Daily limit');
  let radarMonthlyLimit = parseOptionalLimit(input.radarMonthlyLimit, 'Monthly limit');
  const radarWarnPercent = parseWarnPercent(input.radarWarnPercent);
  const verificationsPaused = isPausedFlag(input.verificationsPaused);

  if (radarMonthlyLimit != null && radarMonthlyLimit > planEffective) {
    throw new AppError(
      `Monthly Radar limit cannot exceed your plan quota (${planEffective} this month)`,
      400,
    );
  }

  if (radarDailyLimit != null && radarMonthlyLimit != null && radarDailyLimit > radarMonthlyLimit) {
    throw new AppError('Daily limit cannot exceed your monthly Radar limit', 400);
  }

  if (radarDailyLimit != null && radarDailyLimit > planEffective) {
    throw new AppError(
      `Daily limit cannot exceed your plan quota (${planEffective} this month)`,
      400,
    );
  }

  return prisma.user.update({
    where: { id: userId },
    data: {
      radarDailyLimit,
      radarMonthlyLimit,
      radarWarnPercent,
      verificationsPaused,
    },
    select: {
      id: true,
      radarDailyLimit: true,
      radarMonthlyLimit: true,
      radarWarnPercent: true,
      verificationsPaused: true,
    },
  });
}
