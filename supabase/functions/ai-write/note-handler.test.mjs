/**
 * 학습노트 및 우수일기(study_note) AI 흐름 시험(관리자 점검 1220 (가) 1): 기본 닫힘 · 센터 글 · 저장한 글 · 요청 칸(좋은 점 · 단원 · 따라 하기 · 사진 1~6장) ·
 * 수업 살펴보기와 같은 사진 관문 · 가리기 · 되묻기(건너뛰기) · 대표 사진 · 지어내기 막는 검사(근거 · 점수 · 이름 · 학교) · 가짜 모드 ·
 * 늦은 응답(10초 넘김 — 끊지 않음) · 실패 걸음(한도 · 고장 · 응답 모양).
 * 로그인 · DB · 저장소 · 제미나이는 모두 가짜(deps). 실행: node --test supabase/functions/ai-write/note-handler.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODEL, STUDY_NOTE_PROMPT_VERSION } from './config.ts';
import { handle } from './handler.ts';
import { checkLook } from './look-check.ts';
import { fitFact, fitText, maskLook, parseLookData, readFact, STUDY_NOTE_LIMITS } from './look-request.ts';
import { FAKE_LONG_HANDWRITING, noteFakeReply } from './note-fake.ts';
import { LIVE_NOTE_INPUT, LIVE_NOTE_REPLY, LIVE_NOTE_REQUEST } from './note-live.fixture.mjs';
import { LOOK_SCHEMA_FIRST, lookInstruction } from './look-prompt.ts';
import { MISC_SCHEMA_FIRST, miscInstruction } from './misc-prompt.ts';
import { NOTE_FACT_RULE, NOTE_SCHEMA_FIRST, NOTE_TEMPLATE_NAME, noteInstruction } from './note-prompt.ts';

const BASE = 'https://fakeproj.supabase.co/storage/v1/object/public/media/';
const uuid = (i) => `${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}`;
const url = (i, center = 'songdo') => `${BASE}${center}/posts/2026/${uuid(i)}.webp`;
const urls = (n) => Array.from({ length: n }, (_, i) => url(i + 1));
const checksFor = (list) => list.map((u) => ({ url: u, faces: 0, boxes: 1, auto: 0, none: false }));
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 7, 7]);

const OPEN = { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_open,class_look,study_note' };

function world(over = {}) {
  const photos = over.saved ?? urls(6);
  const w = { begins: [], finishes: [], reads: [], fetches: [], logs: [], ...over };
  w.deps = {
    env: over.env ?? OPEN,
    userId: async (h) => ({ 'Bearer t-songdo': 'u-songdo', 'Bearer t-owner': 'u-owner' })[h] ?? null,
    admin: async (id) => ({ 'u-songdo': { role: 'manager', center_id: 'songdo' }, 'u-owner': { role: 'owner', center_id: null } })[id] ?? null,
    centerName: async (c) => ({ songdo: '송도센터', cheongna: '청라센터' })[c] ?? null,
    post: async (p) => (p === 7 ? { center_id: 'songdo', template: 'study_note', photo_checks: 'photoChecks' in over ? over.photoChecks : checksFor(photos) } : p === 5 ? { center_id: 'songdo', template: 'class_look', photo_checks: checksFor(photos) } : null),
    schoolNames: async () => ['가짜중학교'],
    begin: async (args) => {
      w.begins.push(args);
      return { data: { run_id: 88, tries_left: 2 }, error: null };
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

const req = (over = {}, data = {}) => ({
  template: 'study_note',
  center_id: 'songdo',
  post_id: 7,
  step: 'first',
  memo: '',
  ...over,
  data: { strength: '[가짜] 개념마다 색을 나눠 한눈에 보입니다', subject: '과학', unit: '[가짜] 물질의 상태', practice: [], photos: urls(2), ...data },
});
const call = (w, body, token = 'Bearer t-songdo') => handle('POST', token, async () => body, w.deps).then((r) => r.body);
const rules = (b) => (b.hits ?? []).map((h) => h.rule);
function geminiOk(obj) {
  return { status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 9 } }) };
}

test('기본 닫힘: AI_WRITE_TEMPLATES 에 study_note 가 없으면 template_closed(수업 살펴보기를 열어도) — 사진 읽기 · 기록 없음', async () => {
  for (const env of [{ AI_WRITE_MODE: 'fake' }, { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_open,class_look' }]) {
    const w = world({ env });
    const b = await call(w, req());
    assert.deepEqual([b.ok, b.reason, b.code], [false, 'off', 'template_closed']);
    assert.equal(w.reads.length + w.begins.length + w.fetches.length, 0);
  }
  assert.equal((await call(world({ env: { AI_WRITE_TEMPLATES: 'study_note' } }), req())).reason, 'off', '동작 방식이 off 면 닫힘');
});

test('글 확인 · 요청 칸: 센터 글만 · 저장한 글만 · 같은 틀 글 · 좋은 점 필수 · 사진 1~6장 · 따라 하기 4줄', async () => {
  const w = world();
  assert.equal((await call(w, req({ center_id: null }), 'Bearer t-owner')).code, 'note_center_only');
  assert.equal((await call(w, req({ post_id: null }))).code, 'look_post_required');
  assert.equal((await call(w, req({ post_id: 5 }))).code, 'post_mismatch', '수업 살펴보기 글 번호로 학습노트를 부를 수 없다');
  assert.equal((await call(w, req({}, { strength: '  ' }))).code, 'note_no_strength');
  assert.equal((await call(w, req({}, { strength: 'ㄱ'.repeat(61) }))).code, 'note_strength_too_long');
  assert.equal((await call(w, req({}, { unit: 'ㄱ'.repeat(41) }))).code, 'note_unit_too_long');
  assert.equal((await call(w, req({}, { practice: ['a', 'b', 'c', 'd', 'e'] }))).code, 'note_too_many_practice');
  assert.equal((await call(w, req({}, { photos: [] }))).code, 'note_no_photos');
  assert.equal((await call(w, req({}, { photos: urls(7) }))).code, 'note_too_many_photos');
  assert.equal(w.reads.length + w.begins.length, 0);
});

test('사진 관문: 가림 기록이 없는 노트 사진이 하나라도 있으면 전체 거절(수업 살펴보기와 같은 관문)', async () => {
  const w = world({ photoChecks: checksFor(urls(1)) });
  const b = await call(w, req({}, { photos: urls(2) }));
  assert.deepEqual([b.reason, b.code], ['input', 'look_photo_unchecked']);
  assert.deepEqual([w.reads.length, w.begins.length, w.fetches.length], [0, 0, 0]);
});

test('가짜 모드 호출 1: 가린 노트 사진만 붙여 글(통과) — 학습노트 지시 · 기록(틀 · 판) · 대표 사진 · [참고] 없음 · 짧은 글 · 주소 · 바이트 기록 없음', async () => {
  const w = world();
  const b = await call(w, req());
  assert.equal(b.ok, true, JSON.stringify(b.hits));
  assert.equal(b.kind, 'draft');
  assert.deepEqual(w.reads, urls(2).map((u) => u.slice(BASE.length)));
  const begin = w.begins[0];
  assert.deepEqual([begin.p_template, begin.p_prompt_version, begin.p_model, begin.p_post_id], ['study_note', STUDY_NOTE_PROMPT_VERSION, MODEL, 7]);
  assert.equal(b.concept, null, '학습노트는 [참고] 개념 상자가 없다');
  assert.equal(b.cover_index, 2, '사진 2장 이상이면 가짜 대표 사진 2');
  assert.match(b.body, /^\S.*\n\n\[이미지 1 2\]\n/su, '도입 → [이미지 n] 묶음 → 설명');
  const len = [...b.body.replace(/\[이미지[^\]]*\]\n?/g, '')].length;
  assert.ok(len <= STUDY_NOTE_LIMITS.bodyWantMax + 40, `본문이 길다(${len}자)`);
  const logged = JSON.stringify([w.begins, w.finishes]);
  assert.equal(logged.includes('supabase.co'), false, '사진 주소가 기록에 없다');
  assert.equal(logged.includes('UklGR'), false, '사진 바이트가 기록에 없다');
});

test('지시 · 자료: 학습노트 틀 이름 · 지어내기 막는 규칙(노트에 없는 내용 · 점수 · 학생 정보) · 사진 속 이름 · 학교 옮기지 않음 · 짧은 글, 사진 조각은 호출 1 에만', async () => {
  const w = world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk(noteFakeReply({ step: 'first', photoCount: 2, m: ['m1', 'm2'], p: [], a: [], memo: '' })) });
  const b = await call(w, req({ memo: '[가짜] 집에서는 단원마다 표를 만들어 보기' }));
  assert.equal(b.ok, true, JSON.stringify(b.hits));
  const sent = w.fetches[0].body;
  const sys = sent.system_instruction.parts[0].text;
  assert.ok(sys.includes(NOTE_FACT_RULE));
  assert.match(sys, /사진 속 이름 · 학교 · 반 이름 · 점수는 읽어도 옮기지 않는다/);
  assert.match(sys, /글은 길지 않게 쓴다/);
  assert.equal(sys, noteInstruction('first'));
  const data = JSON.parse(sent.contents[0].parts[0].text.split('\n')[1]);
  assert.equal(data['틀'], NOTE_TEMPLATE_NAME);
  assert.deepEqual(data['선생님 글'].map((x) => x['번호']), ['m1', 'm2', 'm3'], '좋은 점 → 단원 → 메모 줄');
  assert.equal(JSON.stringify(data).includes('supabase.co'), false, '사진 주소를 AI 자료에 넣지 않는다');
  assert.equal(sent.contents[0].parts.filter((p) => p.inline_data).length, 2);
  assert.ok(!('concept' in sent.generationConfig.responseJsonSchema.properties.draft.properties), '응답 모양에 [참고] 없음');
});

test('가리기: 좋은 점 · 메모의 학생 이름 · 전화는 AI 자료 · 기록 전에 가린다', async () => {
  const w = world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk(noteFakeReply({ step: 'first', photoCount: 2, m: ['m1'], p: [], a: [], memo: '' })) });
  await call(w, req({ memo: '문의 010-1234-5678' }, { strength: '김가짜 학생이 개념마다 색을 나눴습니다' }));
  const text = w.fetches[0].body.contents[0].parts[0].text;
  assert.equal(text.includes('010-1234-5678'), false);
  assert.equal(text.includes('김가짜'), false, '이름이 AI 자료에 남음');
  assert.equal(JSON.stringify(w.begins).includes('김가짜'), false, '이름이 기록에 남음');
});

test('되묻기: 호출 1 은 물음(글 없음) → 답 걸음은 답(a1)을 근거로 쓴 글, 모두 건너뛰면 짧은 글(short)', async () => {
  const w = world();
  const q = await call(w, req({ memo: '[가짜:되묻기]' }));
  assert.equal(q.kind, 'questions');
  assert.equal(q.questions.length, 2);
  const facts = q.facts;
  const answered = await call(w, req({ step: 'answers', memo: '[가짜:되묻기]' }, { facts, answers: [{ id: 'q1', question: q.questions[0].text, answer: '고체 · 액체 · 기체' }, { id: 'q2', question: q.questions[1].text, answer: null }] }));
  assert.equal(answered.ok, true, JSON.stringify(answered.hits));
  assert.ok(answered.evidence.some((e) => e.from.includes('a1')), '답을 근거로 썼다');
  const skipped = await call(w, req({ step: 'answers', memo: '[가짜:되묻기]' }, { facts, answers: q.questions.map((x) => ({ id: x.id, question: x.text, answer: null })) }));
  assert.equal(skipped.ok, true, JSON.stringify(skipped.hits));
  assert.equal(skipped.short, true, '모두 건너뛰면 짧게 표시');
});

test('지어내기 막는 검사: 학생 이름 · 학교 · 점수 · 느낌표 · 과장 → 걸림(rejected), 근거 없는 문장 · 없는 번호 → 걸림', async () => {
  const w = world();
  const mixed = await call(w, req({ memo: '[가짜:섞임]' }));
  assert.equal(mixed.ok, false);
  assert.equal(mixed.reason, 'rejected', JSON.stringify(mixed));
  const r = rules(mixed);
  for (const want of ['note_score', 'look_voice']) assert.ok(r.includes(want), `${want} 없음: ${r.join(',')}`);
  assert.ok(r.includes('school') || r.includes('name') || r.includes('name_suspect'), `학교 · 이름 걸림 없음: ${r.join(',')}`);
  const noEvidence = await call(w, req({ memo: '[가짜:근거없음]' }));
  assert.equal(noEvidence.reason, 'rejected');
  assert.ok(rules(noEvidence).includes('evidence_missing'));
  assert.ok(rules(noEvidence).includes('evidence_unknown'));
});

test('PR #288 채점 B1: 사진 자료표의 학교 · 반 · 등급 · 등수를 AI 가 옮기면 걸림(rejected) — 자료표는 근거로 치지 않는다', async () => {
  const w = world();
  const b = await call(w, req({ memo: '[가짜:사진학교]' }));
  assert.equal(b.ok, false, JSON.stringify(b.checks ?? b));
  assert.equal(b.reason, 'rejected');
  assert.ok(b.facts[0].printed.includes('한빛중학교 2학년 3반'), '자료표에 학교 · 반이 있다(근거로 달린 문장)');
  const got = (b.hits ?? []).map((h) => `${h.rule}:${h.match}`);
  for (const want of ['note_school:한빛중학교', 'note_school:한빛중', 'note_class:3반', 'note_grade:A+', 'note_grade:등급', 'note_score:2등']) assert.ok(got.includes(want), `${want} 없음: ${got.join(', ')}`);
  assert.ok(b.hits.every((h) => h.why && !/[a-z_]{4,}/.test(h.why)), '안내는 쉬운 말');
});

test('PR #288 채점 B1: 사람이 넣은 칸 · 메모에 있는 학교 · 반은 막지 않는다(입력에 없는 것만)', () => {
  const parsed = parseLookData('first', { strength: '[가짜] 한빛중학교 2학년 3반 대표 노트', subject: '', unit: '', practice: [], photos: ['u1'] }, 'study_note');
  const m = maskLook(parsed.value, '', null, { names: [], not_names: [] }, 0, '송도센터');
  const draft = (s) => ({ title: '가짜 응답 노트', summary: '가짜 응답 노트입니다.', intro: [{ text: s, from: ['m1'] }], steps: [{ photos: [1], sentences: [{ text: '틀린 풀이 옆에 바른 풀이를 적었습니다.', from: ['m1'] }] }], closing: [{ text: '오답을 고쳐 적는 습관이 좋습니다.', from: ['m1'] }], concept: null, cover_index: 1 });
  const guard = { knownNames: [], notNames: [], schoolNames: [] };
  const ok = checkLook(draft('한빛중학교 2학년 3반 대표 노트입니다.'), { data: m.data, facts: [], guard, centerName: '송도센터' });
  assert.deepEqual(ok.hits.filter((h) => h.rule.startsWith('note_')), []);
  const bad = checkLook(draft('새빛고 1학년 2반에서 B+ 등급을 받은 노트입니다.'), { data: m.data, facts: [], guard, centerName: '송도센터' });
  assert.deepEqual(bad.hits.filter((h) => h.rule.startsWith('note_')).map((h) => h.match), ['새빛고', '1학년 2반', 'B+', '등급']);
});

test('PR #288 재채점 감점: 되묻기 물음 글자(AI 가 만든 글)는 사람 입력이 아니다 — 답만 허용 근거(화면 noteRecheck 와 같음)', () => {
  const parsed = parseLookData('first', { strength: '[가짜] 개념마다 색을 나눠 한눈에 보입니다', subject: '', unit: '', practice: [], photos: ['u1'] }, 'study_note');
  const m = maskLook(parsed.value, '', null, { names: [], not_names: [] }, 0, '송도센터');
  const draft = { title: '가짜 응답 노트', summary: '가짜 응답 노트입니다.', intro: [{ text: '한빛중학교 학생이 정리한 노트입니다.', from: ['a1'] }], steps: [{ photos: [1], sentences: [{ text: '틀린 풀이 옆에 바른 풀이를 적었습니다.', from: ['m1'] }] }], closing: [{ text: '오답을 고쳐 적는 습관이 좋습니다.', from: ['m1'] }], concept: null, cover_index: 1 };
  const guard = { knownNames: [], notNames: [], schoolNames: [] };
  const withAnswer = (answer) => ({ ...m.data, answers: [{ id: 'q1', question: '한빛중학교 학생의 노트인가요?', answer }] });
  const yes = checkLook(draft, { data: withAnswer('네'), facts: [], guard, centerName: '송도센터' });
  assert.deepEqual(yes.hits.filter((h) => h.rule.startsWith('note_')).map((h) => h.match), ['한빛중학교'], '물음에만 있는 학교 이름은 막는다');
  const typed = checkLook(draft, { data: withAnswer('네, 한빛중학교 학생입니다'), facts: [], guard, centerName: '송도센터' });
  assert.deepEqual(typed.hits.filter((h) => h.rule.startsWith('note_')), [], '사람이 답에 쓴 학교 이름은 막지 않는다');
});

test('검사 단위: 점수 낱말은 선생님 글에 있을 때만 — 수업 살펴보기에는 걸지 않는다', () => {
  const parsed = parseLookData('first', { strength: '[가짜] 오답을 고쳐 적은 노트', subject: '', unit: '', practice: [], photos: ['u1'] }, 'study_note');
  assert.equal(parsed.ok, true);
  const m = maskLook(parsed.value, '', null, { names: [], not_names: [] }, 0, '송도센터');
  const draft = (s) => ({ title: '가짜 응답 노트', summary: '가짜 응답 오답을 고쳐 적은 노트입니다.', intro: [{ text: s, from: ['m1'] }], steps: [{ photos: [1], sentences: [{ text: '틀린 풀이 옆에 바른 풀이를 적었습니다.', from: ['m1'] }] }], closing: [{ text: '오답을 고쳐 적는 습관이 좋습니다.', from: ['m1'] }], concept: null, cover_index: 1 });
  const guard = { knownNames: [], notNames: [], schoolNames: [] };
  const bad = checkLook(draft('시험 점수를 올린 노트입니다.'), { data: m.data, facts: [], guard, centerName: '송도센터' });
  assert.ok(bad.hits.some((h) => h.rule === 'note_score'));
  const look = parseLookData('first', { lesson: '[가짜] 수업', photos: ['u1'] });
  const ml = maskLook(look.value, '', null, { names: [], not_names: [] }, 0, '송도센터');
  const lookCheck = checkLook(draft('시험 점수를 올린 노트입니다.'), { data: ml.data, facts: [], guard, centerName: '송도센터' });
  assert.equal(lookCheck.hits.some((h) => h.rule === 'note_score'), false);
});

test('늦은 응답(10초 넘김): 서버는 끊지 않고 글을 돌려준다 · 기록에 걸린 시간', async () => {
  const start = Date.now();
  const w = world({
    env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' },
    now: () => Date.now(),
    live: async () => {
      await new Promise((r) => setTimeout(r, 10_500));
      return geminiOk(noteFakeReply({ step: 'first', photoCount: 2, m: ['m1', 'm2'], p: [], a: [], memo: '' }));
    },
  });
  const b = await call(w, req());
  assert.ok(Date.now() - start >= 10_000);
  assert.equal(b.ok, true, JSON.stringify(b.hits));
  assert.ok(w.finishes[0].p_latency_ms >= 10_000, `걸린 시간 ${w.finishes[0].p_latency_ms}`);
});

test('실패 걸음: 구글 한도 · 고장 · 응답 모양 · 차단 → 실패 응답(기록 마침 failed, 남은 횟수 그대로)', async () => {
  for (const [mark, reason] of [
    ['[가짜:한도]', 'limit_google'],
    ['[가짜:고장]', 'error'],
    ['[가짜:모양]', 'error'],
    ['[가짜:차단]', 'blocked'],
  ]) {
    const w = world();
    const b = await call(w, req({ memo: mark }));
    assert.deepEqual([b.ok, b.reason], [false, reason], mark);
    assert.equal(b.tries_left, 2);
    assert.equal(w.finishes[0].p_outcome, 'failed', mark);
  }
});

// ── 실제 AI 응답(원장님 승인 실제 시험 2026-12-22 N1 · N2 — note-live.fixture.mjs). 가짜 응답의 자료표 글이 짧아 못 잡던 것:
//    AI 는 손글씨 요약을 칸 길이(120자)보다 길게 내고, 서버가 그 줄을 버려 그 사진 근거(p1)를 단 문장이 모두 evidence_unknown 으로 막혔다.
//    마무리 "~해 보시기 바랍니다"(request_ending)는 검사가 맞고 지시가 그 말끝을 막지 않았다(지시를 고침)
const liveWorld = (reply) => world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk(reply) });
const liveReq = (k) => req({}, { ...LIVE_NOTE_INPUT[k], photos: urls(1) });
/** 실제 응답에서 막힌 말끝만 지시한 말끝으로 바꾼 것 */
function withAskedEnding(k) {
  const r = structuredClone(LIVE_NOTE_REPLY[k]);
  const [bad, good] = LIVE_NOTE_REQUEST[k];
  r.draft.closing = r.draft.closing.map((s) => (s.text === bad ? { ...s, text: good } : s));
  assert.ok(r.draft.closing.some((s) => s.text === good), `${k}: 바꿀 문장`);
  return r;
}
const blocks = (b) => [...new Set((b.hits ?? []).filter((h) => h.level === 'block').map((h) => h.rule))];

test('실제 AI 응답 N1 · N2: 손글씨 요약이 칸보다 긴 자료표 줄도 잘라 남겨 사진 근거(p1)가 통한다 — 남는 막음은 말끝(request_ending) 하나', async () => {
  for (const k of ['N1', 'N2']) {
    const b = await call(liveWorld(LIVE_NOTE_REPLY[k]), liveReq(k));
    assert.equal(b.reason, 'rejected', k);
    assert.deepEqual(blocks(b), ['request_ending'], `${k}: ${(b.hits ?? []).map((h) => `${h.rule}:${h.match}`).join(', ')}`);
    assert.deepEqual([b.facts.length, b.dropped.facts], [1, 0], `${k}: 자료표 줄이 남는다`);
    const hw = b.facts[0].handwriting;
    assert.ok(hw.length > 0 && [...hw].length <= 120, `${k}: 손글씨 칸 길이까지(${[...hw].length}자)`);
    assert.ok(LIVE_NOTE_REPLY[k].facts[0].handwriting.startsWith(hw), `${k}: 앞에서부터 자를 뿐 글을 더하지 않는다`);
  }
});

test('실제 AI 응답 N1 · N2 에서 말끝만 지시대로("~해 볼 수 있습니다") 바꾸면 통과(passed)', async () => {
  for (const k of ['N1', 'N2']) {
    const b = await call(liveWorld(withAskedEnding(k)), liveReq(k));
    assert.equal(b.ok, true, `${k}: ${b.reason} ${(b.hits ?? []).map((h) => `${h.rule}:${h.match}`).join(', ')}`);
  }
});

test('근거 검사는 그대로: 실제 응답에 없는 사진 번호(p2) · 근거 없는 문장 · 사진 수 밖 자료표 줄을 넣으면 막힌다', async () => {
  const r = withAskedEnding('N1');
  r.facts.push({ ...r.facts[0], photo: 2 });
  r.draft.intro[0].from = ['p2'];
  r.draft.closing[0].from = [];
  const b = await call(liveWorld(r), liveReq('N1'));
  assert.equal(b.reason, 'rejected');
  const got = (b.hits ?? []).map((h) => `${h.rule}:${h.match}`);
  assert.ok(got.includes('evidence_unknown:p2'), got.join(', '));
  assert.ok(got.includes('evidence_missing:근거 없음'), got.join(', '));
  assert.equal(b.dropped.facts, 1, '사진 1장 글의 2번 사진 자료표 줄은 버린다');
  assert.ok(!got.includes('evidence_unknown:p1'), 'p1 은 통한다');
});

test('자료표 줄 읽기: 화면이 보낸 줄은 칸 길이를 넘으면 그대로 거절, AI 응답 줄은 남기고 가린 뒤 칸 길이까지 자른다(fitFact) · 사진 번호가 틀리면 둘 다 버림', () => {
  const long = LIVE_NOTE_REPLY.N2.facts[0];
  assert.equal(readFact(long, 1), null, '요청(화면이 보낸 값)은 엄격');
  const kept = readFact(long, 1, true);
  assert.equal(kept.handwriting, long.handwriting, '읽을 때는 자르지 않는다(가리기 뒤에 자름)');
  const fit = fitFact(kept);
  assert.ok([...fit.handwriting].length <= 120 && long.handwriting.startsWith(fit.handwriting));
  assert.equal(fit.scene, long.scene, '칸 안 글은 그대로');
  assert.equal(readFact({ ...long, photo: 2 }, 1, true), null, '없는 사진 번호는 잘라 살리지 않는다');
  assert.equal(readFact({ ...long, tools: Array(8).fill('색펜') }, 1), null);
  assert.equal(readFact({ ...long, tools: Array(8).fill('색펜') }, 1, true).tools.length, 6);
});

test('지시: 부탁 · 권유 말끝("~해 보시기 바랍니다") 금지와 해요체 권유("~해 보세요 · ~하면 도움이 돼요") · 자료표 칸 길이 — 학습노트 · 수업 살펴보기 · 이모저모 모두, 학습노트는 p 번호 꼴', () => {
  for (const [name, text] of [['학습노트', noteInstruction('first')], ['수업 살펴보기', lookInstruction('first')], ['이모저모', miscInstruction('first')]]) {
    for (const want of ['~해 보시기 바랍니다', '~해 보세요', '~하면 도움이 돼요', '다정한 해요체', '손글씨 120자']) assert.ok(text.includes(want), `${name}: ${want} 없음`);
    assert.ok(!text.includes('~해 볼 수 있습니다'), `${name}: 옛 합니다체 권유`);
  }
  assert.equal(STUDY_NOTE_PROMPT_VERSION, 'ai-write-study-note-2026-12-22-b');
  assert.ok(noteInstruction('first').includes('사진 1 → p1'));
  for (const [name, schema] of [['학습노트', NOTE_SCHEMA_FIRST], ['수업 살펴보기', LOOK_SCHEMA_FIRST], ['이모저모', MISC_SCHEMA_FIRST]]) {
    assert.match(schema.properties.facts.items.properties.handwriting.description, /120자 이내/, `${name}: 응답 모양 설명에 칸 길이`);
  }
});

test('가짜 응답도 실제 꼴: 손글씨 요약이 칸보다 길고(잘라 남김) 마무리 말끝은 합니다체 서술 — 기본 가짜는 통과', async () => {
  assert.ok([...FAKE_LONG_HANDWRITING].length > 120);
  const b = await call(world(), req());
  assert.equal(b.ok, true, JSON.stringify(b.hits ?? b));
  assert.equal(b.dropped.facts, 0);
  assert.ok(b.facts.some((f) => f.handwriting && FAKE_LONG_HANDWRITING.startsWith(f.handwriting)));
});

// ── PR #303 채점 감점: 자르는 자리에 이름 + 호칭이 걸린 자료표 줄(−2) · 낱말 가운데 자르기(−1)
const FILLER = `${'가나다라마바사아자 '.repeat(11)}가나다라 `; // 115자, 띄어쓰기로 끝남 — 이름이 116번째 글자부터(칸 120자 자리에 "학생"이 걸림)
/** 문장 가운데의 이름 + 호칭(자르기 전 글이면 이름 의심으로 묻는 꼴) */
const NAMED = `${FILLER}김민준 학생이 검산까지 마쳤다. 빨간 펜으로 규칙을 적었다.`;
/** 같은 자리, 문장 첫머리의 이름 + 호칭(자르기 전 글이면 [학생]으로 가려지는 꼴) */
const NAMED_START = `${'가나다라마바사아자 '.repeat(11)}가나다. 김민준 학생이 검산까지 마쳤다. 빨간 펜으로 규칙을 적었다.`;
/** 자른 글이 원래 글의 앞부분이고, 끝이 낱말 끝(원래 글의 다음 글자가 띄어쓰기) 또는 문장 끝인가 */
const wholeWords = (cut, orig) => orig.startsWith(cut) && (cut.length === orig.length || /\s/u.test(orig[cut.length]) || /[.?!。]$/u.test(cut));

test('PR #303 채점 −2: 자르는 자리에 "이름 + 호칭"이 걸린 자료표 줄 — 이름이 화면 자료표 · 다음 걸음 지시 · 기록 어디에도 남지 않는다(문장 첫머리 · 가운데)', async () => {
  assert.equal([...FILLER].length, 115);
  assert.equal(NAMED_START.indexOf('김민준'), NAMED.indexOf('김민준'));
  for (const text of [NAMED_START, NAMED]) {
    const reply = withAskedEnding('N1');
    reply.facts[0].handwriting = text;
    const w = liveWorld(reply);
    const first = await call(w, liveReq('N1'));
    assert.equal(first.facts.length, 1, JSON.stringify(first));
    const hw = first.facts[0].handwriting;
    assert.ok([...hw].length <= 120, `칸 길이(${[...hw].length}자)`);
    assert.ok(!JSON.stringify(first).includes('김민준'), `화면 자료표 · 응답에 이름: "…${hw.slice(-20)}"`);
    // 같은 자료표로 다시 만들기 → 호출 2 지시(제미나이로 가는 요청)에도 이름이 없다
    const again = await call(w, req({ step: 'again', memo: '' }, { ...LIVE_NOTE_INPUT.N1, photos: urls(1), facts: first.facts, answers: [] }));
    assert.ok(w.fetches.length >= 2, `다시 만들기 부름: ${JSON.stringify(again).slice(0, 200)}`);
    for (const f of w.fetches) assert.ok(!JSON.stringify(f.body).includes('김민준'), '제미나이로 간 지시에 이름');
    assert.ok(!JSON.stringify(w.finishes).includes('김민준') && !JSON.stringify(w.begins).includes('김민준'), '기록에 이름');
  }
});

test('PR #303 채점 −1: 자료표 줄은 낱말 가운데서 자르지 않는다 — 낱말 끝 · 문장 끝에서(실제 응답 N1 · N2)', async () => {
  for (const k of ['N1', 'N2']) {
    const b = await call(liveWorld(LIVE_NOTE_REPLY[k]), liveReq(k));
    const hw = b.facts[0].handwriting;
    assert.ok(hw && wholeWords(hw, LIVE_NOTE_REPLY[k].facts[0].handwriting.trim()), `${k}: 낱말 가운데서 잘림 "…${hw.slice(-12)}"`);
  }
  // 120자 자리가 "펜으로" 가운데(채점 탐침과 같은 꼴 "빨간 펜으")
  const pen = `${FILLER}빨간 펜으로 이항하면 부호가 바뀐다고 적었다.`;
  const reply = withAskedEnding('N1');
  reply.facts[0].handwriting = pen;
  const b = await call(liveWorld(reply), liveReq('N1'));
  const hw = b.facts[0].handwriting;
  assert.ok(wholeWords(hw, pen) && !hw.endsWith('펜으'), `낱말 가운데서 잘림 "…${hw.slice(-12)}"`);
  assert.equal(fitText('빨간 펜으로 이항하면 부호가 바뀐다고 적었다. 그 아래에는 검산 줄을 따로 두었다', 30), '빨간 펜으로 이항하면 부호가 바뀐다고 적었다.', '칸 절반 넘는 자리의 문장 끝');
  assert.equal(fitText('빨간 펜으로 이항하면 부호가 바뀐다', 9), '빨간 펜으로', '낱말 끝');
  assert.equal(fitText('띄어쓰기없는아주긴낱말하나뿐', 5), '', '자를 낱말 끝이 없으면 빈 글');
  assert.equal(fitText('칸 안의 글', 120), '칸 안의 글');
});
