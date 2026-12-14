/**
 * whub-ingest 유형 C(exam_honors_list — 내신 우수자 명단, 그림 없이 명단만 받아 홈페이지가 그린다) 시험.
 * 규격 경계값 · 가림 꼴 · 90점 미만 · 줄 수 상한 · 본문(접는 명단) · 안전장치 · 흐름(멱등) — 모의 Deps, 네트워크 · 키 없음.
 * 이름 · 학교는 모두 지어낸 가짜 값이다(test-fixtures.mjs). 실행: node --test supabase/functions/whub-ingest/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { blocksToHtml, inlineText, parseBody } from '../../../src/lib/post-body.ts';
import { HONORS_LIST_LIMITS, HONORS_LIST_OPEN_MAX, KIND_CATEGORY } from './config.ts';
import { hmacHex } from './auth.ts';
import { handle } from './handler.ts';
import { checkIngestText, isMaskedName, isSchoolForm } from './guard.ts';
import { parseRequest } from './request.ts';
import { defaultHonorsListSummary, defaultHonorsListTitle, renderPost, ROSTER_HEAD, sortRowsBySchool } from './render.ts';
import { fakeGroups, fakeRows, honorsBody, honorsListBody, NOW_MS, NOW_SEC, ROSTER_CASES, SECRET } from './test-fixtures.mjs';

/** 400 거절. field 는 걸린 칸 자리(값은 넣지 않는다) — 묶음 · 줄 칸은 groups[i].rows[j].score 꼴, 공통 칸(동의 · 문구 등)은 없음 */
const bad = (code, field) => ({ ok: false, code, status: 400, ...(field === undefined ? {} : { field }) });
const ok = (body) => {
  const r = parseRequest(body);
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.value;
};
const rosters = (body) => parseBody(body).blocks.filter((b) => b.t === 'roster');
const rowsOf = (b) => b.table.rows.map((r) => r.map(inlineText));
const total = (counts) => Object.values(counts).reduce((a, b) => a + b, 0);

// ── 요청 모양 ─────────────────────────────────────────

test('요청: 정상 명단은 묶음 · 줄 순서를 받은 그대로 두고, 글자 칸은 NFC · 앞뒤 빈칸을 정리한다', () => {
  const body = honorsListBody({ caption: '  설명  ', groups: [{ label: ' 중3 ', rows: [{ name: ' 가O진 ', school: ' 가짜숲중학교 ', grade: '중3', score: 95.5 }] }, ...fakeGroups({ 중1: 3 })] });
  const v = ok(body);
  assert.equal(v.kind, 'exam_honors_list');
  assert.equal(v.consent_checked, true);
  assert.equal(v.criteria, '90점 이상');
  assert.equal(v.caption, '설명');
  assert.deepEqual(v.groups.map((g) => g.label), ['중3', '중1']);
  assert.deepEqual(v.groups[0].rows[0], { name: '가O진', school: '가짜숲중학교', grade: '중3', score: 95.5 });
  assert.deepEqual(
    v.groups[1].rows.map((r) => r.name),
    body.groups[1].rows.map((r) => r.name),
  );
  assert.equal('image' in v, false);
});

test('요청: 동의 · 기준 · 범위 학교 학년(센터 전체 · 전체 · 중등 전체)', () => {
  assert.deepEqual(parseRequest(honorsListBody({ consent_checked: undefined })), bad('consent_required', 'consent_checked'));
  assert.deepEqual(parseRequest(honorsListBody({ consent_checked: 'true' })), bad('consent_required', 'consent_checked'));
  assert.deepEqual(parseRequest(honorsListBody({ criteria: '' })), bad('bad_criteria', 'criteria'));
  assert.deepEqual(parseRequest(honorsListBody({ criteria: '   ' })), bad('bad_criteria', 'criteria'));
  assert.equal(ok(honorsListBody({ criteria: '가'.repeat(40) })).criteria.length, 40);
  assert.deepEqual(parseRequest(honorsListBody({ criteria: '가'.repeat(41) })), bad('bad_criteria', 'criteria'));
  assert.equal(ok(honorsListBody({ criteria: '만점' })).criteria, '만점');
  for (const [school_name, grade] of [['센터 전체', '전체'], ['센터 전체', '중등 전체'], ['가짜중학교', '중2']]) ok(honorsListBody({ school_name, grade }));
  assert.deepEqual(parseRequest(honorsListBody({ caption: '가'.repeat(301) })), bad('bad_caption', 'caption'));
  assert.equal(ok(honorsListBody({ caption: '가'.repeat(300) })).caption.length, 300);
});

test('요청: 묶음 1~4 · 이름 닫힌 목록 · 겹침 없음 · 줄 1~200 · 전체 500줄', () => {
  assert.deepEqual(parseRequest(honorsListBody({ groups: [] })), bad('bad_groups', 'groups'));
  assert.deepEqual(parseRequest(honorsListBody({ groups: undefined })), bad('bad_groups', 'groups'));
  assert.deepEqual(parseRequest(honorsListBody({ groups: {} })), bad('bad_groups', 'groups'));
  assert.deepEqual(parseRequest(honorsListBody({ groups: [{ label: '중1', rows: [] }] })), bad('bad_groups', 'groups[0].rows'));
  const five = [...fakeGroups({ 중1: 1, 중2: 1, 중3: 1, 고등: 1 }), { label: '중1', rows: fakeRows('중1', 1) }];
  assert.deepEqual(parseRequest(honorsListBody({ groups: five })), bad('bad_groups', 'groups'));
  assert.deepEqual(parseRequest(honorsListBody({ groups: [{ label: '초6', rows: fakeRows('중1', 1) }] })), bad('bad_group_label', 'groups[0].label'));
  assert.deepEqual(parseRequest(honorsListBody({ groups: [{ label: '고1', rows: fakeRows('고등', 1) }] })), bad('bad_group_label', 'groups[0].label'));
  const dup = [...fakeGroups({ 중2: 2 }), ...fakeGroups({ 중2: 1 })];
  assert.deepEqual(parseRequest(honorsListBody({ groups: dup })), bad('bad_group_label', 'groups[1].label'));
  // 한 묶음 200줄은 받고 201줄은 막는다
  assert.equal(ok(honorsListBody({}, { 중2: 200 })).groups[0].rows.length, 200);
  assert.deepEqual(parseRequest(honorsListBody({}, { 중2: 201 })), bad('too_many_rows', 'groups[0].rows'));
  // 전체 500줄은 받고 501줄은 막는다
  assert.equal(HONORS_LIST_LIMITS.totalRows, 500);
  const five100 = { 중1: 200, 중2: 200, 중3: 100 };
  assert.equal(ok(honorsListBody({}, five100)).groups.length, 3);
  assert.deepEqual(parseRequest(honorsListBody({}, { ...five100, 고등: 1 })), bad('too_many_rows', 'groups'));
  // 실제 최대 규모(240줄, 한 묶음 88줄)
  assert.equal(total(ROSTER_CASES.max), 240);
  ok(honorsListBody({}, ROSTER_CASES.max));
});

test('요청: 줄 칸 — 이름 2~20자 · 학교 1~40자 · 묶음에 맞는 학년 · 모두 필수', () => {
  const one = (row) => honorsListBody({ groups: [{ label: '고등', rows: [{ name: '가O진', school: '가짜고등학교', grade: '고2', score: 99, ...row }] }] });
  const R = 'groups[0].rows[0].';
  ok(one({}));
  assert.deepEqual(parseRequest(one({ name: undefined })), bad('bad_row_name', R + 'name'));
  assert.deepEqual(parseRequest(one({ name: 'O' })), bad('bad_row_name', R + 'name'));
  assert.deepEqual(parseRequest(one({ name: ' 가 ' })), bad('bad_row_name', R + 'name'));
  ok(one({ name: `J${'O'.repeat(19)}` }));
  assert.deepEqual(parseRequest(one({ name: `J${'O'.repeat(20)}` })), bad('bad_row_name', R + 'name'));
  assert.deepEqual(parseRequest(one({ school: '' })), bad('bad_row_school', R + 'school'));
  assert.deepEqual(parseRequest(one({ school: undefined })), bad('bad_row_school', R + 'school'));
  ok(one({ school: '가'.repeat(40) }));
  assert.deepEqual(parseRequest(one({ school: '가'.repeat(41) })), bad('bad_row_school', R + 'school'));
  for (const grade of ['고1', '고2', '고3']) ok(one({ grade }));
  for (const grade of ['중3', '고4', '전체', '', undefined]) assert.deepEqual(parseRequest(one({ grade })), bad('bad_row_grade', R + 'grade'), String(grade));
  const mid = honorsListBody({ groups: [{ label: '중1', rows: [{ name: '가O', school: '가짜중학교', grade: '중2', score: 90 }] }] });
  assert.deepEqual(parseRequest(mid), bad('bad_row_grade', R + 'grade'));
  assert.deepEqual(parseRequest(honorsListBody({ groups: [{ label: '중1', rows: ['가O'] }] })), bad('bad_row', 'groups[0].rows[0]'));
});

test('요청: 점수 90~100(90 미만은 score_below_min), 숫자만, 소수 둘째 자리까지', () => {
  const one = (score) => honorsListBody({ groups: [{ label: '중1', rows: [{ name: '가O', school: '가짜중학교', grade: '중1', score }] }] });
  for (const s of [90, 90.5, 99.25, 100]) assert.equal(ok(one(s)).groups[0].rows[0].score, s);
  for (const s of [89.99, 89, 0, -1]) assert.deepEqual(parseRequest(one(s)), bad('score_below_min', 'groups[0].rows[0].score'), String(s));
  for (const s of [100.01, 101, '95', null, undefined, Number.NaN, Infinity, 95.333]) assert.deepEqual(parseRequest(one(s)), bad('bad_score', 'groups[0].rows[0].score'), String(s));
});

test('요청: 400 의 field 는 걸린 줄 자리(묶음 · 줄 번호 · 칸) — 값은 넣지 않는다', () => {
  const body = honorsListBody({}, { 중1: 3, 중2: 40 });
  body.groups[1].rows[37].score = 89.5;
  assert.deepEqual(parseRequest(body), bad('score_below_min', 'groups[1].rows[37].score'));
  body.groups[1].rows[37].score = 95;
  body.groups[1].rows[12].school = 'x'.repeat(41);
  const r = parseRequest(body);
  assert.deepEqual(r, bad('bad_row_school', 'groups[1].rows[12].school'));
  assert.equal(JSON.stringify(r).includes('xxx'), false);
});

test('요청: 유형 B(그림) · A 는 그대로 — 유형 B 는 groups 를 무시하고 그림을 요구한다', () => {
  assert.equal(ok(honorsBody({ groups: fakeGroups({ 중1: 1 }) })).kind, 'exam_honors');
  assert.deepEqual(parseRequest(honorsBody({ image: undefined, groups: fakeGroups({ 중1: 1 }) })), bad('bad_image', 'image'));
  assert.deepEqual(parseRequest({ ...honorsListBody(), kind: 'exam_honor_list' }), bad('bad_kind', 'kind'));
  assert.equal(KIND_CATEGORY.exam_honors_list, '내신 우수자');
});

// ── 가림 꼴 ──────────────────────────────────────────

test('가림 꼴: 고정 묶음(W-HUB naesin_calc.ts maskName — 받음 6 · 안 받음 9)', () => {
  const accept = ['김O현', '이O', '김OO', '남OO수', 'JOOOO', 'LO'];
  const reject = ['김민현', '김o현', '김0현', '김○현', '김 O 현', 'O민현', '남궁O수', '선우O', '김민O'];
  for (const n of accept) assert.equal(isMaskedName(n), true, n);
  for (const n of reject) assert.equal(isMaskedName(n), false, n);
});

test('가림 꼴: W-HUB 규칙(1 · 2자 김O · 3자 김O현 · 4자 이상 남OO현 · 한글 아님 JOOO)의 다른 꼴', () => {
  for (const n of ['김O', '김O현', '남OO현', '독OOO준', 'JOOO', 'OOOO', 'AO', 'ÉOO', `J${'O'.repeat(19)}`]) assert.equal(isMaskedName(n), true, n);
  assert.equal(isMaskedName(`J${'O'.repeat(20)}`), false, '21자');
  const real = [
    '김민수', // 가림 없음
    '김민', // 가림 없음
    '김o현', // 소문자 o
    '김Ｏ현', // 전각 O
    '김0현', // 숫자 0
    'O민수', // 성을 가림
    '남O민현', // 4자인데 가운데 일부만
    'John', // 가림 없음
    'JOhn', // 일부만
    'J O', // 빈칸
    'ㄱO', // 낱자
    '김*현', // 다른 가림 글자
  ];
  for (const n of real) assert.equal(isMaskedName(n), false, n);
});

test('가림 꼴이 아닌 이름은 422 unmasked_name(칸 자리만 — 이름 글자는 응답에 없음), 다른 줄은 막지 않는다', () => {
  const body = honorsListBody();
  body.groups[1].rows[2].name = '가나다';
  const req = ok(body);
  const g = checkIngestText(req, renderPost(req));
  assert.deepEqual(g.blocks, [{ field: 'groups[1].rows[2].name', rule: 'unmasked_name' }]);
  assert.equal(JSON.stringify(g).includes('가나다'), false);
});

// ── 본문(접는 명단) ───────────────────────────────────

test('본문: 1줄 · 34줄 · 240줄 — 묶음마다 접는 명단 하나, 줄은 학교 가나다순 · 칸(이름 · 학교 · 학년 · 점수) 그대로', () => {
  for (const [name, counts] of Object.entries(ROSTER_CASES)) {
    const req = ok(honorsListBody({}, counts));
    const post = renderPost(req);
    const blocks = rosters(post.body);
    assert.equal(blocks.length, Object.keys(counts).length, name);
    const n = total(counts);
    blocks.forEach((b, i) => {
      const g = req.groups[i];
      assert.equal(inlineText(b.title), `${g.label} · ${g.rows.length}명`);
      assert.deepEqual(b.table.head.map(inlineText), [...ROSTER_HEAD]);
      assert.deepEqual(
        rowsOf(b),
        sortRowsBySchool(g.rows).map((r) => [r.name, r.school, r.grade, String(r.score)]),
      );
      // 40줄까지 모두 펼침, 넘으면 모두 접힘
      assert.equal(b.open, n <= HONORS_LIST_OPEN_MAX, `${name} open`);
    });
    // 글 머리: 기준 · 인원
    const list = parseBody(post.body).blocks.find((b) => b.t === 'list');
    assert.deepEqual(list.items.map(inlineText), ['기준: 90점 이상', `인원: ${n}명`]);
    assert.equal(post.body.includes('학년 제목을 누르면'), n > HONORS_LIST_OPEN_MAX, name);
    assert.deepEqual(post.images, []);
    assert.equal(post.cover_url, null);
    // 대괄호 자리표시를 만들지 않는다
    assert.equal(/\[[^[\]\n]{1,200}\](?!\()/.test(post.body), false);
  }
});

test('본문: 묶음 안 줄은 학교 이름 가나다순, 같은 학교 안은 받은 순서(점수순으로 바꾸지 않는다)', () => {
  const rows = [
    { name: '가O', school: '하늘중', grade: '중1', score: 90 },
    { name: '나O', school: '가람중학교', grade: '중1', score: 91 },
    { name: '다O', school: '하늘중', grade: '중1', score: 100 },
    { name: '라O', school: '나래중학교', grade: '중1', score: 95 },
    { name: '마O', school: '가람중학교', grade: '중1', score: 99 },
  ];
  const req = ok(honorsListBody({ groups: [{ label: '중1', rows }] }));
  assert.deepEqual(rowsOf(rosters(renderPost(req).body)[0]).map((r) => r[0]), ['나O', '마O', '라O', '가O', '다O']);
  // 받은 배열은 그대로(멱등 해시는 받은 순서 기준)
  assert.deepEqual(req.groups[0].rows.map((r) => r.name), ['가O', '나O', '다O', '라O', '마O']);
});

test('본문: 40줄은 펼침, 41줄은 접힘(경계)', () => {
  assert.equal(rosters(renderPost(ok(honorsListBody({}, { 중1: 40 }))).body)[0].open, true);
  assert.equal(rosters(renderPost(ok(honorsListBody({}, { 중1: 40, 중2: 1 }))).body).every((b) => !b.open), true);
});

test('본문: 학교 칸의 | · 빈칸은 표를 깨지 않는다, 화면 마크업은 <details> · 표 머리 · 줄 머리(th scope=row)', () => {
  const body = honorsListBody({ groups: [{ label: '중1', rows: [{ name: '가O진', school: '가짜 | 중학교  분교', grade: '중1', score: 100 }] }] });
  const post = renderPost(ok(body));
  const [b] = rosters(post.body);
  assert.deepEqual(rowsOf(b), [['가O진', '가짜 | 중학교 분교', '중1', '100']]);
  const html = blocksToHtml([b]);
  assert.ok(html.startsWith('<details class="post-roster" open=""><summary class="post-roster__head">중1 · 1명</summary>'), html);
  assert.ok(html.includes('<th scope="row">가O진</th><td>가짜 | 중학교 분교</td><td>중1</td><td>100</td>'), html);
});

test('본문: 명단 칸의 마크다운 · 링크 · 맨 주소는 글자 그대로(굵게 · 링크로 그리지 않음)', () => {
  const rows = [
    { name: '가O', school: '**굵은**중학교', grade: '중1', score: 99 },
    { name: '나O', school: '[가짜중학교](https://fake.invalid)', grade: '중1', score: 98 },
    { name: '다O', school: 'https://fake.invalid/중', grade: '중1', score: 97 },
    { name: '라O', school: '*기울*중', grade: '중1', score: 96 },
  ];
  const [b] = rosters(renderPost(ok(honorsListBody({ groups: [{ label: '중1', rows }] }))).body);
  const html = blocksToHtml([b]);
  for (const tag of ['<strong', '<em', '<a ', 'href=']) assert.equal(html.includes(tag), false, tag);
  assert.ok(html.includes('<td>**굵은**중학교</td>'), html);
  assert.ok(html.includes('<td>[가짜중학교](https://fake.invalid)</td>'), html);
  assert.ok(html.includes('<td>https://fake.invalid/중</td>'), html);
});

test('기본 제목 · 요약 · 머리 글: 범위 말("센터 전체" · "전체")은 빼고, caption 이 있으면 머리 글로 쓴다', () => {
  const all = ok(honorsListBody());
  assert.equal(defaultHonorsListTitle(all), '2026년 2학기 수학 기말고사 우수자');
  assert.equal(defaultHonorsListSummary(all), '기말고사 수학 90점 이상 우수자 34명의 명단입니다.');
  assert.ok(renderPost(all).body.startsWith('2026년 2학기 기말고사 수학 우수자를 학년별로 소개합니다.\n\n- 기준: 90점 이상'));
  const school = ok(honorsListBody({ school_name: '가짜중학교', grade: '중2', caption: '첫 줄\n둘째 줄' }, { 중2: 3 }));
  assert.equal(defaultHonorsListTitle(school), '2026년 2학기 가짜중학교 중2 수학 기말고사 우수자');
  assert.ok(renderPost(school).body.startsWith('첫 줄\n둘째 줄\n\n- 기준'));
  const own = renderPost(ok(honorsListBody({ title: '직접 쓴 제목', summary: '직접 쓴 요약' })));
  assert.equal(own.title, '직접 쓴 제목');
  assert.equal(own.summary, '직접 쓴 요약');
});

// ── 안전장치 ─────────────────────────────────────────

test('안전장치: 240줄 가린 이름은 사람 이름 의심으로 세지 않고 막지도 않는다(명단을 뺀 머리 글만 이름 검사)', () => {
  const req = ok(honorsListBody({}, ROSTER_CASES.max));
  const post = renderPost(req);
  assert.equal(post.checkBody.includes('가O진'), false);
  const g = checkIngestText(req, post);
  assert.deepEqual(g.blocks, []);
  assert.equal(g.summary.name_suspect_count, 0);
  assert.equal(g.summary.version, 'whub-guard-3');
});

test('안전장치: 자유 글 칸(제목 · 요약 · 문구 · 기준)의 이름 검사는 그대로, 학교 칸도 줄마다 막음 검사', () => {
  const cases = [
    [{ caption: '김민수 학생 외 3명입니다.' }, 'body', 'person_name'],
    [{ title: '김민수 학생 축하' }, 'title', 'person_name'],
    [{ summary: '김민수 학생 소식' }, 'summary', 'person_name'],
    [{ criteria: '김민수 학생 기준' }, 'criteria', 'person_name'],
    [{ caption: '문의 010-1234-5678' }, 'body', 'privacy'],
    [{ criteria: '90점​ 이상' }, 'criteria', 'hidden'],
  ];
  for (const [over, field, rule] of cases) {
    const req = ok(honorsListBody(over));
    const blocks = checkIngestText(req, renderPost(req)).blocks;
    assert.ok(blocks.some((b) => b.field === field && b.rule === rule), `${field}:${rule} ${JSON.stringify(blocks)}`);
  }
  const body = honorsListBody();
  body.groups[0].rows[1].school = '가짜중학교 010-1234-5678';
  body.groups[2].rows[0].school = '가짜‮중학교';
  body.groups[3].rows[0].name = '가​O';
  const req = ok(body);
  const blocks = checkIngestText(req, renderPost(req)).blocks;
  assert.ok(blocks.some((b) => b.field === 'groups[0].rows[1].school' && b.rule === 'privacy'), JSON.stringify(blocks));
  assert.ok(blocks.some((b) => b.field === 'groups[2].rows[0].school' && b.rule === 'hidden'), JSON.stringify(blocks));
  assert.ok(blocks.some((b) => b.field === 'groups[3].rows[0].name' && b.rule === 'hidden'), JSON.stringify(blocks));
  assert.equal(JSON.stringify(blocks).includes('010'), false);
});

test('안전장치: 학교 칸은 학교 이름 꼴만(끝이 학교 · 초 · 중 · 고, 끝의 학년 숫자 한 자는 허용) — 실명은 422', () => {
  for (const s of ['가짜중학교', '가짜초등학교', '가짜고등학교', '가짜국제학교', '가짜초', '가짜중', '가짜고', '가짜고2', '가짜중학교 분교 | 중학교']) {
    assert.equal(isSchoolForm(s), true, s);
  }
  for (const s of ['김민현', '가짜학원', '중', '고2', '가짜고12', '가짜중학교 김민현']) assert.equal(isSchoolForm(s), false, s);
  const body = honorsListBody();
  body.groups[1].rows[3].school = '김민현';
  body.groups[2].rows[0].school = '김민수 학생 가짜중학교';
  const req = ok(body);
  const g = checkIngestText(req, renderPost(req));
  assert.ok(g.blocks.some((b) => b.field === 'groups[1].rows[3].school' && b.rule === 'bad_row_school_form'), JSON.stringify(g.blocks));
  assert.ok(g.blocks.some((b) => b.field === 'groups[2].rows[0].school' && b.rule === 'person_name'), JSON.stringify(g.blocks));
  assert.equal(JSON.stringify(g).includes('김민'), false);
});

// ── 흐름 ─────────────────────────────────────────────

/** 가짜 DB(handler.test.mjs 의 world 와 같은 꼴, 필요한 것만) */
function world() {
  const w = { logs: [], posts: [], uploads: [], codes: [] };
  w.deps = {
    env: { WHUB_INGEST_MODE: 'live', WHUB_INGEST_SECRET: SECRET },
    now: () => NOW_MS,
    centerNames: async () => ['김포한강센터'],
    async logStart(row) {
      if (w.logs.some((l) => l.idempotency_key === row.idempotency_key)) return { id: null, error: { code: '23505' } };
      const id = w.logs.length + 1;
      w.logs.push({ id, ...row, status: 'processing', post_id: null });
      return { id, error: null };
    },
    async logFind(key) {
      const l = w.logs.find((x) => x.idempotency_key === key);
      return l ? { status: l.status, payload_sha256: l.payload_sha256, post_id: l.post_id } : null;
    },
    async logFinish(id, patch) {
      Object.assign(w.logs.find((l) => l.id === id), patch);
      return { error: null };
    },
    async upload(bucket, path) {
      w.uploads.push(path);
      return { error: null };
    },
    publicUrl: (bucket, path) => `https://fake.invalid/${bucket}/${path}`,
    async insertPost(row) {
      const id = 500 + w.posts.length;
      w.posts.push({ id, ...row });
      return { id, error: null };
    },
    log: (code) => w.codes.push(code),
  };
  return w;
}

async function send(w, body) {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const sig = await hmacHex(SECRET, String(NOW_SEC), bytes);
  const h = { 'x-whub-timestamp': String(NOW_SEC), 'x-whub-signature': `sha256=${sig}` };
  return handle('POST', { get: (n) => h[n.toLowerCase()] ?? null }, async () => bytes, w.deps);
}

test('흐름: 201 · pending 글 하나(센터 이야기 · 내신 우수자 · 동의 true · 그림 없음 · 올리기 없음), 기록 kind exam_honors_list', async () => {
  const w = world();
  const body = honorsListBody({}, ROSTER_CASES.max);
  const r = await send(w, body);
  assert.equal(r.status, 201, JSON.stringify(r));
  assert.deepEqual(r.body.warnings, { name_suspect_count: 0, tone_warn_count: r.body.warnings.tone_warn_count });
  assert.equal(w.uploads.length, 0);
  const p = w.posts[0];
  assert.equal(p.type, 'story');
  assert.equal(p.center_id, 'gimpo');
  assert.equal(p.category, '내신 우수자');
  assert.equal(p.status, 'pending');
  assert.equal(p.consent_confirmed, true);
  assert.deepEqual(p.images, []);
  assert.equal(p.cover_url, null);
  assert.equal(p.template, null);
  assert.equal(rosters(p.body).reduce((n, b) => n + b.table.rows.length, 0), 240);
  const log = w.logs[0];
  assert.equal(log.kind, 'exam_honors_list');
  assert.equal(log.status, 'succeeded');
  assert.equal(log.storage_path, null);
  assert.equal(JSON.stringify(log.guard_summary).includes('O'), false, '기록에 이름 없음');
});

test('흐름: 멱등 — 같은 키 · 같은 명단은 200(새 글 없음), 같은 키 · 줄 하나 다른 명단은 409', async () => {
  const w = world();
  const body = honorsListBody();
  assert.equal((await send(w, body)).status, 201);
  const again = await send(w, JSON.parse(JSON.stringify(body)));
  assert.deepEqual(again, { status: 200, body: { ok: true, idempotent: true, post_id: 500, status: 'pending' } });
  const changed = honorsListBody();
  changed.groups[0].rows[0].score = 91;
  assert.deepEqual(await send(w, changed), { status: 409, body: { ok: false, error: 'idempotency_payload_mismatch' } });
  // 줄 순서만 바뀌어도 다른 내용(순서대로 그리므로)
  const reordered = honorsListBody();
  reordered.groups[0].rows.reverse();
  assert.equal((await send(w, reordered)).status, 409);
  assert.equal(w.posts.length, 1);
});

test('흐름: 가림 꼴이 아니면 422 — 글 · 기록 없음, 응답 · 함수 기록에 이름 없음 / 90점 미만 · 줄 수 넘침은 400', async () => {
  const w = world();
  const body = honorsListBody();
  body.groups[0].rows[0].name = '가나다';
  const r = await send(w, body);
  assert.equal(r.status, 422);
  const first = { field: 'groups[0].rows[0].name', rule: 'unmasked_name' };
  assert.deepEqual(r.body, { ok: false, error: 'guard_blocked', ...first, blocks: [first] });
  assert.equal((JSON.stringify(r) + w.codes.join('|')).includes('가나다'), false);
  const low = honorsListBody();
  low.groups[1].rows[0].score = 89.5;
  assert.deepEqual(await send(w, low), { status: 400, body: { ok: false, error: 'score_below_min', field: 'groups[1].rows[0].score' } });
  assert.deepEqual(await send(w, honorsListBody({}, { 중1: 201 })), { status: 400, body: { ok: false, error: 'too_many_rows', field: 'groups[0].rows' } });
  // 학교 칸 실명: 422, 값은 응답 · 기록에 없음
  const school = honorsListBody();
  school.groups[3].rows[1].school = '김민현';
  const rs = await send(w, school);
  assert.equal(rs.status, 422);
  assert.equal(rs.body.field, 'groups[3].rows[1].school');
  assert.equal(rs.body.rule, 'bad_row_school_form');
  assert.equal((JSON.stringify(rs) + w.codes.join('|')).includes('김민현'), false);
  assert.equal(w.logs.length, 0);
  assert.equal(w.posts.length, 0);
});
