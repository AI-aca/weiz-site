/**
 * 접근 규칙 표 시험 — 표마다 "누가 어느 센터 것을 읽고 · 넣고 · 고치고 · 지울 수 있나"를 가짜 DB(PGlite)에서 직접 해 본다. 운영 DB 에는 접속하지 않는다.
 *   사람 여섯: 방문자 · 승인 안 된 구글 계정 · 센터 관리자(송도) · 센터 관리자(송도 · 청라) · 비활성 센터 관리자 · 총괄 관리자
 *   DB 둘: 운영에 적용된 SQL 만 / 준비해 둔 SQL 까지 전부 — 둘 다 묶음 AG(access-guard.sql)를 얹은 모양을 본다
 *   새 표 · 뷰 · 부를 수 있는 함수가 생기면 여기에 적을 때까지 시험이 떨어진다(빠뜨린 표가 조용히 지나가지 않게)
 *   node --test supabase/tests/access-matrix-pglite.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { BUNDLES } from './applied-check-build.mjs';
import { ACTORS, APPLIED, CENTERS, PENDING, as, openDb, postId, rowId } from './access-db.mjs';

const sqlFile = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const STATES = { '운영 적용분': APPLIED, '준비분까지 전부': [...APPLIED, ...PENDING] };

test('적용 · 미적용 목록이 적용 확인 목록(applied-check-build.mjs)과 같다', () => {
  const record = Object.fromEntries(BUNDLES.map((b) => [b.id, b.record]));
  const wrong = (list, want) => list.filter((f) => record[f] && record[f] !== want);
  assert.deepEqual({ applied: wrong(APPLIED, 'on'), pending: wrong(PENDING, 'off') }, { applied: [], pending: [] });
  assert.deepEqual(BUNDLES.filter((b) => b.record === 'off' && !PENDING.includes(b.id)).map((b) => b.id), [], '준비한 묶음이 미적용 목록에 없다');
});

const byId = (c, open) => `id = '${rowId(c, open)}'`;
const byPost = (c, open) => `post_id = ${postId(c, open)}`;
/**
 * 기대: 사람의 처지마다 "숨긴 줄 읽 · 고 · 지  공개 줄 읽 · 고 · 지  넣기". 1 됨 · 0 줄이 안 보임(0줄) · x 거절(42501)
 *   visitor 방문자 · none 맡지 않은 센터(승인 안 된 계정 · 비활성 · 다른 센터 관리자) · mine 맡은 센터 · owner 총괄
 */
const plain = { visitor: '0xx 1xx x', none: '000 100 x', mine: '111 111 1', owner: '111 111 1' };
const TABLES = {
  // 쓰지 않는 옛 표(docs/07)
  courses: [byId, (c) => `(center_id, subject, title) values ('${c}', 'math', 'x')`, "title = 'y'", plain],
  timetables: [byId, (c) => `(center_id, term) values ('${c}', 'x')`, "term = 'y'", plain],
  exam_analyses: [byId, (c) => `(center_id, subject, school, exam, title) values ('${c}', 'math', 'x', 'x', 'x')`, "title = 'y'", plain],
  notices: [byId, (c) => `(center_id, title, body) values ('${c}', 'x', 'x')`, "title = 'y'", plain],
  reviews: [byId, (c) => `(center_id, body) values ('${c}', 'x')`, "body = 'y'", plain],
  course_applications: [byId, (c) => `(course_id, student_name, parent_phone, privacy_agreed) values ('${rowId(c, true)}', '가짜', '01000000000', true)`, "student_name = 'y'",
    { visitor: 'xxx xxx 1', none: '000 000 1', mine: '111 111 1', owner: '111 111 1' }],
  results: [byId, (c) => `(center_id, year, category, is_visible) values ('${c}', 2025, '영재학교', false)`, 'year = 2024', { ...plain, mine: '111 1xx 1' }],
  // 지금 쓰는 표
  events: [byId, (c) => `(center_id, title, event_at) values ('${c}', 'x', now())`, "title = 'y'", { ...plain, mine: '111 1xx 1' }],
  posts: [(c, open) => `id = ${postId(c, open)}`, (c) => `(type, center_id, category, title, body) values ('story', '${c}', '센터 이모저모', 'x', 'x')`, "title = 'y'", { ...plain, mine: '111 1xx 1' }],
  post_sources: [byPost, (c) => `(post_id, input) values (${postId(c, false)}, '{}') on conflict (post_id) do nothing`, "memo = 'y'",
    { visitor: 'xxx xxx x', none: '000 000 x', mine: '111 100 0', owner: '111 111 0' }],
  post_views: [byPost, (c) => `(post_id, views) values (${postId(c, false)}, 1)`, 'views = 9', { visitor: 'xxx xxx x', none: '0xx 0xx x', mine: '1xx 1xx x', owner: '1xx 1xx x' }],
  // 공개 글의 수정 요청만 줄이 있다(숨긴 쪽은 늘 0) — 쓰기는 함수로만
  post_edit_requests: [byPost, (c) => `(post_id, status, post_values, base_updated_at) values (${postId(c, false)}, 'open', '{}', now())`, "status = 'open'",
    { visitor: 'xxx xxx x', none: '0xx 0xx x', mine: '0xx 1xx x', owner: '0xx 1xx x' }],
  result_entries: [byId, (c) => `(center_id, center_ids, category, institution, school_year, student_name) values ('${c}', array['${c}'], 'gifted_school', 'x', 2026, '가짜')`, "institution = 'y'",
    { visitor: '0xx 1xx x', none: '000 100 x', mine: '11x 1xx 1', owner: '111 111 1' }],
  // 예약: 방문자 접수라 넣기는 누구나 된다(status · 메모는 못 적음 — 아래 시도 표). 공개 줄이 없는 표라 뒤 셋은 늘 0
  inquiries: [byId, (c) => `(center_id, kind, student_name, parent_phone, privacy_agreed) values ('${c}', 'consult', '가짜', '01000000000', true)`, "admin_memo = 'y'",
    { visitor: 'xxx xxx 1', none: '000 000 1', mine: '110 000 1', owner: '111 000 1' }],
  ai_runs: [(c) => `center_id = '${c}'`, (c) => `(user_id, user_role, center_id, template, model, mode, purpose, prompt_version) values ('${ACTORS.owner.id}', 'owner', '${c}', 'x', 'x', 'fake', 'write', 'x')`, "model = 'y'",
    { visitor: 'xxx xxx x', none: '0xx 0xx x', mine: '1xx 1xx x', owner: '1xx 1xx x' }],
  // 다른 표가 가리켜 총괄도 지우지 못한다(외래 키 — f)
  centers: [(c) => `id = '${c}'`, (c) => `(id, name) values ('${c}x', 'x')`, "phone = 'y'",
    { visitor: '1xx 1xx x', none: '100 100 x', mine: '110 110 x', owner: '11f 11f 1' }],
};
/** 센터마다가 아닌 표 · 뷰: 사람마다 읽는 줄 수(x = 거절). 쓰기는 아래 시도 표 */
const SINGLE = {
  admins: { visitor: 'x', outsider: 0, managerA: 1, managerAB: 1, disabled: 1, owner: 4 },
  audit_logs: { visitor: 'x', outsider: 0, managerA: 0, managerAB: 0, disabled: 0, owner: '1+' },
  ai_limits: { visitor: 'x', outsider: 0, managerA: 1, managerAB: 1, disabled: 0, owner: 1 },
  admin_approvals: { visitor: 'x', outsider: 'x', managerA: 'x', managerAB: 'x', disabled: 'x', owner: 'x' },
  // 누구나 보는 숫자 · 설정
  results_total: { visitor: '1+', outsider: '1+', managerA: '1+', managerAB: '1+', disabled: '1+', owner: '1+' },
  result_entry_totals: { visitor: '1+', outsider: '1+', managerA: '1+', managerAB: '1+', disabled: '1+', owner: '1+' },
  result_settings: { visitor: 0, outsider: 0, managerA: 0, managerAB: 0, disabled: 0, owner: 0 },
  admin_centers: { visitor: 'x', outsider: 0, managerA: 0, managerAB: 1, disabled: 0, owner: 1 },
  photo_guard_kept: { visitor: 'x', outsider: 'x', managerA: 'x', managerAB: 'x', disabled: 'x', owner: 'x' },
  whub_ingest_logs: { visitor: 'x', outsider: 'x', managerA: 'x', managerAB: 'x', disabled: 'x', owner: 'x' },
  // 교습비(묶음 TU): 네 센터 줄은 누구나 읽는다(방문자는 칸을 정해서만 — center-tuition-pglite.test.mjs). 쓰기는 아래 시도 표
  center_tuition: { visitor: 4, outsider: 4, managerA: 4, managerAB: 4, disabled: 4, owner: 4 },
};
/** 방문자 · 로그인한 사람이 바로 부를 수 있는 함수(트리거 함수 빼고). 새로 생기면 무엇을 확인하는지 보고 여기에 적는다 */
const CALLABLE = {
  anon: ['can_manage', 'increment_post_view', 'is_owner'],
  authenticated: [
    'admin_export_check', 'admin_export_log', 'ai_day_start', 'can_manage', 'center_tuition_private', 'event_notice_create', 'event_notice_delete', 'event_notice_set_status', 'event_notice_update', 'inquiry_admin_check', 'inquiry_admin_create', 'inquiry_admin_ready', 'inquiry_admin_update', 'is_owner', 'media_referenced',
    'post_edit_request_apply', 'post_edit_request_return', 'post_edit_request_submit', 'post_edit_request_withdraw', 'result_entries_private', 'result_mask_name', 'same_content',
  ],
};

const code = (r) => (r.error === '42501' ? 'x' : r.error === '23503' ? 'f' : r.error ? `(${r.error} ${r.message})` : String(r.n));
/** 그 사람이 그 센터에서 어떤 처지인가 */
function stand(actor, center) {
  if (actor === 'visitor' || actor === 'owner') return actor;
  return ACTORS[actor].centers.includes(center) ? 'mine' : 'none';
}
async function cell(db, actor, table, center) {
  const [where, insert, set] = TABLES[table];
  const out = [];
  for (const open of [false, true]) {
    const w = where(center, open);
    const one = [];
    for (const q of [`select 1 from public.${table} where ${w}`, `update public.${table} set ${set} where ${w}`, `delete from public.${table} where ${w}`]) one.push(code(await as(db, actor, q)));
    out.push(one.join(''));
  }
  out.push(code(await as(db, actor, `insert into public.${table} ${insert(center)}`)));
  return out.join(' ');
}
async function matrix(db, tables = Object.keys(TABLES)) {
  const bad = [];
  for (const table of tables) {
    for (const actor of Object.keys(ACTORS)) {
      for (const center of CENTERS) {
        const want = TABLES[table][3][stand(actor, center)];
        const got = await cell(db, actor, table, center);
        if (got !== want) bad.push(`${table} · ${ACTORS[actor].label} · ${center}: ${got} (기대 ${want})`);
      }
    }
  }
  return bad;
}

const A = ACTORS.managerA.id;
const S = 'songdo';
const C = 'cheongna';
const EV = 'bbbbbbbb-0000-4000-8000-000000000001';
const inq = (extra = '', values = '') => `insert into inquiries (center_id, kind, student_name, parent_phone, privacy_agreed${extra}) values ('songdo', 'consult', '가짜', '01000000000', true${values})`;
const evInq = (center, ev) => `insert into inquiries (center_id, kind, event_id, student_name, grade, parent_phone, privacy_agreed) values ('${center}', 'event', '${ev}', '가짜', '중1', '01000000000', true)`;
/** 화면을 거치지 않고 해 보는 일: [무엇, 누가, SQL, 됨(true) · 막힘(false)]. 막힘 = 거절이거나 0줄 */
const ATTEMPTS = [
  // 스스로 권한 올리기
  ['자기 역할을 총괄로', 'managerA', `update admins set role = 'owner', center_id = null where id = '${A}'`, false],
  ['자기 센터 바꾸기', 'managerA', `update admins set center_id = 'cheongna' where id = '${A}'`, false],
  ['비활성을 스스로 풀기', 'disabled', `update admins set is_active = true where id = '${ACTORS.disabled.id}'`, false],
  ['자기를 관리자로 넣기', 'outsider', `insert into admins (id, name, role) values ('${ACTORS.outsider.id}', 'x', 'owner')`, false],
  ['권한 요청을 스스로 승인', 'outsider', `update admin_approvals set status = 'approved'`, false],
  ['다른 관리자 지우기', 'managerA', `delete from admins where id = '${ACTORS.managerAB.id}'`, false],
  ['AI 하루 상한 고치기', 'managerA', 'update ai_limits set updated_at = now()', false],
  // 완전 삭제 · 명단 내려받기 기록
  ['예약 완전 삭제(센터 관리자)', 'managerA', `delete from inquiries where id = '${rowId(S, false)}'`, false],
  ['예약 완전 삭제(총괄)', 'owner', `delete from inquiries where id = '${rowId(S, false)}'`, true],
  ['활동 기록 읽기(센터 관리자)', 'managerA', 'select 1 from audit_logs', false],
  ['활동 기록 읽기(총괄)', 'owner', 'select 1 from audit_logs', true],
  ['활동 기록 고치기(총괄)', 'owner', `update audit_logs set summary = 'x'`, false],
  ['활동 기록 지우기(총괄)', 'owner', 'delete from audit_logs', false],
  ['활동 기록 지어 넣기', 'managerA', `select audit_log_write(null, 'x', 'x', 'x', null, null, 'x', '{}'::jsonb, null, null)`, false],
  ['자기 센터 예약 명단 내려받기', 'managerA', `select admin_export_log('inquiries', 'songdo', 3, '{}')`, true],
  ['다른 센터 예약 명단 내려받기', 'managerA', `select admin_export_log('inquiries', 'cheongna', 3, '{}')`, false],
  ['전체 예약 명단 내려받기', 'managerA', `select admin_export_log('inquiries', null, 3, '{}')`, false],
  ['실적 명단 내려받기', 'managerA', `select admin_export_log('results', 'songdo', 3, '{}')`, false],
  ['맡지 않은 세 번째 센터 명단', 'managerAB', `select admin_export_log('inquiries', 'baegot', 3, '{}')`, false],
  ['비활성 관리자 명단', 'disabled', `select admin_export_log('inquiries', 'songdo', 3, '{}')`, false],
  ['승인 안 된 계정 명단', 'outsider', `select admin_export_log('inquiries', 'songdo', 3, '{}')`, false],
  // 자기 줄을 다른 센터 · 통합으로 옮기기
  ['글을 다른 센터로', 'managerA', `update posts set center_id = 'cheongna' where id = ${postId(S, false)}`, false],
  ['글을 통합으로', 'managerA', `update posts set center_id = null where id = ${postId(S, false)}`, false],
  ['일정을 다른 센터로', 'managerA', `update events set center_id = 'cheongna' where id = '${rowId(S, false)}'`, false],
  ['일정을 통합으로', 'managerA', `update events set center_id = null where id = '${rowId(S, false)}'`, false],
  ['예약을 다른 센터로', 'managerA', `update inquiries set center_id = 'cheongna' where id = '${rowId(S, false)}'`, false],
  ['실적을 다른 센터에도 보이기', 'managerA', `update result_entries set center_ids = array['songdo', 'cheongna'] where id = '${rowId(S, false)}'`, false],
  ['통합 글 읽기', 'managerA', 'select 1 from posts where id = 199', false],
  ['통합 글 넣기', 'managerA', `insert into posts (type, center_id, category, title, body) values ('notice', null, '일반 공지', 'x', 'x')`, false],
  // 총괄 확인 없이 공개
  ['글 바로 공개', 'managerA', `update posts set status = 'published' where id = ${postId(S, false)}`, false],
  ['공개 글로 넣기', 'managerA', `insert into posts (type, center_id, category, title, body, status) values ('story', 'songdo', '센터 이모저모', 'x', 'x', 'published')`, false],
  ['일정 바로 공개', 'managerA', `update events set is_visible = true where id = '${rowId(S, false)}'`, false],
  ['실적 바로 공개', 'managerA', `update result_entries set is_visible = true where id = '${rowId(S, false)}'`, false],
  ['수정 요청을 스스로 반영', 'managerA', `select post_edit_request_apply(${postId(S, true)}, now(), now(), now(), true)`, false],
  ['다른 센터 글에 수정 요청', 'managerA', `select post_edit_request_submit(${postId(C, true)}, '{"title":"x"}', '{}', now(), now())`, false],
  ['다른 센터 수정 요청 거두기', 'managerA', `select post_edit_request_withdraw(${postId(C, true)}, now())`, false],
  ['다른 센터에 일정 + 안내 글', 'managerA', `select event_notice_create('{"center_id":"cheongna","title":"x","event_at":"2027-01-01"}', '{"center_id":"cheongna","title":"x","body":"x"}', 'draft')`, false],
  // 실명 · 비공개 칸
  ['다른 센터 학생 실명', 'managerA', `select 1 from result_entries_private(array['${rowId(C, false)}', '${rowId(C, true)}']::uuid[])`, false],
  ['자기 센터 학생 실명', 'managerA', `select 1 from result_entries_private(array['${rowId(S, false)}']::uuid[])`, true],
  ['승인 안 된 계정이 실명', 'outsider', `select 1 from result_entries_private(array['${rowId(S, true)}']::uuid[])`, false],
  ['표에서 바로 실명', 'managerA', 'select student_name from result_entries', false],
  ['방문자가 글의 비공개 칸', 'visitor', 'select author_id, return_reason from posts', false],
  ['방문자가 일정 정원', 'visitor', 'select capacity from events', false],
  // 방문자 예약에 적을 수 없는 것
  ['상태를 적어 예약 넣기', 'visitor', inq(', status', `, 'done'`), false],
  ['관리자 메모를 적어 예약 넣기', 'visitor', inq(', admin_memo', `, 'x'`), false],
  ['센터 없이 예약 넣기', 'visitor', inq().replace(`'songdo'`, 'null'), false],
  ['넣은 예약 되읽기', 'visitor', `${inq()} returning id`, false],
  ['다른 센터 설명회로 예약', 'visitor', evInq(S, rowId(C, true)), false],
  ['그 센터 설명회로 예약', 'visitor', evInq(C, rowId(C, true)), true],
  // 사진 보관함(첫 폴더 = 센터)
  ['다른 센터 사진 지우기', 'managerA', `delete from storage.objects where name like 'cheongna/%'`, false],
  ['다른 센터 폴더에 올리기', 'managerA', `insert into storage.objects (bucket_id, name) values ('media', 'cheongna/photos/x.webp')`, false],
  ['자기 센터 폴더에 올리기', 'managerA', `insert into storage.objects (bucket_id, name) values ('media', 'songdo/photos/x.webp')`, true],
  ['통합 폴더에 올리기', 'managerA', `insert into storage.objects (bucket_id, name) values ('media', 'hub/photos/x.webp')`, false],
  ['폴더 없이 올리기', 'managerA', `insert into storage.objects (bucket_id, name) values ('media', 'x.webp')`, false],
  ['자기 사진을 다른 센터로 옮기기', 'managerA', `update storage.objects set name = 'cheongna/photos/z.webp' where name = 'songdo/photos/0.webp'`, false],
  ['사진 목록 보기(승인 안 된 계정)', 'outsider', 'select 1 from storage.objects', false],
  ['사진 쓰임 물어보기(승인 안 된 계정)', 'outsider', `select media_referenced(array['songdo/photos/1.webp'])`, false],
  ['센터 연락처 고치기', 'managerA', `update centers set phone = 'x' where id = 'songdo'`, true],
  ['센터 이름 · 보이기 고치기(총괄)', 'owner', `update centers set is_visible = false, name = 'x' where id = 'songdo'`, true],
  // 교습비 · 여러 센터 · 예약 고치기
  ['교습비 고치기(센터 관리자)', 'managerA', `update center_tuition set as_of = null, rows = '[["x", "1,000"]]' where center_id = 'songdo'`, false],
  ['교습비 넣기(센터 관리자)', 'managerA', `insert into center_tuition (center_id, rows) values ('sanbon', '[["X", "1,000"]]')`, false],
  ['교습비 고치기(비활성 관리자)', 'disabled', `update center_tuition set as_of = null where center_id = 'songdo'`, false],
  ['교습비 고치기(방문자)', 'visitor', `update center_tuition set as_of = null where center_id = 'songdo'`, false],
  ['교습비 바로 앞 판 읽기(방문자)', 'visitor', 'select prev_rows from center_tuition', false],
  ['교습비 바로 앞 판 읽기(승인 안 된 계정)', 'outsider', 'select prev_rows from center_tuition', false],
  ['교습비 고치기(총괄)', 'owner', `update center_tuition set rows = '[["X", "1,000"]]', updated_at = (select updated_at from center_tuition_private('songdo')) where center_id = 'songdo'`, true],
  ['교습비 지우기(총괄)', 'owner', `delete from center_tuition where center_id = 'songdo'`, false],
  ['맡은 센터 스스로 늘리기', 'managerA', `insert into admin_centers (admin_id, center_id) values ('${A}', 'cheongna')`, false],
  ['맡은 센터 늘리는 함수', 'managerA', `select admin_centers_set('${A}', array['songdo', 'cheongna'])`, false],
  ['두 번째 센터 명단 내려받기', 'managerAB', `select admin_export_log('inquiries', 'cheongna', 3, '{}')`, true],
  ['다른 센터에 직접 예약 넣기', 'managerA', `select inquiry_admin_create('{"center_id":"cheongna","kind":"consult"}'::jsonb, true)`, false],
  ['다른 센터 예약 고치기', 'managerA', `select inquiry_admin_update('${rowId(C, false)}', '{"student_name":"가짜이"}'::jsonb, true)`, false],
  ['두 센터 관리자가 예약의 센터만 바꿔 일정과 어긋나게', 'managerAB', `update inquiries set center_id = 'songdo' where id = '${EV}'`, false],
];
/** 묶음 AG(access-guard.sql)가 막는 일 */
const GUARDED = [
  ['자기 센터를 사이트에서 감추기', 'managerA', `update centers set is_visible = false where id = 'songdo'`, false],
  ['센터 표시 순서 바꾸기', 'managerA', `update centers set sort_order = 99 where id = 'songdo'`, false],
  ['센터 이름 바꾸기', 'managerA', `update centers set name = 'x' where id = 'songdo'`, false],
  ['자기 예약을 다른 센터 설명회에 붙이기', 'managerA', `update inquiries set kind = 'event', grade = '중1', event_id = '${rowId(C, true)}' where id = '${rowId(S, false)}'`, false],
  ['자기 예약을 다른 센터의 공개 전 설명회에 붙이기', 'managerA', `update inquiries set kind = 'event', grade = '중1', event_id = '${rowId(C, false)}' where id = '${rowId(S, false)}'`, false],
];
async function attempts(db, list) {
  const bad = [];
  for (const [what, actor, sql, ok] of list) {
    const r = await as(db, actor, sql);
    // 막힘은 권한 거절(42501)이거나 0줄이어야 한다 — 다른 오류(칸 이름 틀림 · 모양 검사)로 떨어진 것은 막힌 것으로 치지 않는다
    const got = r.error ? (r.error === '42501' ? false : `(${r.error} ${r.message})`) : r.n > 0;
    if (got !== ok) bad.push(`${what} · ${ACTORS[actor].label}: ${got === true ? '됨' : got === false ? '막힘' : got} (기대 ${ok ? '됨' : '막힘'})`);
  }
  return bad;
}

for (const [state, files] of Object.entries(STATES)) {
  describe(`접근 규칙 · ${state} + 묶음 AG`, () => {
    let db;
    before(async () => {
      db = await openDb(files);
      // 두 센터 관리자가 센터만 바꿔 볼 청라 설명회 예약(표 시험의 일정과 따로 — 예약이 달린 일정은 총괄도 못 지운다)
      await db.exec(`insert into events (id, center_id, title, event_at, status, published_at) values ('${EV}', 'cheongna', '[가짜] 설명회', now() + interval '9 days', 'published', now());
        ${evInq(C, EV).replace('(center_id', '(id, center_id').replace("values (", `values ('${EV}', `)}`);
      await db.exec(sqlFile('access-guard.sql'));
      await db.exec(sqlFile('access-guard.sql')); // 다시 실행해도 안전
    });
    after(() => db?.close());

    test('표마다 읽기 · 넣기 · 고치기 · 지우기', async () => assert.deepEqual(await matrix(db), []));

    test('센터마다가 아닌 표 · 뷰를 읽는 사람', async () => {
      const bad = [];
      for (const [table, want] of Object.entries(SINGLE)) {
        for (const [actor, n] of Object.entries(want)) {
          const got = code(await as(db, actor, `select 1 from public.${table}`));
          if (n === '1+' ? !(Number(got) >= 1) : got !== String(n)) bad.push(`${table} · ${ACTORS[actor].label}: ${got} (기대 ${n})`);
        }
      }
      assert.deepEqual(bad, []);
    });

    test('화면을 거치지 않고 해 보는 일', async () => assert.deepEqual(await attempts(db, [...ATTEMPTS, ...GUARDED]), []));

    test('예약 접수 시각은 DB 가 적는다(방문자 넣기 · 관리자 고치기)', async () => {
      const put = await as(db, 'visitor', inq(', created_at', `, '2001-01-01'`), { after: `select count(*)::int as n from inquiries where created_at < '2002-01-01'` });
      assert.deepEqual(put.rows, [{ n: 0 }]);
      const edit = await as(db, 'managerA', `update inquiries set created_at = '2001-01-01', admin_memo = 'y' where id = '${rowId(S, false)}'`, {
        after: `select admin_memo, created_at < '2002-01-01' as old from inquiries where id = '${rowId(S, false)}'`,
      });
      assert.deepEqual(edit.rows, [{ admin_memo: 'y', old: false }]);
    });

    test('방문자가 숨긴 채 넣어도 보이는 예약으로 들어온다', async () => {
      const r = await as(db, 'visitor', inq(', hidden_at', ', now()'), { after: 'select count(*)::int as n from inquiries where hidden_at is not null' });
      assert.deepEqual(r.rows, [{ n: 0 }]);
    });

    test('빠진 표 · 함수가 없다(모든 표 RLS 켜짐 · 뷰는 부른 사람 권한)', async () => {
      const rel = (await db.query(`select c.relname as name, c.relkind as kind, c.relrowsecurity as rls, coalesce(array_to_string(c.reloptions, ','), '') as opt
        from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p') order by 1`)).rows;
      assert.deepEqual(rel.map((r) => r.name), [...Object.keys(TABLES), ...Object.keys(SINGLE)].sort());
      assert.deepEqual(rel.filter((r) => (r.kind === 'r' ? !r.rls : !/security_invoker=(true|on)/.test(r.opt))).map((r) => r.name), []);
      for (const role of ['anon', 'authenticated']) {
        const fns = (await db.query(`select distinct p.proname as name from pg_proc p
          where p.pronamespace = 'public'::regnamespace and p.prorettype <> 'trigger'::regtype and has_function_privilege('${role}', p.oid, 'execute') order by 1`)).rows.map((r) => r.name);
        assert.deepEqual(fns, CALLABLE[role], role);
      }
    });
  });
}

describe('헛시험이 아닌지', () => {
  let db;
  before(async () => {
    db = await openDb(APPLIED.filter((f) => f !== 'inquiry-admin-edit')); // 묶음 IE 도 예약과 일정의 센터를 맞춰 보므로 빼야 AG 만 본다
  });
  after(() => db?.close());

  test('묶음 AG 가 없으면 막는다고 적은 일이 모두 된다 · 되돌리면 다시 그렇다', async () => {
    const open = GUARDED.map(([what, actor, sql]) => [what, actor, sql, true]);
    assert.deepEqual(await attempts(db, open), []);
    await db.exec(sqlFile('access-guard.sql'));
    assert.deepEqual(await attempts(db, GUARDED), []);
    await db.exec(sqlFile('access-guard-revert.sql'));
    await db.exec(sqlFile('access-guard-revert.sql'));
    assert.deepEqual(await attempts(db, open), []);
  });

  test('정책 하나를 느슨하게 하면 표 시험이 잡는다', async () => {
    await db.exec('begin; drop policy "inq_manage_select" on public.inquiries; create policy "inq_manage_select" on public.inquiries for select using (auth.uid() is not null);');
    await db.exec('commit');
    const bad = await matrix(db, ['inquiries']);
    assert.ok(bad.some((b) => b.includes('센터 관리자(송도) · cheongna')) && bad.some((b) => b.includes('승인 안 된 구글 계정')), bad.join('\n'));
  });
});
