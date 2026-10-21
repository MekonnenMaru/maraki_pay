import fs from 'fs';
import path from 'path';
import { PrismaClient, type SiteContent } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError } from '../../shared/utils/errors';

/** Site content. Id of the single homepage row. */
export const SITE_CONTENT_ID = 'default';

/** High-quality samples for the marketing page media library. */
export const SAMPLE_SITE_IMAGES = [
  {
    filename: 'sample-hero-merchant.jpg',
    originalName: 'Merchant portrait (sample)',
    url: '/img/hero/merchant.webp',
    alt: 'Smiling professional looking toward the camera',
    mimeType: 'image/webp',
    sizeBytes: 86932,
  },
  {
    filename: 'sample-hero-portrait.jpg',
    originalName: 'Friendly portrait (sample)',
    url: '/uploads/sample-hero-portrait.jpg',
    alt: 'Friendly portrait with a warm smile',
    mimeType: 'image/jpeg',
    sizeBytes: 158827,
  },
  {
    filename: 'sample-checkout.jpg',
    originalName: 'Checkout desk (sample)',
    url: '/uploads/sample-checkout.jpg',
    alt: 'Customer paying at a checkout counter',
    mimeType: 'image/jpeg',
    sizeBytes: 118785,
  },
  {
    filename: 'sample-mobile-wallet.jpg',
    originalName: 'Mobile wallet (sample)',
    url: 'https://images.unsplash.com/photo-1563013544-824ae1b704d3?auto=format&fit=crop&w=1400&q=80',
    alt: 'Hands holding a phone for mobile payment',
    mimeType: 'image/jpeg',
    sizeBytes: 0,
  },
] as const;

/** Site content. Headline, text, and image used until an admin edits them. */
export const DEFAULT_SITE_CONTENT = {
  brandName: 'Maraki Pay',
  brandMark: 'MP',
  metaDescription:
    'Maraki Pay — verify Ethiopian bank and wallet payments with one API — CBE, Telebirr, Dashen, BOA, and more.',
  heroBrandSignal: 'Maraki Pay',
  heroHeadline: 'One API to verify every Ethiopian payment.',
  heroLead:
    'Confirm CBE, CBEBirr, Telebirr, Dashen, BOA, and wallet transfers before you fulfill — clean JSON, every time.',
  heroPrimaryCta: 'Start free',
  heroSecondaryCta: 'Read the docs',
  heroImageUrl: SAMPLE_SITE_IMAGES[0].url as string | null,
  showReceiptCard: false,
  providersLabel: 'Supported banks & wallets',
  fraudTitle: 'Catch fake claims before you lose the sale.',
  fraudBody:
    'Maraki Pay checks reference, amount, recipient, and history so duplicate receipts and mismatched transfers get flagged in real time.',
  apiTitle: 'Build once. Same JSON from every provider.',
  apiBody:
    'Point your backend at Maraki Pay, send a reference, and get a normalized result — no per-bank scraping in your app.',
  dxTitle: 'Made for operators and engineers',
  dxBody: 'Dashboard for credits and logs. Keys for your services. Docs for the request shape.',
  closeTitle: 'Ship payment trust this week.',
  closeBody: 'Create a free account, grab a key, and verify your first transfer.',
  closePrimaryCta: 'Create free account',
  closeSecondaryCta: 'See pricing',
  footerTagline: 'Ethiopian payment verification for builders and businesses.',
};

function str(value: unknown, fallback: string, max = 2000) {
  const text = String(value ?? '').trim();
  if (!text) return fallback;
  return text.slice(0, max);
}

function bool(value: unknown, fallback: boolean) {
  if (value === undefined || value === null || value === '') return fallback;
  return value === true || value === 'true' || value === 'on' || value === '1';
}

/** Site content. Fills the homepage row when it is missing. */
export async function ensureSiteDefaults(client: PrismaClient | typeof prisma = prisma) {
  const existing = await client.siteContent.findUnique({ where: { id: SITE_CONTENT_ID } });
  if (!existing) {
    await client.siteContent.create({
      data: { id: SITE_CONTENT_ID, ...DEFAULT_SITE_CONTENT },
    });
  } else if (
    existing.dxBody ===
    'Dashboard for credits and logs. Keys for your services. Swagger when you want to explore live.'
  ) {
    await client.siteContent.update({
      where: { id: SITE_CONTENT_ID },
      data: { dxBody: DEFAULT_SITE_CONTENT.dxBody },
    });
  }
  await ensureSampleMedia(client);
  return client.siteContent.findUniqueOrThrow({ where: { id: SITE_CONTENT_ID } });
}

/** Seed remote sample images into the media library (idempotent). */
export async function ensureSampleMedia(client: PrismaClient | typeof prisma = prisma) {
  for (const sample of SAMPLE_SITE_IMAGES) {
    const row = await client.siteMedia.findFirst({ where: { filename: sample.filename } });
    if (!row) {
      await client.siteMedia.create({
        data: {
          filename: sample.filename,
          originalName: sample.originalName,
          mimeType: sample.mimeType,
          sizeBytes: sample.sizeBytes,
          url: sample.url,
          alt: sample.alt,
        },
      });
      continue;
    }

    const needsSync =
      row.url !== sample.url ||
      row.originalName !== sample.originalName ||
      row.alt !== sample.alt ||
      row.sizeBytes !== sample.sizeBytes;
    if (needsSync) {
      await client.siteMedia.update({
        where: { id: row.id },
        data: {
          url: sample.url,
          originalName: sample.originalName,
          alt: sample.alt,
          sizeBytes: sample.sizeBytes,
        },
      });
    }
  }

  const content = await client.siteContent.findUnique({ where: { id: SITE_CONTENT_ID } });
  const preferredHero = SAMPLE_SITE_IMAGES[0].url;
  const sampleUrls = new Set<string>(SAMPLE_SITE_IMAGES.map((s) => s.url));
  const knownLegacy = [
    '/uploads/sample-hero-merchant.jpg',
    'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=1400&q=80',
    'https://images.unsplash.com/photo-1556745757-8d76bdb6984b?auto=format&fit=crop&w=1400&q=80',
    'https://images.unsplash.com/photo-1556155092-490a1ba16284?auto=format&fit=crop&w=1400&q=80',
  ];
  if (
    content &&
    (!content.heroImageUrl ||
      knownLegacy.includes(content.heroImageUrl) ||
      [...sampleUrls].some((u) => u !== preferredHero && content.heroImageUrl === u))
  ) {
    const isCustom =
      !!content.heroImageUrl &&
      !knownLegacy.includes(content.heroImageUrl) &&
      !sampleUrls.has(content.heroImageUrl);
    const needsHero =
      !isCustom &&
      (content.heroImageUrl !== preferredHero || content.showReceiptCard !== false);
    if (needsHero) {
      await client.siteContent.update({
        where: { id: SITE_CONTENT_ID },
        data: {
          heroImageUrl: preferredHero,
          showReceiptCard: false,
        },
      });
    }
  }
}

/** Site content. Homepage text and images. */
export async function getSiteContent(): Promise<SiteContent> {
  const row = await prisma.siteContent.findUnique({ where: { id: SITE_CONTENT_ID } });
  if (row) return row;
  return ensureSiteDefaults();
}

/** Site content. Fields an admin can save. */
export type SiteContentInput = Record<string, unknown>;

/** Site content. Saves homepage text and images. */
export async function updateSiteContent(input: SiteContentInput) {
  await ensureSiteDefaults();
  const current = await getSiteContent();

  const heroImageUrlRaw = String(input.heroImageUrl ?? '').trim();
  const clearHeroImage = bool(input.clearHeroImage, false);

  return prisma.siteContent.update({
    where: { id: SITE_CONTENT_ID },
    data: {
      brandName: str(input.brandName, current.brandName, 80),
      brandMark: str(input.brandMark, current.brandMark, 8),
      metaDescription: str(input.metaDescription, current.metaDescription, 400),
      heroBrandSignal: str(input.heroBrandSignal, current.heroBrandSignal, 80),
      heroHeadline: str(input.heroHeadline, current.heroHeadline, 240),
      heroLead: str(input.heroLead, current.heroLead, 600),
      heroPrimaryCta: str(input.heroPrimaryCta, current.heroPrimaryCta, 60),
      heroSecondaryCta: str(input.heroSecondaryCta, current.heroSecondaryCta, 60),
      heroImageUrl: clearHeroImage
        ? null
          : heroImageUrlRaw
          ? heroImageUrlRaw.slice(0, 800)
          : current.heroImageUrl,
      showReceiptCard: bool(input.showReceiptCard, false),
      providersLabel: str(input.providersLabel, current.providersLabel, 120),
      fraudTitle: str(input.fraudTitle, current.fraudTitle, 240),
      fraudBody: str(input.fraudBody, current.fraudBody, 800),
      apiTitle: str(input.apiTitle, current.apiTitle, 240),
      apiBody: str(input.apiBody, current.apiBody, 800),
      dxTitle: str(input.dxTitle, current.dxTitle, 240),
      dxBody: str(input.dxBody, current.dxBody, 800),
      closeTitle: str(input.closeTitle, current.closeTitle, 240),
      closeBody: str(input.closeBody, current.closeBody, 800),
      closePrimaryCta: str(input.closePrimaryCta, current.closePrimaryCta, 60),
      closeSecondaryCta: str(input.closeSecondaryCta, current.closeSecondaryCta, 60),
      footerTagline: str(input.footerTagline, current.footerTagline, 240),
    },
  });
}

/** Site content. Uploaded images. */
export async function listSiteMedia() {
  return prisma.siteMedia.findMany({ orderBy: { createdAt: 'desc' } });
}

/** Site content. Stores an uploaded image. */
export async function createSiteMedia(input: {
  filename: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  alt?: string | null;
}) {
  return prisma.siteMedia.create({
    data: {
      filename: input.filename,
      originalName: input.originalName.slice(0, 200),
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      url: input.url,
      alt: input.alt ? String(input.alt).slice(0, 200) : null,
    },
  });
}

/** Site content. Deletes an uploaded image. */
export async function deleteSiteMedia(id: string) {
  const media = await prisma.siteMedia.findUnique({ where: { id } });
  if (!media) throw new AppError('Media not found', 404);

  const absolute = path.join(process.cwd(), 'public', media.url.replace(/^\//, ''));
  if (fs.existsSync(absolute)) {
    try {
      fs.unlinkSync(absolute);
    } catch {
      // ignore filesystem errors; DB row still removed
    }
  }

  const content = await getSiteContent();
  if (content.heroImageUrl === media.url) {
    await prisma.siteContent.update({
      where: { id: SITE_CONTENT_ID },
      data: { heroImageUrl: null },
    });
  }

  await prisma.siteMedia.delete({ where: { id } });
  return media;
}

/** Site content. Folder where uploaded images are saved. */
export function uploadsDir() {
  const dir = path.join(process.cwd(), 'public', 'uploads');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}
