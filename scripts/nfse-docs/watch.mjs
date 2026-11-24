// Daily check of the Sefin document pages: exits 1 and posts to Discord when a file link appears or disappears.
import { readFile, writeFile } from 'node:fs/promises';
import { URL } from 'node:url';

const PAGES = [
  'https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita',
  'https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual',
  'https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc',
];
const BASELINE = new URL('./baseline.txt', import.meta.url);
const FILE_LINK = /href="([^"]+\.(?:zip|xlsx|xls|pdf))"/gi;

async function links(page) {
  const response = await fetch(page, { headers: { 'user-agent': 'nfse-docs-watch' } });
  if (!response.ok) throw new Error(`${page} answered ${response.status}`);
  const html = await response.text();
  return [...html.matchAll(FILE_LINK)].map((m) => new URL(m[1], page).href);
}

async function main() {
  const current = [...new Set((await Promise.all(PAGES.map(links))).flat())].sort();
  if (current.length === 0) throw new Error('No file link found; the page layout may have changed');

  if (process.argv.includes('--write')) {
    await writeFile(BASELINE, `${current.join('\n')}\n`);
    console.log(`Wrote ${current.length} links`);
    return;
  }

  const known = (await readFile(BASELINE, 'utf8')).split('\n').filter(Boolean);
  const added = current.filter((l) => !known.includes(l));
  const removed = known.filter((l) => !current.includes(l));
  if (added.length === 0 && removed.length === 0) {
    console.log(`No change in ${current.length} links`);
    return;
  }

  const report = [
    'NFS-e docs changed on gov.br (NT 009 release 2?). Check the schemas, then run `pnpm nfse:docs --write`.',
    ...added.map((l) => `+ ${l}`),
    ...removed.map((l) => `- ${l}`),
  ].join('\n');
  console.log(report);
  const webhook = process.env.DISCORD_NFSE_DOCS_WEBHOOK_URL;
  if (webhook) {
    // Discord refuses content over 2000 characters.
    const content = report.length > 1900 ? `${report.slice(0, 1900)}\n…` : report;
    const sent = await fetch(webhook, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    if (!sent.ok) console.error(`Discord answered ${sent.status}`);
  }
  process.exitCode = 1;
}

await main();
