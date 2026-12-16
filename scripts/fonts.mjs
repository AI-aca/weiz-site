/**
 * npm run fonts — 한글·영문 글꼴을 unicode-range 조각(woff2)으로 나누고 src/styles/fonts.css 를 만든다.
 *
 * 왜: 한글 글꼴은 굵기당 0.75–0.9MB 라 통째로 받으면 모바일 첫 화면이 10초 가까이 늦어진다(docs/09).
 * 조각으로 나누면 브라우저는 화면에 실제로 나온 글자가 든 조각만 받는다. 모든 조각을 합치면 원본의
 * 글자 전체가 되므로, 관리자가 올린 공지·후기의 드문 글자도 네모로 나오지 않는다(해당 조각을 추가로 받음).
 *
 * 순서: npm run fonts → npm run build
 *   0) 세 상태(DB 없음 · 가짜 글 · 운영 자료)로 차례로 빌드해 아래 1)을 하고 글자를 합친다(아래 "세 가지 상태" 참고).
 *      --dist-only 를 주면 빌드하지 않고 지금 dist 하나만 모은다.
 *   1) dist 를 미리보기 서버로 띄워 공개 페이지(verify/routes.json, 관리자 제외)와 관리자 화면(로그인 전 상태, 따로 셈)을 열고
 *      글꼴(패밀리·굵기·스타일)별로 실제 쓰인 글자와 첫 화면(모바일) 제목 글자를 모은다 → fonts/usage.json
 *      (--cached 를 주면 이 단계를 건너뛰고 fonts/usage.json 을 그대로 쓴다.
 *       --cached --collect-admin 은 공개 페이지 글자는 그대로 두고 관리자 화면 글자만 다시 모은다)
 *   2) fonts/source 의 원본에서 조각을 만든다 → public/fonts/subset/*.woff2
 *        k0 : 첫 화면 제목 글자(제목 글꼴 WEIZ Display 만, Base.astro 가 이것 하나만 preload)
 *        s  : 사이트에 쓰인 글자 + 기본 라틴·문장부호
 *        a  : 관리자 화면(로그인 전 상태)에만 쓰인 글자(s 에 없는 것). 공개 페이지는 받지 않는다
 *        c1…: KS X 1001 완성형 한글 2350자 중 나머지(자주 쓰는 글자)
 *        r1…: 나머지 한글 음절(드문 글자)
 *        x1…: 그 밖의 글자(라틴 확장·기호·자모 등)
 *   3) @font-face(unicode-range) 와 글꼴 교체 때 흔들림을 줄이는 폴백 face(size-adjust)를 src/styles/fonts.css 에 쓴다.
 *
 * 원본(fonts/source)은 배포에 나가지 않는다. 라이선스 원문은 public/fonts/licenses 에 함께 배포한다.
 * 조각에는 글꼴 이름·저작권·라이선스 이름 항목(name ID 0–6, 13, 14)을 그대로 남긴다.
 */
import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fontverter from 'fontverter';
import { Blob, Face, Font } from 'harfbuzzjs';
import subsetFont from 'subset-font';
import { likelySymbols, looseRanges } from './lib/font-ranges.mjs';
// 운영 DB 글자 자리(scripts/check/budget.mjs 10항과 같은 선택자)
import { DB_TEXT_SELECTOR } from './check/budget.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'fonts/source');
const OUT_DIR = path.join(ROOT, 'public/fonts/subset');
const OUT_URL = '/fonts/subset';
const CSS_OUT = path.join(ROOT, 'src/styles/fonts.css');
const USAGE = path.join(ROOT, 'fonts/usage.json');
const PORT = Number(process.env.FONTS_PORT ?? 4331);
const BASE = `http://127.0.0.1:${PORT}`;

/** 조각 크기(글자 수). 작을수록 드문 글자 하나에 받는 양이 줄고, 파일·CSS 줄 수는 늘어난다. */
const CHUNK = { common: 500, rare: 1500, other: 800 };

/**
 * 만들 글꼴. 쓰지 않는 굵기(Pretendard Light)는 만들지 않는다.
 * 색·글꼴 시안 V2(원장님 결정 2026-12-01): 제목·번호·영문 장식은 Pretendard Bold 하나(CSS 이름 'WEIZ Display',
 * tokens.css 의 --f-display·--f-accent). 이 이름에는 700 face 하나만 있어 600·500 을 요청해도 모두 Bold 로 그려진다(시안과 같은 모양).
 * 본문 'Pretendard' 400·500 과 이름을 나눠, 본문 굵기 짝짓기(500 → 500)에 Bold 가 끼어들지 않게 했다.
 * MaruBuri·Cormorant Garamond 는 V2 에서 쓰지 않아 조각을 만들지 않는다(원본은 원장님 결정 2026-12-05 로 지웠다, git 이력에 있다).
 * 가변 글꼴(axes)·라틴 전용(script: 'latin') 처리는 다시 쓸 때를 위해 남겨 둔다.
 */
const FACES = [
  { family: 'WEIZ Display', weight: 700, style: 'normal', file: 'Pretendard-Bold.woff2', name: 'Pretendard-Bold', script: 'hangul', preload: true },
  { family: 'Pretendard', weight: 400, style: 'normal', file: 'Pretendard-Regular.woff2', name: 'Pretendard-Regular', script: 'hangul' },
  { family: 'Pretendard', weight: 500, style: 'normal', file: 'Pretendard-Medium.woff2', name: 'Pretendard-Medium', script: 'hangul' },
];

/**
 * 항상 s 조각에 넣는 글자: 기본 라틴 전부(숫자·문장부호·영문 — DB 에서 오는 날짜·파일 이름·주소용), 가운뎃점·말줄임표·화살표.
 * 관리자가 쓴 글("[공지] …", "안내.pdf")의 기호·영문 한두 글자 때문에 큰 기호 조각(x1)을 받지 않게 한다(2026-11-30 글 기능).
 * 나머지는 실제 쓰인 글자만.
 */
const ALWAYS = [
  [0x20, 0x7e],
  [0xb7, 0xb7],
  [0x2026, 0x2026],
  [0x2190, 0x2190],
  [0x2192, 0x2192],
];
/** 영문 장식 글꼴은 이 범위만 남긴다(라틴만 필요): 기본 라틴과 자주 쓰는 문장부호. */
const LATIN = [
  [0x20, 0x7e],
  [0xb7, 0xb7],
  [0x2013, 0x2014],
  [0x2018, 0x2019],
  [0x201c, 0x201d],
  [0x2026, 0x2026],
];

/**
 * 글꼴 교체 때 흔들림(CLS)을 줄이는 폴백. 웹 글꼴이 오기 전 기기 글꼴로 먼저 그릴 때
 * 글자 폭(size-adjust)과 위아래 높이(ascent/descent-override)를 웹 글꼴에 맞춘다.
 * advance 는 아래 SAMPLE 글자들의 평균 폭(em). Windows 11 의 글꼴 파일을 harfbuzz 로 잰 값이다.
 * Apple SD Gothic Neo(아이폰·맥)는 파일을 구할 수 없어 재지 못했다(미확인) → 보정 없이 기존 순서 그대로 쓴다.
 */
const SAMPLE = {
  hangul: '수학과과학스스로묻고답을찾습니다송도청라시흥배곧김포한강산본다섯개센터가같은기준으로가르칩니다',
  latin: 'Mathematics & Science Songdo Center WEIZ Cheongna Baegot Gimpo Sanbon RESULTS',
};
const FALLBACKS = {
  // 맑은 고딕 Bold(malgunbd.ttf)의 한글 평균 폭은 보통 굵기(malgun.ttf)와 같다(harfbuzz 로 두 파일을 같은 방법으로 잼) → 보통 굵기 값.
  // Noto Sans KR Bold 는 재지 못했다(미확인) → 넣지 않는다(보정 없이 기기 글꼴 순서대로).
  'WEIZ Display': [
    { name: 'WEIZ Display Fallback Malgun', local: ['Malgun Gothic Bold', 'MalgunGothicBold', '맑은 고딕 Bold'], advance: 0.9837, script: 'hangul' },
  ],
  Pretendard: [
    { name: 'Pretendard Fallback Malgun', local: ['Malgun Gothic', '맑은 고딕'], advance: 0.9837, script: 'hangul' },
    { name: 'Pretendard Fallback Noto', local: ['Noto Sans KR', 'Noto Sans CJK KR', 'NotoSansKR'], advance: 0.9066, script: 'hangul' },
  ],
  'Cormorant Garamond': [
    { name: 'Cormorant Fallback Georgia', local: ['Georgia'], advance: 0.5113, script: 'latin', style: 'normal' },
    { name: 'Cormorant Fallback Georgia', local: ['Georgia Italic', 'Georgia-Italic'], advance: 0.5173, script: 'latin', style: 'italic' },
  ],
};

const KEEP_NAME_IDS = [0, 1, 2, 3, 4, 5, 6, 13, 14];

// ── 글자 집합 도우미 ──────────────────────────────────────

function fromRanges(ranges) {
  const s = new Set();
  for (const [a, b] of ranges) for (let c = a; c <= b; c++) s.add(c);
  return s;
}

function ksx1001Hangul() {
  const dec = new TextDecoder('euc-kr');
  const s = new Set();
  for (let a = 0xb0; a <= 0xc8; a++) {
    for (let b = 0xa1; b <= 0xfe; b++) {
      const ch = dec.decode(new Uint8Array([a, b]));
      const cp = ch.codePointAt(0);
      if (cp >= 0xac00 && cp <= 0xd7a3) s.add(cp);
    }
  }
  if (s.size !== 2350) throw new Error(`KS X 1001 한글이 2350자가 아닙니다(${s.size}). Node 가 전체 ICU 로 빌드됐는지 확인하세요.`);
  return s;
}

function chunk(sorted, size) {
  const out = [];
  for (let i = 0; i < sorted.length; i += size) out.push(sorted.slice(i, i + size));
  return out;
}

/** 코드포인트 목록 → 'U+AC00-AC0F, U+AC20' */
function unicodeRange(cps) {
  const sorted = [...cps].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    while (i + 1 < sorted.length && sorted[i + 1] === sorted[i] + 1) i++;
    const end = sorted[i];
    const hex = (n) => n.toString(16).toUpperCase();
    parts.push(start === end ? `U+${hex(start)}` : `U+${hex(start)}-${hex(end)}`);
  }
  return parts.join(', ');
}

const toText = (cps) => String.fromCodePoint(...[...cps].sort((a, b) => a - b));

// ── 1) 사용 글자 모으기 ────────────────────────────────────

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function startPreview() {
  const child = spawn(
    process.execPath,
    [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(PORT)],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' } },
  );
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`미리보기 서버가 종료됐습니다.\n${log}`);
    try {
      if ((await fetch(`${BASE}/`)).ok) return child;
    } catch {
      // 아직 뜨는 중
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  child.kill();
  throw new Error(`미리보기 서버가 30초 안에 응답하지 않았습니다(포트 ${PORT}). 다른 프로그램이 쓰면 FONTS_PORT 로 바꾸세요.\n${log}`);
}

/**
 * 페이지 안에서 실행: 글자를 글꼴(첫 패밀리·굵기·스타일)별로 모은다.
 * all 은 브라우저가 글꼴을 받게 만드는 글자 전부: 화면 밖·잘라 숨긴(sr-only)·투명한 글, 선택 상자 항목,
 * placeholder, ::before/::after 글자까지(display: none 만 빠짐). fold 는 첫 화면 안에 실제로 보이는 글자.
 */
function collectText(skipDb) {
  const out = {};
  const add = (cs, text, fold) => {
    const t = text.replace(/[ \t\n\r\f]+/g, ''); // NBSP 같은 특수 공백은 글리프가 필요하므로 남긴다
    if (!t) return;
    const fam = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    const key = `${fam}|${cs.fontWeight}|${cs.fontStyle}`;
    out[key] ??= { all: '', fold: '' };
    out[key].all += t;
    if (fold) out[key].fold += t;
  };
  const laidOut = (el) => el.getClientRects().length > 0 || el.closest('select') !== null;
  const inFold = (el) => {
    const r = el.getBoundingClientRect();
    return el.checkVisibility() && r.top < innerHeight && r.bottom > 0;
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || el.closest('script, style, template, noscript') || !laidOut(el)) continue;
    if (skipDb && el.closest(skipDb)) continue; // 가짜 글 빌드의 가짜 자료 글자(운영 DB 글자 자리)
    add(getComputedStyle(el), n.textContent, inFold(el));
  }
  for (const el of document.body.querySelectorAll('*')) {
    if (!el.getClientRects().length) continue;
    // 날짜·시간 입력칸은 브라우저가 칸 안에 한국어 안내(연도. 월. 일. / 오전 --:--)를 그린다(ko-KR). DOM 에 없어 따로 넣는다.
    const ua = { date: '연도.월.일.', 'datetime-local': '연도.월.일.오전후:', time: '오전후:', month: '연도.월.', week: '연도.주' }[
      el.getAttribute('type') ?? ''
    ];
    if (el.tagName === 'INPUT' && ua) add(getComputedStyle(el), ua, inFold(el));
    const ph = el.getAttribute('placeholder');
    if (ph) add(getComputedStyle(el), ph, inFold(el));
    for (const pseudo of ['::before', '::after']) {
      const cs = getComputedStyle(el, pseudo);
      for (const m of cs.content.matchAll(/"((?:[^"\\]|\\.)*)"/g)) add(cs, m[1], false);
    }
  }
  return out;
}

async function collectOnce() {
  if (!(await exists(path.join(ROOT, 'dist/index.html')))) {
    throw new Error('dist 가 없습니다. 먼저 npm run build 를 실행하세요(--dist-only 는 지금 dist 를 쓴다).');
  }
  const { chromium } = await import('playwright');
  const allRoutes = JSON.parse(await readFile(path.join(ROOT, 'verify/routes.json'), 'utf8')).routes.filter((r) => (r.status ?? 200) === 200 && r.build !== 'fake'); // 가짜 글 빌드에만 있는 경로는 뺀다(배포용 빌드로 셈)
  const routes = allRoutes.filter((r) => !r.name.startsWith('admin'));
  // 가짜 글 빌드: 만든 공개 쪽(index.html) 모두 — 글 · 일정 상세의 상태 문구(끝남 등)까지. 운영 글 상세의 고정 문구는 같은 틀이라 여기서 모인다.
  if (collectBuilt) {
    const have = new Set(routes.map((r) => r.path));
    for (const f of await readdir(path.join(ROOT, 'dist'), { recursive: true })) {
      const rel = f.split(path.sep).join('/');
      if (!/(?:^|\/)index\.html$/.test(rel) || rel.startsWith('admin/')) continue;
      const route = '/' + rel.replace(/index\.html$/, '');
      if (!have.has(route)) routes.push({ name: 'built', path: route });
    }
  }
  const adminRoutes = allRoutes.filter((r) => r.name.startsWith('admin'));
  const server = await startPreview();
  const browser = await chromium.launch();
  const toFaces = (all, fold) => {
    const faces = {};
    for (const key of Object.keys(all).sort()) faces[key] = { all: toText(all[key]), fold: toText(fold[key] ?? new Set()) };
    return faces;
  };
  let usage;
  try {
    // --cached --collect-admin: 공개 페이지 글자는 fonts/usage.json 그대로 두고 관리자 화면 글자만 다시 모은다.
    const keepPublic = process.argv.includes('--collect-admin') ? JSON.parse(await readFile(USAGE, 'utf8')) : null;
    // 첫 화면: Lighthouse 모바일(412×823)과 360×740. 전체 글자: 360·1440 폭(폭마다 보이는 글이 다를 수 있음).
    const pub = keepPublic
      ? null
      : await walk(browser, routes, [
          { width: 360, height: 740, fold: true, mobile: true },
          { width: 412, height: 823, fold: true, mobile: true },
          { width: 1440, height: 900, fold: false, mobile: false },
        ]);
    // 관리자 화면(로그인 전 상태): 공개 페이지와 따로 a 조각에 넣는다(공개 페이지의 s 조각을 키우지 않게).
    const adm = await walk(browser, adminRoutes, [
      { width: 360, height: 740, fold: false, mobile: true },
      { width: 1440, height: 900, fold: false, mobile: false },
    ]);
    usage = {
      $comment: 'npm run fonts 가 만든 파일. 공개 페이지(faces)·관리자 화면 로그인 전 상태(adminFaces)에 쓰인 글자(글꼴별). 직접 고치지 않는다.',
      routes: keepPublic ? keepPublic.routes : routes.map((r) => r.path),
      faces: keepPublic ? keepPublic.faces : toFaces(pub.all, pub.fold),
      adminRoutes: adminRoutes.map((r) => r.path),
      adminFaces: toFaces(adm.all, adm.fold),
    };
  } finally {
    await browser.close();
    server.kill();
  }
  return usage;
}

// ── 0) 세 가지 상태로 빌드해 글자 모으기 ─────────────────────────
//
// 화면 글자는 DB 자료에 따라 달라진다. 한 빌드만 보면 다른 상태의 고정 문구가 s 조각에서 빠진다(2026-12-15 PR #146:
// 운영 자료 빌드에는 빈 상태 문구 "예정된 설명회가 없습니다" 가, DB 없는 빌드에는 숨은 실적 · 설명회 장면 문구가 없었다).
// 그래서 npm run fonts 는 아래 세 상태를 차례로 빌드해 글자를 모두 합친다(scripts/check/budget.mjs 10항이 세 빌드 모두에서 통과해야 한다).
//   empty : DB 없음(PUBLIC_SUPABASE_URL 빈 값) — 모든 빈 상태 · 준비 중 문구. GitHub 검사 빌드와 같다.
//   fake  : 가짜 글 빌드(verify/fake-data.mjs, 이 PC 안 가짜 Supabase) — 숨은 실적 · 설명회 장면, 글 목록 틀 문구.
//           routes.json 밖의 만든 공개 쪽(글 · 일정 상세)도 모두 연다(scripts/check/db-glyphs.mjs 가 모든 쪽을 보므로).
//           가짜 자료 글자(운영 DB 글자 자리: [data-db-text] · data-slot="title" · "summary")는 모으지 않는다(운영에 없는 글자).
//   live  : 운영 자료(.env 또는 환경 변수의 PUBLIC_SUPABASE_URL) — 지금 운영 글 · 일정의 글자. 값이 없으면 건너뛴다.
// --dist-only : 빌드하지 않고 지금 dist 하나만 모은다(예전 방식, 빠른 확인용).

let skipDbText = '';
let collectBuilt = false;

async function envValue(name) {
  if (process.env[name] !== undefined) return process.env[name];
  const text = await readFile(path.join(ROOT, '.env'), 'utf8').catch(() => '');
  return new RegExp(`^\\s*${name}\\s*=\\s*["']?([^"'\\r\\n]*)`, 'm').exec(text)?.[1] ?? '';
}

function astroBuild(env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'build'], {
      cwd: ROOT,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', ...env },
    });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`astro build 실패(종료 코드 ${code})`))));
  });
}

/** 두 usage 의 글자를 합친다(글꼴 이름별 all · fold) */
function mergeUsage(a, b) {
  if (!a) return b;
  const faces = (x = {}, y = {}) => {
    const out = {};
    for (const key of [...new Set([...Object.keys(x), ...Object.keys(y)])].sort()) {
      const cps = (k) => new Set([...(x[key]?.[k] ?? ''), ...(y[key]?.[k] ?? '')].map((c) => c.codePointAt(0)));
      out[key] = { all: toText(cps('all')), fold: toText(cps('fold')) };
    }
    return out;
  };
  return {
    ...b,
    routes: [...new Set([...a.routes, ...b.routes])],
    faces: faces(a.faces, b.faces),
    adminRoutes: [...new Set([...a.adminRoutes, ...b.adminRoutes])],
    adminFaces: faces(a.adminFaces, b.adminFaces),
  };
}

async function collectUsage() {
  let usage;
  if (process.argv.includes('--dist-only') || process.argv.includes('--collect-admin')) {
    usage = await collectOnce();
  } else {
    const { startFakeSupabase } = await import('../verify/fake-postgrest.mjs');
    const { FAKE_FILES, FAKE_PORT, FAKE_TABLES, FAKE_URL } = await import('../verify/fake-data.mjs');
    const liveUrl = await envValue('PUBLIC_SUPABASE_URL');
    const states = [
      { name: 'empty', label: 'DB 없음(빈 상태 문구)', env: { PUBLIC_SUPABASE_URL: '', PUBLIC_SUPABASE_ANON_KEY: '' } },
      { name: 'fake', label: '가짜 글 빌드', env: { PUBLIC_SUPABASE_URL: FAKE_URL, PUBLIC_SUPABASE_ANON_KEY: 'fake-anon-key-for-tests' }, fake: true },
      { name: 'live', label: '운영 자료(.env)', env: {}, skip: liveUrl ? '' : 'PUBLIC_SUPABASE_URL 이 없어 운영 자료 빌드를 건너뜀' },
    ];
    for (const st of states) {
      if (st.skip) {
        console.log(`[fonts] ${st.label}: ${st.skip}`);
        continue;
      }
      console.log(`[fonts] ${st.label} 빌드 → 글자 모으기`);
      const fake = st.fake ? await startFakeSupabase({ port: FAKE_PORT, data: FAKE_TABLES, files: FAKE_FILES }) : null;
      try {
        await astroBuild(st.env);
      } finally {
        fake?.close();
      }
      skipDbText = st.fake ? DB_TEXT_SELECTOR : '';
      collectBuilt = Boolean(st.fake);
      usage = mergeUsage(usage, await collectOnce());
    }
    skipDbText = '';
    collectBuilt = false;
  }
  await mkdir(path.dirname(USAGE), { recursive: true });
  await writeFile(USAGE, JSON.stringify(usage, null, 2) + '\n');
  return usage;
}

/**
 * 쪽 하나를 연다: load 까지 기다린 뒤 네트워크가 조용해질 때까지 최대 10초 더 기다린다(넘으면 그대로 모은다).
 * 이 PC 는 나가는 요청이 가끔 10초쯤 멈춰(보안 프로그램) "networkidle 30초" 한 번에 걸면 npm run fonts 전체가 멈췄다(2026-12-15).
 * 여는 것 자체가 실패하면 한 번 더 열고, 그래도 안 되면 실패로 끝낸다 — 건너뛰면 글자가 빠진 조각이 만들어진다.
 */
async function openPage(page, url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 60000 });
      break;
    } catch (err) {
      if (attempt >= 2) throw new Error(`쪽을 열지 못했습니다(2번 시도): ${url} — ${err.message}`);
      console.warn(`[fonts] 쪽 열기 실패, 한 번 더 엽니다: ${url} — ${err.message.split('\n')[0]}`);
    }
  }
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
}

/** 경로들을 폭마다 열어 글꼴별 글자(all, fold)를 모은다. */
async function walk(browser, routes, viewports) {
  const all = {};
  const fold = {};
  const add = (map, key, text) => {
    map[key] ??= new Set();
    for (const ch of text) map[key].add(ch.codePointAt(0));
  };
  for (const vp of viewports) {
    // 방문자 환경: 한국어 브라우저(날짜 칸·날짜 표시가 언어에 따라 달라짐), 모바일은 터치 기기.
    const page = await browser.newPage({
      viewport: { width: vp.width, height: vp.height },
      locale: 'ko-KR',
      isMobile: vp.mobile,
      hasTouch: vp.mobile,
    });
    for (const r of routes) {
      await openPage(page, BASE + r.path);
      // 관리자 화면: 세션 확인 뒤 그리는 안내(로그인이 필요합니다 등)까지 기다린다.
      await page
        .waitForFunction(() => document.querySelector('[data-admin-state]')?.textContent !== '불러오는 중…', undefined, { timeout: 5000 })
        .catch(() => {});
      const got = await page.evaluate(collectText, skipDbText);
      for (const [key, v] of Object.entries(got)) {
        add(all, key, v.all);
        if (vp.fold) add(fold, key, v.fold);
      }
    }
    await page.close();
  }
  return { all, fold };
}

// ── 2) 조각 만들기 ─────────────────────────────────────────

async function loadSfnt(file) {
  const buf = await readFile(path.join(SOURCE, file));
  return fontverter.detectFormat(buf) === 'sfnt' ? buf : fontverter.convert(buf, 'sfnt');
}

function metrics(sfnt, sample) {
  const face = new Face(new Blob(sfnt), 0);
  const font = new Font(face);
  const ext = font.hExtents();
  let total = 0;
  let n = 0;
  for (const ch of sample) {
    const g = font.nominalGlyph(ch.codePointAt(0));
    if (g === undefined) continue;
    total += font.glyphHAdvance(g);
    n += 1;
  }
  return {
    cmap: new Set(face.collectUnicodes()),
    ascent: ext.ascender / face.upem,
    descent: Math.abs(ext.descender) / face.upem,
    lineGap: ext.lineGap / face.upem,
    advance: total / n / face.upem,
  };
}

/**
 * CSS 글꼴 짝짓기(CSS Fonts 4 §5.2)로 요청 굵기가 실제로 어느 face 로 그려지는지 정한다.
 * 예: Pretendard 700 을 요청하면 가진 굵기(400·500) 중 500 으로 그린다.
 */
function matchWeight(want, have) {
  const sorted = [...have].sort((a, b) => a - b);
  const pick = (list) => list[0];
  if (have.includes(want)) return want;
  if (want >= 400 && want <= 500) {
    return pick(sorted.filter((w) => w > want && w <= 500)) ?? pick(sorted.filter((w) => w < want).reverse()) ?? pick(sorted.filter((w) => w > 500));
  }
  if (want < 400) return pick(sorted.filter((w) => w < want).reverse()) ?? pick(sorted.filter((w) => w > want));
  return pick(sorted.filter((w) => w > want)) ?? pick(sorted.filter((w) => w < want).reverse());
}

/** usage 중 이 face 로 그려지는 글자(all 또는 fold). faces 는 usage.faces(공개) 또는 usage.adminFaces(관리자). */
function usedText(usage, face, kind, faces = usage.faces) {
  const have = FACES.filter((f) => f.family === face.family && f.style === face.style).map((f) => f.weight);
  // 그 스타일(italic) face 가 없는 이름이면 브라우저는 normal face 를 기울여(합성) 그린다 → normal face 의 글자로 센다.
  // 예: 첫 화면 영문 라벨(Mathematics & Science, italic)은 'WEIZ Display' normal 로 그려지므로 k0 에 들어가야 한다(2026-12-03).
  const styles = new Set(FACES.filter((f) => f.family === face.family).map((f) => f.style));
  let text = '';
  for (const [key, v] of Object.entries(faces ?? {})) {
    const [family, weight, rawStyle] = key.split('|');
    const style = styles.has(rawStyle) ? rawStyle : 'normal';
    if (family !== face.family || style !== face.style) continue;
    if (matchWeight(Number(weight), have) === face.weight) text += v[kind];
  }
  return text;
}

function planSlices(face, cmap, usage, ks) {
  const has = (cp) => cmap.has(cp);
  if (face.script === 'latin') {
    // 쓰인 글자(s)와 나머지 라틴(x1). 둘 다 정확한 목록이라 겹치지 않는다.
    const latin = [...fromRanges(LATIN)].filter(has);
    const used = new Set([0x20, ...[...usedText(usage, face, 'all')].map((c) => c.codePointAt(0))]);
    const x1 = latin.filter((c) => !used.has(c));
    return [{ id: 'x1', cps: x1 }, { id: 's', cps: latin.filter((c) => used.has(c)) }];
  }
  const taken = new Set();
  const slices = []; // 우선순위 높은 순(k0, s). 선언은 거꾸로 한다.
  if (face.preload) {
    const foldText = usedText(usage, face, 'fold');
    // 빈칸(U+0020)도 넣는다: 모을 때 공백을 지우므로 빠지는데, 빠지면 "수학과 과학," 의 빈칸 하나 때문에
    // 첫 페인트 전에 s 조각(약 22KB)을 더 받는다(2026-12-03 측정).
    const k0 = [...new Set([0x20, ...[...foldText].map((c) => c.codePointAt(0))])].filter(has);
    if (k0.length === 0) throw new Error(`${face.name}: 첫 화면 글자가 없습니다. fonts/usage.json 을 확인하세요.`);
    k0.forEach((c) => taken.add(c));
    slices.push({ id: 'k0', cps: k0 });
  }
  // 굵기마다 실제 쓰인 글자만 넣는다(Pretendard 500 은 라벨·버튼 정도라 400 보다 훨씬 적다).
  const used = [...usedText(usage, face, 'all')].map((c) => c.codePointAt(0));
  const site = [...new Set([...fromRanges(ALWAYS), ...used])].filter((c) => has(c) && !taken.has(c));
  site.forEach((c) => taken.add(c));
  slices.push({ id: 's', cps: site });
  // 관리자 화면(로그인 전 상태)에만 쓰인 글자: 따로 작은 조각 a 에 넣는다. 공개 페이지 s 를 키우지 않으면서
  // 관리자 화면이 큰 공용 조각(c1…, 굵기마다 약 30–40KB)을 여러 개 받지 않게 한다(2026-12-05 품질 재작업, 관리자 LCP).
  const admin = [...usedText(usage, face, 'all', usage.adminFaces)].map((c) => c.codePointAt(0));
  const adminOnly = [...new Set(admin)].filter((c) => has(c) && !taken.has(c));
  adminOnly.forEach((c) => taken.add(c));
  if (adminOnly.length) slices.push({ id: 'a', cps: adminOnly });
  const rest = [...cmap].filter((c) => !taken.has(c)).sort((a, b) => a - b);
  const isSyllable = (c) => c >= 0xac00 && c <= 0xd7a3;
  const common = rest.filter((c) => ks.has(c));
  const rare = rest.filter((c) => isSyllable(c) && !ks.has(c));
  const other = rest.filter((c) => !isSyllable(c));
  // 한글 음절 조각(c·r)은 CSS 를 짧게 하려고 unicode-range 를 첫 글자~끝 글자 구간 하나로 적는다.
  // 구간이 겹치므로 선언 순서가 중요하다: 같은 글자에 맞는 face 가 여럿이면 나중에 선언한 것을 먼저 본다(CSS Fonts 4 §4.5).
  // 그래서 r → c → a → s → k0 순서로 선언해, 자주 쓰는 글자는 작은 조각에서 찾고 없을 때만 다음 조각으로 넘어가게 한다.
  const span = (cps) => [cps[0], cps[cps.length - 1]];
  const out = [];
  chunk(other, CHUNK.other).forEach((cps, i) => out.push({ id: `x${i + 1}`, cps }));
  chunk(rare, CHUNK.rare).forEach((cps, i) => out.push({ id: `r${i + 1}`, cps, span: span(cps) }));
  chunk(common, CHUNK.common).forEach((cps, i) => out.push({ id: `c${i + 1}`, cps, span: span(cps) }));
  return [...out, ...slices.reverse()];
}

const pct = (n) => `${(n * 100).toFixed(2)}%`;

function fallbackCss(face, m) {
  const out = [];
  for (const fb of FALLBACKS[face.family] ?? []) {
    if (fb.style && fb.style !== face.style) continue;
    const sizeAdjust = m.advance / fb.advance;
    out.push(
      `@font-face { font-family: '${fb.name}'; font-weight: ${face.weight}; font-style: ${face.style}; ` +
        `src: ${fb.local.map((l) => `local('${l}')`).join(', ')}; size-adjust: ${pct(sizeAdjust)}; ` +
        `ascent-override: ${pct(m.ascent / sizeAdjust)}; descent-override: ${pct(m.descent / sizeAdjust)}; line-gap-override: ${pct(m.lineGap / sizeAdjust)}; }`,
    );
  }
  return out;
}

async function main() {
  const cached = process.argv.includes('--cached');
  const usage = cached && !process.argv.includes('--collect-admin') ? JSON.parse(await readFile(USAGE, 'utf8')) : await collectUsage();
  const ks = ksx1001Hangul();
  // 사이트(공개 · 관리자, 모든 글꼴)에 나온 글자 + 글에 쓰일 만한 기호(KS X 1001 특수문자 영역 · 흔한 이모지 꼴, lib/font-ranges.mjs)
  // — x 조각 틈 잇기(looseRanges)는 이 가운데 글꼴에 없는 글자 위로는 잇지 않는다(그 글자가 글에 나와도 x 조각을 헛받지 않게, PR #188 채점)
  const siteChars = likelySymbols();
  for (const faces of [usage.faces, usage.adminFaces]) for (const v of Object.values(faces ?? {})) for (const ch of v.all ?? '') siteChars.add(ch.codePointAt(0));

  await mkdir(OUT_DIR, { recursive: true });
  for (const f of await readdir(OUT_DIR)) {
    if (f.endsWith('.woff2')) await rm(path.join(OUT_DIR, f));
  }

  const css = [
    '/* npm run fonts 가 만든 파일(scripts/fonts.mjs). 직접 고치지 말고 스크립트를 고쳐 다시 만든다.',
    '   unicode-range 조각: 화면에 나온 글자가 든 조각만 받는다. 모든 조각을 합치면 원본 글자 전체.',
    '   폴백 face 는 웹 글꼴이 오기 전 기기 글꼴의 폭·높이를 맞춰 글꼴 교체 때 흔들림을 줄인다. */',
  ];
  const report = [];
  for (const face of FACES) {
    let sfnt = await loadSfnt(face.file);
    if (face.axes) sfnt = await subsetFont(sfnt, toText(metrics(sfnt, '').cmap), { targetFormat: 'sfnt', variationAxes: face.axes, preserveNameIds: KEEP_NAME_IDS });
    const m = metrics(sfnt, SAMPLE[face.script]);
    const slices = planSlices(face, m.cmap, usage, ks);
    const covered = slices.reduce((n, s) => n + s.cps.length, 0);
    if (face.script === 'hangul' && covered !== m.cmap.size) {
      throw new Error(`${face.name}: 조각이 원본 글자를 모두 덮지 않습니다(${covered}/${m.cmap.size}).`);
    }
    css.push('', `/* ${face.family} ${face.weight} ${face.style} — 원본 fonts/source/${face.file} */`);
    for (const s of slices) {
      const file = `${face.name}.${s.id}.woff2`;
      const out = await subsetFont(sfnt, toText(s.cps), { targetFormat: 'woff2', preserveNameIds: KEEP_NAME_IDS });
      await writeFile(path.join(OUT_DIR, file), out);
      report.push(`${file.padEnd(40)} ${String(s.cps.length).padStart(5)}자 ${(out.length / 1024).toFixed(1).padStart(7)}KB`);
      css.push(
        `@font-face { font-family: '${face.family}'; font-weight: ${face.weight}; font-style: ${face.style}; font-display: swap; ` +
          `src: url('${OUT_URL}/${file}') format('woff2'); unicode-range: ${
            s.span
              ? unicodeRange(fromRanges([s.span]))
              : /^x\d/.test(s.id) && face.script === 'hangul'
                ? unicodeRange(fromRanges(looseRanges(s.cps, (c) => m.cmap.has(c), siteChars)))
                : unicodeRange(s.cps)
          }; }`,
      );
    }
    css.push(...fallbackCss(face, m));
  }
  await writeFile(CSS_OUT, css.join('\n') + '\n');
  console.log(report.join('\n'));
  console.log(`\n${path.relative(ROOT, CSS_OUT)} 와 ${path.relative(ROOT, OUT_DIR)} 를 만들었습니다. npm run build 로 다시 빌드하세요.`);
}

await main();
