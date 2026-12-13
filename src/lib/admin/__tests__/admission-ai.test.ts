/**
 * 통합 입시정보(admission_info) 글 만들기 — 화면 쪽 순수 함수 시험(입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-I W-E).
 * 입력 칸 정리 · 검사(editor/admission-fields.ts) · AI 요청 모양 · 화면 재검사 문맥 · 허용 낱말 기록(ai-write.ts · ai-sources.ts)
 * · 확인 상자 묶음(ai-allowed.ts) · 틀 고르기 · 글 만들기 화면 열기(template-pick.ts · template-gate.ts).
 * 서버 · 키 · 브라우저 없이 돈다. 시험 값은 모두 지어낸 [가짜] 값.
 * 실행: node --test src/lib/admin/__tests__/admission-ai.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMISSION_ALLOW_SOURCE,
  ADMISSION_REFERENCE_MAX,
  AI_TEMPLATES,
  ASK_FIELD_LABEL,
  admissionAllowTerms,
  admissionInputs,
  aiTemplate,
  applyAnswers,
  buildRequest,
  checkContext,
  draftOf,
  noAnswers,
  ownerHint,
  readResponse,
  setAnswer,
} from '../ai-write.ts';
import { inputLines, leftoverHits, readAiOutput, sourcesRow, type AiUsed } from '../ai-sources.ts';
import { admissionClean, admissionMoreFilled, admissionProblem, admissionRaw, emptySchedule } from '../editor/admission-fields.ts';
import { allowedGroups, needsRefConfirm } from '../ai-allowed.ts';
import { OWNER_ONLY_TEMPLATES, templateGroups } from '../editor/template-pick.ts';
import { writeOpens } from '../template-gate.ts';

/** 화면 입력 칸 값(빈 줄 · 날짜 · 시간 · 출처가 섞여 있음) */
const RAW = {
  topic: ' [가짜] 2027학년도 과학고 자기주도학습전형 정리 ',
  schools: ['', '가짜경기북과학고', '  '],
  schedules: [
    { label: '1단계 서류 평가', start_date: '2026-04-01', end_date: '2026-04-03', time: '10:00', note: '온라인 접수' },
    emptySchedule(),
    { label: '2단계 출석 면담', start_date: '2026-05-10', end_date: '', time: '', note: '' },
  ],
  points: ['서류 평가 뒤 면담', ''],
  source_name: '[가짜] 학교 모집 요강',
  source_url: 'https://example.com/guide',
};

// ── 입력 칸 정리 · 검사 ─────────────────────────────────

test('입력 칸 정리: 앞뒤 빈칸 · 빈 학교 · 빈 요점 · 모두 빈 일정 줄을 버리고, 화면 줄 번호 대응표를 남긴다', () => {
  const c = admissionClean(admissionRaw(RAW));
  assert.equal(c.data.topic, '[가짜] 2027학년도 과학고 자기주도학습전형 정리');
  assert.deepEqual(c.data.schools, ['가짜경기북과학고']);
  assert.deepEqual(c.data.points, ['서류 평가 뒤 면담']);
  assert.deepEqual(
    c.data.schedules.map((s) => s.label),
    ['1단계 서류 평가', '2단계 출석 면담'],
  );
  assert.deepEqual(c.rows, { schools: [1], schedules: [0, 2], points: [0] });
  assert.equal(c.data.source_name, '[가짜] 학교 모집 요강');
  // 모르는 칸 · 모양이 틀린 값은 빈 값으로
  assert.deepEqual(admissionRaw({ topic: 3, schools: 'x', extra: 1 }), { topic: '', schools: [], schedules: [], points: [], source_name: '', source_url: '' });
});

test('입력 칸 검사: 필수는 주제 하나(분류는 화면이 따로) — 주제만 적으면 통과, 임시저장은 주제가 비어도 통과', () => {
  const only = admissionRaw({ topic: '[가짜] 영재학교 전형 정리' });
  assert.equal(admissionProblem(only), null);
  assert.equal(admissionMoreFilled(only), false, '접힌 칸에 값이 없으면 처음에 접어 둔다');
  assert.equal(admissionMoreFilled(only, '참고 글'), true);
  const empty = admissionRaw({});
  assert.deepEqual(admissionProblem(empty)?.key, 'topic');
  assert.equal(admissionProblem(empty, true), null, '임시저장: 주제가 비어도 다른 칸이 맞으면 저장');
  assert.equal(admissionProblem(admissionRaw(RAW)), null);
});

test('입력 칸 검사: 걸린 칸 열쇠는 화면 줄(빈 줄을 버리기 전 차례)로 돌린다', () => {
  // 일정 셋째 줄(화면 2번)에 "무엇" 없이 날짜만 → schedules.2.label
  const raw = admissionRaw({ topic: '[가짜] 전형 정리', schedules: [emptySchedule(), emptySchedule(), { ...emptySchedule(), start_date: '2026-04-01' }] });
  const p = admissionProblem(raw);
  assert.ok(p, '무엇이 빈 일정 줄은 걸린다');
  assert.equal(p.key, 'schedules.2.label');
  assert.ok(p.message.includes('3'), p.message);
  // 출처 주소가 주소 꼴이 아니면 source_url
  const url = admissionProblem(admissionRaw({ topic: '[가짜] 전형 정리', source_url: 'javascript:alert(1)' }));
  assert.equal(url?.key, 'source_url');
});

// ── AI 요청 모양 ───────────────────────────────────────

test('틀: admission_info 는 AI 틀이고, 물음 칸 이름 6개(서버 suspects field)를 한글로 보인다', () => {
  assert.ok(AI_TEMPLATES.includes('admission_info'));
  assert.equal(aiTemplate('admission_info'), true);
  for (const k of ['admission_topic', 'school', 'schedule_label', 'schedule_note', 'point', 'reference']) assert.ok(ASK_FIELD_LABEL[k], k);
  assert.equal(ASK_FIELD_LABEL.heading, '소제목');
});

test('요청: 분류 · 주제 · 학교 · 일정(무엇 · 덧붙임만) · 요점 · 참고 자료 — 날짜 · 시간 · 출처는 보내지 않는다', () => {
  const { request, allowTerms } = buildRequest({
    template: 'admission_info',
    center_id: null,
    post_id: null,
    templateData: admissionClean(admissionRaw(RAW)).data,
    category: '과학고',
    reference: '[가짜] 출석 면담은 2단계에서 진행합니다. 문의 031-000-0000',
    memo: '[가짜] 면담 준비가 중요하다고 써 주세요',
  });
  assert.equal(request.template, 'admission_info');
  assert.equal(request.center_id, null);
  assert.deepEqual(request.data, {
    category: '과학고',
    topic: '[가짜] 2027학년도 과학고 자기주도학습전형 정리',
    schools: ['가짜경기북과학고'],
    schedules: [
      { label: '1단계 서류 평가', note: '온라인 접수' },
      { label: '2단계 출석 면담', note: '' },
    ],
    points: ['서류 평가 뒤 면담'],
    reference: '[가짜] 출석 면담은 2단계에서 진행합니다. 문의 [전화번호]',
  });
  const sent = JSON.stringify(request);
  for (const raw of ['2026-04-01', '2026-04-03', '10:00', '2026-05-10', 'example.com', '모집 요강', '031-000-0000']) assert.ok(!sent.includes(raw), raw);
  assert.ok((request.screen_masked ?? 0) >= 1, '화면이 가린 곳 수');
  // 허용 낱말 묶음: 서버 request.ts admissionAllowTerms 와 같은 출처 이름 · 순서 · fromReference(빈 덧붙임은 빠짐)
  assert.deepEqual(
    allowTerms.map((t) => [t.source, t.fromReference]),
    [
      ['분류', false],
      ['주제', false],
      ['대상 학교 1번째', false],
      ['일정 표 1줄', false],
      ['일정 표 1줄 덧붙임', false],
      ['일정 표 2줄', false],
      ['전형 요점 1번째', false],
      ['메모', false],
      ['참고 자료', true],
    ],
  );
  assert.ok(allowTerms.every((t) => !t.text.includes('031-000-0000')), '허용 낱말도 가린 뒤 글');
});

test('요청: 필수 두 칸(분류 · 주제)만으로 만든다 — 빈 목록 · 빈 참고 자료', () => {
  const { request, allowTerms } = buildRequest({ template: 'admission_info', center_id: null, post_id: null, templateData: { topic: '[가짜] 영재학교 전형 정리' }, category: '영재학교', memo: '' });
  assert.deepEqual(request.data, { category: '영재학교', topic: '[가짜] 영재학교 전형 정리', schools: [], schedules: [], points: [], reference: '' });
  assert.deepEqual(
    allowTerms.map((t) => t.source),
    ['분류', '주제'],
  );
});

test('요청: 참고 자료는 2,500자까지만 보낸다(서버 상한과 같음)', () => {
  assert.equal(ADMISSION_REFERENCE_MAX, 2500);
  const { request } = buildRequest({ template: 'admission_info', center_id: null, post_id: null, templateData: { topic: '[가짜] 정리' }, category: '자사고', reference: '가'.repeat(2600), memo: '' });
  assert.equal((request.data as { reference: string }).reference.length, 2500);
});

test('요청: 일정 순번은 "무엇"이 빈 줄을 버린 뒤 차례(서버와 같음) · 출처 이름 함수', () => {
  const a = admissionInputs({ topic: 't', schedules: [{ label: '', note: '덧붙임만' }, { label: '원서 접수', note: '' }], schools: ['', 'A'], points: [' '] });
  assert.deepEqual(a.schedules, [{ label: '원서 접수', note: '' }]);
  assert.deepEqual(a.schools, ['A']);
  assert.deepEqual(a.points, []);
  assert.equal(ADMISSION_ALLOW_SOURCE.school(0), '대상 학교 1번째');
  assert.equal(ADMISSION_ALLOW_SOURCE.scheduleNote(2), '일정 표 3줄 덧붙임');
  assert.deepEqual(
    admissionAllowTerms({ category: '', topic: '주제', schools: [], schedules: [], points: [], reference: ' ' }, '').map((t) => t.source),
    ['주제'],
  );
});

// ── 응답 읽기 · 화면 재검사 ─────────────────────────────

const SECTIONS = [
  { heading: '전형 흐름', text: '가짜 응답입니다. 가짜경기북과학고 전형은 서류 평가를 거친 뒤 면담으로 이어집니다.' },
  { heading: '준비할 점', text: '가짜 응답입니다. 탐구 경험을 차근차근 정리해 두면 면담에서 자기 생각을 말하기 쉽습니다.' },
];
const okBody = (sections = SECTIONS, extra: Record<string, unknown> = {}) => ({
  ok: true,
  run_id: 31,
  title: '가짜 응답 전형 흐름 정리',
  summary: '가짜 응답입니다. 전형 순서와 준비할 점을 정리했습니다.',
  body: sections.map((s) => `## ${s.heading}\n\n${s.text}`).join('\n\n'),
  sections,
  checks: { passed: true, hits: [] },
  tries_left: null,
  mode: 'fake',
  ...extra,
});
const reqOf = (reference = '') =>
  buildRequest({ template: 'admission_info', center_id: null, post_id: null, templateData: admissionClean(admissionRaw(RAW)).data, category: '과학고', reference, memo: '' });

test('draftOf: 소제목 단락(sections)을 남긴다(PR #118 권고 1) — 모양이 틀리면 없는 것으로', () => {
  const d = draftOf(okBody());
  assert.deepEqual(d?.sections, SECTIONS);
  assert.equal(draftOf({ title: 't', summary: 's', body: 'b', sections: [{ heading: 1, text: 'x' }] })?.sections, undefined);
  assert.equal(draftOf({ title: 't', summary: 's', body: 'b', sections: [] })?.sections, undefined);
  assert.equal(draftOf({ title: 't', body: 'b' })?.sections, undefined);
  assert.equal(draftOf({ title: 't' }), null);
});

test('응답: 입시정보 성공 — 입력 학교 이름을 허용하고(allowed) "## 소제목" 본문을 서식으로 막지 않는다', () => {
  const { allowTerms } = reqOf();
  const r = readResponse(okBody(), 200, [], noAnswers(), { template: 'admission_info', allowTerms });
  assert.equal(r.kind, 'passed', JSON.stringify(r));
  if (r.kind !== 'passed') return;
  assert.deepEqual(r.draft.sections, SECTIONS);
  const school = r.allowed.find((a) => a.token.includes('가짜경기북과학고'));
  assert.ok(school, JSON.stringify(r.allowed));
  assert.equal(school.source, '대상 학교 1번째');
  assert.equal(school.fromReference, false);
  assert.equal(needsRefConfirm(r.allowed), false);
  assert.deepEqual(r.check, { template: 'admission_info', allowTerms });
});

test('응답: 문맥 없이 읽으면(다른 틀처럼) 입력에 없는 학교로 막힌다 — 입시정보는 문맥을 꼭 넘긴다', () => {
  const r = readResponse(okBody(), 200, [], noAnswers());
  assert.equal(r.kind, 'rejected');
});

test('응답: 참고 자료에만 있는 학교는 허용하되 노란 표시(fromReference) — 공개 전 확인이 필요하다', () => {
  const sections = [{ heading: '전형 흐름', text: '가짜 응답입니다. 가짜남부과학고 전형도 서류 평가 뒤 면담으로 이어집니다.' }];
  const { allowTerms } = reqOf('[가짜] 가짜남부과학고도 같은 흐름으로 뽑습니다.');
  const r = readResponse(okBody(sections), 200, [], noAnswers(), { template: 'admission_info', allowTerms });
  assert.equal(r.kind, 'passed', JSON.stringify(r));
  if (r.kind !== 'passed') return;
  const ref = r.allowed.find((a) => a.token.includes('가짜남부과학고'));
  assert.ok(ref, JSON.stringify(r.allowed));
  assert.equal(ref.source, '참고 자료');
  assert.equal(ref.fromReference, true);
  assert.equal(needsRefConfirm(r.allowed), true);
  // 이름 답을 바꿔 다시 검사해도 같은 문맥(허용 낱말)을 쓴다
  const again = applyAnswers(r, [], setAnswer(noAnswers(), '면담', 'no'));
  assert.equal(again.kind, 'passed');
  if (again.kind === 'passed') assert.deepEqual(again.allowed, r.allowed);
});

test('응답: 입시정보 길이 한도(AI_LIMITS_FOR) — 소제목 20자를 넘으면 막는다', () => {
  const { allowTerms } = reqOf();
  const long = [{ heading: '가'.repeat(21), text: '가짜 응답입니다. 서류 평가 뒤 면담이 이어집니다.' }];
  const r = readResponse(okBody(long), 200, [], noAnswers(), { template: 'admission_info', allowTerms });
  assert.equal(r.kind, 'rejected');
  const ctx = checkContext([], noAnswers(), { template: 'admission_info', allowTerms });
  assert.equal(ctx.allowGeneric, true);
  assert.equal(ctx.limits?.heading, 20);
  assert.equal(checkContext([], noAnswers(), undefined).allowTerms, undefined, '다른 틀은 지금 그대로');
});

test('응답: 원장님만 · 통합만 거절(서버 handler.ts 실제 모양 — HTTP 200)은 실패로 읽고 code · 원장님 안내를 남긴다', () => {
  // handler.ts 3-1: 운영실 → fail('error', 'owner_only'), request.ts parseRequest: 센터 값 → fail('input', 'admission_hub_only')
  const cases = [
    { reason: 'error', code: 'owner_only', hint: '입시정보 AI 문장 만들기는 원장님 계정만 쓸 수 있습니다(서버 owner_only).' },
    { reason: 'input', code: 'admission_hub_only', hint: '입시정보는 통합 글(센터 없음)로만 보낼 수 있습니다(서버 admission_hub_only).' },
  ] as const;
  for (const c of cases) {
    const r = readResponse({ ok: false, reason: c.reason, code: c.code, message: '[가짜] 서버 문구', run_id: null, tries_left: null, masked: 0 }, 200);
    assert.equal(r.kind, 'failed', c.code);
    if (r.kind !== 'failed') continue;
    assert.equal(r.reason, c.reason);
    assert.equal(r.code, c.code);
    assert.equal(r.status, 200);
    assert.equal(ownerHint(r), c.hint);
  }
});

test('남음 검사: AI 소제목(heading) 걸림도 본문에 그대로 남아 있으면 공개를 막는다(PR #124 채점 막음 1)', () => {
  const heading = { rule: 'unknown_school', field: 'heading', sentence: '가짜남부과학고 안내', match: '가짜남부과학고', label: '입력에 없는 학교 이름' };
  const body = '## 가짜남부과학고 안내\n\n가짜 응답입니다. 서류 평가 뒤 면담이 이어집니다.';
  const used: AiUsed = { run_id: 5, run_ids: [5], title: '가짜 전형 정리', summary: '가짜 요약입니다.', body, passed: false, hits: [heading] };
  const now = { title: used.title, summary: used.summary, body };
  assert.deepEqual(leftoverHits(used, now), [heading], '소제목을 고치지 않았는데 남음 0건');
  // 소제목을 고치면 통과
  assert.deepEqual(leftoverHits(used, { ...now, body: body.replace('가짜남부과학고 안내', '전형 흐름') }), []);
  // 칸 전체 걸림(문장 없음 — 소제목 길이 등): 본문이 초안 그대로면 남음, 고치면 통과
  const whole = { ...heading, rule: 'too_long', sentence: '', match: '' };
  assert.equal(leftoverHits({ ...used, hits: [whole] }, now).length, 1);
  assert.equal(leftoverHits({ ...used, hits: [whole] }, { ...now, body: '## 전형 흐름\n\n고친 문장입니다.' }).length, 0);
  // 모르는 칸은 지금처럼 세지 않는다
  assert.deepEqual(leftoverHits({ ...used, hits: [{ ...heading, field: 'memo' }] }, now), []);
});

// ── 기록 · 확인 상자 ────────────────────────────────────

test('기록: 허용 낱말(allowed)을 ai_output 에 남기고 되읽는다 · 보낸 자료 줄(날짜 · 시간 없이, 참고 자료는 글자 수만)', () => {
  const { request } = reqOf('[가짜] 참고 글');
  const allowed = [{ field: 'body', match: '가짜경기북과학고', token: '가짜경기북과학고', source: '대상 학교 1번째', fromReference: false }];
  const used: AiUsed = { run_id: 3, run_ids: [3], title: 't', summary: 's', body: 'b', passed: true, hits: [], allowed };
  const row = sourcesRow(77, request, used);
  assert.deepEqual(readAiOutput(row.ai_output)?.allowed, allowed);
  assert.equal(readAiOutput({ title: 't', body: 'b', passed: true })?.allowed, undefined, '옛 기록');
  const lines = inputLines(request);
  assert.ok(lines);
  const by = Object.fromEntries(lines.map((l) => [l.label, l.value]));
  assert.equal(by['분류'], '과학고');
  assert.equal(by['대상 학교'], '가짜경기북과학고');
  assert.equal(by['일정(무엇 · 덧붙임)'], '1단계 서류 평가 · 온라인 접수\n2단계 출석 면담');
  assert.equal(by['참고 자료'], `${[...'[가짜] 참고 글'].length}자(가린 뒤)`);
});

test('확인 상자 묶음: 입력 칸 출처(차례) → 참고 자료(노란 표시) → 일반어, 같은 낱말은 한 번', () => {
  const a = (token: string, source: string, fromReference = false) => ({ field: 'body', match: token, token, source, fromReference });
  const g = allowedGroups([a('과학고', '일반어'), a('가짜남부과학고', '참고 자료', true), a('가짜경기북과학고', '대상 학교 1번째'), a('가짜경기북과학고', '대상 학교 1번째'), a('면담', '일정 표 2줄')]);
  assert.deepEqual(
    g.map((x) => [x.source, x.tokens, x.yellow, x.generic]),
    [
      ['대상 학교 1번째', ['가짜경기북과학고'], false, false],
      ['일정 표 2줄', ['면담'], false, false],
      ['참고 자료', ['가짜남부과학고'], true, false],
      ['일반어', ['과학고'], false, true],
    ],
  );
  assert.equal(needsRefConfirm([]), false);
  assert.equal(needsRefConfirm(undefined), false);
});

// ── 틀 고르기 · 화면 열기 ──────────────────────────────

test('틀 고르기: 통합 입시정보 묶음은 원장님에게만 — 운영실(기본)은 보이지 않는다', () => {
  assert.deepEqual([...OWNER_ONLY_TEMPLATES], ['admission_info']);
  const codes = (isOwner: boolean) => templateGroups(isOwner).flatMap((g) => g.codes);
  assert.ok(!codes(false).includes('admission_info'));
  assert.ok(!templateGroups().flatMap((g) => g.codes).includes('admission_info'));
  const own = templateGroups(true).find((g) => g.key === 'admission');
  assert.deepEqual(own?.codes, ['admission_info']);
});

test('글 만들기 화면 열기: 통합 입시정보 글은 원장님이면 상태와 관계없이, 운영실은 열지 않는다', () => {
  for (const status of ['draft', 'pending', 'published']) {
    assert.equal(writeOpens({ template: 'admission_info', status }, true), true, status);
    assert.equal(writeOpens({ template: 'admission_info', status }, false), false, status);
  }
});
