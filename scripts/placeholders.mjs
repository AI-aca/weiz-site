/**
 * npm run placeholders — 빌드 결과(dist)에서 [대괄호 자리표시]를 페이지별로 뽑는다(원장님 전달용, T7).
 * 결과: reports/placeholders.md, reports/placeholders.json
 *
 * 화면 글자와 사람이 읽는 속성(alt, aria-label, title, placeholder, meta description)·<title> 을 본다.
 * <script>·<style> 안은 코드라서 제외한다. 브라우저에서 불러오는 동적 데이터의 자리표시는 여기 잡히지 않는다.
 *
 * --fake: 가짜 글 빌드(node scripts/build-fake.mjs) 뒤에 돌려 reports/placeholders-fake.json 만 만든다(품질 채점이 "build": "fake"
 *         경로의 자리표시를 셀 때 씀). 시험 자료 표시([가짜] · [시험] · [샘플])는 자리표시가 아니므로 뺀다(docs/18 1절 5).
 */
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'reports');
const FAKE = process.argv.includes('--fake');
/** 시험 자료 표시 — 가짜 글 빌드의 글 제목 · 본문에 붙는 것(자리표시 아님) */
const TEST_MARKS = new Set(['[가짜]', '[시험]', '[샘플]']);

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

function decode(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/** dist 파일 경로 → 사이트 경로(끝 슬래시 정책: directory 형식) */
function pagePath(file) {
  const rel = path.relative(DIST, file).split(path.sep).join('/');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return `/${rel.slice(0, -'index.html'.length)}`;
  return `/${rel}`;
}

function extract(html) {
  const cleaned = html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
  const texts = [];
  const attrRe = /\s(?:alt|aria-label|title|placeholder|content)\s*=\s*"([^"]*)"/gi;
  let m;
  while ((m = attrRe.exec(cleaned))) texts.push(decode(m[1]));
  const body = cleaned.replace(/<[^>]*>/g, '\n');
  texts.push(...decode(body).split('\n'));

  const found = [];
  for (const t of texts) {
    const text = t.replace(/\s+/g, ' ');
    for (const p of text.matchAll(/\[[^[\]]{1,200}\]/g)) if (!FAKE || !TEST_MARKS.has(p[0])) found.push(p[0]);
  }
  return found;
}

try {
  await stat(DIST);
} catch {
  console.error('dist 가 없습니다. npm run build 를 먼저 실행하세요.');
  process.exit(1);
}

const pages = [];
for (const file of (await walk(DIST)).sort()) {
  const items = extract(await readFile(file, 'utf8'));
  const counts = new Map();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  if (counts.size) pages.push({ path: pagePath(file), items: [...counts].map(([text, count]) => ({ text, count })) });
}

// 여러 페이지에 같은 자리표시가 나오면(푸터·하단 바 등) "여러 페이지 공통"으로 한 번만 적는다.
const pagesOf = new Map();
for (const p of pages) for (const item of p.items) pagesOf.set(item.text, [...(pagesOf.get(item.text) ?? []), p.path]);
const shared = [...pagesOf].filter(([, paths]) => paths.length > 1);
const sharedSet = new Set(shared.map(([text]) => text));

const lines = [
  '# 남은 자리표시 목록',
  '',
  '- 만든 명령: npm run placeholders (빌드 결과 기준)',
  `- 페이지 ${pages.length}개, 서로 다른 자리표시 ${pagesOf.size}개`,
  '- 브라우저에서 불러오는 동적 데이터(실적·설명회·후기 등)의 빈 값은 이 목록에 포함되지 않습니다.',
  '',
];
if (shared.length) {
  lines.push('## 여러 페이지 공통', '');
  for (const [text, paths] of shared) {
    lines.push(`- ${text} — ${paths.length === pages.length ? '모든 페이지' : paths.join(', ')}`);
  }
  lines.push('');
}
for (const p of pages) {
  const own = p.items.filter((item) => !sharedSet.has(item.text));
  if (own.length === 0) continue;
  lines.push(`## ${p.path}`, '');
  for (const item of own) lines.push(`- ${item.text}${item.count > 1 ? ` (${item.count}곳)` : ''}`);
  lines.push('');
}

await mkdir(OUT, { recursive: true });
if (FAKE) {
  await writeFile(path.join(OUT, 'placeholders-fake.json'), JSON.stringify(pages, null, 2));
  console.log(`자리표시(가짜 글 빌드) 페이지 ${pages.length}개 → reports/placeholders-fake.json`);
  process.exit(0);
}
await writeFile(path.join(OUT, 'placeholders.md'), lines.join('\n'));
await writeFile(path.join(OUT, 'placeholders.json'), JSON.stringify(pages, null, 2));
console.log(`자리표시 ${pagesOf.size}개(페이지 ${pages.length}개) → reports/placeholders.md`);
