/**
 * 화면 시험용 가짜 DB 규칙(verify/fake-results.mjs)이 실제 SQL 시험(supabase/tests/result-entries-test.sql, 운영 DB 143건 일치)과
 * 같은 판정을 내는지 — 시험 SQL 의 번호 · 순서 · 기대값을 그대로 옮겼다(SQL 만으로 되는 항목 — to_jsonb · length · pg_stats — 은 뺐다).
 * 실행: node --test src/lib/__tests__/results-db.test.mjs (DB 접속 없음. 이름 · 학교는 시험 SQL 의 지어낸 [가짜] 값)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryTotals, entryWrite, maskName, privateRows, resultRest, resultRpc } from '../../../verify/fake-results.mjs';
import { answer, respond } from '../../../verify/fake-postgrest.mjs';
import { FAKE_RESULT_ENTRIES, FAKE_TABLES, withoutResultTables } from '../../../verify/fake-data.mjs';

const OWNER = { id: '00000000-0000-4000-8000-0000000000a9', role: 'owner', center_id: null };
const SONGDO = { id: '00000000-0000-4000-8000-0000000000b9', role: 'manager', center_id: 'songdo' };
const CHEONGNA = { id: '00000000-0000-4000-8000-0000000000c9', role: 'manager', center_id: 'cheongna' };
const E = (n) => `00000000-0000-4000-8000-0000000009e${n}`;
const F = (n) => `00000000-0000-4000-8000-0000000009f${n}`;
const T0 = '2026-12-08T00:00:00Z';

/** 시험 SQL 의 시스템 넣기(운영실 규칙 없이 값 검사 · 가림 · 공개 기록만) */
function seed() {
  const raw = [
    [E(1), 'songdo', ['songdo', 'cheongna'], 'gifted_school', '[가짜] 가람영재학교', null, 2027, false, '가나다', '[가짜]가람중', 3, true, false, '[가짜] 비고1', true],
    [E(2), 'songdo', ['songdo'], 'science_hs', '[가짜] 나래과학고', null, 2026, false, '가나다라', '[가짜]나래중', 2, false, true, null, true],
    [E(3), 'songdo', ['songdo'], 'gifted_school', '[가짜] 가람영재학교', null, 2027, false, '가나', '[가짜]다솜중', 3, false, false, '[가짜] 비고3', false],
    [E(4), 'cheongna', ['cheongna'], 'elite_hs', '[가짜] 마루고', null, 2026, false, '가', '[가짜]마루중', 3, false, false, null, true],
    [E(5), 'gimpo', ['gimpo', 'songdo'], 'gifted_center', '[가짜] 바다영재원', '[가짜] 수학', null, false, ' AB CD ', '[가짜]바다초', 5, false, false, null, true],
    [E(6), 'songdo', ['songdo'], 'contest', '[가짜] KMC', '[가짜] 대회', null, false, '라마바사아', '[가짜]사랑중', 1, false, false, null, false],
    [E(7), 'songdo', ['songdo', 'gimpo', 'baegot'], 'science_hs', '[가짜] 나래과학고', null, 2019, true, '가나다', '[가짜]아라중', 3, false, false, null, true],
  ];
  return raw.map(([id, center_id, center_ids, category, institution, detail, school_year, year_before, name, origin_school, origin_grade, is_priority, is_early, memo, is_visible]) => {
    const student_name = name.trim();
    return {
      id, center_id, center_ids, category, institution, detail, school_year, year_before, student_name, masked_name: maskName(student_name), origin_school, origin_grade,
      is_priority, is_early, memo, sort_key: null, import_batch: 't9', is_visible, created_at: T0, updated_at: T0, reviewed_at: is_visible ? T0 : null, reviewed_by: null,
    };
  });
}

const tables = { result_entries: seed(), result_settings: [], result_entry_totals: [] };
let clock = 0;
/** PostgREST 요청 하나 → 'ok:N'(돌려받은 줄 수) · 'ok'(본문 없음) · 'fail:코드' */
function q(admin, method, path, body = null, { prefer = '' } = {}) {
  clock += 1;
  const r = resultRest({ method, url: `http://fake/rest/v1/${path}`, body, prefer, admin, tables, now: `2026-12-08T01:${String(clock).padStart(2, '0')}:00Z` });
  q.last = r;
  if (r.status >= 400) return `fail:${r.json.code}`;
  return Array.isArray(r.json) ? `ok:${r.json.length}` : r.json === undefined ? 'ok' : 'ok:1';
}
const row = (id) => tables.result_entries.find((r) => r.id === id);
const sum = (scope) => entryTotals(tables.result_entries).filter((t) => t.scope === scope).reduce((n, t) => n + t.n, 0);
const ins = (values, extra = '') => ['POST', `result_entries?select=id${extra}`, values];
const upd = (id, values) => ['PATCH', `result_entries?id=eq.${id}&select=id`, values];
const del = (id) => ['DELETE', `result_entries?id=eq.${id}&select=id`];
const ROW = { center_id: 'songdo', center_ids: ['songdo'], category: 'contest', institution: 'x', student_name: '가나다' };
const messages = [];
const run = (admin, [method, path, body]) => {
  const got = q(admin, method, path, body ?? null);
  if (q.last.json?.message) messages.push(q.last.json.message);
  return got;
};

test('K 이름 가림(result_mask_name) · 생성 칸 · 실명 앞뒤 빈칸', () => {
  assert.equal(maskName('가나다'), '가O다'); // 501
  assert.equal(maskName('가나다라'), '가OO라'); // 502
  assert.equal(maskName('가나'), '가O'); // 503
  assert.equal(maskName('가'), 'O'); // 504
  assert.equal(maskName('라마바사아'), '라OOO아'); // 505
  assert.equal(maskName(' AB CD '), 'AOOOD'); // 506
  assert.equal(tables.result_entries.map((r) => r.masked_name).join(','), '가O다,가OO라,가O,O,AOOOD,라OOO아,가O다'); // 507
  assert.equal(row(E(5)).student_name, 'AB CD'); // 508
  assert.equal(maskName('\t가나\t'), '\tOO\t', 'btrim 은 빈칸만 지운다(탭은 남음)');
});

test('V 방문자(anon): 14칸만 · 숨긴 줄 안 보임 · 실명 길 모두 42501 · 쓰기 거절', () => {
  const V = null;
  const COLS = 'id,center_ids,category,institution,detail,school_year,year_before,masked_name,origin_school,origin_grade,is_priority,is_early,sort_key,is_visible';
  assert.equal(q(V, 'GET', `result_entries?select=${COLS}`), 'ok:5'); // 601
  assert.deepEqual(Object.keys(q.last.json[0]).sort(), COLS.split(',').sort(), '고른 칸만 돌려준다');
  assert.equal(q(V, 'GET', 'result_entries?select=student_name'), 'fail:42501'); // 602
  assert.equal(q(V, 'GET', 'result_entries?select=*'), 'fail:42501'); // 603
  assert.equal(q(V, 'GET', 'result_entries'), 'fail:42501', 'select 없음 = *');
  assert.equal(q(V, 'GET', 'result_entries?select=id&student_name=eq.가나다'), 'fail:42501'); // 604
  assert.equal(q(V, 'GET', 'result_entries?select=id&order=student_name'), 'fail:42501'); // 605
  assert.equal(q(V, 'GET', 'result_entries?select=id&or=(student_name.like.가*,id.eq.x)'), 'fail:42501', 'or 거르기');
  assert.equal(q(V, 'GET', 'result_entries?select=n:student_name'), 'fail:42501', '별명으로 감춰도');
  for (const c of ['memo', 'import_batch', 'center_id', 'reviewed_by', 'created_at', 'updated_at']) assert.equal(q(V, 'GET', `result_entries?select=${c}`), 'fail:42501', c); // 608~611
  assert.equal(resultRpc({ fn: 'result_entries_private', args: {}, admin: V, tables }).error.code, '42501'); // 613
  assert.equal(resultRpc({ fn: 'result_entries_private', args: { p_ids: [E(1)] }, admin: V, tables }).error.code, '42501'); // 614
  assert.equal(run(V, ins(ROW)), 'fail:42501'); // 616
  assert.equal(q(V, 'PATCH', 'result_entries', { is_visible: false }), 'fail:42501'); // 617
  assert.equal(q(V, 'DELETE', 'result_entries'), 'fail:42501'); // 618
  assert.equal(q(V, 'PATCH', 'result_entries?id=eq.none', { is_visible: false }), 'fail:42501', '맞는 줄이 없어도 권한 거절');
  assert.equal(q(V, 'GET', 'result_entry_totals?select=scope,category,school_year,year_before,n'), `ok:${entryTotals(tables.result_entries).length}`); // 619
  assert.equal(q(V, 'DELETE', 'result_entry_totals'), 'fail:55000'); // 620
  assert.equal(q(V, 'GET', 'result_settings?select=scope,year_view,periods,current_year,range_from,updated_at'), 'ok:0'); // 621
  assert.equal(q(V, 'GET', 'result_settings?select=updated_by'), 'fail:42501'); // 622
  assert.equal(q(V, 'GET', 'result_settings?select=*'), 'fail:42501');
  assert.equal(q(V, 'POST', 'result_settings', { scope: 'all' }), 'fail:42501'); // 623
  assert.equal(q.last.status, 401, '방문자 거절은 401');
});

test('T 합계 보기: 겹친 줄 한 번 · 숨긴 줄 빠짐 · 센터별', () => {
  const all = entryTotals(tables.result_entries);
  assert.equal(sum('all'), 5); // 520
  assert.equal(all.find((t) => t.scope === 'all' && t.category === 'gifted_school' && t.school_year === 2027).n, 1); // 521
  assert.equal(sum('songdo'), 4); // 522
  assert.equal(sum('cheongna'), 2); // 523
  assert.equal(sum('gimpo'), 2); // 524
  assert.equal(sum('baegot'), 1); // 525
  assert.equal(all.some((t) => t.scope === 'sanbon'), false);
  assert.equal(new Set(all.filter((t) => t.scope === 'all').map((t) => t.category)).size, 4); // 526
  assert.equal(all.find((t) => t.scope === 'all' && t.category === 'science_hs' && t.school_year === 2019 && t.year_before).n, 1); // 527
  assert.equal(all.find((t) => t.scope === 'all' && t.category === 'gifted_center' && t.school_year === null).n, 1); // 528
});

test('M 송도 운영실: 숨긴 줄만 넣고 고침 · 공개 줄은 숨기기만 · 보일 센터 · 지우기 원장님만', () => {
  const M = SONGDO;
  assert.equal(run(M, ins({ id: F(1), center_id: 'songdo', center_ids: ['songdo'], category: 'elite_hs', institution: '[가짜] 마루고', school_year: 2027, student_name: '하나둘셋', origin_school: '[가짜]가람중', origin_grade: 3, memo: '[가짜] 운영실 비고' })), 'ok:1'); // 101
  assert.equal(run(M, ins({ ...ROW, is_visible: true })), 'fail:42501'); // 102
  assert.equal(q.last.json.message, '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.');
  assert.equal(run(M, ins({ ...ROW, center_ids: ['songdo', 'cheongna'] })), 'fail:42501'); // 103
  assert.equal(run(M, ins({ ...ROW, center_id: 'cheongna', center_ids: ['cheongna'] })), 'fail:42501'); // 104
  assert.equal(run(M, ins({ ...ROW, masked_name: '가O다' })), 'fail:428C9'); // 105
  assert.equal(run(M, upd(E(3), { institution: '[가짜] 가람영재학교 본교', origin_grade: 2 })), 'ok:1'); // 106
  assert.equal(run(M, upd(E(3), { is_visible: true })), 'fail:42501'); // 107
  assert.equal(run(M, upd(E(2), { institution: 'x' })), 'fail:42501'); // 108
  assert.equal(run(M, upd(E(2), { student_name: '가나다마' })), 'fail:42501'); // 109
  assert.equal(run(M, upd(E(2), { is_visible: false })), 'ok:1'); // 110
  assert.equal(run(M, del(E(3))), 'fail:42501'); // 111
  assert.equal(q.last.json.message, '실적 줄은 총괄 관리자만 지울 수 있습니다. 숨기기를 쓰세요.');
  assert.equal(run(M, del(E(1))), 'fail:42501'); // 112
  assert.equal(run(M, upd(E(3), { center_ids: ['songdo', 'gimpo'] })), 'fail:42501'); // 113
  assert.equal(run(M, upd(E(3), { center_id: 'cheongna', center_ids: ['cheongna'] })), 'fail:42501'); // 114
  assert.equal(run(M, upd(E(3), { reviewed_by: OWNER.id })), 'fail:42501'); // 115
  assert.equal(q(M, 'GET', `result_entries?select=student_name&id=eq.${E(3)}`), 'fail:42501'); // 116
  assert.equal(q(M, 'GET', 'result_entries?select=memo'), 'fail:42501'); // 117
  assert.equal(q(M, 'GET', 'result_entries?select=*'), 'fail:42501'); // 118
  assert.equal(q.last.status, 403, '로그인한 관리자 거절은 403');
  assert.equal(q(M, 'GET', 'result_entries?select=id,center_id,updated_at,masked_name,is_visible'), 'ok:8'); // 119
  assert.equal(run(M, upd(E(5), { is_visible: false })), 'ok:0'); // 120
  assert.equal(run(M, ['POST', 'result_settings', { scope: 'songdo' }]), 'fail:42501'); // 121
  assert.equal(run(M, ins({ ...ROW, student_name: '   ' })), 'fail:23514'); // 122
  assert.equal(run(M, ins({ ...ROW, student_name: '비밀하나', origin_grade: 9 })), 'fail:23514'); // 123
  const { student_name: _n, ...noName } = ROW;
  void _n;
  assert.equal(run(M, ins({ ...noName, memo: '비밀둘' })), 'fail:23502'); // 124
  const at = row(E(3)).updated_at;
  assert.equal(run(M, ['PATCH', `result_entries?id=eq.${E(3)}&updated_at=eq.${at}&select=id`, { sort_key: 3 }]), 'ok:1'); // 125
  assert.equal(run(M, ['PATCH', `result_entries?id=eq.${E(3)}&updated_at=eq.2000-01-01T00:00:00Z&select=id`, { sort_key: 4 }]), 'ok:0'); // 126
  const all = privateRows({ admin: M, rows: tables.result_entries }).data;
  assert.equal(all.length, 6); // 130
  assert.ok(all.every((r) => r.student_name));
  assert.equal(privateRows({ admin: M, rows: tables.result_entries, ids: [E(5)] }).data.length, 0); // 131
  const f1 = privateRows({ admin: M, rows: tables.result_entries, ids: [F(1)] }).data[0];
  assert.equal(f1.student_name, '하나둘셋'); // 132
  assert.equal(f1.memo, '[가짜] 운영실 비고');
});

test('C 운영실 뒤 줄 상태', () => {
  const f1 = row(F(1));
  assert.ok(f1.masked_name === '하OO셋' && !f1.is_visible && f1.reviewed_at === null); // 201
  const e3 = row(E(3));
  assert.ok(e3.institution === '[가짜] 가람영재학교 본교' && e3.origin_grade === 2 && e3.updated_at > e3.created_at); // 202
  const e2 = row(E(2));
  assert.ok(!e2.is_visible && e2.institution === '[가짜] 나래과학고' && e2.student_name === '가나다라' && e2.reviewed_by === SONGDO.id); // 203
  assert.ok(row(E(1)) && row(E(3))); // 204
  assert.equal(row(E(5)).is_visible, true); // 205
});

test('O2 청라 운영실: center_ids 에만 든 송도 줄은 방문자 칸만 · 고치기 · 지우기 0줄 · 실명 함수에서 빠짐', () => {
  const O = CHEONGNA;
  assert.equal(q(O, 'GET', `result_entries?select=id,center_ids,masked_name,origin_school&id=eq.${E(1)}`), 'ok:1'); // 301
  assert.equal(q(O, 'GET', `result_entries?select=student_name&id=eq.${E(1)}`), 'fail:42501'); // 302
  assert.equal(q(O, 'GET', 'result_entries?select=id&student_name=like.가*'), 'fail:42501'); // 303
  assert.equal(run(O, upd(E(1), { is_visible: false })), 'ok:0'); // 304
  assert.equal(run(O, del(E(1))), 'ok:0'); // 305
  assert.equal(q(O, 'GET', `result_entries?select=id&id=eq.${E(3)}`), 'ok:0'); // 306
  assert.equal(q(O, 'GET', `result_entries?select=memo&id=eq.${E(1)}`), 'fail:42501'); // 307
  assert.equal(run(O, ins({ id: F(2), center_id: 'cheongna', center_ids: ['cheongna'], category: 'gifted_center', institution: '[가짜] 바다영재원', student_name: '나다라' })), 'ok:1'); // 308
  assert.equal(run(O, upd(E(3), { memo: 'x' })), 'ok:0'); // 309
  assert.equal(privateRows({ admin: O, rows: tables.result_entries, ids: [E(1)] }).data.length, 0); // 310
  const mine = privateRows({ admin: O, rows: tables.result_entries }).data;
  assert.deepEqual(mine.map((r) => r.student_name).sort(), ['가', '나다라']); // 311
});

test('A 원장님: 공개 · 보일 센터 · 실명 고치기 · 지우기 · 값 검사 · 설정', () => {
  const A = OWNER;
  assert.equal(run(A, upd(E(3), { is_visible: true })), 'ok:1'); // 401
  assert.equal(run(A, upd(E(3), { center_ids: ['songdo', 'gimpo'] })), 'ok:1'); // 402
  assert.equal(run(A, upd(E(3), { student_name: '가나다라마바' })), 'ok:1'); // 403
  assert.equal(run(A, del(E(6))), 'ok:1'); // 404
  assert.equal(run(A, ins({ id: F(3), center_id: 'sanbon', center_ids: ['sanbon', 'songdo'], category: 'contest', institution: '[가짜] KMO', school_year: 2026, student_name: '바사', is_visible: true })), 'ok:1'); // 405
  assert.equal(run(A, ['PATCH', `result_entries?id=in.(${F(1)},${F(2)})&select=id`, { is_visible: true }]), 'ok:2'); // 406
  assert.equal(q(A, 'GET', 'result_entries?select=student_name'), 'fail:42501'); // 407
  assert.equal(run(A, upd(E(1), { masked_name: '가O다' })), 'fail:428C9'); // 408
  assert.equal(run(A, upd(E(3), { center_ids: ['gimpo'] })), 'fail:23514'); // 409
  assert.equal(run(A, upd(E(3), { center_ids: ['songdo', 'nowhere'] })), 'fail:23503'); // 410
  assert.equal(run(A, upd(E(3), { center_ids: ['songdo', 'songdo'] })), 'fail:23514'); // 411
  assert.equal(run(A, upd(E(3), { center_ids: [] })), 'fail:23514'); // 412
  assert.equal(run(A, upd(E(3), { center_ids: ['songdo', null] })), 'fail:23514'); // 413
  assert.equal(run(A, upd(E(3), { category: 'olympiad' })), 'fail:23514'); // 414
  assert.equal(run(A, upd(E(3), { school_year: null, year_before: true })), 'fail:23514'); // 415
  assert.equal(run(A, upd(E(3), { school_year: 1999 })), 'fail:23514'); // 416
  assert.equal(run(A, upd(E(3), { institution: '  ' })), 'fail:23514'); // 417
  assert.equal(run(A, upd(E(3), { student_name: '가'.repeat(21) })), 'fail:23514'); // 418
  assert.equal(run(A, upd(E(3), { student_name: '가나\n다' })), 'fail:23514'); // 419
  assert.equal(run(A, upd(E(3), { memo: 'x'.repeat(301) })), 'fail:23514'); // 420
  assert.equal(run(A, upd(E(3), { origin_school: 'x'.repeat(21) })), 'fail:23514'); // 421
  const S = (values) => ['POST', 'result_settings?select=scope', values];
  assert.equal(run(A, S({ scope: 'all', year_view: true, periods: ['this_year', 'range'], current_year: 2027, range_from: 2024 })), 'ok:1'); // 422
  assert.equal(run(A, S({ scope: 'songdo' })), 'ok:1'); // 423
  assert.equal(run(A, S({ scope: 'nowhere' })), 'fail:23503'); // 424
  assert.equal(run(A, S({ scope: 'gimpo', periods: ['all_time'] })), 'fail:23514'); // 425
  assert.equal(run(A, S({ scope: 'gimpo', year_view: true, periods: ['range'], current_year: 2027 })), 'fail:23514'); // 426
  assert.equal(run(A, S({ scope: 'gimpo', year_view: true })), 'fail:23514'); // 427
  assert.equal(run(A, S({ scope: 'gimpo', year_view: true, periods: ['range'], current_year: 2025, range_from: 2026 })), 'fail:23514'); // 428
  assert.equal(run(A, ['PATCH', 'result_settings?scope=eq.all&select=scope', { year_view: false, periods: [] }]), 'ok:1'); // 429
  assert.equal(run(A, ['DELETE', 'result_settings?scope=eq.songdo&select=scope']), 'ok:1'); // 430
  const all = privateRows({ admin: A, rows: tables.result_entries }).data;
  assert.equal(all.length, 9); // 440
  // 450 ~ 452
  const e3 = row(E(3));
  assert.ok(e3.is_visible && e3.reviewed_by === OWNER.id && e3.masked_name === '가OOOO바' && JSON.stringify(e3.center_ids) === '["songdo","gimpo"]');
  assert.equal(row(E(6)), undefined);
  const s = tables.result_settings.find((x) => x.scope === 'all');
  assert.ok(s.updated_by === OWNER.id && s.year_view === false);
});

test('T2 · V2 바뀐 뒤 합계 · 설정(방문자)', () => {
  assert.equal(sum('all'), 8); // 530
  const all = entryTotals(tables.result_entries);
  assert.equal(all.find((t) => t.scope === 'all' && t.category === 'gifted_school' && t.school_year === 2027).n, 2); // 531
  assert.equal(all.some((t) => t.scope === 'all' && t.category === 'science_hs' && t.school_year === 2026), false); // 532
  assert.equal(sum('songdo'), 6); // 533
  assert.equal(sum('gimpo'), 3); // 534
  assert.equal(sum('cheongna'), 3); // 535
  assert.equal(sum('sanbon'), 1);
  assert.equal(all.filter((t) => t.scope !== 'all').reduce((n, t) => n + t.n, 0), 14); // 536
  assert.equal(q(null, 'GET', 'result_settings?select=scope,year_view,periods,current_year,range_from'), 'ok:1'); // 625
  assert.equal(q(null, 'GET', 'result_entries?select=id,masked_name'), 'ok:8'); // 626
});

test('812 오류 문구 어디에도 시험 실명이 없다', () => {
  assert.ok(messages.length > 20);
  for (const m of messages) assert.doesNotMatch(m, /(가나다|가나|하나둘셋|비밀하나|비밀둘|AB CD|라마바사아|나다라|바사)/, m);
});

test('한 요청 = 한 거래: 여러 줄 넣기에서 한 줄이 거절되면 아무것도 남지 않는다', () => {
  const before = tables.result_entries.length;
  const good = { center_id: 'songdo', center_ids: ['songdo'], category: 'contest', institution: '[가짜] 대회', student_name: '가짜일' };
  assert.equal(q(SONGDO, 'POST', 'result_entries?select=id', [good, { ...good, origin_grade: 9 }]), 'fail:23514');
  assert.equal(tables.result_entries.length, before);
  assert.equal(q(SONGDO, 'POST', 'result_entries?select=id,masked_name', [good, { ...good, student_name: '가짜이' }]), 'ok:2');
  assert.deepEqual(q.last.json.map((r) => r.masked_name), ['가O일', '가O이']);
  assert.equal(q(SONGDO, 'POST', 'result_entries?select=id,student_name', good), 'fail:42501', '돌려받는 칸에 실명 — 거절');
  assert.equal(q(SONGDO, 'POST', 'result_entries?select=*', good), 'fail:42501', '돌려받는 칸 * — 거절');
  assert.equal(q(SONGDO, 'POST', 'result_entries', good), 'ok', '돌려받지 않으면 본문 없음(201)');
  assert.equal(q.last.status, 201);
});

test('표 없음(운영 DB 적용 전): 404 PGRST205 · 함수 없음 PGRST202', () => {
  const none = {};
  const r = resultRest({ method: 'GET', url: 'http://fake/rest/v1/result_entries?select=id', admin: null, tables: none });
  assert.equal(r.status, 404);
  assert.equal(r.json.code, 'PGRST205');
  assert.equal(resultRest({ method: 'GET', url: 'http://fake/rest/v1/result_entry_totals?select=n', admin: null, tables: { result_entries: [] } }).json.code, 'PGRST205');
  assert.equal(resultRpc({ fn: 'result_entries_private', args: {}, admin: OWNER, tables: none }).error.code, 'PGRST202');
  assert.equal(resultRest({ method: 'GET', url: 'http://fake/rest/v1/posts?select=id', admin: null, tables: none }), null, '실적 표가 아니면 null');
});

test('방문자 가짜 서버(fake-postgrest): respond · answer 가 같은 규칙을 쓴다', () => {
  const base = 'http://127.0.0.1:1/rest/v1/';
  const rows = respond(`${base}result_entries?select=id,masked_name&is_visible=eq.true&center_ids=cs.{sanbon}`, FAKE_TABLES);
  assert.deepEqual(rows, [], '산본은 가짜 줄 없음');
  const songdo = respond(`${base}result_entries?select=id,masked_name,center_ids&center_ids=cs.{songdo}`, FAKE_TABLES);
  assert.equal(songdo.length, FAKE_RESULT_ENTRIES.filter((r) => r.is_visible && r.center_ids.includes('songdo')).length);
  assert.ok(songdo.every((r) => Object.keys(r).join() === 'id,masked_name,center_ids'));
  assert.throws(() => respond(`${base}result_entries?select=*`, FAKE_TABLES), /42501/);
  assert.equal(answer(`${base}result_entries?select=student_name`, FAKE_TABLES).status, 401);
  assert.equal(answer(`${base}rpc/result_entries_private`, FAKE_TABLES, { method: 'POST', body: {} }).status, 401);
  assert.equal(answer(`${base}result_entries?select=id`, FAKE_TABLES, { method: 'POST', body: { institution: 'x' } }).status, 401);
  assert.equal(answer(`${base}result_entries?select=id`, withoutResultTables()).status, 404);
  assert.equal(answer(`${base}result_entry_totals?select=n`, withoutResultTables()).json.code, 'PGRST205');
  assert.ok(answer(`${base}posts?select=id&limit=1`, FAKE_TABLES).status === 200, '다른 표는 그대로');
});

test('가짜 자료(fake-data): 모두 [가짜] 값 · 실제 DB 제약 통과 · 가린 이름은 규칙대로', () => {
  for (const r of FAKE_RESULT_ENTRIES) {
    assert.match(r.institution, /^\[가짜\]/);
    if (r.origin_school) assert.match(r.origin_school, /^\[가짜\]/);
    assert.equal(r.masked_name, maskName(r.student_name));
    const { masked_name: _m, id, center_id, created_at: _c, updated_at: _u, reviewed_at: _r, reviewed_by: _b, ...values } = r;
    void _m;
    void _c;
    void _u;
    void _r;
    void _b;
    const w = entryWrite({ op: 'INSERT', admin: OWNER, values: { id, center_id, ...values }, now: T0 });
    assert.equal(w.error, undefined, `${id}: ${w.error?.message}`);
  }
  const t = entryTotals(FAKE_RESULT_ENTRIES);
  assert.deepEqual(FAKE_TABLES.result_entry_totals, t);
  assert.equal(t.some((x) => x.scope === 'sanbon'), false);
});
