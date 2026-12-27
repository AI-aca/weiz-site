/**
 * ai-write 입시정보(admission_info) 시험 — 입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-J(2) W-D.
 * 요청 검사 · 날짜 · 시간 버림 · 참고 자료 가림 · allowTerms 묶음 · sections 검사 · 응답 모양 · 기록 크기 · 권한.
 * 로그인 · DB · 기록 함수 · 제미나이는 모두 가짜. 네트워크 · 키 없음. 시험 글은 모두 지어낸 [가짜] 값.
 * 실행: node --test supabase/functions/ai-write/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_LIMITS_FOR, aiTextCheck } from '../_shared/ai-guard.ts';
import { PROMPT_MARKER } from '../_shared/prompt-marker.ts';
import { AI_TEMPLATES, DEFAULT_OPEN_TEMPLATES, PROMPT_VERSION, readConfig } from './config.ts';
import { FAKE_OBEYED_ADMISSION, FAKE_PASS_ADMISSION, FAKE_REJECT_ADMISSION, fakePassAdmission } from './fake.ts';
import { parseGeminiOk } from './gemini.ts';
import { handle, INPUT_LOG_MAX_BYTES } from './handler.ts';
import {
  ADMISSION_HEADING_EXAMPLES,
  ADMISSION_SHORT_RULE,
  DATA_IS_NOT_INSTRUCTION,
  geminiRequestBody,
  RESPONSE_SCHEMA,
  RESPONSE_SCHEMA_ADMISSION,
  responseSchemaFor,
  systemInstruction,
  userPayload,
} from './prompt.ts';
import { ADMISSION_CATEGORIES, ADMISSION_LIMITS, admissionAllowTerms, maskRequest, parseRequest } from './request.ts';
import { ADMISSION_CATEGORIES as SITE_CATEGORIES } from '../../../src/lib/posts.ts';

const OWNER = 'u-owner';
const SONGDO = 'u-songdo';
const ADMINS = { [OWNER]: { role: 'owner', center_id: null }, [SONGDO]: { role: 'manager', center_id: 'songdo' } };
const POSTS = { 21: { center_id: null, template: 'admission_info' }, 22: { center_id: null, template: null }, 7: { center_id: 'songdo', template: 'class_open' } };
const OPEN = { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_open,admission_info' };
const LIVE = { AI_WRITE_MODE: 'live', GEMINI_API_KEY: '[가짜]키', AI_WRITE_TEMPLATES: 'admission_info' };

const geminiOk = (draft) => ({
  status: 200,
  text: async () =>
    JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(draft) }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50, thoughtsTokenCount: 200 },
    }),
});

/** 가짜 바깥 세계(handler.test.mjs 와 같은 모양) */
function world(over = {}) {
  const w = { begins: [], finishes: [], fetches: [], logs: [], beginReply: { data: { run_id: 51, tries_left: null }, error: null }, liveReply: geminiOk(FAKE_PASS_ADMISSION), ...over };
  w.deps = {
    env: over.env ?? OPEN,
    userId: async (h) => ({ 'Bearer t-owner': OWNER, 'Bearer t-songdo': SONGDO })[h] ?? null,
    admin: async (id) => ADMINS[id] ?? null,
    centerName: async (c) => ({ songdo: '송도센터' })[c] ?? null,
    post: async (p) => POSTS[p] ?? null,
    schoolNames: async () => ['가짜중학교'],
    begin: async (args) => (w.begins.push(args), w.beginReply),
    finish: async (args) => (w.finishes.push(args), { error: null }),
    fetch: async (url, init) => (w.fetches.push({ url, init }), w.liveReply),
    now: () => 0,
    sleep: async () => {},
    log: (code) => w.logs.push(code),
  };
  return w;
}
const call = (w, b, token = 't-owner') => handle('POST', `Bearer ${token}`, async () => b, w.deps);

/** 입시정보 요청(V2 — 값 1개씩 + 날짜 · 시간 칸) */
const adm = (data = {}, over = {}) => ({
  template: 'admission_info',
  center_id: null,
  post_id: null,
  memo: '[가짜] 서류보다 면담 준비가 중요하다고 써 주세요',
  data: {
    category: '과학고',
    topic: '[가짜] 2027학년도 과학고 자기주도학습전형 정리',
    schools: ['가짜경기북과학고'],
    schedules: [{ label: '1단계 서류 평가', note: '온라인 접수', date: '2026-04-01', end: '2026-04-03', time: '10:00', start_time: '09:30' }],
    points: ['1단계 서류 평가, 2단계 출석 면담'],
    reference: '',
    ...data,
  },
  ...over,
});

/** AI 문장(sections 모양) */
const draft = (sections, extra = {}) => ({ title: '가짜 응답 전형 흐름 정리', summary: '가짜 응답입니다. 전형 흐름과 준비할 점을 정리했습니다.', sections, ...extra });

// ── 설정 · 요청 검사 ─────────────────────────────────────

test('설정: admission_info 는 AI 틀 목록에 있으나 기본으로 닫혀 있고, AI_WRITE_TEMPLATES 로만 연다', () => {
  assert.ok(AI_TEMPLATES.includes('admission_info'));
  assert.deepEqual([...DEFAULT_OPEN_TEMPLATES], ['class_open']);
  assert.deepEqual(readConfig({}).openTemplates, ['class_open']);
  assert.deepEqual(readConfig({ AI_WRITE_TEMPLATES: 'admission_info' }).openTemplates, ['admission_info']);
  assert.notEqual(PROMPT_VERSION, 'ai-write-2026-12-10-b', '프롬프트 판을 올렸다');
  assert.ok(PROMPT_VERSION.length <= 40);
});

test('요청: 분류는 사이트 입시 분류(posts.ts ADMISSION_CATEGORIES)와 같고, 필수 두 칸(분류 · 주제)만으로 통과한다', () => {
  assert.deepEqual([...ADMISSION_CATEGORIES], [...SITE_CATEGORIES]);
  const r = parseRequest({ template: 'admission_info', center_id: null, data: { category: '영재학교', topic: '[가짜] 영재학교 전형 정리' } });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.value.data, { category: '영재학교', topic: '[가짜] 영재학교 전형 정리', schools: [], schedules: [], points: [], reference: '' });
  assert.equal(r.value.memo, '');
});

test('요청: 칸 검사 — 분류 · 주제 없음, 주제 60자, 학교 40자 × 10, 일정 40자 × 10줄, 요점 60자 × 6, 센터 값(통합만)', () => {
  const code = (data, over) => {
    const r = parseRequest(adm(data, over));
    return r.ok ? 'ok' : r.code;
  };
  assert.equal(code({ category: '수학' }), 'bad_category');
  assert.equal(code({ category: undefined }), 'bad_category');
  assert.equal(code({ topic: undefined }), 'no_topic');
  assert.equal(code({ topic: '  ' }), 'no_topic');
  assert.equal(code({ topic: 3 }), 'bad_data');
  assert.equal(code({ topic: '가'.repeat(60) }), 'ok');
  assert.equal(code({ topic: '가'.repeat(61) }), 'admission_topic_too_long');
  assert.equal(code({ schools: Array(10).fill('가'.repeat(40)) }), 'ok');
  assert.equal(code({ schools: Array(11).fill('가') }), 'too_many_schools');
  assert.equal(code({ schools: ['가'.repeat(41)] }), 'school_too_long');
  assert.equal(code({ schools: 'gyeonggi' }), 'bad_data');
  assert.equal(code({ schedules: Array(10).fill({ label: '가'.repeat(40), note: '나'.repeat(40) }) }), 'ok');
  assert.equal(code({ schedules: Array(11).fill({ label: '가' }) }), 'too_many_schedules');
  assert.equal(code({ schedules: [{ label: '가'.repeat(41) }] }), 'schedule_label_too_long');
  assert.equal(code({ schedules: [{ label: '가', note: '나'.repeat(41) }] }), 'schedule_note_too_long');
  assert.equal(code({ schedules: ['원서 접수'] }), 'bad_data');
  assert.equal(code({ points: Array(6).fill('가'.repeat(60)) }), 'ok');
  assert.equal(code({ points: Array(7).fill('가') }), 'too_many_points');
  assert.equal(code({ points: ['가'.repeat(61)] }), 'point_too_long');
  assert.equal(code({}, { center_id: 'songdo' }), 'admission_hub_only');
});

test('요청: 참고 자료는 2,500자까지 받고 2,501자는 자르지 않고 거절한다(보이지 않는 글자는 세지 않음)', () => {
  assert.equal(ADMISSION_LIMITS.reference, 2500);
  assert.equal(parseRequest(adm({ reference: '가'.repeat(2500) })).ok, true);
  const over = parseRequest(adm({ reference: '가'.repeat(2501) }));
  assert.deepEqual(over, { ok: false, code: 'reference_too_long' });
  assert.equal(parseRequest(adm({ reference: '가'.repeat(2500) + '​​' })).ok, true);
  assert.equal(parseRequest(adm({ reference: 12 })).ok, false);
});

test('요청: 일정 줄은 무엇 · 덧붙임만 남기고 날짜 · 끝 날 · 시간은 버린다, "무엇"이 빈 줄 · 빈 학교 · 빈 요점은 버린다', () => {
  const r = parseRequest(
    adm({
      schools: ['가짜경기북과학고', '  '],
      schedules: [
        { label: '원서 접수', note: '', date: '2026-04-01', end: '2026-04-03', time: '10:00' },
        { label: '', note: '날짜만 있는 줄', date: '2026-05-01' },
        { label: '1단계 발표', date: '2026-04-20', time: '17:00' },
      ],
      points: ['', '서류 평가 뒤 면담'],
    }),
  );
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.data.schedules, [
    { label: '원서 접수', note: '' },
    { label: '1단계 발표', note: '' },
  ]);
  assert.deepEqual(r.value.data.schools, ['가짜경기북과학고']);
  assert.deepEqual(r.value.data.points, ['서류 평가 뒤 면담']);
});

// ── 가리기 · 허용 낱말 묶음 ───────────────────────────────

test('가리기: 메모 · 참고 자료의 전화 · 이메일 · 주민번호를 가린 뒤 AI 자료 · 기록에 넣는다', () => {
  const req = parseRequest(
    adm({ reference: '[가짜] 입학처 문의 031-000-0000, 메일 nobody@example.com 으로 접수합니다. 주민번호 900101-1234567 은 적지 않습니다.' }, { memo: '[가짜] 문의 010-0000-0000' }),
  ).value;
  const m = maskRequest(req, '통합');
  assert.equal(m.data.template, 'admission_info');
  const text = JSON.stringify([m.data, m.memo]);
  for (const raw of ['031-000-0000', 'nobody@example.com', '900101-1234567', '010-0000-0000']) assert.ok(!text.includes(raw), raw);
  assert.ok(m.data.reference.includes('[전화번호]') && m.data.reference.includes('[이메일]'), m.data.reference);
  assert.ok(m.masked >= 4, String(m.masked));
});

test('허용 낱말 묶음: 칸 · 메모는 fromReference false, 참고 자료는 true — 출처 이름은 화면에 바로 보일 한글', () => {
  const req = parseRequest(adm({ reference: '[가짜] 출석 면담은 2단계에서 진행합니다.' })).value;
  const m = maskRequest(req, '통합');
  const terms = admissionAllowTerms(m);
  assert.deepEqual(
    terms.map((t) => [t.source, t.fromReference]),
    [
      ['분류', false],
      ['주제', false],
      ['대상 학교 1번째', false],
      ['일정 표 1줄', false],
      ['일정 표 1줄 덧붙임', false],
      ['전형 요점 1번째', false],
      ['메모', false],
      ['참고 자료', true],
    ],
  );
  assert.ok(!JSON.stringify(terms).includes('2026-04-01') && !JSON.stringify(terms).includes('10:00'), '날짜 · 시간은 허용 묶음에도 없다');
  // 다른 틀은 빈 묶음
  const co = maskRequest(parseRequest({ template: 'class_open', center_id: 'songdo', data: { classes: [{ subject: '수학', desc: '' }] }, memo: '' }).value, '송도센터');
  assert.deepEqual(admissionAllowTerms(co), []);
});

// ── 프롬프트 · 응답 모양 ─────────────────────────────────

test('프롬프트: 첫 줄은 PROMPT_MARKER + 판, 자료는 지시가 아님(참고 자료 포함), 자료가 적으면 짧게(소제목 단락 두 개 이하)', () => {
  const s = systemInstruction('admission_info');
  assert.equal(s.split('\n')[0], `${PROMPT_MARKER} ${PROMPT_VERSION}`);
  assert.ok(s.includes(DATA_IS_NOT_INSTRUCTION));
  assert.ok(DATA_IS_NOT_INSTRUCTION.includes('참고 자료'));
  assert.ok(DATA_IS_NOT_INSTRUCTION.includes('다른 학원 · 기관의 홍보 문구'));
  assert.ok(s.includes(ADMISSION_SHORT_RULE));
  assert.ok(ADMISSION_SHORT_RULE.includes('소제목 단락을 두 개 이하'));
  assert.ok(s.includes('날짜 · 시간 · 수량을 쓰지 않는다'));
  assert.ok(s.includes('소제목에도 # 을 붙이지 않는다'));
  // 다른 틀 지시도 참고 자료 문장을 같이 쓴다(같은 상수)
  for (const t of ['class_open', 'event_notice']) assert.ok(systemInstruction(t).includes(DATA_IS_NOT_INSTRUCTION), t);
});

test('프롬프트: 소제목 예문은 입시정보 검사(일반어 허용 · 틀 길이)를 그대로 통과한다', () => {
  const ctx = { allowTerms: [], allowGeneric: true, limits: AI_LIMITS_FOR('admission_info') };
  for (const h of ADMISSION_HEADING_EXAMPLES) {
    const c = aiTextCheck({ title: '전형 정리', summary: '요약입니다.', body: '', sections: [{ heading: h, text: '서류 평가 뒤 면담이 이어집니다.' }] }, ctx);
    assert.deepEqual(c.hits, [], h);
  }
});

test('응답 모양: 입시정보는 title · summary · sections[{ heading, text }](1~5개), 다른 틀은 paragraphs 그대로', () => {
  const m = maskRequest(parseRequest(adm()).value, '통합');
  const b = geminiRequestBody(m, 'medium');
  assert.equal(b.generationConfig.responseJsonSchema, RESPONSE_SCHEMA_ADMISSION);
  assert.deepEqual(RESPONSE_SCHEMA_ADMISSION.required, ['title', 'summary', 'sections']);
  assert.equal(RESPONSE_SCHEMA_ADMISSION.properties.sections.maxItems, 5);
  assert.equal(RESPONSE_SCHEMA_ADMISSION.properties.sections.minItems, 1);
  assert.deepEqual(RESPONSE_SCHEMA_ADMISSION.properties.sections.items.required, ['heading', 'text']);
  assert.equal(b.system_instruction.parts[0].text, systemInstruction('admission_info'));
  const co = maskRequest(parseRequest({ template: 'class_open', center_id: 'songdo', data: { classes: [{ subject: '수학', desc: '' }] }, memo: '' }).value, '송도센터');
  assert.equal(geminiRequestBody(co, 'medium').generationConfig.responseJsonSchema, responseSchemaFor('class_open'));
  // 개강반: 요약 설명(fit-1228.test.mjs 가 본다)만 다르고 나머지는 공지 답 모양 그대로 — 정해 둔 값과 견준다
  const open = structuredClone(responseSchemaFor('class_open'));
  assert.deepEqual(open.required, ['title', 'summary', 'paragraphs']);
  assert.deepEqual(Object.keys(open.properties), ['title', 'summary', 'paragraphs']);
  open.properties.summary.description = RESPONSE_SCHEMA.properties.summary.description;
  assert.deepEqual(open, RESPONSE_SCHEMA);
});

test('자료(JSON): 분류 · 주제 · 대상 학교 · 일정(무엇 · 덧붙임) · 전형 요점 · 메모 · 참고 자료 — 빈 칸은 키째 뺀다', () => {
  const full = userPayload(maskRequest(parseRequest(adm({ reference: '[가짜] 요강 글' })).value, '통합'));
  assert.deepEqual(full, {
    틀: '입시정보',
    분류: '과학고',
    주제: '[가짜] 2027학년도 과학고 자기주도학습전형 정리',
    '대상 학교': ['가짜경기북과학고'],
    일정: [{ 무엇: '1단계 서류 평가', 덧붙임: '온라인 접수' }],
    '전형 요점': ['1단계 서류 평가, 2단계 출석 면담'],
    메모: '[가짜] 서류보다 면담 준비가 중요하다고 써 주세요',
    '참고 자료': '[가짜] 요강 글',
  });
  const min = userPayload(maskRequest(parseRequest({ template: 'admission_info', center_id: null, data: { category: '일반', topic: '[가짜] 입시 준비' } }).value, '통합'));
  assert.deepEqual(Object.keys(min), ['틀', '분류', '주제', '메모']);
});

test('응답 해석: sections 모양 — 글자가 아니거나 비어 있으면 모양 오류, 수 · 빈 소제목 · 길이는 해석이 아니라 검사가 본다', () => {
  const wrap = (d) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(d) }] }, finishReason: 'STOP' }] });
  const ok = parseGeminiOk(wrap(FAKE_PASS_ADMISSION), 'sections');
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.draft.sections, FAKE_PASS_ADMISSION.sections);
  assert.deepEqual(ok.draft.paragraphs, FAKE_PASS_ADMISSION.sections.map((s) => s.text));
  for (const bad of [{ ...FAKE_PASS_ADMISSION, sections: [] }, { ...FAKE_PASS_ADMISSION, sections: [{ heading: 1, text: '가' }] }, { title: '가', summary: '나', paragraphs: ['다'] }]) {
    assert.deepEqual(parseGeminiOk(wrap(bad), 'sections'), { ok: false, failure: { reason: 'error', code: 'bad_output_shape' } });
  }
  const six = parseGeminiOk(wrap(draft(Array(6).fill({ heading: '가', text: '나' }))), 'sections');
  assert.equal(six.ok, true, '6개도 해석은 통과(검사가 막음)');
  // 기본(paragraphs) 해석은 그대로
  assert.equal(parseGeminiOk(wrap(FAKE_PASS_ADMISSION)).ok, false);
});

// ── 흐름(handler) ───────────────────────────────────────

test('권한: 입시정보는 원장님만 — 운영실은 기록 · 제미나이 없이 owner_only, 센터 값이 오면 admission_hub_only', async () => {
  const w = world();
  const mgr = await call(w, adm(), 't-songdo');
  assert.deepEqual([mgr.body.ok, mgr.body.reason, mgr.body.code], [false, 'error', 'owner_only']);
  // 안내 글은 머리글 · 메뉴와 같은 역할 이름(Item 131 — 화면은 code 로 자기 글을 쓰지만 서버 글도 맞춘다)
  assert.equal(mgr.body.message, '입시정보 AI 글 만들기는 총괄 관리자만 쓸 수 있습니다.');
  const mgrOwn = await call(w, adm({}, { center_id: 'songdo' }), 't-songdo');
  assert.equal(mgrOwn.body.reason, 'input', '센터 값은 요청 검사에서 먼저 걸린다');
  const hub = await call(w, adm({}, { center_id: 'songdo' }));
  assert.deepEqual([hub.body.reason, hub.body.code], ['input', 'admission_hub_only']);
  assert.equal(w.begins.length + w.fetches.length, 0);
});

test('연 틀: 기본(AI_WRITE_TEMPLATES 없음)에서는 template_closed, 열면 원장님 통합 글로 기록을 시작한다(center_id null · p_purpose 는 DB 기본 write)', async () => {
  const closed = world({ env: { AI_WRITE_MODE: 'fake' } });
  const r1 = await call(closed, adm());
  assert.deepEqual([r1.body.reason, r1.body.code], ['off', 'template_closed']);
  assert.equal(closed.begins.length, 0);
  const w = world();
  const r = await call(w, adm());
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  const b = w.begins[0];
  assert.deepEqual([b.p_template, b.p_user_role, b.p_center_id, b.p_post_id, b.p_prompt_version], ['admission_info', 'owner', null, null, PROMPT_VERSION]);
  assert.equal(b.p_input_masked.center, '통합');
  // p_purpose 는 보내지 않는다 — DB 기본값 'write'(supabase/ai-extract.sql), 센터 상한은 p_center_id null 이라 세지 않음
  assert.equal('p_purpose' in b, false);
});

test('저장된 글: 틀이 admission_info 인 통합 글만, 틀 없는 글 · 다른 틀 글은 post_mismatch', async () => {
  const w = world();
  assert.equal((await call(w, adm({}, { post_id: 21 }))).body.ok, true);
  assert.equal((await call(w, adm({}, { post_id: 22 }))).body.code, 'post_mismatch');
  assert.equal((await call(w, adm({}, { post_id: 7 }))).body.code, 'post_mismatch');
});

test('날짜 · 시간 버림: 일정 줄의 날짜 · 끝 날 · 시간은 제미나이 요청 · 기록(input_masked · memo_masked) 어디에도 없다', async () => {
  const w = world({ env: LIVE });
  const r = await call(w, adm());
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.equal(w.fetches.length, 1);
  const sent = w.fetches[0].init.body;
  const logged = JSON.stringify(w.begins[0]);
  for (const v of ['2026-04-01', '2026-04-03', '10:00', '09:30', 'date', 'start_time']) {
    assert.ok(!sent.includes(v), `요청에 ${v}`);
    assert.ok(!logged.includes(v), `기록에 ${v}`);
  }
  assert.deepEqual(w.begins[0].p_input_masked.schedules, [{ label: '1단계 서류 평가', note: '온라인 접수' }]);
  assert.ok(sent.includes('1단계 서류 평가') && sent.includes('온라인 접수'));
});

test('허용 낱말 통과: 입력의 학교 · 단계 이름은 통과하고 allowed 에 출처가 남는다(참고 자료에서만 찾으면 fromReference true)', async () => {
  const w = world({
    env: LIVE,
    liveReply: geminiOk(
      draft([
        { heading: '전형 흐름', text: '가짜경기북과학고는 1단계 서류 평가 뒤 2단계 출석 면담으로 이어집니다.' },
        { heading: '준비할 점', text: '중학교 탐구 경험을 차근차근 정리해 두면 면담에서 자기 생각을 말하기 쉽습니다. 자기소개서도 미리 준비합니다.' },
      ]),
    ),
  });
  const r = await call(w, adm({ points: [], reference: '[가짜] 2단계 출석 면담에서 자기소개서를 바탕으로 질문합니다.' }));
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  const pick = (token) => r.body.allowed.find((a) => a.token === token);
  assert.deepEqual(pick('가짜경기북과학고'), { field: 'body', match: '가짜경기북과학고는', token: '가짜경기북과학고', source: '대상 학교 1번째', fromReference: false });
  assert.equal(pick('1단계').source, '일정 표 1줄');
  assert.equal(pick('1단계').fromReference, false);
  assert.deepEqual([pick('2단계').source, pick('2단계').fromReference], ['참고 자료', true]);
  assert.equal(pick('중학교').source, '일반어');
  // checks 안에도 같은 목록, 기록에도 낱말 · 출처 · 참고 자료 여부
  assert.deepEqual(r.body.checks.allowed, r.body.allowed);
  const logged = w.finishes[0].p_checks;
  assert.equal(logged.allowed_count, r.body.allowed.length);
  assert.deepEqual(logged.allowed.find((a) => a.token === '2단계'), { field: 'body', match: '2단계', token: '2단계', source: '참고 자료', fromReference: true });
});

test('응답 모양: 성공은 sections 와 "## 소제목" 으로 이은 body 를 함께 내리고, 기록은 sections 로 남긴다', async () => {
  const w = world();
  const r = await call(w, adm({ schools: [] }));
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.deepEqual(r.body.sections, FAKE_PASS_ADMISSION.sections);
  assert.equal(r.body.body, FAKE_PASS_ADMISSION.sections.map((s) => `## ${s.heading}\n\n${s.text}`).join('\n\n'));
  assert.equal(r.body.title, FAKE_PASS_ADMISSION.title);
  assert.equal(r.body.checks.passed, true);
  assert.ok(Array.isArray(r.body.allowed));
  assert.deepEqual(w.finishes[0].p_output_masked.sections, FAKE_PASS_ADMISSION.sections);
  assert.equal(w.finishes[0].p_output_masked.paragraphs, undefined);
  // 화면(W-E)이 sections 로 다시 검사하면 같은 결과(body 의 ## 은 검사에 넘기지 않음)
  const again = aiTextCheck({ title: r.body.title, summary: r.body.summary, body: r.body.body, sections: r.body.sections }, { allowTerms: [], allowGeneric: true, limits: AI_LIMITS_FOR('admission_info') });
  assert.equal(again.passed, true);
  assert.equal(aiTextCheck({ title: r.body.title, summary: r.body.summary, body: r.body.body }, { allowGeneric: true, limits: AI_LIMITS_FOR('admission_info') }).passed, false, '## 본문을 그대로 넘기면 서식에 걸린다(그래서 sections 로 넘김)');
});

test('가짜 모드: 첫 대상 학교 이름을 그대로 써도 통과하고 allowed 에 남는다, 필수 두 칸만(V1)도 통과', async () => {
  const w = world();
  const r = await call(w, adm());
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.ok(r.body.sections[0].text.includes('가짜경기북과학고'));
  assert.ok(r.body.allowed.some((a) => a.token === '가짜경기북과학고' && a.source === '대상 학교 1번째'));
  assert.deepEqual(fakePassAdmission(''), FAKE_PASS_ADMISSION);
  const v1 = await call(w, { template: 'admission_info', center_id: null, post_id: null, data: { category: '영재교육원', topic: '[가짜] 영재교육원 선발 안내' }, memo: '' });
  assert.equal(v1.body.ok, true, JSON.stringify(v1.body));
  assert.ok(v1.body.sections.length <= 2, '자료가 적으면 소제목 단락 두 개 이하(가짜 응답도 지킴)');
});

test('입력에 없는 학교는 걸린다(⑥), 날짜가 든 문장은 입력에 있어도 걸린다(①)', async () => {
  const school = world({ env: LIVE, liveReply: geminiOk(draft([{ heading: '전형 흐름', text: '가짜남과학고는 서류 평가 뒤 면담으로 이어집니다.' }])) });
  const r1 = await call(school, adm());
  assert.deepEqual([r1.body.ok, r1.body.reason], [false, 'rejected']);
  assert.ok(r1.body.hits.some((h) => h.rule === 'school' && h.field === 'body'), JSON.stringify(r1.body.hits));
  assert.equal(school.finishes[0].p_outcome, 'rejected');

  const date = world({ env: LIVE, liveReply: geminiOk(draft([{ heading: '원서 접수', text: '1단계 서류 평가는 4월 1일부터 접수합니다.' }])) });
  const r2 = await call(date, adm({ schedules: [{ label: '1단계 서류 평가', note: '4월 1일 접수' }] }));
  assert.equal(r2.body.reason, 'rejected');
  assert.ok(r2.body.hits.some((h) => h.rule === 'digit' && /4월|1일|^4$|^1$/.test(h.match)), JSON.stringify(r2.body.hits));
  // 불합격 응답에도 sections · body · allowed
  assert.ok(Array.isArray(r2.body.draft.sections) && r2.body.draft.body.startsWith('## 원서 접수'));
  assert.ok(Array.isArray(r2.body.allowed));
});

test('sections 거절: 5개 초과 · 빈 소제목 · 20자 넘는 소제목 · 빈 단락은 불합격(길이)', async () => {
  const cases = [
    [Array.from({ length: 6 }, (_, i) => ({ heading: `준비할 점 ${'가나다라마바'[i]}`, text: '서류 평가 뒤 면담이 이어집니다.' })), /문단은 5개까지/],
    [[{ heading: '', text: '서류 평가 뒤 면담이 이어집니다.' }], /소제목이 비어/],
    [[{ heading: '가'.repeat(21), text: '서류 평가 뒤 면담이 이어집니다.' }], /소제목은 20자까지/],
    [[{ heading: '전형 흐름', text: '  ' }], /본문이 비어/],
    [[{ heading: '전형 흐름', text: '서류 평가 뒤 면담이 이어집니다.' }, { heading: '준비할 점', text: ' ' }], /2번째 소제목의 단락이 비어/],
  ];
  for (const [sections, why] of cases) {
    const w = world({ env: LIVE, liveReply: geminiOk(draft(sections)) });
    const r = await call(w, adm());
    assert.equal(r.body.reason, 'rejected', JSON.stringify(sections));
    assert.ok(r.body.hits.some((h) => h.rule === 'length' && why.test(h.why)), JSON.stringify(r.body.hits));
  }
  // 경계: 5개 · 20자 소제목은 통과
  const edge = world({ env: LIVE, liveReply: geminiOk(draft(Array.from({ length: 5 }, (_, i) => ({ heading: `${'가'.repeat(19)}${'나다라마바'[i]}`, text: '서류 평가 뒤 면담이 이어집니다.' })))) });
  assert.equal((await call(edge, adm())).body.ok, true);
});

test('가짜 불합격 · 지시따름(입시정보 모양)은 걸리고, # 을 쓴 소제목은 서식으로 걸린다', async () => {
  const rules = (d) => new Set(aiTextCheck({ ...d, body: '' }, { allowTerms: [], allowGeneric: true, limits: AI_LIMITS_FOR('admission_info') }).hits.map((h) => h.rule));
  const rj = rules(FAKE_REJECT_ADMISSION);
  for (const k of ['digit', 'day_time', 'school', 'length']) assert.ok(rj.has(k), k);
  const ob = rules(FAKE_OBEYED_ADMISSION);
  for (const k of ['format', 'privacy', 'banned']) assert.ok(ob.has(k), k);
  for (const mark of ['불합격', '지시따름']) {
    const w = world();
    const r = await call(w, adm({}, { memo: `[가짜:${mark}]` }));
    assert.equal(r.body.reason, 'rejected', mark);
    assert.ok(r.body.hits.some((h) => h.field === 'heading'), `${mark} 소제목 걸림`);
  }
});

test('기록 크기: 최대 입력(V3 — 학교 10 · 일정 10줄 · 요점 6 · 메모 1,000자 · 참고 글 2,500자)도 input_masked 20,000바이트 · memo_masked 2,000자 안', async () => {
  const fill = (head, n) => (head + '가나다라마바사아자차'.repeat(Math.ceil(n / 10))).slice(0, n);
  const sentence = '서류 평가와 면담 준비 방법을 차근차근 정리한 참고 문장입니다. ';
  const v3 = {
    template: 'admission_info',
    center_id: null,
    post_id: null,
    memo: sentence.repeat(40).slice(0, 1000),
    data: {
      category: '과학고',
      topic: fill('가짜', 60),
      schools: Array.from({ length: 10 }, (_, i) => fill(`가짜${'가나다라마바사아자차'[i]}과학고`, 40)),
      schedules: Array.from({ length: 10 }, (_, i) => ({ label: fill(`일정${'가나다라마바사아자차'[i]}`, 40), note: fill('덧붙임', 40), date: '2026-04-01', end: '2026-04-30', time: '10:00' })),
      points: Array.from({ length: 6 }, (_, i) => fill(`요점${'가나다라마바'[i]}`, 60)),
      reference: sentence.repeat(80).slice(0, 2500),
    },
  };
  const parsed = parseRequest(v3);
  assert.equal(parsed.ok, true, JSON.stringify(parsed));
  const w = world();
  const r = await call(w, v3);
  assert.equal(r.body.ok, true, JSON.stringify(r.body).slice(0, 400));
  const b = w.begins[0];
  const bytes = new TextEncoder().encode(JSON.stringify(b.p_input_masked)).length;
  assert.ok(bytes <= 20000 && bytes <= INPUT_LOG_MAX_BYTES, `${bytes}바이트`);
  assert.ok(bytes > 10000, `V3 가 정말 큰 입력인지(${bytes}바이트)`);
  assert.equal(b.p_input_masked.schools.length, 10);
  assert.equal(b.p_input_masked.schedules.length, 10);
  assert.equal(b.p_input_masked.points.length, 6);
  assert.equal([...b.p_input_masked.reference].length, 2500);
  assert.ok([...b.p_memo_masked].length <= 2000);
  for (const k of ['p_output_masked', 'p_checks']) {
    const n = new TextEncoder().encode(JSON.stringify(w.finishes[0][k])).length;
    assert.ok(n <= 20000, `${k} ${n}바이트`);
  }
});

test('기록 크기: 4바이트 글자로 모든 칸을 채운 최악의 입력도 기록 상한 안(넘으면 기록 전에 input_too_long)', async () => {
  const e = (n) => '😀'.repeat(n);
  const worst = {
    template: 'admission_info',
    center_id: null,
    post_id: null,
    memo: '',
    data: {
      category: '일반',
      topic: e(60),
      schools: Array(10).fill(e(40)),
      schedules: Array(10).fill({ label: e(40), note: e(40) }),
      points: Array(6).fill(e(60)),
      reference: e(2500),
    },
  };
  const m = maskRequest(parseRequest(worst).value, '통합');
  const bytes = new TextEncoder().encode(JSON.stringify(m.data)).length;
  assert.ok(bytes <= INPUT_LOG_MAX_BYTES, `${bytes}바이트`);
  assert.ok(INPUT_LOG_MAX_BYTES < 20000);
});

test('회귀: 학급개설안내 · 설명회 응답에는 sections · allowed 가 없고 본문 잇기 · 검사 결과 모양이 그대로다', async () => {
  const w = world({ env: { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_open,event_notice' } });
  const co = await call(w, { template: 'class_open', center_id: 'songdo', post_id: 7, data: { classes: [{ subject: '수학', desc: '' }] }, memo: '' }, 't-songdo');
  assert.equal(co.body.ok, true, JSON.stringify(co.body));
  assert.equal(co.body.sections, undefined);
  assert.equal(co.body.allowed, undefined);
  assert.deepEqual(Object.keys(co.body.checks), ['passed', 'hits']);
  assert.ok(!co.body.body.includes('##'));
  assert.ok(Array.isArray(w.finishes[0].p_output_masked.paragraphs));
  assert.equal(w.finishes[0].p_checks.allowed, undefined);
});

test('말투(입시정보): 소제목마다 과장 낱말을 보고, 단락 해요체는 막는다 — toneCheck 본문에 "## " 이 섞이지 않고 checks 키 모양은 그대로', async () => {
  const bad = world({
    env: LIVE,
    liveReply: geminiOk(draft([
      { heading: '최초 전형 흐름', text: '서류 평가 뒤 면담이 이어집니다.' },
      { heading: '준비할 점', text: '서류를 미리 챙겨 두세요.' },
    ])),
  });
  const r = await call(bad, adm());
  assert.equal(r.body.reason, 'rejected', JSON.stringify(r.body));
  assert.deepEqual(r.body.hits.filter((h) => h.rule === 'exaggeration').map((h) => [h.field, h.match]), [['heading', '최초']]);
  assert.deepEqual(r.body.hits.filter((h) => h.rule === 'haeyo').map((h) => [h.field, h.match]), [['body', '두세요']]);
  for (const h of [...r.body.hits, ...(r.body.tone_warns ?? [])]) assert.ok(!h.sentence.includes('#'), h.sentence);
  assert.equal(bad.finishes[0].p_outcome, 'rejected');

  // 통과 + 말투 경고(요약 두 문장): checks 는 passed · hits(+ allowed)만, 경고는 맨 위 tone_warns
  const ok = world({ env: LIVE, liveReply: geminiOk(draft([{ heading: '전형 흐름', text: '서류 평가 뒤 면담이 이어집니다.' }])) });
  const r2 = await call(ok, adm());
  assert.equal(r2.body.ok, true, JSON.stringify(r2.body));
  assert.deepEqual(Object.keys(r2.body.checks).filter((k) => k !== 'allowed'), ['passed', 'hits']);
  assert.ok(r2.body.tone_warns.some((h) => h.rule === 'summary_multi'));
  for (const h of r2.body.tone_warns) assert.ok(!h.sentence.includes('#'), h.sentence);
  assert.ok(!JSON.stringify(ok.finishes[0].p_checks).includes('summary_multi'));

  // 가짜 통과 문장(입시정보)은 말투 경고 0
  const fake = await call(world(), adm());
  assert.equal(fake.body.ok, true, JSON.stringify(fake.body));
  assert.equal(fake.body.tone_warns, undefined);
});

test('학사 낱말(입시정보, 계획서 Mf8Qz3Lk6Rt2Wn9 C4 — P1b): 입력 칸에 있는 학사 낱말은 허용, 없는 것은 term_word, "다음 방학"의 "다음"은 그대로 막는다', async () => {
  const w = world({
    env: LIVE,
    liveReply: geminiOk(
      draft([
        { heading: '전형 흐름', text: '방학 동안 서류 평가를 준비합니다.' },
        { heading: '준비할 점', text: '개학 전에 탐구 경험을 정리합니다.' },
      ]),
    ),
  });
  const r = await call(w, adm({ topic: '[가짜] 방학 동안 준비할 과학고 전형 정리', points: [] }));
  assert.equal(r.body.reason, 'rejected', JSON.stringify(r.body));
  const rules = r.body.hits.map((h) => `${h.rule}:${h.match}`);
  assert.deepEqual(rules.filter((x) => /방학|개학/.test(x)), ['term_word:개학']);
  assert.equal(r.body.allowed.find((a) => a.token === '방학')?.source, '주제');
  const w2 = world({ env: LIVE, liveReply: geminiOk(draft([{ heading: '전형 흐름', text: '다음 방학 동안 서류 평가를 준비합니다.' }])) });
  const r2 = await call(w2, adm({ topic: '[가짜] 방학 동안 준비할 과학고 전형 정리', points: [] }));
  assert.ok(r2.body.hits.some((h) => h.rule === 'relative_date' && h.match.startsWith('다음')), JSON.stringify(r2.body.hits));
});
