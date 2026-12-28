/**
 * 화면 단추 시험 도구(scripts/screen-trial) 가짜 판 — CI 처럼 이 PC 안에서만(네트워크 · 키 · DB 없음, 총괄 지시 msg_e85e09679016 2번).
 *   1. 세 흐름(a 사진 → 소식지 · b 그림 든 워드 → 안내 글 · c 일반 공지 메모 → AI 글)을 360 폭에서 단추로 끝까지(임시저장 · 송도 · "[시험]" 제목)
 *   2. 늦은 응답 15초(세 흐름) · 60초(a · c): 화면이 10초에 끊지 않고 진행 표시를 보이며 기다렸다가 결과를 받는다(12-17 모양을 다시 못 지나가게)
 *   3. 막이: 누적 어림이 멈춤 값에 닿으면 단추를 눌러도 AI 요청을 보내지 않는다 · 그림 막이 목록에 없는 파일은 올리지 않는다
 * 묶음 파일은 저장소 밖(~/weiz-qa)이라 CI 에 없다 — 이 시험은 sharp 로 그린 대역(사람 · 얼굴 없음)과 대역만 든 시험용 고정 목록(drawnGuard 시험 인자)을 쓴다.
 * 실행: node scripts/build-fake.mjs 뒤  PUBLIC_SUPABASE_URL=http://127.0.0.1:54329 node --test --test-concurrency=1 scripts/screen-trial/screen-trial.e2e.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { chromium } from 'playwright';
import { ROOT, startPreview } from '../../src/lib/admin/__tests__/mock.mjs';
import { docxWithPics } from '../../src/lib/admin/__tests__/doc-image-fixtures.ts';
import { sha256 } from '../make-from-trial/drawn.mjs';
import { FIXTURES, loadFixture, runScreenTrial } from './run.mjs';
import { FLOW_C_MEMO } from './flows.mjs';
import { parseArgs, SCREEN_RULES } from './lib.mjs';

const SHOTS = path.join(ROOT, 'reports', 'screen-trial');
const SUPABASE = process.env.PUBLIC_SUPABASE_URL ?? 'http://127.0.0.1:54329';

/** 글자 그림 대역: 색 바탕 + 글줄 모양 막대(사람 · 얼굴 없음) */
async function drawn(width, height, bg, fmt) {
  const bars = Array.from({ length: 8 }, (_, i) => ({
    input: { create: { width: Math.round(width * (0.5 + (i % 3) * 0.12)), height: Math.round(height / 40), channels: 3, background: '#20242a' } },
    left: Math.round(width * 0.08),
    top: Math.round(height * (0.12 + i * 0.09)),
  }));
  return sharp({ create: { width, height, channels: 3, background: bg } }).composite(bars)[fmt]().toBuffer();
}

/** 묶음 대역: F6(종이 소식지 사진) · F14(글자 그림 2장 든 워드) + 가짜 응답, 그리고 대역만 든 그림 막이 목록 */
async function standIns(dir) {
  await mkdir(path.join(dir, 'files'), { recursive: true });
  await mkdir(path.join(dir, 'fake'), { recursive: true });
  const photo = await drawn(1200, 1600, '#f4efe2', 'jpeg');
  // 포스터 대역: 두 모서리에 표시 색(얼굴 찾기 흉내 UNSURE_BUNDLE 이 "애매"로 보는 그림 — 실제 찾기에는 아무 뜻 없음)
  const pics = [await cornered(await drawn(1131, 1600, '#1d3b6a', 'png')), await drawn(1200, 800, '#e8f0e0', 'png')];
  const docx = docxWithPics(['[가짜] 겨울 과학 실험 특강', '[가짜] 겨울 방학을 맞아 과학 실험 특강을 엽니다.', '[가짜] 2027년 1월 9일(토) 오후 2시 ~ 4시 · 센터 3층 강의실'], [
    { file: 'image1.png', bytes: pics[0] },
    { file: 'image2.png', bytes: pics[1] },
  ]);
  const f6 = { ...FIXTURES.f6, root: dir };
  const f14 = { ...FIXTURES.f14, root: dir };
  await writeFile(path.join(dir, f6.rel), photo);
  await writeFile(path.join(dir, f14.rel), docx);
  // 가짜 응답: 묶음 F6 · F14 의 가짜 응답(~/weiz-qa/make-from-fixtures*/fake)과 같은 모양 · 같은 글(프로그램이 지은 [가짜] 소식)
  const nl = {
    kind_suggest: 'newsletter',
    title: '2월 센터 소식',
    points: [{ text: '이달 일정과 센터 소식을 모았습니다.', quotes: ['2027년 2월 센터 소식'] }],
    // 이름 물음 걸음(총괄 지시 msg_e2baf4a4d202 5): "지우"(지우다의 줄기 · 이름일 수도 있는 꼴)는 ③ 에서 묻는다 — 도구가 [이름이 아닙니다]로 답하고 이어 간다
    sections: [{ heading: '새 교재', paragraphs: ['중등 심화 수학 새 교재가 도착했습니다.', '지우 학생이 새 교재를 반별로 정리했습니다.'], quotes: ['새 교재 도착 — 중등 심화 수학'] }],
    tables: [],
    facts: { classes: [], event: emptyEvent(), dates: [{ date: '2027-02-09', label: '설 연휴 휴원', quote: '2/9~2/11 설 연휴 휴원' }] },
    omitted: [],
  };
  const ev = {
    kind_suggest: 'event_notice',
    title: '겨울 과학 실험 특강',
    points: [{ text: '겨울 방학을 맞아 과학 실험 특강을 엽니다.', quotes: ['겨울 방학을 맞아 과학 실험 특강을 엽니다.'] }],
    sections: [],
    tables: [],
    facts: {
      classes: [],
      event: {
        ...emptyEvent(),
        date: { value: '2027-01-09', quote: '2027년 1월 9일(토)' },
        start_time: { value: '14:00', quote: '오후 2시 ~ 4시' },
        end_time: { value: '16:00', quote: '오후 2시 ~ 4시' },
        place: { value: '센터 3층 강의실', quote: '센터 3층 강의실' },
      },
      dates: [],
    },
    omitted: [],
  };
  await writeFile(path.join(dir, f6.fake), JSON.stringify(nl));
  await writeFile(path.join(dir, f14.fake), JSON.stringify(ev));
  const drawnList = {
    roots: { 'stand-in': dir },
    files: { [`stand-in/${f6.rel}`]: sha256(photo), [`stand-in/${f14.rel}`]: sha256(docx) },
    pics: pics.map(sha256),
  };
  return { f6, f14, drawnList };
}
/** 왼쪽 위 · 오른쪽 아래 8px 표시 색(조각이 아닌 전체 그림만 둘 다 보인다) */
const UNSURE_A = '#ff00ff';
const UNSURE_B = '#00ffff';
async function cornered(png) {
  const m = await sharp(png).metadata();
  const patch = (bg) => ({ create: { width: 8, height: 8, channels: 3, background: bg } });
  return sharp(png).composite([{ input: patch(UNSURE_A), left: 0, top: 0 }, { input: patch(UNSURE_B), left: m.width - 8, top: m.height - 8 }]).png().toBuffer();
}
/** 얼굴 찾기 흉내(같이 둔 vision_bundle.mjs 대신): 두 모서리 표시가 있는 그림에 상자 하나 · 22px · 점수 0.32(12-23 실제 F14 포스터 측정과 같은 꼴) */
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const UNSURE_BUNDLE = `const near = (d, c) => Math.abs(d[0] - c[0]) <= 24 && Math.abs(d[1] - c[1]) <= 24 && Math.abs(d[2] - c[2]) <= 24;
export const FaceDetector = { async createFromOptions() { return { detect(c) {
  const x = c.getContext('2d'); if (!x || c.width < 8 || c.height < 8) return { detections: [] };
  const px = (X, Y) => x.getImageData(X, Y, 1, 1).data;
  if (near(px(2, 2), ${JSON.stringify(rgb(UNSURE_A))}) && near(px(c.width - 3, c.height - 3), ${JSON.stringify(rgb(UNSURE_B))}))
    return { detections: [{ boundingBox: { originX: 300, originY: 100, width: 22, height: 22 }, categories: [{ score: 0.32 }] }] };
  return { detections: [] };
}, close() {} }; } };`;

function emptyEvent() {
  const e = { value: '', quote: '' };
  return { date: e, end_date: e, start_time: e, end_time: e, place: e, target: e, capacity: e };
}

let server;
let browser;
let tmp;
let fixtures;

test.before(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'screen-trial-'));
  const s = await standIns(tmp);
  fixtures = { f6: await loadFixture(s.f6, s.drawnList), f14: await loadFixture(s.f14, s.drawnList) };
  await mkdir(SHOTS, { recursive: true });
  server = await startPreview(Number(process.env.SCREEN_TRIAL_PORT ?? 0));
  browser = await chromium.launch({ args: ['--lang=ko-KR'] });
});
test.after(async () => {
  await browser?.close();
  server?.kill();
  if (tmp) await rm(tmp, { recursive: true, force: true });
});

const trial = (argv, extra = {}) => {
  const o = parseArgs(argv, {});
  const out = path.join(SHOTS, extra.name ?? 'run');
  return runScreenTrial({ ...o, base: server.base, browser, supabaseUrl: SUPABASE, fixtures, out, log: () => {}, ...extra });
};
const aiReqs = (f) => f.requests.filter((r) => r.name === 'ai-extract' || r.name === 'ai-write');

/** 흐름 하나가 끝까지 갔는지: 임시저장 · "[시험]" 제목 · AI 한 번 · 화면이 먼저 끊지 않음 · DB 쓰기는 모두 보냄 */
function wentThrough(f, { slowMs = 0 } = {}) {
  assert.equal(f.outcome, '끝까지 감(임시저장)', `${f.flow}: ${f.outcome} ${f.error} ${f.shown}`);
  assert.match(f.draft?.title ?? '', /^\[시험\] /, `${f.flow} 제목`);
  assert.match(String(f.draft?.id ?? ''), /^\d+$/);
  const ai = aiReqs(f);
  assert.equal(ai.length, 1, `${f.flow}: AI 부르기 ${ai.length}번`);
  assert.equal(ai[0].status, 200);
  assert.equal(ai[0].note, 'ok', `${f.flow}: ${ai[0].note}`);
  assert.ok(ai[0].ms >= slowMs, `${f.flow}: 걸린 ${ai[0].ms}ms < ${slowMs}`);
  assert.ok(f.requests.every((r) => r.cut === null && !/화면이 먼저 끊음|막음|보내기 실패/.test(r.note)), JSON.stringify(f.requests));
  assert.ok(f.steps.length >= 4 && f.steps.every((s) => s.what && s.at), `${f.flow} 걸음 기록`);
  assert.ok(f.steps.filter((s) => s.shot).length >= 3, `${f.flow} 캡처`);
}

test('가짜 판 세 흐름: 360 폭에서 단추로 끝까지 — 송도 · 임시저장 · "[시험]" 제목, AI 는 흐름마다 1번 · 한 판 3번', async () => {
  const run = await trial([], { name: 'fast' });
  assert.deepEqual(run.flows.map((f) => f.flow), ['a', 'b', 'c']);
  for (const f of run.flows) wentThrough(f);
  assert.equal(run.calls, 3);
  assert.deepEqual(run.blocked, []);
  // a: 소식지(제목 칸이 없어 문지기가 머리를 붙임) · b: 안내 글 · c: 고정 메모의 결과 글이 화면에 보임
  const [a, b, c] = run.flows;
  // 달은 자료에서 읽은 2월 그대로(일정 2/9) — 다른 달로 바꾸면 일정이 달 밖이 되어 본문이 빈 글이 남는다
  assert.equal(a.draft.title, '[시험] 2027년 2월 소식지');
  assert.ok(a.steps.some((s) => s.what === '④ 소식지 달 2027-02(자료에서 읽은 달 그대로)'), a.steps.map((s) => s.what).join(' / '));
  // 이름 물음: ③ 에서 [이름이 아닙니다]로 답하고 [이어서 글 만들기]로 넘어감(실제 판 12-23 흐름 a · c 가 여기서 멈춤)
  assert.deepEqual(a.asked, [{ where: '③', word: '지우' }], JSON.stringify(a.asked));
  assert.ok(a.steps.some((s) => /^③ 사람 이름 물음 1개\(지우\) → 모두 \[이름이 아닙니다\]$/.test(s.what)), a.steps.map((s) => s.what).join(' / '));
  assert.deepEqual([b.asked, c.asked], [[], []]);
  assert.ok(b.steps.some((s) => /틀 event_notice/.test(s.what)), b.steps.map((s) => s.what).join(' / '));
  assert.equal(c.shown, '결과 passed');
  assert.match(c.text, /자동 검사를 통과했습니다/);
  // 미리보기는 다 그려진 뒤 찍는다(실제 판 12-24 c-06 은 그리기 전에 찍혀 빈칸)
  assert.ok(c.steps.some((s) => s.what === '[이 글 쓰기] → 미리보기(글이 보임)'), c.steps.map((s) => s.what).join(' / '));
  assert.ok(FLOW_C_MEMO.includes('겨울방학 동안') && FLOW_C_MEMO.includes('3층 세미나실'));
});

test('흐름 a: 그 달 소식지가 이미 있으면 저장하지 않고 까닭을 적는다(있는 글은 그대로)', async () => {
  const old = { id: 77, title: '2027년 2월 소식지', center_id: 'songdo', status: 'draft', type: 'notice', template: 'newsletter', newsletter_month: '2027-02-01', template_data: { month: '2027-02', events: [] }, updated_at: '2026-12-20T00:00:00Z' };
  const run = await trial(['--only', 'a'], { name: 'month-taken', posts: [old] });
  const [a] = run.flows;
  assert.equal(a.outcome, '임시저장 error', `${a.outcome} ${a.error} ${a.shown}`);
  assert.match(a.shown, /2027년 2월 소식지가 이미 있습니다/);
  assert.ok(!a.requests.some((r) => /DB (POST|PATCH|DELETE)/.test(r.name)), JSON.stringify(a.requests));
});

test('개강반으로 읽어 빈 칸 알림이 먼저 보여도 [임시저장]은 저장으로 적는다(실제 판 12-23 흐름 b — posts 201 인데 막힘으로 적음)', async () => {
  const e = { value: '', quote: '' };
  const cls = {
    kind_suggest: 'class_open',
    title: '겨울 과학 실험 특강 안내',
    points: [{ text: '겨울 방학을 맞아 과학 실험 특강을 엽니다.', quotes: ['겨울 방학을 맞아 과학 실험 특강을 엽니다.'] }],
    sections: [],
    tables: [],
    facts: {
      classes: [{ name: { value: '겨울 과학 실험 특강', quote: '겨울 과학 실험 특강' }, subject: { value: '과학', quote: '과학' }, grade: e, days: e, start_time: e, end_time: e, start_date: e }],
      event: emptyEvent(),
      dates: [],
    },
    omitted: [],
  };
  const run = await trial(['--only', 'b'], { name: 'class-open', fixtures: { f14: { ...fixtures.f14, fake: cls } } });
  const [b] = run.flows;
  assert.ok(b.steps.some((s) => /틀 class_open/.test(s.what)), b.steps.map((s) => s.what).join(' / '));
  wentThrough(b);
  const last = b.steps.at(-1).what;
  assert.match(last, /^\[임시저장\] → 글 \d+ · 남은 칸 알림: .*비어 있습니다/, last);
  assert.deepEqual(run.blocked, []);
});

test('F14 그림은 보내기 전에 고르는 화면 → 도구가 모두 [넣기] → 포스터도 읽어 설명회 · 행사 쪽으로, 날짜 · 시간 · 장소 · 대상 · 정원이 칸에(총괄 결정 12-23)', async () => {
  // 가짜 응답은 보낸 그림 수로 고른다: 포스터까지 2장이면 포스터 글자(행사), 오시는 길 1장뿐이면 12-23 실제 판처럼(개강반 · 칸 비움)
  const sent = [];
  const e = { value: '', quote: '' };
  const full = {
    kind_suggest: 'event_notice',
    title: '겨울 과학 실험 특강',
    points: [{ text: '겨울 방학을 맞아 과학 실험 특강을 엽니다.', quotes: ['겨울 방학을 맞아 과학 실험 특강을 엽니다.'] }],
    sections: [],
    tables: [],
    facts: {
      classes: [],
      event: {
        ...emptyEvent(),
        date: { value: '2027-01-09', quote: '날짜: 2027년 1월 9일(토)' },
        start_time: { value: '14:00', quote: '시간: 오후 2시 ~ 4시' },
        end_time: { value: '16:00', quote: '시간: 오후 2시 ~ 4시' },
        place: { value: '센터 3층 강의실', quote: '장소: 센터 3층 강의실' },
        target: { value: '초5 ~ 중1', quote: '대상: 초5 ~ 중1' },
        capacity: { value: '12', quote: '정원: 12명' },
      },
      dates: [],
    },
    omitted: [],
  };
  const posterless = {
    ...full,
    kind_suggest: 'class_open',
    facts: { classes: [{ name: { value: '겨울 과학 실험 특강', quote: '겨울 과학 실험 특강' }, subject: { value: '과학', quote: '과학' }, grade: e, days: e, start_time: e, end_time: e, start_date: e }], event: emptyEvent(), dates: [] },
  };
  const answer = (body) => {
    // 판 확인(빈 본문)은 세지 않는다 — 자료 읽기 요청만
    if ('source' in body) sent.push((body.files ?? []).length);
    return sent.at(-1) === 2 ? full : posterless;
  };
  const faceCtx = {
    newContext: async (opts) => {
      const c = await browser.newContext(opts);
      await c.route('**/admin/vendor/mediapipe/*/vision_bundle.mjs', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: UNSURE_BUNDLE }));
      return c;
    },
  };
  const run = await trial(['--only', 'b'], { name: 'face-ask', browser: faceCtx, fixtures: { f14: { ...fixtures.f14, fake: answer } } });
  const [b] = run.flows;
  assert.deepEqual(b.faces, ['[시험] F14-poster-docx 그림 1.png', '[시험] F14-poster-docx 그림 2.png'], `그림을 고르지 않음: ${b.steps.map((s) => s.what).join(' / ')}`);
  assert.ok(b.steps.some((s) => /^① 보내기 전 그림 고르기 2장\(.*F14-poster-docx 그림 1\.png.*\) → 모두 \[넣기\]$/.test(s.what)));
  assert.deepEqual(sent, [2], '포스터 · 오시는 길 두 그림을 한 번에 읽음');
  assert.ok(b.steps.some((s) => /틀 event_notice\)$/.test(s.what)), b.steps.map((s) => s.what).join(' / '));
  for (const v of ['2027', '14:00', '16:00', '센터 3층 강의실', '초5 ~ 중1', '12']) assert.ok(b.fields.includes(v), `칸에 ${v} 없음: ${b.fields}`);
  // 포스터에 있는 칸은 비우지 않는다(끝 날짜는 포스터에 없어 비움이 맞다)
  assert.doesNotMatch(b.fields, /(?:^|\/ )(?:날짜|시작 시각|끝 시각|장소|대상|정원) — /, b.fields);
  wentThrough(b);
  assert.equal(run.calls, 1);
});

test('얼굴 확인 프로그램이 열리지 않으면: 고르는 화면의 까닭을 적고 바로 멈춘다 — 사람 대신 고르지 않고 AI 를 부르지 않음(PR 348 채점 7)', { timeout: 120_000 }, async () => {
  const noFace = {
    newContext: async (opts) => {
      const c = await browser.newContext(opts);
      await c.route('**/admin/vendor/mediapipe/**', (r) => r.fulfill({ status: 404, body: '' }));
      return c;
    },
  };
  // 도구의 결과 기다림 상한(200초)까지 가면 까닭을 알아보지 못한 것이다
  const run = await Promise.race([trial(['--only', 'b'], { name: 'face-fail', browser: noFace }), new Promise((r) => setTimeout(() => r(null), 100_000).unref())]);
  assert.ok(run, '알림을 알아보지 못하고 계속 기다림');
  const [b] = run.flows;
  assert.equal(b.outcome, '얼굴 확인 프로그램이 열리지 않음(보내지 않음)', `${b.outcome} ${b.error} ${b.shown}`);
  assert.match(b.shown, /그림이 2장입니다\. 아직 보내지 않았습니다.*얼굴 찾기를 쓸 수 없어/s);
  assert.equal(run.calls, 0);
  assert.deepEqual(aiReqs(b), []);
  assert.ok(b.steps.some((s) => s.what === '① 읽기 → 얼굴 확인 프로그램이 열리지 않음(보내지 않음)' && s.shot), b.steps.map((s) => s.what).join(' / '));
});

test('서버가 비운 칸(blanked): 칸 · 까닭 · 근거 글 · 기호 번호(U+) · run_id 를 결과 기록과 보고서에 남긴다 — 12-22 실제 F14 target:mismatch 를 다음 실제 판에서 다시 보려고', async () => {
  // 근거 글과 정말 어긋난 값(중1 ↔ 중2)이면 서버 맞대기(verify)가 target 을 mismatch 로 비운다. 물결표 모양(～ U+FF5E)은 기호 번호를 보려고 둔다
  const odd = structuredClone(fixtures.f14.fake);
  assert.ok(odd?.facts?.event?.target, '가짜 F14 응답에 대상 칸 없음');
  odd.facts.event.target = { value: '초5~중2', quote: '대상: 초5 ～ 중1' };
  const run = await trial(['--only', 'b'], { name: 'blanked', fixtures: { f14: { ...fixtures.f14, fake: odd } } });
  const [b] = run.flows;
  wentThrough(b);
  const [ai] = aiReqs(b);
  assert.ok(Number.isInteger(ai.run_id), `run_id 없음: ${JSON.stringify(ai)}`);
  assert.equal(ai.model, 'gemini-4-neon', '답한 모델');
  const t = (ai.blanked ?? []).find((x) => x.where === 'facts.event.target');
  assert.deepEqual(t, { where: 'facts.event.target', problem: 'mismatch', quote: '대상: 초5 ～ 중1', marks: [': U+003A', '～ U+FF5E'] }, JSON.stringify(ai.blanked));
  const md = await readFile(path.join(SHOTS, 'blanked', 'report.md'), 'utf8');
  assert.ok(md.includes(`- ai-extract(run_id ${ai.run_id}) · facts.event.target: mismatch · 근거 글 "대상: 초5 ～ 중1" · 기호 : U+003A, ～ U+FF5E`), md);
  const saved = JSON.parse(await readFile(path.join(SHOTS, 'blanked', 'result.json'), 'utf8'));
  assert.deepEqual(saved.flows[0].requests.find((r) => r.name === 'ai-extract').blanked, ai.blanked);
});

test('물결표 · 빈칸만 다른 대상(값 "초5~중1" ↔ 근거 글 "초5 ～ 중1") · 이름표 없는 정원 "12명"은 비우지 않고 근거 글의 글자로 칸에 들어온다 — 12-23 밤 실제 F14', async () => {
  const same = structuredClone(fixtures.f14.fake);
  same.facts.event.target = { value: '초5~중1', quote: '대상: 초5 ～ 중1' };
  same.facts.event.capacity = { value: '12', quote: '12명' };
  const run = await trial(['--only', 'b'], { name: 'same-target', fixtures: { f14: { ...fixtures.f14, fake: same } } });
  const [b] = run.flows;
  wentThrough(b);
  const blanked = (aiReqs(b)[0].blanked ?? []).map((x) => x.where);
  assert.deepEqual(blanked.filter((w) => /target|capacity/.test(w)), [], JSON.stringify(aiReqs(b)[0].blanked));
  for (const v of ['초5 ～ 중1', '12']) assert.ok(b.fields.includes(v), `칸에 ${v} 없음: ${b.fields}`);
  assert.doesNotMatch(b.fields, /(?:^|\/ )(?:대상|정원) — /, b.fields);
});

test('가짜 판 늦은 응답 15초(세 흐름): 10초에 끊지 않고 11초째 진행 표시가 보이며 결과를 받는다', async () => {
  const run = await trial(['--slow', '15'], { name: 'slow15' });
  for (const f of run.flows) {
    wentThrough(f, { slowMs: 15_000 });
    assert.deepEqual(f.progress.map((p) => [p.at, p.shown]), [[11_000, true]], `${f.flow} 진행 표시`);
    assert.match(f.progress[0].text, /중입니다\(최대 2분\)/);
  }
});

test('가짜 판 늦은 응답 60초(자료 읽기 a · 글 만들기 c): 11초째 · 59초째 모두 진행 표시, 화면이 끊지 않고 결과를 받는다', async () => {
  const run = await trial(['--slow', '60', '--only', 'a,c'], { name: 'slow60' });
  for (const f of run.flows) {
    wentThrough(f, { slowMs: 60_000 });
    assert.deepEqual(f.progress.map((p) => [p.at, p.shown]), [[11_000, true], [59_000, true]], `${f.flow} 진행 표시`);
  }
});

test('막이: 누적 어림이 멈춤 값에 닿으면 [AI 로 글 만들기]를 눌러도 요청을 보내지 않고 막은 요청에 남는다', async () => {
  const run = await trial(['--only', 'c'], { name: 'cap', ledgerDoc: { spent: SCREEN_RULES.costStopUsd - 0.05, runs: [] } });
  const [c] = run.flows;
  assert.equal(run.calls, 0);
  assert.notEqual(c.outcome, '끝까지 감(임시저장)');
  assert.equal(c.draft, null);
  assert.match(aiReqs(c)[0].note, /^막음 — 누적 어림/);
  assert.equal(run.blocked.length, 1);
});

test('그림 막이: 목록(sha256)에 없는 바이트는 올리기 전에 멈춘다 — 흐름 a 는 도구 오류, 요청 0', async () => {
  const bad = { ...fixtures.f6, bytes: new Uint8Array([...fixtures.f6.bytes.slice(0, -1), 0]) };
  const run = await trial(['--only', 'a'], { name: 'guard', fixtures: { ...fixtures, f6: bad } });
  const [a] = run.flows;
  assert.equal(a.outcome, '도구 오류');
  assert.match(a.error, /그림 막이: .*sha256 이 고정 목록과 다릅니다/);
  assert.equal(aiReqs(a).length, 0);
});

// ── PR 329 채점 −2 · −1(총괄 지시 msg_47d6235fe4ec 1 · 3번) ─────────────

test('문지기 허락 목록: 끼워 넣기 · graphql · 로그인 바꾸기 · 남의 글 고치기 · 소식지 달 옮기기, 새 창 · 워커에서 나간 요청도 모두 막고 기록한다', async () => {
  const { installGate } = await import('./gate.mjs');
  const { MANAGER, mock, supabaseRef } = await import('../../src/lib/admin/__tests__/mock.mjs');
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const tables = { posts: [{ id: 42, title: '송도 진짜 글', center_id: 'songdo', status: 'published', template: 'general_notice' }, { id: 501, title: '[시험] 이 판 글', center_id: 'songdo', status: 'draft', template: 'newsletter' }], post_sources: [] };
  const ref = await supabaseRef();
  await mock(page, ref, { admin: MANAGER, tables, keepInserts: true });
  const run = { calls: 0, flows: { a: 1 } };
  const origin = new URL(SUPABASE).origin;
  const gate = await installGate(page, {
    mode: 'fake', supabase: origin, site: new URL(server.base).origin, run, ledger: { spent: 0, runs: [] }, saveLedger: async () => {}, secrets: [],
    fake: { fns: {}, slowMs: 0, madeIds: () => [501] },
  });
  const rec = { requests: [] };
  gate.setFlow('a', rec);
  await page.goto(`${server.base}/admin/login/`);
  const H = { apikey: 'k', 'content-type': 'application/json' };
  const cases = [
    ['posts 끼워 넣기(남의 글 42)', `${origin}/rest/v1/posts?select=*`, { method: 'POST', headers: { ...H, prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ id: 42, status: 'draft', center_id: 'songdo', title: '[시험] 덮어씀' }) }],
    ['graphql', `${origin}/graphql/v1`, { method: 'POST', headers: H, body: JSON.stringify({ query: 'mutation { x }' }) }],
    ['로그인 PUT', `${origin}/auth/v1/user`, { method: 'PUT', headers: H, body: JSON.stringify({ email: 'x@example.test' }) }],
    ['소식지 달 옮기기', `${origin}/rest/v1/posts?id=eq.501`, { method: 'PATCH', headers: H, body: JSON.stringify({ newsletter_month: '2026-12-01' }) }],
  ];
  for (const [name, url, init] of cases) {
    const st = await page.evaluate(([u, i]) => fetch(u, i).then((r) => r.status, () => 0), [url, init]);
    assert.equal(st, 403, `${name}: ${st}`);
  }
  // 새 창: 지우기 · 자료 읽기(AI) — 같은 문을 지난다
  const [pop] = await Promise.all([context.waitForEvent('page'), page.evaluate((u) => void window.open(u), `${server.base}/admin/login/`)]);
  await pop.waitForLoadState();
  const popDel = await pop.evaluate((u) => fetch(u, { method: 'DELETE', headers: { apikey: 'k' } }).then((r) => r.status, () => 0), `${origin}/rest/v1/posts?id=eq.42`);
  assert.equal(popDel, 403, `새 창 지우기 ${popDel}`);
  const popAi = await pop.evaluate((u) => fetch(u, { method: 'POST', headers: { apikey: 'k', 'content-type': 'application/json' }, body: JSON.stringify({ source: 'memo', text: 'x' }) }).then((r) => r.status, () => 0), `${origin}/functions/v1/ai-extract`);
  assert.equal(popAi, 429, `새 창 자료 읽기(흐름 a 는 이미 1번) ${popAi}`);
  // 워커: 워커 안 fetch 도 같은 문
  const workerSt = await page.evaluate(
    (u) =>
      new Promise((res) => {
        const src = `fetch(${JSON.stringify(u)}, { method: 'DELETE', headers: { apikey: 'k' } }).then((r) => postMessage(r.status), () => postMessage(0));`;
        const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
        w.onmessage = (e) => res(e.data);
        setTimeout(() => res(-1), 10_000);
      }),
    `${origin}/rest/v1/posts?id=eq.42`,
  );
  assert.equal(workerSt, 403, `워커 지우기 ${workerSt}`);
  assert.equal(run.calls, 0, '막은 AI 요청이 장부에 셈');
  assert.equal(tables.posts.find((p) => p.id === 42).title, '송도 진짜 글', '남의 글이 바뀜');
  assert.equal(tables.posts.find((p) => p.id === 501).newsletter_month, undefined, '시험 소식지 달이 바뀜');
  for (const want of [/posts: .*끼워 넣기/, /graphql/, /PUT \/auth\/v1\/user/, /PATCH \/rest\/v1\/posts: 소식지 달/, /DELETE \/rest\/v1\/posts/, /ai-extract: 흐름 a 는 1번만/]) assert.ok(gate.state.blocked.some((b) => want.test(b)), `${want} 막은 기록 없음: ${gate.state.blocked.join(' / ')}`);
  assert.ok(gate.state.blocked.filter((b) => /DELETE \/rest\/v1\/posts/.test(b)).length >= 2, '새 창 · 워커 지우기 기록');
  await context.close();
});

test('문지기 웹소켓: 운영 주소 웹소켓(realtime)은 연 쪽 · 새 창 · 워커 모두 서버에 잇지 않고 닫고 기록한다(PR 330 채점 −1)', async () => {
  const { installGate } = await import('./gate.mjs');
  const { MANAGER, mock, supabaseRef } = await import('../../src/lib/admin/__tests__/mock.mjs');
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await mock(page, await supabaseRef(), { admin: MANAGER, tables: { posts: [], post_sources: [] } });
  const origin = new URL(SUPABASE).origin;
  const gate = await installGate(page, {
    mode: 'fake', supabase: origin, site: new URL(server.base).origin, run: { calls: 0, flows: {} }, ledger: { spent: 0, runs: [] }, saveLedger: async () => {}, secrets: [],
    fake: { fns: {}, slowMs: 0, madeIds: () => [] },
  });
  const rec = { requests: [] };
  gate.setFlow('c', rec);
  await page.goto(`${server.base}/admin/login/`);
  const wsUrl = `${origin.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=k&vsn=1.0.0`;
  // 열린 뒤 닫히는지(서버에 이었으면 메시지가 오거나 연결 오류) — 닫힘 번호 · 받은 메시지 수
  const probe = (u) =>
    new Promise((res) => {
      const ws = new WebSocket(u);
      let got = 0;
      ws.onmessage = () => (got += 1);
      ws.onclose = (e) => res({ code: e.code, got });
      setTimeout(() => res({ code: -1, got }), 5000);
    });
  const own = await page.evaluate(probe, wsUrl);
  const [pop] = await Promise.all([context.waitForEvent('page'), page.evaluate((u) => void window.open(u), `${server.base}/admin/login/`)]);
  await pop.waitForLoadState();
  const inPop = await pop.evaluate(probe, wsUrl);
  const inWorker = await page.evaluate(
    (u) =>
      new Promise((res) => {
        const src = `const ws = new WebSocket(${JSON.stringify(u)}); let got = 0; ws.onmessage = () => (got += 1); ws.onclose = (e) => postMessage({ code: e.code, got }); setTimeout(() => postMessage({ code: -1, got }), 5000);`;
        const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
        w.onmessage = (e) => res(e.data);
      }),
    wsUrl,
  );
  for (const [where, r] of [['연 쪽', own], ['새 창', inPop], ['워커', inWorker]]) assert.deepEqual(r, { code: 1008, got: 0 }, `${where} 웹소켓: ${JSON.stringify(r)}`);
  // 연 쪽 · 새 창은 routeWebSocket, 워커는 워커 첫 줄의 대역(routeWebSocket 이 워커를 보지 못한다)
  const ws = gate.state.blocked.filter((b) => /^c: (워커 )?웹소켓 운영 서버 \/realtime\/v1\/websocket$/.test(b));
  assert.deepEqual(ws.map((b) => b.startsWith('c: 워커')).sort(), [false, false, true], JSON.stringify(gate.state.blocked));
  const rows = rec.requests.filter((r) => r.name === 'WS /realtime/v1/websocket');
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => /^막음 — (워커 )?웹소켓 운영 서버 \/realtime\/v1\/websocket$/.test(r.note) && r.end && r.ms === 0), JSON.stringify(rows));
  // 기록에 apikey 등 주소 뒤 값을 남기지 않는다
  assert.ok(!JSON.stringify([gate.state.blocked, rows]).includes('apikey'));
  await context.close();
});

test('문지기 웹소켓: WebSocketStream(연 쪽 · 워커) · 워커 안에서 만든 워커(보통 · 모듈)의 웹소켓도 서버에 잇지 않고 막고 기록한다(PR 331 채점 −1)', async () => {
  const { installGate } = await import('./gate.mjs');
  const { MANAGER, mock, supabaseRef } = await import('../../src/lib/admin/__tests__/mock.mjs');
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await mock(page, await supabaseRef(), { admin: MANAGER, tables: { posts: [], post_sources: [] } });
  const origin = new URL(SUPABASE).origin;
  const gate = await installGate(page, {
    mode: 'fake', supabase: origin, site: new URL(server.base).origin, run: { calls: 0, flows: {} }, ledger: { spent: 0, runs: [] }, saveLedger: async () => {}, secrets: [],
    fake: { fns: {}, slowMs: 0, madeIds: () => [] },
  });
  const rec = { requests: [] };
  gate.setFlow('c', rec);
  await page.goto(`${server.base}/admin/login/`);
  const wsUrl = `${origin.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=k&vsn=1.0.0`;
  // 쪽 · 워커 어디서나 같은 시험 글: ws = WebSocket 닫힘 번호 · 받은 메시지 수, stream = WebSocketStream opened 가 거절되는지(이 브라우저에 없으면 'none')
  const probeSrc = `const probe = (u) => Promise.all([
    new Promise((res) => { const ws = new WebSocket(u); let got = 0; ws.onmessage = () => (got += 1); ws.onclose = (e) => res({ code: e.code, got }); setTimeout(() => res({ code: -1, got }), 5000); }),
    typeof WebSocketStream === 'undefined' ? 'none' : new Promise((res) => { const s = new WebSocketStream(u); s.opened.then(() => res('opened'), () => res('refused')); setTimeout(() => res('timeout'), 5000); }),
  ]).then(([ws, stream]) => ({ ws, stream }));`;
  const own = await page.evaluate(([src, u]) => (0, eval)(`${src}; probe`)(u), [probeSrc, wsUrl]);
  // 워커 안 워커: 바깥 워커가 안쪽 워커(보통 · 모듈)를 만들고 안쪽 결과를 그대로 넘긴다
  const nested = await page.evaluate(
    ([src, u]) =>
      new Promise((res) => {
        const inner = `${src}; probe(${JSON.stringify(u)}).then((r) => postMessage(r));`;
        const outer = `${src}
          const blob = URL.createObjectURL(new Blob([${JSON.stringify(inner)}], { type: 'text/javascript' }));
          const run = (opts) => new Promise((r) => { const w = new Worker(blob, opts); w.onmessage = (e) => r(e.data); w.onerror = (e) => r({ error: String(e.message || 'worker error') }); });
          Promise.all([probe(${JSON.stringify(u)}), run(undefined), run({ type: 'module' })]).then(([self1, classic, module]) => postMessage({ self1, classic, module }));`;
        const w = new Worker(URL.createObjectURL(new Blob([outer], { type: 'text/javascript' })));
        w.onmessage = (e) => res(e.data);
        w.onerror = (e) => res({ error: String(e.message || 'worker error') });
      }),
    [probeSrc, wsUrl],
  );
  assert.equal(own.stream, 'refused', `연 쪽 WebSocketStream: ${JSON.stringify(own)}`);
  for (const [where, r] of [['워커', nested.self1], ['워커 안 워커', nested.classic], ['워커 안 모듈 워커', nested.module]]) {
    assert.deepEqual(r, { ws: { code: 1008, got: 0 }, stream: 'refused' }, `${where}: ${JSON.stringify(nested)}`);
  }
  // 연 쪽 WebSocket 은 routeWebSocket(앞 시험), 나머지는 대역이 알림 길로 — 종류 · 자리를 나눠 적는다
  const got = gate.state.blocked.filter((b) => /^c: (워커 )?웹소켓(\(WebSocketStream\))? 운영 서버 \/realtime\/v1\/websocket$/.test(b)).sort();
  assert.deepEqual(got, [
    'c: 워커 웹소켓 운영 서버 /realtime/v1/websocket',
    'c: 워커 웹소켓 운영 서버 /realtime/v1/websocket',
    'c: 워커 웹소켓 운영 서버 /realtime/v1/websocket',
    'c: 워커 웹소켓(WebSocketStream) 운영 서버 /realtime/v1/websocket',
    'c: 워커 웹소켓(WebSocketStream) 운영 서버 /realtime/v1/websocket',
    'c: 워커 웹소켓(WebSocketStream) 운영 서버 /realtime/v1/websocket',
    'c: 웹소켓 운영 서버 /realtime/v1/websocket',
    'c: 웹소켓(WebSocketStream) 운영 서버 /realtime/v1/websocket',
  ], JSON.stringify(gate.state.blocked));
  const rows = rec.requests.filter((r) => r.name === 'WS /realtime/v1/websocket');
  assert.equal(rows.length, 8);
  assert.ok(!JSON.stringify([gate.state.blocked, rows]).includes('apikey'));
  await context.close();
});

test('문지기 웹소켓: 방금 붙인 iframe(about:blank)의 WebSocketStream · Worker 를 같은 틱에 바로 써도 · SharedWorker 안 웹소켓도 막고 기록한다(PR 333 채점 −1)', async () => {
  const { installGate } = await import('./gate.mjs');
  const { MANAGER, mock, supabaseRef } = await import('../../src/lib/admin/__tests__/mock.mjs');
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await mock(page, await supabaseRef(), { admin: MANAGER, tables: { posts: [], post_sources: [] } });
  const origin = new URL(SUPABASE).origin;
  const gate = await installGate(page, {
    mode: 'fake', supabase: origin, site: new URL(server.base).origin, run: { calls: 0, flows: {} }, ledger: { spent: 0, runs: [] }, saveLedger: async () => {}, secrets: [],
    fake: { fns: {}, slowMs: 0, madeIds: () => [] },
  });
  const rec = { requests: [] };
  gate.setFlow('c', rec);
  await page.goto(`${server.base}/admin/login/`);
  const wsUrl = `${origin.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=k&vsn=1.0.0`;
  const got = await page.evaluate(async (u) => {
    const wsSrc = `const ws = new WebSocket(${JSON.stringify(u)}); let got = 0; ws.onmessage = () => (got += 1); const done = (code) => { const r = { code, got }; if (!shared) postMessage(r); else for (const p of ports) p.postMessage(r); }; const shared = typeof SharedWorkerGlobalScope !== 'undefined' && self instanceof SharedWorkerGlobalScope; const ports = []; self.onconnect = (e) => { ports.push(e.ports[0]); if (ws.readyState === 3 && last) e.ports[0].postMessage(last); }; let last = null; ws.onclose = (e) => { last = { code: e.code, got }; done(e.code); }; setTimeout(() => done(-1), 5000);`;
    const blob = URL.createObjectURL(new Blob([wsSrc], { type: 'text/javascript' }));
    const stream = (W) => new Promise((res) => { const s = new W.WebSocketStream(u); s.opened.then(() => res('opened'), () => res('refused')); setTimeout(() => res('timeout'), 5000); });
    const worker = (W) => new Promise((res) => { const w = new W.Worker(blob); w.onmessage = (e) => res(e.data); w.onerror = () => res({ error: 'worker error' }); setTimeout(() => res({ code: -3 }), 7000); });
    // 1) 붙이자마자 같은 틱에 contentWindow 로
    const f1 = document.createElement('iframe');
    document.body.appendChild(f1);
    const p1 = [stream(f1.contentWindow), worker(f1.contentWindow)];
    // 2) 붙이자마자 window.frames 로(contentWindow 를 거치지 않음)
    const f2 = document.createElement('iframe');
    document.body.append(f2);
    const W2 = window.frames[window.frames.length - 1];
    const p2 = [stream(W2), worker(W2)];
    // 3) SharedWorker(포트로 답)
    const sw = new SharedWorker(blob);
    const p3 = new Promise((res) => { sw.port.onmessage = (e) => res(e.data); sw.port.start(); setTimeout(() => res({ code: -2 }), 6000); });
    const [s1, w1, s2, w2, shared] = await Promise.all([...p1, ...p2, p3]);
    return { s1, w1, s2, w2, shared };
  }, wsUrl);
  assert.deepEqual(got, { s1: 'refused', w1: { code: 1008, got: 0 }, s2: 'refused', w2: { code: 1008, got: 0 }, shared: { code: 1008, got: 0 } }, JSON.stringify(got));
  // 알림이 문지기에 닿을 때까지(SharedWorker 는 쪽을 거쳐 알린다)
  for (let i = 0; i < 40 && gate.state.blocked.length < 5; i++) await page.waitForTimeout(100);
  const list = gate.state.blocked.filter((b) => /^c: (워커 )?웹소켓(\(WebSocketStream\))? 운영 서버 \/realtime\/v1\/websocket$/.test(b)).sort();
  assert.deepEqual(list, [
    'c: 워커 웹소켓 운영 서버 /realtime/v1/websocket',
    'c: 워커 웹소켓 운영 서버 /realtime/v1/websocket',
    'c: 워커 웹소켓 운영 서버 /realtime/v1/websocket',
    'c: 웹소켓(WebSocketStream) 운영 서버 /realtime/v1/websocket',
    'c: 웹소켓(WebSocketStream) 운영 서버 /realtime/v1/websocket',
  ], JSON.stringify(gate.state.blocked));
  assert.equal(rec.requests.filter((r) => r.name === 'WS /realtime/v1/websocket').length, 5);
  await context.close();
});

test('마지막 흐름에서 화면이 먼저 끊어도 서버 답(끝 · HTTP · 걸린 시간)이 보고서에 남는다', async () => {
  // 화면이 서버 함수를 2초에 끊게(12-17 의 10초 끊김을 짧게 흉내 — 시험 문맥에만 넣는 스크립트) · 가짜 응답은 6초 뒤
  const cutting = {
    newContext: async (opts) => {
      const c = await browser.newContext(opts);
      await c.addInitScript(() => {
        const real = window.fetch;
        window.fetch = (input, init = {}) => {
          const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          if (!url.includes('/functions/v1/ai-write')) return real(input, init);
          const signal = init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(2000)]) : AbortSignal.timeout(2000);
          return real(input, { ...init, signal });
        };
      });
      return c;
    },
  };
  const run = await trial(['--only', 'c', '--slow', '6'], { name: 'cut-last', browser: cutting });
  const [c] = run.flows;
  const [ai] = aiReqs(c);
  assert.ok(typeof ai.cut === 'number' && ai.cut >= 1500 && ai.cut < 5000, `끊은 때 ${ai.cut}`);
  assert.equal(ai.status, 200, `서버 답 HTTP 가 비었다: ${JSON.stringify(ai)}`);
  assert.ok(ai.end && ai.ms >= 6000, `서버 답 끝 · 걸린 시간: ${JSON.stringify(ai)}`);
  assert.notEqual(c.outcome, '끝까지 감(임시저장)');
  const { readFile } = await import('node:fs/promises');
  const md = await readFile(path.join(SHOTS, 'cut-last', 'report.md'), 'utf8');
  assert.match(md, /\| ai-write \| [^|]+ \| 20\d\d-[^|]+ \| \d+\.\d \| 200 \| ok[^|]*화면이 \d+\.\d초에 먼저 끊음/);
});
