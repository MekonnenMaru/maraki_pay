import { ensureSiteDefaults } from '../features/cms/cms.service';
import { prisma } from '../config/database';

async function main() {
  const site = await ensureSiteDefaults();
  const media = await prisma.siteMedia.findMany({ orderBy: { createdAt: 'asc' } });
  console.log(
    JSON.stringify(
      {
        heroImageUrl: site.heroImageUrl,
        media: media.map((m) => ({ name: m.originalName, url: m.url.slice(0, 70) })),
      },
      null,
      2,
    ),
  );
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
