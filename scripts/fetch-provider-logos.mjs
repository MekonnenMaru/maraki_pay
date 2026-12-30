import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '../public/img/providers');
mkdirSync(outDir, { recursive: true });

const remote = {
  boa: 'https://verify.et/assets/boa-Bw4aZFEa.svg',
  cbe: 'https://verify.et/assets/cbe-BY5svjxI.svg',
  cbebirr: 'https://verify.et/assets/cbebirr-D7MJQ01Z.svg',
  dashen: 'https://verify.et/assets/dashen-Wr_EtxQS.svg',
  siinqee: 'https://verify.et/assets/siinqee-BFlg8baw.svg',
  kaafiebirr: 'https://verify.et/assets/kaafiebirr-DzC0ZMLN.svg',
};

// Awash, M-Pesa and Telebirr are kept by hand, from awashbank.com, safaricom.et and ethiotelecom.et.

for (const [name, url] of Object.entries(remote)) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed ${url}: ${res.status}`);
  writeFileSync(join(outDir, `${name}.svg`), Buffer.from(await res.arrayBuffer()));
  console.log('saved', name);
}
