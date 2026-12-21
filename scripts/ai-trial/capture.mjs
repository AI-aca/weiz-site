/**
 * 시험 판에서 받은 글을 방문자 글 페이지 꼴로 그려 360 · 1280 캡처(원장님께 보여 드릴 것).
 * 방문자 글 페이지의 대체 주소(…/notices/view/ · …/stories/view/)를 관리자 미리보기와 같은 길(같은 사이트 iframe + ?preview=1 +
 * 부모 창 window.__weizPostPreview — src/lib/admin/editor/preview.ts)로 연다. 방문자 화면과 같은 그리기 코드(renderPost)다.
 * 이 PC 의 dist(빌드 결과)를 미리보기 서버로 띄우고, 이 PC 밖으로 나가는 요청은 모두 막는다(운영 DB · 저장소를 부르지 않음).
 * 노트 · 이모저모 사진은 묶음 폴더의 그린 파일로 바꿔 보여 준다(실제 판의 공개 주소도 내려받지 않는다).
 *
 *   node scripts/ai-trial/capture.mjs --run <runs/… 폴더>      그 판의 건마다 <폴더>/capture/<건>-360.png · -1280.png 와 capture.md
 * 먼저 빌드가 있어야 한다(npm run build 또는 가짜 글 빌드 node scripts/build-fake.mjs). 미리보기 서버 포트는 비어 있는 것을 고른다(4321 안 씀).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startPreview } from '../../src/lib/admin/__tests__/mock.mjs';
import { photoSize } from './fixtures.mjs';
import { TEMPLATE_LABEL } from './lib.mjs';

const WIDTHS = [360, 1280];
/**
 * 틀마다 글 꼴(trial.mjs 가 만드는 임시 글과 같다): 글 종류 · 분류 · 글 틀(이모저모는 틀 없음) · 틀 자료.
 * 사진 틀(학습노트 · 이모저모)은 센터 이야기, 나머지는 공지사항.
 */
const SHAPE = {
  event_notice: { type: 'notice', category: '설명회·간담회·행사', template: 'event_notice', data: (f) => ({ topics: f.topics }) },
  study_note: { type: 'story', category: '학습노트 및 우수일기', template: 'study_note', data: (f) => ({ strength: f.strength, subject: f.subject, unit: '', practice: [] }), alt: (f) => `${f.subject} 노트 사진` },
  general_notice: { type: 'notice', category: '일반 공지', template: 'general_notice', data: (f) => f.facts ?? null },
  center_misc: { type: 'story', category: '센터 이모저모', template: null, data: () => null, alt: () => '센터 사진' },
};

/** 미리보기로 넘길 글(Post 꼴 — src/lib/posts.ts toPost 가 읽는 칸) */
export function previewPost(rep, centerId, now = new Date().toISOString()) {
  const f = rep.fixture;
  const d = rep.draft;
  const s = SHAPE[rep.template];
  if (!s) throw new Error(`모르는 틀: ${rep.template}`);
  const photo = !!s.alt;
  const size = photoSize(f);
  const event = rep.template === 'event_notice';
  const post = {
    id: rep.postId ?? 1,
    type: s.type,
    center_id: centerId,
    category: s.category,
    title: d.title,
    summary: d.summary || null,
    body: d.body,
    cover_url: photo ? (rep.coverUrl ?? rep.photos?.[0]?.url ?? null) : null,
    images: photo ? (rep.photos ?? []).map((p) => ({ url: p.url, alt: s.alt(f), width: size.width, height: size.height })) : [],
    attachments: [],
    pinned: false,
    status: 'published',
    published_at: now,
    template: s.template,
    template_data: s.data(f),
    event_id: event ? 'trial-event' : null,
  };
  if (event) post.event = { id: 'trial-event', center_id: centerId, ...f.event, is_visible: true, is_closed: false };
  return post;
}

const viewPath = (rep, centerId) => `/${centerId}/${SHAPE[rep.template]?.type === 'story' ? 'stories' : 'notices'}/view/?preview=1`;

function wrapHtml(post, src, width) {
  const json = JSON.stringify(post).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0}iframe{display:block;border:0;width:${width}px;height:800px}</style></head>
<body><script>window.__weizPostPreview = ${json};</script><iframe id="v" src="${src}"></iframe></body></html>`;
}

export async function capture({ runDir, log = console.log }) {
  const summary = JSON.parse(readFileSync(path.join(runDir, 'summary.json'), 'utf8'));
  const centerId = summary.center_id ?? 'songdo';
  const only = Array.isArray(summary.only) ? summary.only : [];
  const order = (k) => (only.includes(k) ? only.indexOf(k) : only.length);
  const reps = readdirSync(runDir)
    .filter((n) => /^[ENGM]\d\.json$/.test(n))
    .map((n) => JSON.parse(readFileSync(path.join(runDir, n), 'utf8')))
    // 판 차례(--only 차례 — summary.only)대로. 예전 판(only 없음)은 이름 차례
    .sort((a, b) => order(a.key) - order(b.key) || a.key.localeCompare(b.key));
  const out = path.join(runDir, 'capture');
  mkdirSync(out, { recursive: true });
  const server = await startPreview(0);
  const browser = await chromium.launch();
  const lines = ['# 받은 글 — 방문자 글 페이지 꼴 캡처', '', `- 판: ${summary.mode === 'live' ? '실제' : '가짜'} · ${summary.startedAt}`, '- 그리는 길: 관리자 미리보기와 같은 방문자 글 페이지(대체 주소 + ?preview=1). 공개하지 않은 글이다.', ''];
  try {
    for (const rep of reps) {
      if (!rep.draft) {
        lines.push(`## ${rep.key} — ${TEMPLATE_LABEL[rep.template]}`, '', `- 받은 글 없음(${rep.outcome}) — 캡처 없음`, '');
        continue;
      }
      const post = previewPost(rep, centerId);
      const localPhotos = new Map((rep.photos ?? []).filter((p) => p.file && existsSync(p.file)).map((p) => [p.url, p.file]));
      lines.push(`## ${rep.key} — ${TEMPLATE_LABEL[rep.template]}`, '');
      for (const width of WIDTHS) {
        const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
        const page = await ctx.newPage();
        // 이 PC 미리보기 서버만. 그린 사진은 파일로 답하고, 나머지 바깥 요청은 막는다
        await ctx.route('**/*', (route) => {
          const url = route.request().url();
          if (localPhotos.has(url)) return route.fulfill({ status: 200, contentType: 'image/webp', body: readFileSync(localPhotos.get(url)) });
          if (url.startsWith(server.base)) return route.continue();
          return route.abort();
        });
        await page.route(`${server.base}/__trial/wrap.html`, (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: wrapHtml(post, viewPath(rep, centerId), width) }));
        await page.goto(`${server.base}/__trial/wrap.html`);
        const frame = await (await page.waitForSelector('#v')).contentFrame();
        await frame.waitForSelector('[data-post-article]:not([aria-busy="true"])', { timeout: 20_000 });
        await frame.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(400);
        const h = await frame.evaluate(() => document.documentElement.scrollHeight);
        await page.evaluate((hh) => {
          document.getElementById('v').style.height = `${hh}px`;
        }, h);
        await page.waitForTimeout(300);
        const file = path.join(out, `${rep.key}-${width}.png`);
        await page.screenshot({ path: file, fullPage: true });
        lines.push(`- ${width}px: capture/${path.basename(file)}`);
        await ctx.close();
      }
      lines.push('');
      log(`${rep.key}: 캡처 ${WIDTHS.join(' · ')}`);
    }
  } finally {
    await browser.close();
    server.kill();
  }
  writeFileSync(path.join(runDir, 'capture.md'), `${lines.join('\n')}\n`);
  return out;
}

const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
if (process.argv[1] && samePath(process.argv[1], fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2);
  const i = argv.indexOf('--run');
  if (i < 0 || !argv[i + 1]) {
    console.error('쓰는 법: node scripts/ai-trial/capture.mjs --run <runs/… 폴더>');
    process.exitCode = 1;
  } else {
    await capture({ runDir: path.resolve(argv[i + 1]) }).then(
      (o) => console.log(`캡처: ${o}`),
      (e) => {
        console.error(`멈춤: ${String(e?.message ?? e).split(/\r?\n/)[0]}`);
        process.exitCode = 1;
      },
    );
  }
}
