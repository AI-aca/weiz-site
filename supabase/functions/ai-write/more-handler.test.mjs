/**
 * 일반 공지(general_notice) · 센터 이모저모(center_misc) AI 흐름 시험(원장님 요구 2026-12-16 — "가장 적게 넣어도 · AI 는 결과가 좋아지는 곳에 ·
 * 정보가 모자라면 되묻기"): 기본 닫힘 · 권한 · 요청 칸 · 글 확인(이모저모는 틀 없는 글 + 분류) · 사진 관문 · 가리기 · 되묻기(건너뛰기) ·
 * 대표 사진 · 지어내기 막는 검사(날짜 · 숫자 · 이름 · 학교 · 점수) · 분량 지시 · 가짜 모드 · 늦은 응답(10초 넘김) · 실패 걸음.
 * 로그인 · DB · 저장소 · 제미나이는 모두 가짜(deps). 실행: node --test supabase/functions/ai-write/more-handler.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CENTER_MISC_PROMPT_VERSION, MODEL, PROMPT_VERSION, readConfig } from './config.ts';
import { FAKE_PASS_EVENT, FAKE_PASS_GENERAL } from './fake.ts';
import { aiTextCheck } from '../_shared/ai-guard.ts';
import { toneGuard, handle } from './handler.ts';
import { CENTER_MISC_LIMITS } from './look-request.ts';
import { miscFakeReply } from './misc-fake.ts';
import { MISC_FACT_RULE, MISC_SHORT_RULE, MISC_TEMPLATE_NAME, miscInstruction } from './misc-prompt.ts';
import { GENERAL_LENGTH_RULE, systemInstruction } from './prompt.ts';
import { LIVE_G2_ENDING, LIVE_G2_MEMO, LIVE_G2_REPLY } from './general-live.fixture.mjs';

const BASE = 'https://fakeproj.supabase.co/storage/v1/object/public/media/';
const uuid = (i) => `${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}`;
const url = (i, center = 'songdo') => `${BASE}${center}/posts/2026/${uuid(i)}.webp`;
const urls = (n) => Array.from({ length: n }, (_, i) => url(i + 1));
const checksFor = (list) => list.map((u) => ({ url: u, faces: 1, boxes: 0, auto: 1, none: false }));
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 7, 7]);

const OPEN = { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_open,general_notice,center_misc' };
/** 글: 11 = 이모저모(틀 없음 · 분류), 12 = 틀 없는 다른 분류, 13 = 수업 살펴보기, 14 = 일반 공지, 15 = 청라 이모저모 */
const POSTS = (photos, checks) => ({
  11: { center_id: 'songdo', template: null, category: '센터 이모저모', photo_checks: checks ?? checksFor(photos) },
  12: { center_id: 'songdo', template: null, category: '내신분석', photo_checks: checksFor(photos) },
  13: { center_id: 'songdo', template: 'class_look', category: '수업 살펴보기', photo_checks: checksFor(photos) },
  14: { center_id: 'songdo', template: 'general_notice', category: '일반 공지' },
  15: { center_id: 'cheongna', template: null, category: '센터 이모저모', photo_checks: checksFor(photos) },
});

function world(over = {}) {
  const photos = over.saved ?? urls(3);
  const w = { begins: [], finishes: [], reads: [], fetches: [], logs: [], ...over };
  const posts = POSTS(photos, over.photoChecks);
  w.deps = {
    env: over.env ?? OPEN,
    userId: async (h) => ({ 'Bearer t-songdo': 'u-songdo', 'Bearer t-owner': 'u-owner', 'Bearer t-off': 'u-off' })[h] ?? null,
    admin: async (id) => ({ 'u-songdo': { role: 'manager', center_id: 'songdo' }, 'u-owner': { role: 'owner', center_id: null }, 'u-off': { role: 'manager', center_id: 'songdo', is_active: false } })[id] ?? null,
    centerName: async (c) => ({ songdo: '송도센터', cheongna: '청라센터' })[c] ?? null,
    post: async (p) => posts[p] ?? null,
    schoolNames: async () => ['가짜중학교'],
    begin: async (args) => {
      w.begins.push(args);
      return over.beginReply ?? { data: { run_id: 91, tries_left: 2 }, error: null };
    },
    finish: async (args) => {
      w.finishes.push(args);
      return { error: null };
    },
    fetch: async (u, init) => {
      w.fetches.push({ u, body: JSON.parse(init.body) });
      return over.live ? over.live(JSON.parse(init.body)) : { status: 500, text: async () => '' };
    },
    now: over.now ?? (() => 0),
    sleep: async () => {},
    log: (c) => w.logs.push(c),
    mediaBase: BASE,
    photo: async (path) => {
      w.reads.push(path);
      return WEBP;
    },
  };
  return w;
}

const call = (w, body, token = 'Bearer t-songdo') => handle('POST', token, async () => body, w.deps).then((r) => r.body);
const rules = (b) => (b.hits ?? []).map((h) => h.rule);
function geminiOk(obj) {
  return { status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 9 } }) };
}
const LIVE = { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' };

// ── 일반 공지 ─────────────────────────────────────────────

const gReq = (over = {}) => ({ template: 'general_notice', center_id: 'songdo', post_id: null, data: {}, memo: '[가짜] 시설 점검으로 하루 쉽니다. 전체 학부모님께 알립니다.', ...over });

test('일반 공지 · 기본 닫힘: AI_WRITE_TEMPLATES 에 general_notice 가 없으면 template_closed(기록 · 제미나이 없음), 기본 연 틀은 그대로 class_open 만', async () => {
  assert.deepEqual(readConfig({ AI_WRITE_MODE: 'fake' }).openTemplates, ['class_open']);
  for (const env of [{ AI_WRITE_MODE: 'fake' }, { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_open,event_notice,center_misc' }]) {
    const w = world({ env });
    const b = await call(w, gReq());
    assert.deepEqual([b.ok, b.reason, b.code], [false, 'off', 'template_closed']);
    assert.equal(w.begins.length + w.fetches.length, 0);
  }
});

test('일반 공지 · 권한 · 요청: 관리자만 · 비활성 403 · 자기 센터만 · 메모 필수 · 메모 1,000자 · 저장된 글은 같은 틀이어야', async () => {
  const w = world();
  assert.equal((await call(w, gReq(), 'Bearer t-x')).code, 'bad_token');
  assert.equal((await call(w, gReq(), 'Bearer t-off')).code, 'inactive_admin');
  assert.equal((await call(w, gReq({ center_id: 'cheongna' }))).code, 'not_own_center');
  assert.equal((await call(w, gReq({ center_id: null }))).code, 'not_own_center', '운영실은 통합 글 불가');
  assert.equal((await call(w, gReq({ memo: '   ' }))).code, 'general_no_memo');
  assert.equal((await call(w, gReq({ memo: 'ㄱ'.repeat(1001) }))).code, 'memo_too_long');
  assert.equal((await call(w, gReq({ post_id: 13 }))).code, 'post_mismatch');
  assert.equal(w.begins.length, 0);
  const ok = await call(w, gReq({ post_id: 14 }));
  assert.equal(ok.ok, true, JSON.stringify(ok));
  const owner = await call(w, gReq({ center_id: null }), 'Bearer t-owner');
  assert.equal(owner.ok, true, '원장님은 통합 일반 공지도');
});

test('일반 공지 · 가짜 통과: 제목 · 요약 · 본문 · 기록(틀 · 판 · 모델) — 통과 문장은 원칙 1 · 말투 걸림 0', async () => {
  const w = world();
  const b = await call(w, gReq());
  assert.equal(b.ok, true, JSON.stringify(b.hits ?? b));
  assert.equal(b.title, FAKE_PASS_GENERAL.title);
  assert.match(b.body, /\n\n/);
  assert.deepEqual([w.begins[0].p_template, w.begins[0].p_prompt_version, w.begins[0].p_model], ['general_notice', PROMPT_VERSION, MODEL]);
  assert.equal(w.finishes[0].p_outcome, 'passed');
  const draft = { title: FAKE_PASS_GENERAL.title, summary: FAKE_PASS_GENERAL.summary, body: FAKE_PASS_GENERAL.paragraphs.join('\n\n') };
  assert.equal(aiTextCheck(draft).passed, true);
  assert.deepEqual(toneGuard(draft), { blocks: [], warns: [] });
});

test('일반 공지 · 지시: 틀 설명 · 날짜 시간은 알림 상자 · 지어내지 않음 · 읽기 쉬운 분량, 자료는 메모만(칸 값을 받지 않음)', async () => {
  const w = world({ env: LIVE, live: () => geminiOk(FAKE_PASS_GENERAL) });
  const b = await call(w, gReq({ data: { start_date: '2026-12-24', place: '본관' } }));
  assert.equal(b.ok, true);
  const sent = w.fetches[0].body;
  const sys = sent.system_instruction.parts[0].text;
  assert.equal(sys, systemInstruction('general_notice'));
  assert.ok(sys.includes('틀은 일반 공지다'));
  assert.ok(sys.includes('알림 한눈에'));
  assert.ok(sys.includes(GENERAL_LENGTH_RULE));
  assert.match(sys, /메모에 없는 일정 · 비용 · 혜택 · 이유를 지어내지 않는다/);
  const data = JSON.parse(sent.contents[0].parts[0].text.split('\n')[1]);
  assert.deepEqual(Object.keys(data), ['틀', '센터', '메모']);
  assert.equal(data['틀'], '일반 공지');
  assert.equal(JSON.stringify(data).includes('2026-12-24'), false, '칸 값(날짜)은 AI 에 보내지 않는다');
});

test('일반 공지 · 가리기 · 이름 물음: 메모의 전화 · 학생 이름은 가려 보내고 기록에도 없다, 답 없는 이름 의심이면 AI 를 부르지 않는다', async () => {
  const w = world({ env: LIVE, live: () => geminiOk(FAKE_PASS_GENERAL) });
  await call(w, gReq({ memo: '김가짜 학생 학부모님 문의 010-1234-5678 로 연락' }));
  const text = w.fetches[0].body.contents[0].parts[0].text;
  assert.equal(text.includes('010-1234-5678'), false);
  assert.equal(text.includes('김가짜'), false);
  assert.equal(JSON.stringify([w.begins, w.finishes]).includes('김가짜'), false);
  const w2 = world();
  const ask = await call(w2, gReq({ memo: '민준이가 다음 주에 발표합니다' }));
  assert.deepEqual([ask.ok, ask.reason, ask.code], [false, 'confirm', 'name_confirm']);
  assert.equal(w2.begins.length, 0);
});

test('일반 공지 · 지어내기 막는 검사: 입력에 없는 날짜 · 숫자 · 요일 · 학교 → 불합격(rejected), 지시를 따른 척한 글도 불합격', async () => {
  for (const mark of ['[가짜:불합격]', '[가짜:지시따름]']) {
    const w = world();
    const b = await call(w, gReq({ memo: `${mark} 휴원 안내` }));
    assert.deepEqual([b.ok, b.reason], [false, 'rejected'], mark);
    assert.ok(b.hits.length > 0);
    assert.equal(w.finishes[0].p_outcome, 'rejected');
  }
  const w = world();
  const b = await call(w, gReq({ memo: '[가짜:불합격] 3월 개강' }));
  const r = rules(b);
  for (const want of ['digit', 'day_time', 'school']) assert.ok(r.includes(want), `${want} 없음: ${r.join(',')}`);
});

test('일반 공지 · 실패 걸음: 키 · 결제 · 한도 · 느림 · 차단 · 고장 · 모양 → 실패 응답(기록 failed)', async () => {
  for (const [mark, reason] of [
    ['[가짜:키]', 'key'],
    ['[가짜:결제]', 'billing'],
    ['[가짜:한도]', 'limit_google'],
    ['[가짜:느림]', 'timeout'],
    ['[가짜:차단]', 'blocked'],
    ['[가짜:고장]', 'error'],
    ['[가짜:모양]', 'error'],
  ]) {
    const w = world();
    const b = await call(w, gReq({ memo: `${mark} 안내` }));
    assert.deepEqual([b.ok, b.reason], [false, reason], mark);
    assert.equal(w.finishes[0].p_outcome, 'failed', mark);
  }
});

test('일반 공지 · 하루 상한 · 글 1건 횟수: DB 가 거절하면 AI 를 부르지 않는다', async () => {
  const w = world({ beginReply: { data: null, error: { code: 'P0001', message: 'ai_limit_day' } } });
  const b = await call(w, gReq());
  assert.equal(b.ok, false);
  assert.equal(w.fetches.length, 0);
});

test('일반 공지 · 늦은 응답(10초 넘김): 서버는 끊지 않고 글을 돌려준다', async () => {
  const start = Date.now();
  const w = world({
    env: LIVE,
    now: () => Date.now(),
    live: async () => {
      await new Promise((r) => setTimeout(r, 10_500));
      return geminiOk(FAKE_PASS_GENERAL);
    },
  });
  const b = await call(w, gReq());
  assert.ok(Date.now() - start >= 10_000);
  assert.equal(b.ok, true);
  assert.ok(w.finishes[0].p_latency_ms >= 10_000);
});

// ── 실제 AI 응답 G2(원장님 승인 실제 시험 2026-12-22 — general-live.fixture.mjs): 공지의 흔한 맺음 "양해를 부탁드립니다"가 request_ending 에 막혔다.
//    말투 기준서(docs/19 1-4 · 2-1)는 부탁 · 안내를 "~해 주세요" 하나로 쓰고 "~부탁드립니다"를 금지 부탁 어미로 둔다 — 검사는 그대로, 공지 틀 지시에 말끝을 적었다
const blocksOf = (b) => [...new Set((b.hits ?? []).filter((h) => h.level === 'block').map((h) => h.rule))];
/** G2 의 막힌 마지막 문장만 바꾼 응답 */
function g2With(sentence) {
  const r = structuredClone(LIVE_G2_REPLY);
  const [bad] = LIVE_G2_ENDING;
  r.paragraphs = r.paragraphs.map((p) => p.replace(bad, sentence));
  assert.ok(r.paragraphs.some((p) => p.includes(sentence)), '바꿀 문장');
  return r;
}
const g2Call = (reply) => {
  const w = world({ env: LIVE, live: () => geminiOk(reply) });
  return call(w, gReq({ memo: LIVE_G2_MEMO })).then((b) => ({ w, b }));
};

test('실제 AI 응답 G2: "승강기 이용이 어려운 점 양해를 부탁드립니다." 는 그대로 막힌다(main 과 같음 — "~부탁드립니다" 예외 없음, PR 318 재채점) — 남는 막음은 말끝(request_ending) 하나', async () => {
  const { w, b } = await g2Call(LIVE_G2_REPLY);
  assert.equal(b.reason, 'rejected');
  assert.deepEqual(blocksOf(b), ['request_ending'], (b.hits ?? []).map((h) => `${h.rule}:${h.match}`).join(', '));
  assert.deepEqual(b.hits.filter((h) => h.level === 'block').map((h) => h.sentence), [LIVE_G2_ENDING[0]]);
  assert.equal(w.finishes[0].p_outcome, 'rejected');
});

test('실제 AI 응답 G2 에서 말끝만 지시대로("양해해 주세요") 바꾸면 통과(passed)', async () => {
  const { w, b } = await g2Call(g2With(LIVE_G2_ENDING[1]));
  assert.equal(b.ok, true, `${b.reason} ${(b.hits ?? []).map((h) => `${h.rule}:${h.match}`).join(', ')}`);
  assert.ok(b.body.endsWith(LIVE_G2_ENDING[1]));
  assert.equal(w.finishes[0].p_outcome, 'passed');
});

test('실제 AI 응답 G2: 원래 막던 부탁 어미는 양해 문장이어도 그대로 막힌다(~해 주시기 바랍니다 · ~하시기 바랍니다 · ~부탁합니다 · ~부탁드리겠습니다)', async () => {
  for (const s of [
    '승강기 이용이 어려운 점 양해해 주시기 바랍니다.',
    '승강기 이용이 어려운 점 양해하여 주시길 바랍니다.',
    '센터를 오르내리실 때 계단을 이용하시기 바랍니다.',
    '승강기 점검 기간에도 많은 이용 부탁드립니다.',
    '승강기 이용이 어려운 점 양해를 부탁합니다.',
    '승강기 이용이 어려운 점 양해를 부탁드리겠습니다.',
  ]) {
    const { b } = await g2Call(g2With(s));
    assert.equal(b.reason, 'rejected', s);
    assert.deepEqual(blocksOf(b), ['request_ending'], s);
  }
});

test('실제 AI 응답 G2(서버 handle): "~부탁드립니다"는 양해 · 협조여도 모두 막힌다 — 두 채점의 깨는 문장 전부(main 과 같은 결과)', async () => {
  for (const s of [
    '많은 관심과 협조 부탁드립니다.', '많은 참여와 협조 부탁드립니다.', '많은 신청과 양해 부탁드립니다.', '관심 및 협조 부탁드립니다.', '많은 양해 부탁드립니다.',
    '설명회 참석에 협조 부탁드립니다.', '겨울 특강 등록에 협조 부탁드립니다.', '많은 참가에 협조 부탁드립니다.', '친구 추천에도 협조 부탁드립니다.',
    '센터 방문에 협조 부탁드립니다.', '설명회 홍보에 협조 부탁드립니다.', '승강기 이용이 어려운 점 양해 부탁드립니다.', '승강기 점검 시간에는 계단 이용에 협조 부탁드립니다.',
  ]) {
    const { b } = await g2Call(g2With(s));
    assert.equal(b.reason, 'rejected', s);
    assert.ok(blocksOf(b).includes('request_ending'), `${s} ${blocksOf(b)}`);
  }
});

test('일반 공지(서버 handle): 반말이 틀림없는 끝("~했어 · ~했지")은 막고, 명사일 수도 있는 끝("~하자 · ~해")은 경고만(PR 318 재채점)', async () => {
  for (const s of ['어제 계단으로 다녔어.', '모두 계단으로 다녔지.']) {
    const { b } = await g2Call(g2With(s));
    assert.equal(b.reason, 'rejected', s);
    assert.ok(blocksOf(b).includes('banmal'), `${s} ${blocksOf(b)}`);
  }
  for (const s of ['모두 계단으로 다니자.', '계단을 이용해.']) {
    const { b } = await g2Call(g2With(s));
    assert.equal(b.ok, true, `${s} ${blocksOf(b)}`);
    assert.ok((b.tone_warns ?? []).some((h) => h.rule === 'banmal_maybe'), s);
  }
});

test('지시: 공지 틀(일반 공지 · 설명회·간담회)에 양해 · 부탁 말끝 — "~해 주세요"(양해도 "양해해 주세요", PR 307 과 같은 한 줄), "~부탁드립니다 · ~해 주시기 바랍니다"로 끝내지 않는다, 지시 판 2026-12-22-d', () => {
  assert.equal(PROMPT_VERSION, 'ai-write-2026-12-23-b');
  for (const t of ['general_notice', 'event_notice']) {
    const sys = systemInstruction(t);
    assert.match(sys, /양해나 부탁을 구하는 문장은 "~해 주세요"/, `${t}: 말끝 지시 없음`);
    for (const want of ['양해해 주세요', '"양해를 부탁드립니다"', '~부탁드립니다', '~해 주시기 바랍니다', '~하시기 바랍니다']) assert.ok(sys.includes(want), `${t}: ${want}`);
  }
  assert.deepEqual(toneGuard({ title: '', summary: '', body: LIVE_G2_ENDING[0] }).blocks.map((h) => h.rule), ['request_ending'], '양해를 부탁드립니다는 막힘');
  // 지시가 권하는 말끝은 검사(말투 기준서)를 통과한다
  assert.deepEqual(toneGuard({ title: '', summary: '', body: LIVE_G2_ENDING[1] }).blocks, []);
});

test('지시: 공지 갈래 말투(docs/19 0절 "공지는 1번") — 다섯 공지 틀 · 입시정보 모두 부드러운 합니다체 · 까닭 잇기 · 같은 말끝 세 번 금지, 말투 예(오른쪽)는 공지 검사 통과', () => {
  for (const t of ['class_open', 'event_notice', 'general_notice', 'admission_info']) {
    const sys = systemInstruction(t);
    for (const want of ['부드러운 합니다체', '~해서 · ~하니 · ~니까', '~해 주시면 좋습니다', '같은 말끝을 세 문장 잇달아 쓰지 않고', '해요체(~해요 · ~예요)', '자료에 없으면 쓰지 않는다']) assert.ok(sys.includes(want), `${t}: ${want}`);
    assert.ok(!sys.includes('짧은 문장을 쓴다. 담백하고 정확하게 쓴다'), `${t}: 옛 문체 줄`);
    const goods = [...sys.matchAll(/→ "([^"]+)"/g)].map((m) => m[1]);
    assert.ok(goods.length >= 2, `${t}: 예문 ${goods.length}`);
    for (const g of goods) assert.deepEqual(toneGuard({ title: '', summary: '', body: g }, 'notice').blocks, [], `${t}: ${g}`);
    // 예문을 그대로 따라 써도 AI 문장 검사(숫자 · 한글 수 · 학교 · 때)에 걸리지 않는다(처음 판의 "한 번 더"는 korean_number 에 걸렸다)
    for (const g of goods) assert.deepEqual(aiTextCheck({ title: '제목', summary: '요약입니다.', body: g }, {}).hits.filter((h) => h.level === 'block'), [], `${t}: ${g}`);
  }
  // 원장님이 고른 1번 예문 두 문장이 지시에 그대로 있다
  const gen = systemInstruction('event_notice');
  for (const s of ['좌석이 넉넉하지 않아 미리 예약해 주시면 좋습니다.', '주차 공간이 넓지 않으니 대중교통으로 오시면 편합니다.']) assert.ok(gen.includes(s), s);
});

test('지시: 센터 이야기 갈래 말투(docs/19 0절 "센터 이야기는 2번") — 사진 세 틀 모두 해요체 · 합니다체와 섞지 않음, 말투 예(오른쪽)는 이야기 검사 통과 · 공지 검사면 해요체 걸림', () => {
  for (const [name, sys] of [['이모저모', miscInstruction('first')], ['이모저모 답', miscInstruction('answers')]]) {
    for (const want of ['다정한 해요체', '~했어요 · ~있어요 · ~예요 · ~이에요', '한 글에서 섞지 않는다', '~해 보세요']) assert.ok(sys.includes(want), `${name}: ${want}`);
    assert.ok(!sys.includes('합니다체(~했습니다 · ~입니다)로 끝낸다'), `${name}: 옛 문체 줄`);
    const goods = [...sys.matchAll(/→ "([^"]+)"/g)].map((m) => m[1]);
    assert.ok(goods.length >= 3, `${name}: 예문 ${goods.length}`);
    for (const g of goods) {
      assert.deepEqual(toneGuard({ title: '', summary: '', body: g }, 'story').blocks, [], `${name}: ${g}`);
      assert.ok(toneGuard({ title: '', summary: '', body: g }, 'notice').blocks.some((h) => h.rule === 'haeyo'), `${name}: 공지면 걸림 ${g}`);
      assert.deepEqual(aiTextCheck({ title: '제목', summary: '요약입니다.', body: g }, {}).hits.filter((h) => h.level === 'block'), [], `${name}: ${g}`);
    }
  }
  assert.equal(CENTER_MISC_PROMPT_VERSION, 'ai-write-center-misc-2026-12-22-b');
});

// ── 센터 이모저모 ─────────────────────────────────────────

const mReq = (over = {}, data = {}) => ({
  template: 'center_misc',
  center_id: 'songdo',
  post_id: 11,
  step: 'first',
  memo: '',
  ...over,
  data: { line: '[가짜] 겨울맞이 교실 꾸미기', photos: urls(3), ...data },
});

test('이모저모 · 기본 닫힘: AI_WRITE_TEMPLATES 에 center_misc 가 없으면 template_closed — 사진 읽기 · 기록 없음', async () => {
  for (const env of [{ AI_WRITE_MODE: 'fake' }, { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_look,study_note,general_notice' }]) {
    const w = world({ env });
    const b = await call(w, mReq());
    assert.deepEqual([b.ok, b.reason, b.code], [false, 'off', 'template_closed']);
    assert.equal(w.reads.length + w.begins.length + w.fetches.length, 0);
  }
});

test('이모저모 · 글 확인 · 요청 칸: 센터 글만 · 저장한 글만 · 틀 없는 "센터 이모저모" 글만 · 한 줄 필수(60자) · 사진 1~8장 · 다른 센터 불가', async () => {
  const w = world();
  assert.equal((await call(w, mReq({ center_id: null }), 'Bearer t-owner')).code, 'misc_center_only');
  assert.equal((await call(w, mReq({ post_id: null }))).code, 'look_post_required');
  assert.equal((await call(w, mReq({ post_id: 12 }))).code, 'post_mismatch', '틀 없는 다른 분류 글');
  assert.equal((await call(w, mReq({ post_id: 13 }))).code, 'post_mismatch', '수업 살펴보기 글');
  assert.equal((await call(w, mReq({ post_id: 15 }))).code, 'post_mismatch', '센터가 다른 글');
  assert.equal((await call(w, mReq({ center_id: 'cheongna', post_id: 15 }))).code, 'not_own_center');
  assert.equal((await call(w, mReq({}, { line: '  ' }))).code, 'misc_no_line');
  assert.equal((await call(w, mReq({}, { line: 'ㄱ'.repeat(61) }))).code, 'misc_line_too_long');
  assert.equal((await call(w, mReq({}, { photos: [] }))).code, 'misc_no_photos');
  assert.equal((await call(w, mReq({}, { photos: urls(9) }))).code, 'misc_too_many_photos');
  assert.equal(w.reads.length + w.begins.length, 0);
});

test('이모저모 · 사진 관문: 가림 기록이 없는 사진이 하나라도 있으면 전체 거절 · 다른 센터 폴더 사진 거절', async () => {
  const w = world({ photoChecks: checksFor(urls(2)) });
  const b = await call(w, mReq());
  assert.deepEqual([b.reason, b.code], ['input', 'look_photo_unchecked']);
  const w2 = world();
  const other = await call(w2, mReq({}, { photos: [url(1, 'cheongna')] }));
  assert.equal(other.code, 'look_photo_url');
  assert.deepEqual([w.reads.length + w2.reads.length, w.begins.length + w2.begins.length], [0, 0]);
});

test('이모저모 · 가짜 호출 1: 가린 사진만 읽어 짧은 글(통과) — 기록(틀 · 판) · 대표 사진 · [참고] 없음 · 주소 · 바이트 기록 없음', async () => {
  const w = world();
  const b = await call(w, mReq());
  assert.equal(b.ok, true, JSON.stringify(b.hits));
  assert.equal(b.kind, 'draft');
  assert.deepEqual(w.reads, urls(3).map((u) => u.slice(BASE.length)));
  assert.deepEqual([w.begins[0].p_template, w.begins[0].p_prompt_version, w.begins[0].p_post_id], ['center_misc', CENTER_MISC_PROMPT_VERSION, 11]);
  assert.equal(b.concept, null);
  assert.equal(b.cover_index, 2, '사진 2장 이상이면 가짜 대표 사진 2');
  assert.match(b.body, /^\S.*\n\n\[이미지 1\]\n/su);
  const len = [...b.body.replace(/\[이미지[^\]]*\]\n?/g, '')].length;
  assert.ok(len <= CENTER_MISC_LIMITS.bodyWantMax, `본문이 길다(${len}자)`);
  const logged = JSON.stringify([w.begins, w.finishes]);
  assert.equal(logged.includes('supabase.co'), false);
  assert.equal(logged.includes('UklGR'), false);
});

test('이모저모 · 지시 · 자료: 틀 이름 · 지어내기 막는 규칙 · 짧은 글 · 모자라면 되묻기, 사진 조각은 호출 1 에만, 자료에 사진 주소 없음', async () => {
  const w = world({ env: LIVE, live: () => geminiOk(miscFakeReply({ step: 'first', photoCount: 3, m: ['m1', 'm2'], p: [], a: [], memo: '' })) });
  const b = await call(w, mReq({ memo: '[가짜] 색종이로 창문을 꾸몄습니다' }));
  assert.equal(b.ok, true, JSON.stringify(b.hits));
  const sent = w.fetches[0].body;
  const sys = sent.system_instruction.parts[0].text;
  assert.equal(sys, miscInstruction('first'));
  assert.ok(sys.includes(MISC_FACT_RULE));
  assert.ok(sys.includes(MISC_SHORT_RULE));
  assert.match(sys, /지어내야만 쓸 수 있으면 draft 를 빼고 questions/);
  assert.match(sys, new RegExp(`${CENTER_MISC_LIMITS.bodyWantMin}~${CENTER_MISC_LIMITS.bodyWantMax}자`));
  const data = JSON.parse(sent.contents[0].parts[0].text.split('\n')[1]);
  assert.equal(data['틀'], MISC_TEMPLATE_NAME);
  assert.deepEqual(data['선생님 글'].map((x) => x['번호']), ['m1', 'm2'], '한 줄 → 메모 줄');
  assert.equal(JSON.stringify(data).includes('supabase.co'), false);
  assert.equal(sent.contents[0].parts.filter((p) => p.inline_data).length, 3);
  assert.ok(!('concept' in sent.generationConfig.responseJsonSchema.properties.draft.properties));
});

test('이모저모 · 가리기: 한 줄 · 메모의 학생 이름 · 전화는 AI 자료 · 기록 전에 가린다', async () => {
  const w = world({ env: LIVE, live: () => geminiOk(miscFakeReply({ step: 'first', photoCount: 3, m: ['m1'], p: [], a: [], memo: '' })) });
  await call(w, mReq({ memo: '문의 010-1234-5678' }, { line: '김가짜 학생이 교실을 꾸몄습니다' }));
  const text = w.fetches[0].body.contents[0].parts[0].text;
  assert.equal(text.includes('010-1234-5678'), false);
  assert.equal(text.includes('김가짜'), false);
  assert.equal(JSON.stringify(w.begins).includes('김가짜'), false);
});

test('이모저모 · 되묻기: 호출 1 은 물음(글 없음) → 답 걸음은 답(a1)을 근거로 쓴 글, 모두 건너뛰면 짧은 글(short)', async () => {
  const w = world();
  const q = await call(w, mReq({ memo: '[가짜:되묻기]' }));
  assert.equal(q.kind, 'questions');
  assert.equal(q.questions.length, 2);
  const facts = q.facts;
  const answered = await call(w, mReq({ step: 'answers', memo: '[가짜:되묻기]' }, { facts, answers: [{ id: 'q1', question: q.questions[0].text, answer: '계절 맞이 교실 꾸미기' }, { id: 'q2', question: q.questions[1].text, answer: null }] }));
  assert.equal(answered.ok, true, JSON.stringify(answered.hits));
  assert.ok(answered.evidence.some((e) => e.from.includes('a1')));
  const skipped = await call(w, mReq({ step: 'answers', memo: '[가짜:되묻기]' }, { facts, answers: q.questions.map((x) => ({ id: x.id, question: x.text, answer: null })) }));
  assert.equal(skipped.ok, true, JSON.stringify(skipped.hits));
  assert.equal(skipped.short, true);
});

test('이모저모 · 지어내기 막는 검사: 날짜 · 숫자 · 이름 · 학교 · 점수 · 느낌표 → 걸림(rejected), 근거 없는 문장 · 없는 번호 → 걸림', async () => {
  const w = world();
  const mixed = await call(w, mReq({ memo: '[가짜:섞임]' }));
  assert.equal(mixed.reason, 'rejected', JSON.stringify(mixed));
  const r = rules(mixed);
  for (const want of ['note_score', 'look_voice', 'digit']) assert.ok(r.includes(want), `${want} 없음: ${r.join(',')}`);
  assert.ok(r.includes('note_school') || r.includes('school'), `학교 걸림 없음: ${r.join(',')}`);
  assert.ok(r.includes('person_name') || r.includes('name_suspect'), `이름 걸림 없음: ${r.join(',')}`);
  const why = mixed.hits.find((h) => h.rule === 'note_score').why;
  assert.equal(why.includes('노트'), false, `이모저모 안내에 노트 말이 없다: ${why}`);
  const noEvidence = await call(w, mReq({ memo: '[가짜:근거없음]' }));
  assert.equal(noEvidence.reason, 'rejected');
  assert.ok(rules(noEvidence).includes('evidence_missing'));
  assert.ok(rules(noEvidence).includes('evidence_unknown'));
});

test('이모저모 · 늦은 응답(10초 넘김): 서버는 끊지 않고 글을 돌려준다 · 기록에 걸린 시간', async () => {
  const start = Date.now();
  const w = world({
    env: LIVE,
    now: () => Date.now(),
    live: async () => {
      await new Promise((r) => setTimeout(r, 10_500));
      return geminiOk(miscFakeReply({ step: 'first', photoCount: 3, m: ['m1'], p: [], a: [], memo: '' }));
    },
  });
  const b = await call(w, mReq());
  assert.ok(Date.now() - start >= 10_000);
  assert.equal(b.ok, true, JSON.stringify(b.hits));
  assert.ok(w.finishes[0].p_latency_ms >= 10_000);
});

test('이모저모 · 실패 걸음: 한도 · 고장 · 모양 · 차단 → 실패 응답(기록 failed, 남은 횟수 그대로)', async () => {
  for (const [mark, reason] of [
    ['[가짜:한도]', 'limit_google'],
    ['[가짜:고장]', 'error'],
    ['[가짜:모양]', 'error'],
    ['[가짜:차단]', 'blocked'],
  ]) {
    const w = world();
    const b = await call(w, mReq({ memo: mark }));
    assert.deepEqual([b.ok, b.reason], [false, reason], mark);
    assert.equal(b.tries_left, 2);
    assert.equal(w.finishes[0].p_outcome, 'failed', mark);
  }
});

test('index.ts: 글 확인에서 분류(category)를 읽고, 앞선 물음 기록에 center_misc 를 넣는다', () => {
  const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  assert.match(src, /select\('center_id,template,category,photo_checks:template_data->photo_checks'\)/);
  assert.match(src, /\.in\('template', \['class_look', 'study_note', 'center_misc'\]\)/);
});

// ── 지어낸 사실 · 실적 표현(PR 310 채점 감점 — 숫자 없는 사실 · "서울대 진학생 배출") ─────────────

test('일반 공지 · 사실 검사: 메모에 없는 참가비 · 장소 · 셔틀은 unsupported_fact, "서울대 진학생 배출" · "수상자"는 result_claim 으로 막고, 메모에 있으면 통과', async () => {
  const withLine = (line) => ({ ...FAKE_PASS_GENERAL, paragraphs: [...FAKE_PASS_GENERAL.paragraphs, line] });
  const run = async (line, memo) => {
    const w = world({ env: LIVE, live: () => geminiOk(withLine(line)) });
    const b = await call(w, gReq(memo ? { memo } : {}));
    return { w, b };
  };
  for (const [line, ...words] of [
    ['보강 참가비는 따로 받지 않습니다.', '참가비'],
    ['보강은 강당에서 이어 갑니다.', '강당'],
    ['보강 날에는 셔틀버스를 운행합니다.', '셔틀', '버스'],
    ['보강은 선착순으로 받습니다.', '선착순'],
  ]) {
    const { w, b } = await run(line);
    assert.equal(b.reason, 'rejected', line);
    assert.deepEqual(
      b.hits.filter((h) => h.rule === 'unsupported_fact').map((h) => [h.field, h.match, h.level, h.sentence]),
      words.map((word) => ['body', word, 'block', line]),
    );
    assert.equal(w.finishes[0].p_outcome, 'rejected');
  }
  const ok = await run('보강 참가비는 따로 받지 않습니다.', '[가짜] 시설 점검으로 하루 쉽니다. 보강 참가비는 따로 받지 않습니다.');
  assert.equal(ok.b.ok, true, JSON.stringify(ok.b.hits));
  for (const [line, word] of [
    ['우리 센터는 서울대 진학생을 꾸준히 배출했습니다.', '서울대'],
    ['지난해 경시대회 수상자가 나왔습니다.', '수상자'],
    ['많은 학생을 배출한 센터입니다.', '학생을 배출'],
  ]) {
    const { b } = await run(line);
    assert.equal(b.reason, 'rejected', line);
    assert.ok(b.hits.some((h) => h.rule === 'result_claim' && h.match.startsWith(word.slice(0, 2))), `${line} ${JSON.stringify(b.hits)}`);
  }
  // 과학 낱말 "배출"은 사람 낱말이 앞에 없으면 실적이 아니다
  const sci = await run('환기로 이산화탄소를 배출합니다.');
  assert.equal(sci.b.ok, true, JSON.stringify(sci.b.hits));
});

test('이모저모 · 사실 검사: 근거 줄 · 메모에 없는 장소 · 비용은 look_unsupported_fact, 실적 표현은 look_results 로 막는다', async () => {
  const run = async (sentence) => {
    const reply = miscFakeReply({ step: 'first', photoCount: 3, m: ['m1'], p: [], a: [], memo: '' });
    reply.draft.steps[0].sentences[0].text = sentence;
    const w = world({ env: LIVE, live: () => geminiOk(reply) });
    return call(w, mReq({ memo: '[가짜] 색종이로 창문을 꾸몄습니다' }));
  };
  const base = await run('창문에 종이 장식을 붙여 교실을 꾸몄어요.');
  assert.equal(base.ok, true, JSON.stringify(base.hits));
  const place = await run('체육관에서 무료로 창문 장식을 만들었어요.');
  assert.equal(place.ok, false);
  assert.deepEqual(
    place.hits.filter((h) => h.rule === 'look_unsupported_fact').map((h) => h.match),
    ['무료', '체육관'],
  );
  const claim = await run('창문 장식 대회 수상자를 축하했어요.');
  assert.equal(claim.ok, false);
  assert.ok(claim.hits.some((h) => h.rule === 'look_results' && h.match === '수상자'), JSON.stringify(claim.hits));
});

// ── PR 314 채점 막는 것 1: 실적 표현은 "실적 주장"만 — 입력에 있는 대학 · 의대 낱말 · 낱말 속 조각은 막지 않는다 ─────────────

const EVENT_LIVE = { ...LIVE, AI_WRITE_TEMPLATES: 'class_open,general_notice,center_misc,event_notice' };
const eReq = (topics) => ({ template: 'event_notice', center_id: 'songdo', post_id: null, data: { kind: 'briefing', topics }, memo: '' });
const eventWith = (line) => ({ ...FAKE_PASS_EVENT, paragraphs: [...FAKE_PASS_EVENT.paragraphs, line] });

test('실적 표현 잘못 막힘 없음: 설명회 주제 "의대 입시 전략" · "서울대 수시 전형"을 옮긴 글, 일반 공지 "서울대공원" · "회의대로"는 통과', async () => {
  for (const [topics, line] of [
    [['의대 입시 전략', '수시 준비'], '의대 입시 전략과 수시 준비를 차례로 살핍니다.'],
    [['서울대 수시 전형 이해'], '서울대 수시 전형의 짜임을 살핍니다.'],
  ]) {
    const w = world({ env: EVENT_LIVE, live: () => geminiOk(eventWith(line)) });
    const b = await call(w, eReq(topics));
    assert.equal(b.ok, true, `${line} ${JSON.stringify(b.hits ?? b)}`);
  }
  for (const [memo, line] of [
    ['[가짜] 서울대공원 현장 체험학습 안내', '서울대공원으로 현장 체험을 갑니다.'],
    ['[가짜] 학부모 회의대로 자습실 운영 시간을 바꿉니다', '학부모 회의대로 자습실 운영 시간을 바꿉니다.'],
    ['[가짜] 경시대회 수상자 시상식 안내', '경시대회 수상자 시상식을 엽니다.'],
  ]) {
    const w = world({ env: LIVE, live: () => geminiOk({ ...FAKE_PASS_GENERAL, paragraphs: [...FAKE_PASS_GENERAL.paragraphs, line] }) });
    const b = await call(w, gReq({ memo }));
    assert.equal(b.ok, true, `${line} ${JSON.stringify(b.hits ?? b)}`);
  }
});

test('실적 주장 여덟 꼴은 입력에 없으면 막는다(result_claim) — 주제에 "의대"가 있어도 "의대에 간 학생"은 막음', async () => {
  for (const [line, match] of [
    ['우리 센터는 서울대 진학생을 꾸준히 배출했습니다.', '진학생'],
    ['지난해 경시대회 수상자가 나왔습니다.', '수상자'],
    ['올해도 합격생이 많았습니다.', '합격생'],
    ['많은 학생이 명문대에 진학했습니다.', '명문대'],
    ['대회에서 입상했습니다.', '입상했'],
    ['뛰어난 인재를 배출한 센터입니다.', '인재를 배출'],
    ['연세대 · 고려대에 진학했습니다.', '연세대'],
    ['수학 올림피아드에서 금상을 받았습니다.', '금상을 받'],
  ]) {
    const w = world({ env: LIVE, live: () => geminiOk({ ...FAKE_PASS_GENERAL, paragraphs: [...FAKE_PASS_GENERAL.paragraphs, line] }) });
    const b = await call(w, gReq());
    assert.equal(b.reason, 'rejected', line);
    assert.ok(b.hits.some((h) => h.rule === 'result_claim' && h.match === match && h.sentence === line), `${line} ${JSON.stringify(b.hits)}`);
  }
  const w = world({ env: EVENT_LIVE, live: () => geminiOk(eventWith('의대에 간 학생이 많습니다.')) });
  const b = await call(w, eReq(['의대 입시 전략']));
  assert.equal(b.reason, 'rejected');
  assert.ok(b.hits.some((h) => h.rule === 'result_claim' && h.match === '의대'), JSON.stringify(b.hits));
});

test('이모저모: "서울대공원에서 동물을 관찰" · "수상한 숫자를 찾아 검산"은 실적 · 사실 걸림 없이 통과, 문제 속 낱말(버스 노선 · 효과적으로)도 통과', async () => {
  for (const sentence of ['서울대공원에서 동물을 관찰했어요.', '수상한 숫자를 찾아 검산했어요.', '버스 노선도로 가장 짧은 길을 찾았어요.', '개념을 효과적으로 정리했어요.']) {
    const reply = miscFakeReply({ step: 'first', photoCount: 3, m: ['m1'], p: [], a: [], memo: '' });
    reply.draft.steps[0].sentences[0].text = sentence;
    const w = world({ env: LIVE, live: () => geminiOk(reply) });
    const b = await call(w, mReq({ memo: '[가짜] 색종이로 창문을 꾸몄습니다' }));
    assert.deepEqual(
      (b.hits ?? []).filter((h) => h.level === 'block').map((h) => `${h.rule}:${h.match}`),
      [],
      sentence,
    );
  }
});
