/**
 * 글 자동화 도구 화면 시안 — 미리보기 서버와 캡처(보기용, 배포 안 함).
 *
 * 실제 사이트 빌드 결과(dist)를 그대로 띄우고, /__p/<시안 이름> 주소에서
 *   - 방문자 화면 시안: 실제 글 페이지(센터 머리글·바닥글·글 틀)의 <article>(또는 <main>) 자리에 시안을 넣고
 *   - 관리자 화면 시안: 실제 관리자 화면 틀(AdminLayout)의 <main> 자리에 시안을 넣어
 * 돌려준다. 사이트 코드(src/**)·DB 는 건드리지 않는다. 시안 CSS 는 p.css 하나(토큰 변수만, px 만).
 *
 * 준비: npm ci → npm run build   (가짜 글 빌드 node scripts/build-fake.mjs 여도 된다)
 * 미리보기: node design/proposals/post-tools/serve.mjs        → http://127.0.0.1:4392/__p/
 * 캡처:     node design/proposals/post-tools/serve.mjs capture → design/proposals/post-tools/screens/ (360 · 1440 전체 화면)
 *           일부만: ... capture nl-a,op-1
 */
import http from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VISITOR_PAGES } from './pages-visitor.mjs';
import { ADMIN_PAGES } from './pages-admin.mjs';
import { RESULT_PAGES } from './pages-results.mjs';
import { esc } from './data.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const DIST = path.join(ROOT, 'dist');
const SCREENS = path.join(HERE, 'screens');
const PORT = Number(process.env.PT_PORT ?? 4392);
const BASE = `http://127.0.0.1:${PORT}`;

/* 실적 이전 안(results-*)은 차례에서 '마' 묶음 맨 뒤에 '이전 안'으로 둔다 */
const OLD_RES = new Set(['results-post', 'results-page']);
/* 소유자 결정: 실적은 R1 인쇄물형. 나머지는 '고르지 않은 안' 표시 */
const NOT_PICKED = new Set(['res-r2-page', 'res-r2-post', 'res-r3-page', 'res-r3-post', 'results-post', 'results-page']);
const PICKED = new Set(['res-r1-page', 'res-r1-page-year', 'res-r1-setting', 'res-r1-post']);
export const PAGES = [
  ...VISITOR_PAGES.filter((p) => !OLD_RES.has(p.name)),
  ...ADMIN_PAGES,
  ...RESULT_PAGES,
  ...VISITOR_PAGES.filter((p) => OLD_RES.has(p.name)).map((p) => ({ ...p, group: '마', old: true })),
];

const SHELL_FILE = {
  notice: 'songdo/notices/view/index.html',
  story: 'songdo/stories/view/index.html',
  main: 'songdo/stories/view/index.html',
  admin: 'admin/index.html',
};

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.avif': 'image/avif', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8',
};

const banner = (title) =>
  `<aside class="pt-proto" aria-label="시안 안내"><strong>시안용 가상 내용</strong><span>${esc(title)} — 날짜 · 반 · 일정 · 학교 · 이름 · 인원은 모두 지어낸 시험용 값입니다.</span><a href="/__p/">시안 차례</a></aside>`;

function common(html, page, { frame, ai }) {
  let out = html
    .replace(/<title>[\s\S]*?<\/title>/, `<title>[시안] ${esc(page.title)}${page.label ? ` · ${esc(page.label)}` : ''}</title>`)
    .replace('</head>', '<meta name="robots" content="noindex"><link rel="stylesheet" href="/__p/p.css"></head>');
  const bodyCls = [ai ? 'pt-ai-on' : '', page.wide ? 'pt-wide-admin' : ''].filter(Boolean).join(' ');
  out = out.replace(/<body([^>]*)>(<a class="skip-link"[^>]*>[^<]*<\/a>)?/,(_m, attrs, skip = '') => `<body${attrs}${bodyCls ? ` class="${bodyCls}"` : ''}>${skip}${frame ? '' : banner(page.label ? `${page.title} · ${page.label}` : page.title)}`);
  // 관리자 미리보기 틀 안에서는 휴대폰 하단 고정 바가 글을 가리지 않게 감춘다
  if (frame) out = out.replace('</head>', '<style>.bottom-bar{display:none!important}</style></head>');
  return out;
}

async function render(page, opts) {
  const shell = await readFile(path.join(DIST, SHELL_FILE[page.shell]), 'utf8');
  let html = common(shell, page, opts);
  if (page.shell === 'admin') {
    html = html
      .replace(/<script type="module"[^>]*>[\s\S]*?<\/script>/g, '')
      .replace(/<main id="main"[\s\S]*<\/main>/, `<main id="main" class="adm-main"><h1 class="adm-h1">${esc(page.title)}</h1>${page.html}</main>`)
      .replace(' data-admin-nav hidden>', ' data-admin-nav>')
      .replace(' aria-current="page"', '')
      .replace('<span class="adm-top__name" data-admin-user hidden></span>', `<span class="adm-top__name" data-admin-user>${page.role === 'owner' ? '원장님(통합 관리자)' : '송도센터 운영실'}</span>`)
      .replace(' data-admin-logout hidden>', ' data-admin-logout>');
    if (page.role === 'owner') {
      html = html.replace(
        /(<li><a class="adm-nav__link" href="\/admin\/">대시보드<\/a><\/li>)/,
        `$1<li><a class="adm-nav__link" href="/__p/dir-queue">확인 대기 <span class="adm-badge pt-badge-wait">4</span></a></li>`,
      );
    } else {
      html = html.replace(/<li data-owner-only>[\s\S]*?<\/li>/g, '');
    }
    const activeHref = { dashboard: '/admin/"', notices: '/admin/notices/"', review: '/__p/dir-queue"', results: '/admin/results/"' }[page.active];
    if (activeHref) html = html.replace(`class="adm-nav__link" href="${activeHref}`, `class="adm-nav__link" aria-current="page" href="${activeHref}`);
    return html;
  }
  if (page.shell === 'main') {
    return html.replace(/<main id="main">[\s\S]*<\/main>/, `<main id="main">${page.html}</main>`);
  }
  const art = html.match(/<article[\s\S]*?<\/article>/);
  const cid = art[0].match(/data-astro-cid-[a-z0-9]+/)[0];
  return html.replace(art[0], page.html.replaceAll('{{c}}', cid));
}

async function indexPage() {
  const shell = await readFile(path.join(DIST, SHELL_FILE.notice), 'utf8');
  const css = [...shell.matchAll(/<link rel="stylesheet" href="(\/_astro\/Base[^"]*)">/g)].map((m) => `<link rel="stylesheet" href="${m[1]}">`).join('');
  const GROUPS = [
    ['가', '소식지(달력) 방문자 화면 — 3가지 안', '같은 가상 자료(2027년 5월)를 세 가지 배치로 그렸습니다. 하나를 고르시면 그 안으로 만듭니다.'],
    ['나', '틀별 글 모양', '운영실이 넣은 값은 표·카드·상자가 그대로 그리고, AI 는 그 사이의 안내 문장만 씁니다.'],
    ['다', '운영실 화면', '센터에서 글을 넣는 직원 화면입니다. 휴대폰(360px)부터 맞췄습니다.'],
    ['라', '원장님 화면', '운영실이 확인을 요청한 글을 보고 공개 · 고쳐서 공개 · 돌려보내기를 합니다.'],
    ['마', '실적 화면 — 3가지 안(다시 그림)', '소유자 결정: R1 인쇄물형. 실적 페이지는 기본이 역대 누적만(기간 버튼 없음)이고, 관리자가 설정에서 학년도별로 보기를 켜면 고른 기간 버튼이 생깁니다. 같은 가상 자료(5구분: 영재학교 · 과학고 · 자사고·외고·국제고 · 영재교육원 · 경시대회)로 세 가지 배치를 그렸습니다. 안마다 센터 실적 페이지와 그해 합격 소식 글이 한 쌍입니다. 맨 뒤 두 개는 이전 안입니다.'],
  ];
  const DESC = {
    'nl-a': '큰 달력이 화면의 중심. PC 에서는 칸 안에 일정 글자, 위에 큰 월 숫자와 표시 설명. 머리 이미지 없음.',
    'nl-b': 'PC 에서 왼쪽에 작은 달력, 오른쪽에 주차별로 묶은 일정 목록. 위에 "이번 달 한눈에" 네 칸. 작은 머리 이미지.',
    'nl-c': '네이비 정물 사진을 크게 쓰는 잡지형. 진한 칸에 "이번 달 꼭 챙길 세 가지", 그 아래 달력과 큰 소식 카드.',
    'class-open': '반 정보는 PC 에서 표, 휴대폰에서 반마다 카드. 아래에 진단 테스트 예약 상자.',
    'event-open': '맨 위 진한 요약 상자(일시 · 장소 · 대상 · 정원)와 참석 예약 버튼.',
    'event-past': '행사가 지난 뒤: 요약 상자가 옅은 색으로 바뀌고 예약 버튼이 사라짐. 글은 남음.',
    'res-r1-page': '기본 상태: 역대 누적 합계 5칸(휴대폰 3+2칸)만, 기간 버튼 없음. 네이비 구분 띠 → 회색 학교 띠(오른쪽 ○명) → 학년도 칸 + 여러 단으로 굵은 이름과 작은 출신 학교. 모두 펼친 채 빽빽하게.',
    'res-r1-page-year': '관리자가 "학년도별로 보기"를 켰을 때: 합계 위에 역대 누적 / 2027학년도 두 갈래 버튼. 누르면 줄과 합계·학교 수가 그 기간으로 바뀜.',
    'res-r1-setting': '관리자 설정 칸: 학년도별로 보기 끔(기본)/켬, 켰을 때 보여 줄 기간 고르기, 올해로 볼 학년도.',
    'res-r1-post': '인쇄물형 합격 소식 글: 그해 합계 5칸 + 구분 띠 · 학교 띠 · 여러 단 이름.',
    'res-r2-page': '표형: 흰 바탕, 진한 상자 없음. 합계는 가는 선 목록, 학년도(접기) → 학교 → 학생 순서의 줄 목록.',
    'res-r2-post': '표형 합격 소식 글: 합계 줄 목록 + 학교마다 가는 선 줄 목록.',
    'res-r3-page': '숫자 강조형: 진한 칸에 큰 합계, 구분마다 학교 숫자 카드(합격 수 · 우선선발 · 조기합격). 카드를 누르면 학생이 펼쳐짐.',
    'res-r3-post': '숫자 강조형 합격 소식 글: 진한 칸 합계 + 학교 숫자 카드(첫 카드만 펼침).',
    'results-post': '[이전 안] 센터 이야기의 합격 소식 글. 그해 합격만, 구분별 합계 큰 숫자 + 학교별 한 줄씩(가린 이름 · 표시 · 출신 학교).',
    'results-page': '[이전 안] 센터 한 곳의 전체 합격 목록. 기간 바꾸기(역대 누적 / 기간 / 그해), 구분 탭, 학교별 접기, 연도별 묶음.',
    'admission-a': '본문 표가 넓으면 휴대폰에서 표만 옆으로 밀어 봄(첫 칸 고정, 안내 글자).',
    'admission-b': '같은 표를 휴대폰에서는 줄마다 카드로 바꿔 봄(옆으로 밀 필요 없음).',
    'op-1': '틀 고르기: 큰 버튼 목록, 올라갈 자리 표시.',
    'op-2': '학급개설안내 정보 넣기: 반마다 칸, 요일 버튼, 시간 · 날짜 고르기, 더 전할 말.',
    'op-3': '만들기: 진행 막대와 단계(입력 확인 → 문장 → 채점 → 고쳐 쓰기 → 미리보기).',
    'op-4': '점수와 감점 사유, 실제 모양 미리보기(휴대폰 폭 · PC 폭), AI 문장 직접 고치기, 다시 만들기.',
    'op-5': '확인 요청 뒤: 상태(임시저장 → 확인 대기 → 공개)와 요청 취소.',
    'op-below': '3번 모두 기준 미달: 감점 사유와 표시된 문장, "직접 고쳐서 확인 요청".',
    'op-newsletter': '소식지 입력. 휴대폰은 "날짜 고르기 + 내용" 목록, PC 는 달력 칸을 눌러 넣고 오른쪽에서 고침.',
    'dir-dashboard': '대시보드 첫 칸에 "확인 대기 N건"과 오래된 순 3건.',
    'dir-queue': '확인 대기 목록: 센터 · 틀 · 점수 표시, 기준 미달 글은 진한 표시.',
    'dir-review': '글 하나: 실제 모양 미리보기(AI 문장 표시) + 점수 · 감점 사유 + 자동 검사 + 원본 정보 + 공개 / 고쳐서 공개 / 돌려보내기.',
  };
  const shot = (n) => (existsSync(path.join(SCREENS, `${n}-360.png`)) ? `<img src="/__p/screens/${n}-360.png" alt="" loading="lazy" width="360" height="480">` : '');
  const body = GROUPS.map(
    ([g, t, d]) => `<section class="pti-g" aria-labelledby="g-${g}"><h2 id="g-${g}"><span>${g}</span>${t}</h2><p class="pti-g__d">${d}</p><ul class="pti-list">${PAGES.filter((p) => p.group === g)
      .map(
        (p) => `<li><a href="/__p/${p.name}"><span class="pti-shot">${shot(p.name)}</span><span class="pti-t">${PICKED.has(p.name) ? '<span class="pti-pick">고른 안</span> ' : ''}${p.old ? '<span class="pti-old">이전 안</span> ' : ''}${NOT_PICKED.has(p.name) ? '<span class="pti-old">고르지 않은 안</span> ' : ''}${esc(p.label ?? p.title)}</span><span class="pti-d">${esc(DESC[p.name] ?? '')}</span><span class="pti-files">캡처: screens/${p.name}-360.png · ${p.name}-1440.png</span></a></li>`,
      )
      .join('')}</ul></section>`,
  ).join('');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>글 자동화 도구 화면 시안 차례</title>${css}<link rel="stylesheet" href="/__p/p.css"><style>
  .pti{max-width:1320px;margin:0 auto;padding:32px var(--gutter) 80px}
  .pti h1{font-family:var(--f-display);font-size:28px;line-height:1.3;letter-spacing:-0.03em}
  .pti__lead{margin-top:8px;max-width:760px;color:var(--c-body)}
  .pti__rules{display:grid;gap:4px;margin-top:16px;padding:16px;background:var(--c-bg-alt);font-size:15px;list-style:none}
  .pti-g{margin-top:48px}
  .pti-g h2{display:flex;align-items:center;gap:12px;font-family:var(--f-display);font-size:22px;line-height:1.35}
  .pti-g h2 span{display:grid;place-items:center;width:36px;height:36px;background:var(--c-ink);color:var(--c-on-dark);font-size:18px}
  .pti-g__d{margin-top:6px;color:var(--c-body)}
  .pti-list{display:grid;gap:12px;margin-top:16px;list-style:none}
  .pti-list a{display:grid;grid-template-columns:96px minmax(0,1fr);gap:4px 16px;padding:12px;border:1px solid var(--c-line);text-decoration:none;color:var(--c-ink);min-height:44px}
  .pti-list a:hover{border-color:var(--c-ink);color:var(--c-ink)}
  .pti-shot{grid-row:span 3;display:block;width:96px;height:128px;overflow:hidden;background:var(--c-bg-alt);border:1px solid var(--c-line-soft)}
  .pti-shot img{width:100%;height:auto}
  .pti-t{font-weight:500;font-size:17px;line-height:1.4}
  .pti-d{font-size:15px;line-height:1.6;color:var(--c-body)}
  .pti-pick{display:inline-block;padding:0 6px;background:var(--c-ink);color:var(--c-on-dark);font-size:13px;font-weight:500}
  .pti-old{display:inline-block;padding:0 6px;border:1px solid var(--c-muted);color:var(--c-muted);font-size:13px;font-weight:500}
  .pti-files{font-size:13px;color:var(--c-muted)}
  @media (min-width:768px){.pti h1{font-size:40px}.pti-list{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media (min-width:1024px){.pti{padding-top:56px}.pti-list{grid-template-columns:repeat(3,minmax(0,1fr))}}
  </style></head><body>${banner('시안 차례')}<main class="pti"><h1>글 자동화 도구 — 화면 시안</h1>
  <p class="pti__lead">설계안 2판의 0단계(화면 시안)입니다. 실제 기능은 없고 눈으로 보고 고르기 위한 화면입니다. 방문자 화면은 지금 홈페이지의 머리글 · 바닥글 · 글 틀 안에, 관리자 화면은 지금 관리자 화면 틀 안에 넣어 그렸습니다.</p>
  <ul class="pti__rules"><li>모든 색 · 글꼴 · 여백은 지금 디자인(화이트 &amp; 네이비) 그대로입니다. 새 색은 없습니다.</li><li>일정 종류는 색만이 아니라 모양과 글자로 구분합니다: ${['closed', 'open', 'exam', 'event', 'term', 'pay'].map((t) => `<span class="pt-tag pt-tag--${t}"><i class="m m--${t}" aria-hidden="true"></i>${{ closed: '휴원', open: '공휴일 정상수업', exam: '시험·평가', event: '행사', term: '개강·종강', pay: '납부' }[t]}</span>`).join(' ')}</li><li>휴대폰(360px)에서는 달력 칸에 글자를 넣지 않고 날짜와 표시만, 내용은 달력 아래 목록에 둡니다.</li></ul>
  ${body}</main></body></html>`;
}

export function startServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, BASE);
      if (url.pathname === '/') {
        res.writeHead(302, { location: '/__p/' }).end();
        return;
      }
      if (url.pathname.startsWith('/__p')) {
        const rest = url.pathname.replace(/^\/__p\/?/, '');
        if (rest === '') return void res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' }).end(await indexPage());
        if (rest === 'p.css') return void res.writeHead(200, { 'content-type': MIME['.css'], 'cache-control': 'no-store' }).end(await readFile(path.join(HERE, 'p.css')));
        if (rest.startsWith('screens/')) {
          const f = path.join(SCREENS, path.basename(rest));
          if (existsSync(f)) return void res.writeHead(200, { 'content-type': MIME['.png'] }).end(await readFile(f));
        }
        const page = PAGES.find((p) => p.name === rest.replace(/\/$/, ''));
        if (page) {
          const html = await render(page, { frame: url.searchParams.has('frame'), ai: url.searchParams.has('ai') });
          return void res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' }).end(html);
        }
        return void res.writeHead(404, { 'content-type': MIME['.txt'] }).end('시안 없음');
      }
      let file = path.join(DIST, decodeURIComponent(url.pathname));
      if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
      if (!file.startsWith(DIST) || !existsSync(file)) {
        res.writeHead(404, { 'content-type': MIME['.html'] }).end(existsSync(path.join(DIST, '404.html')) ? await readFile(path.join(DIST, '404.html')) : 'not found');
        return;
      }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(await readFile(file));
    } catch (e) {
      res.writeHead(500, { 'content-type': MIME['.txt'] }).end(String(e?.stack ?? e));
    }
  });
  return new Promise((r) => server.listen(PORT, '127.0.0.1', () => r(server)));
}

async function capture(only) {
  const { chromium } = await import('playwright');
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  await mkdir(SCREENS, { recursive: true });
  const server = await startServer();
  const browser = await chromium.launch();
  const list = [{ name: 'index', path: '/__p/' }, ...PAGES.map((p) => ({ name: p.name, path: `/__p/${p.name}` }))].filter((p) => !only || only.includes(p.name));
  const report = [];
  for (const p of list) {
    for (const width of [360, 1440]) {
      const ctx = await browser.newContext({
        viewport: { width, height: width < 768 ? 780 : 900 },
        deviceScaleFactor: width < 768 ? 2 : 1,
        isMobile: width < 768,
        hasTouch: width < 768,
        reducedMotion: 'reduce',
      });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await page.goto(BASE + p.path, { waitUntil: 'load', timeout: 60000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 40));
        }
        window.scrollTo(0, 0);
        await document.fonts.ready;
      });
      await page.waitForTimeout(500);
      const m = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const wide = [...document.querySelectorAll('body *')]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.right <= vw + 1) return false;
            for (let a = el.parentElement; a; a = a.parentElement) {
              const o = getComputedStyle(a).overflowX;
              if (o === 'auto' || o === 'scroll' || o === 'hidden') return false;
            }
            return true;
          })
          .slice(0, 3)
          .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`);
        const small = [...document.querySelectorAll('main a[href], main button, main input, main select, main textarea, main summary')]
          .filter((el) => {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || el.closest('.post-body p, .post-body li, .adm-help, .pt-ag__d, .pt-res-foot')) return false;
            return r.height < 44 && el.type !== 'radio' && el.type !== 'file';
          })
          .slice(0, 5)
          .map((el) => `${el.tagName.toLowerCase()}:${(el.textContent || el.id).trim().slice(0, 16)}(${Math.round(el.getBoundingClientRect().height)})`);
        const smallInput = [...document.querySelectorAll('input, select, textarea')].filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16 && el.type !== 'radio' && el.type !== 'file').length;
        return { scrollW: document.documentElement.scrollWidth, vw, wide, small, smallInput, h: document.documentElement.scrollHeight };
      });
      let axe = [];
      try {
        const r = await new AxeBuilder({ page }).exclude('iframe').analyze();
        axe = r.violations.map((v) => `${v.id}(${v.nodes.length})`);
      } catch (e) {
        axe = [`axe 실패: ${e.message}`];
      }
      // 전체 화면 캡처에서 휴대폰 하단 고정 바·관리자 아래 버튼 줄이 중간에 겹쳐 찍히지 않게 캡처할 때만 맨 아래에 둔다(실제 화면에서는 고정).
      await page.addStyleTag({ content: '.bottom-bar,.pt-sticky-actions{position:static!important}' });
      const file = path.join(SCREENS, `${p.name}-${width}.png`);
      await page.screenshot({ path: file, fullPage: true });
      report.push({ name: p.name, width, overflow: m.scrollW > m.vw, wide: m.wide, small: m.small, smallInput: m.smallInput, axe, errors, h: m.h, file });
      console.log(
        `${p.name}@${width}  높이 ${m.h}  가로넘침 ${m.scrollW > m.vw ? `있음 ${m.wide.join(',')}` : '없음'}  작은터치 ${m.small.length ? m.small.join(' ') : '없음'}  입력<16px ${m.smallInput}  axe ${axe.length ? axe.join(' ') : '0'}  오류 ${errors.length ? errors.join(' | ') : '0'}`,
      );
      await ctx.close();
    }
  }
  await browser.close();
  server.close();
  return report;
}

const mode = process.argv[2];
if (mode === 'capture') {
  await capture(process.argv[3]?.split(','));
} else {
  await startServer();
  console.log(`시안 미리보기: ${BASE}/__p/`);
}
