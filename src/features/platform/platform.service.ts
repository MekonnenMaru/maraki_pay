import type { PlatformSettings } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError, ForbiddenError } from '../../shared/utils/errors';
import { logger } from '../../shared/utils/logger';

/** Platform. Id of the single settings row. */
export const PLATFORM_SETTINGS_ID = 'default';

const DEFAULT_REGISTRATION_DISABLED_MESSAGE =
  'New sign-ups are temporarily closed. Please contact support or try again later.';

function defaultPlatformSettings(): PlatformSettings {
  const now = new Date();
  return {
    id: PLATFORM_SETTINGS_ID,
    registrationEnabled: true,
    registrationDisabledMessage: DEFAULT_REGISTRATION_DISABLED_MESSAGE,
    createdAt: now,
    updatedAt: now,
  };
}

function str(value: unknown, fallback: string, max = 2000) {
  const text = String(value ?? '').trim();
  if (!text) return fallback;
  return text.slice(0, max);
}

function isPlatformSettingsUnavailable(err: unknown): boolean {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = String((err as { code?: string }).code);
    if (code === 'P2021' || code === 'P2022') return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return (
    /platformsettings/i.test(msg) &&
    (/does not exist/i.test(msg) || /unknown table/i.test(msg) || /cannot read properties/i.test(msg))
  );
}

function platformClient() {
  return prisma.platformSettings;
}

/** Platform. Creates the settings row when it is missing. */
export async function ensurePlatformSettings(): Promise<PlatformSettings> {
  try {
    const client = platformClient();
    if (!client?.findUnique) {
      logger.warn('Prisma client missing platformSettings — run npm run db:generate');
      return defaultPlatformSettings();
    }

    const existing = await client.findUnique({
      where: { id: PLATFORM_SETTINGS_ID },
    });
    if (!existing) {
      await client.create({
        data: {
          id: PLATFORM_SETTINGS_ID,
          registrationEnabled: true,
          registrationDisabledMessage: DEFAULT_REGISTRATION_DISABLED_MESSAGE,
        },
      });
    }
    return client.findUniqueOrThrow({ where: { id: PLATFORM_SETTINGS_ID } });
  } catch (err) {
    if (isPlatformSettingsUnavailable(err)) {
      logger.warn(
        { err },
        'PlatformSettings table missing — using defaults until npm run db:push is run',
      );
      return defaultPlatformSettings();
    }
    throw err;
  }
}

/** Platform. Registration and other site-wide settings. */
export async function getPlatformSettings(): Promise<PlatformSettings> {
  try {
    const client = platformClient();
    if (!client?.findUnique) return defaultPlatformSettings();

    const row = await client.findUnique({ where: { id: PLATFORM_SETTINGS_ID } });
    if (row) return row;
    return ensurePlatformSettings();
  } catch (err) {
    if (isPlatformSettingsUnavailable(err)) return defaultPlatformSettings();
    throw err;
  }
}

/** Platform. Opens or closes public registration. */
export async function updatePlatformRegistration(input: Record<string, unknown>) {
  try {
    await ensurePlatformSettings();
    const current = await getPlatformSettings();
    const registrationEnabled =
      input.registrationEnabled === 'true' ||
      input.registrationEnabled === 'on' ||
      input.registrationEnabled === true ||
      input.registrationEnabled === '1';

    return prisma.platformSettings.update({
      where: { id: PLATFORM_SETTINGS_ID },
      data: {
        registrationEnabled,
        registrationDisabledMessage: str(
          input.registrationDisabledMessage,
          current.registrationDisabledMessage,
          2000,
        ),
      },
    });
  } catch (err) {
    if (isPlatformSettingsUnavailable(err)) {
      throw new AppError(
        'Platform settings table is not ready. Run npm run db:push on the server, then try again.',
        503,
        'SCHEMA_NOT_READY',
      );
    }
    throw err;
  }
}

/** Platform. Stops registration when an admin has closed it. */
export async function assertRegistrationOpen() {
  const settings = await getPlatformSettings();
  if (settings.registrationEnabled) return settings;
  throw new ForbiddenError(settings.registrationDisabledMessage);
}
