// Check of the Sefin document pages, API list and news: exits 1 and posts to Discord when a file, API or news link appears or disappears.
import { readFile, writeFile } from 'node:fs/promises';
import { URL } from 'node:url';

const PAGES = [
  'https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita',
  'https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual',
  'https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc',
];
// A schedule change comes as news with no file (the 2026-12-01 to 2026-12-07 move did).
const NEWS = 'https://www.gov.br/nfse/pt-br/noticias';
const BASELINE = new URL('./baseline.txt', import.meta.url);
const FILE_LINK = /href="([^"]+\.(?:zip|xlsx|xls|pdf))"/gi;
const NEWS_LINK = /href="(https:\/\/www\.gov\.br\/nfse\/pt-br\/noticias\/[^"#?]+)"/gi;
// New Sefin and ADN endpoints are announced only as links on this page, not as files (NT 009 v1.02, 2026-12-07).
const APIS = 'https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/apis-prod-restrita-e-producao';
const API_LINK = /href="(https:\/\/[a-z.]+\.nfse\.gov\.br\/[^"#]+)"/gi;

async function links(page, pattern) {
  const response = await fetch(page, { headers: { 'user-agent': 'nfse-docs-watch' } });
  if (!response.ok) throw new Error(`${page} answered ${response.status}`);
  const html = await response.text();
  return [...html.matchAll(pattern)].map((m) => new URL(m[1], page).href);
}

async function main() {
  const files = (await Promise.all(PAGES.map((page) => links(page, FILE_LINK)))).flat();
  const news = await links(NEWS, NEWS_LINK);
  const apis = await links(APIS, API_LINK);
  if (files.length === 0) throw new Error('No file link found; the page layout may have changed');
  if (news.length === 0) throw new Error('No news link found; the page layout may have changed');
  if (apis.length === 0) throw new Error('No API link found; the page layout may have changed');
  const current = [...new Set([...files, ...news, ...apis])].sort();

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
    'NFS-e docs or news changed on gov.br. Read the news and check the schemas and NT 009 dates, then run `pnpm nfse:docs --write`.',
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
