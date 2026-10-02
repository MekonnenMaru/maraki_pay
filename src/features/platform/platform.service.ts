import { prisma } from '../../config/database';
import { ForbiddenError } from '../../shared/utils/errors';

export const PLATFORM_SETTINGS_ID = 'default';

const DEFAULT_REGISTRATION_DISABLED_MESSAGE =
  'New sign-ups are temporarily closed. Please contact support or try again later.';

function str(value: unknown, fallback: string, max = 2000) {
  const text = String(value ?? '').trim();
  if (!text) return fallback;
  return text.slice(0, max);
}

export async function ensurePlatformSettings() {
  const existing = await prisma.platformSettings.findUnique({
    where: { id: PLATFORM_SETTINGS_ID },
  });
  if (!existing) {
    await prisma.platformSettings.create({
      data: {
        id: PLATFORM_SETTINGS_ID,
        registrationEnabled: true,
        registrationDisabledMessage: DEFAULT_REGISTRATION_DISABLED_MESSAGE,
      },
    });
  }
  return prisma.platformSettings.findUniqueOrThrow({ where: { id: PLATFORM_SETTINGS_ID } });
}

export async function getPlatformSettings() {
  const row = await prisma.platformSettings.findUnique({ where: { id: PLATFORM_SETTINGS_ID } });
  if (row) return row;
  return ensurePlatformSettings();
}

export async function updatePlatformRegistration(input: Record<string, unknown>) {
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
}

export async function assertRegistrationOpen() {
  const settings = await getPlatformSettings();
  if (settings.registrationEnabled) return settings;
  throw new ForbiddenError(settings.registrationDisabledMessage);
}
