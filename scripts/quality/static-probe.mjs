/**
 * 품질 채점용 정적 점검 — 배포용 빌드 결과(dist)와 저장소 파일을 읽어 reports/quality/static.json 을 만든다.
 * 가짜 글 빌드(build-fake)가 dist 를 덮기 전에, npm run build 직후 돌린다(scripts/quality/collect.mjs 순서).
 *
 * 경로마다: 내부 링크 깨짐, 금지 문구(scripts/check/rules.mjs 의 banned-phrases), 본사 실적 수치 의심 문구
 * 사이트 전체: 비밀 키·비밀번호 노출(저장소 추적 파일 + dist), 동의 확인 DB 제약(posts_consent_check)
 *
 *   node scripts/quality/static-probe.mjs [--dist <폴더>] [--out <파일>] [--fake]
 *   --fake: 가짜 글 빌드 뒤 "build": "fake" 경로(verify/routes.json)만 본다 → reports/quality/static-fake.json.
 *           --fake 없이(배포용 빌드)는 그 경로를 건너뛴다(가짜 글이 있어야 생기는 페이지).
 */
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rules } from '../check/rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function arg(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? path.resolve(process.argv[i + 1]) : fallback;
}

const exists = (p) =>
  stat(p).then(
    () => true,
    () => false,
  );

const decode = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

/** 화면 글자만(script·style·태그 제거) */
export function visibleText(html) {
  return decode(
    html
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]*>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/** 사이트 경로(쿼리 무시) → dist 안 html 파일 */
export function htmlFileFor(distDir, routePath, status) {
  if (status === 404) return path.join(distDir, '404.html');
  const pathname = new URL(routePath, 'http://x').pathname;
  const parts = pathname.split('/').filter(Boolean);
  if (pathname.endsWith('/') || parts.length === 0) return path.join(distDir, ...parts, 'index.html');
  return path.join(distDir, ...parts);
}

/** <a href="/…"> 내부 링크 목록(script 제외) */
export function internalLinks(html) {
  const cleaned = html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ');
  const out = new Set();
  for (const m of cleaned.matchAll(/<a\b[^>]*?\shref\s*=\s*"(\/(?!\/)[^"]*)"/gi)) out.add(decode(m[1]));
  return [...out];
}

/** 내부 링크가 dist 의 파일로 이어지는지. 끝 슬래시 없는 폴더 주소는 깨짐으로 본다(docs/02 끝 슬래시 정책). */
export async function linkBroken(distDir, href) {
  const pathname = decodeURIComponent(new URL(href, 'http://x').pathname);
  const parts = pathname.split('/').filter(Boolean);
  if (pathname.endsWith('/') || parts.length === 0) return !(await exists(path.join(distDir, ...parts, 'index.html')));
  return !(await exists(path.join(distDir, ...parts)));
}

/**
 * 본사(와이즈만) 실적 수치 의심 문구: "와이즈만·본사·전국" 뒤 40자 안에 숫자 + 명·%·위·건.
 * docs/11 4절. 우리 센터 실적은 DB results 에서 오므로 이 단어들과 함께 쓰이지 않는다.
 */
export function hqResultClaims(text) {
  const out = [];
  for (const m of text.matchAll(/(와이즈만|본사|전국)[^.。!?\n]{0,40}?\d[\d,]*\s*(명|%|위|건)/g)) out.push(m[0]);
  return out;
}

/** 비밀 키·비밀번호 패턴(순수 함수). 파일 경로는 시험 파일의 가짜 비밀번호를 거르는 데 쓴다. */
export function secretFindings(file, text) {
  const out = [];
  const line = (i) => text.slice(0, i).split('\n').length;
  for (const m of text.matchAll(/eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}/g)) {
    let role = '';
    try {
      role = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')).role ?? '';
    } catch {
      role = '';
    }
    // anon(공개 키)는 브라우저에 나가도 된다(AGENTS.md 1절). 그 밖의 역할 토큰은 비밀이다.
    if (role && role !== 'anon') out.push({ file, line: line(m.index), kind: `JWT(role=${role})` });
  }
  const patterns = [
    [/sb_secret_[A-Za-z0-9_-]{10,}/g, 'Supabase 비밀 키'],
    [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g, '개인 키'],
    [/\bghp_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/g, 'GitHub 토큰'],
    [/\bsk-ant-[A-Za-z0-9_-]{20,}/g, 'Anthropic 키'],
    [/\bsk-[A-Za-z0-9]{32,}/g, 'API 비밀 키'],
  ];
  for (const [re, kind] of patterns) for (const m of text.matchAll(re)) out.push({ file, line: line(m.index), kind });
  const isTest = /(^|\/)(__tests__|tests?)\//.test(file) || /\.(test|e2e)\.[cm]?[jt]s$/.test(file) || file.startsWith('verify/');
  if (!isTest) {
    for (const m of text.matchAll(/(?:password|passwd|비밀번호)\s*[:=]\s*['"]([^'"\s]{6,})['"]/gi)) {
      out.push({ file, line: line(m.index), kind: '비밀번호 값' });
    }
  }
  return out;
}

const TEXT_EXT = /\.(astro|html|ts|tsx|js|mjs|cjs|css|json|md|txt|xml|svg|yml|yaml|sql|toml|env|example)$|(^|\/)\.env[^/]*$/;

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

async function main() {
  const dist = arg('--dist', path.join(ROOT, 'dist'));
  const fake = process.argv.includes('--fake');
  const outFile = arg('--out', path.join(ROOT, 'reports', 'quality', fake ? 'static-fake.json' : 'static.json'));
  if (!(await exists(path.join(dist, 'index.html')))) {
    console.error(`${dist} 에 빌드 결과가 없습니다. npm run build 를 먼저 실행하세요.`);
    process.exit(1);
  }
  const config = JSON.parse(await readFile(path.join(ROOT, 'verify', 'routes.json'), 'utf8'));
  const banned = rules.find((r) => r.id === 'banned-phrases');
  const routes = {};
  for (const route of config.routes.filter((r) => (r.build === 'fake') === fake)) {
    const file = htmlFileFor(dist, route.path, route.status);
    if (!(await exists(file))) {
      routes[route.name] = { path: route.path, missing: true };
      continue;
    }
    const html = await readFile(file, 'utf8');
    const links = internalLinks(html);
    const broken = [];
    for (const href of links) if (await linkBroken(dist, href)) broken.push(href);
    const text = visibleText(html);
    routes[route.name] = {
      path: route.path,
      file: path.relative(ROOT, file).split(path.sep).join('/'),
      links: links.length,
      brokenLinks: broken,
      banned: banned.check(path.relative(ROOT, file), html).map((f) => `${f.message.split(' — ')[0]} (줄 ${f.line})`),
      hqClaims: hqResultClaims(text),
    };
  }

  // 비밀 키: 저장소가 추적하는 파일 + dist
  const tracked = execFileSync('git', ['-c', 'core.quotepath=false', 'ls-files'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter((f) => f && TEXT_EXT.test(f));
  const secrets = [];
  for (const f of tracked) {
    const full = path.join(ROOT, f);
    if (!(await exists(full))) continue;
    secrets.push(...secretFindings(f, await readFile(full, 'utf8')));
  }
  for (const full of await walk(dist)) {
    if (!/\.(html|js|css|json|xml|txt)$/.test(full)) continue;
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    secrets.push(...secretFindings(rel, await readFile(full, 'utf8')));
  }

  // 동의 확인: '내신 우수자' 글은 동의 확인 없이 발행되지 않게 하는 DB 제약
  const postsSql = await readFile(path.join(ROOT, 'supabase', 'posts.sql'), 'utf8').catch(() => '');
  const consentConstraint = /constraint\s+posts_consent_check\s+check\s*\(\s*status\s*<>\s*'published'\s+or\s+category\s+is\s+distinct\s+from\s+'내신 우수자'\s+or\s+consent_confirmed\s*\)/i.test(
    postsSql,
  );

  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const result = {
    date: new Date().toISOString(),
    commit,
    dist: path.relative(ROOT, dist) || '.',
    routes,
    site: { secrets, trackedFiles: tracked.length, consentConstraint },
  };
  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, JSON.stringify(result, null, 2));
  const brokenTotal = Object.values(routes).reduce((n, r) => n + (r.brokenLinks?.length ?? 0), 0);
  console.log(
    `정적 점검: 경로 ${Object.keys(routes).length}개, 깨진 내부 링크 ${brokenTotal}개, 비밀 키 의심 ${secrets.length}건, 동의 제약 ${consentConstraint ? '있음' : '없음'} → ${path.relative(ROOT, outFile)}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
