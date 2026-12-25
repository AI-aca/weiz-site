/**
 * 합격 실적 관리자 전용 코드(src/lib/admin/result-entries.ts) 시험.
 * 조회 · 쓰기는 supabase-js 가 쓰는 질의 도구(@supabase/postgrest-js — sb.from · sb.rpc 와 같은 요청)를 가짜 DB 규칙(verify/fake-results.mjs)에
 * 연결해 시험한다(칸 권한 · RLS · 표 없음까지 실제와 같게). Supabase 클라이언트 생성은 src/lib/supabase.ts 한 곳이라(eslint) 여기서는 만들지 않는다.
 * 실행: node --test src/lib/admin/__tests__/result-entries.test.ts (DB 접속 없음, 자료는 verify/fake-data.mjs 의 [가짜] 줄)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PostgrestClient } from '@supabase/postgrest-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defaultSettings, ENTRY_PUBLIC_COLUMNS } from '../../results.ts';
import {
  btrim,
  checkEntryInput,
  deleteEntry,
  ENTRY_ADMIN_COLUMNS,
  entryErrorText,
  insertEntries,
  maskName,
  readAdminEntries,
  readEntryPrivate,
  saveResultSettings,
  setEntriesVisible,
  toInsertRow,
  updateEntry,
  type EntryInput,
} from '../result-entries.ts';
import { PASTE_MAX, YEARLESS_TEXT, entryKey, inputKey, parseCategory, parseGrade, parsePaste, parseYear } from '../result-paste.ts';
import * as fakeRules from '../../../../verify/fake-results.mjs';
import * as fakeData from '../../../../verify/fake-data.mjs';

type Admin = { id: string; role: 'owner' | 'manager'; center_id: string | null } | null;
type Tables = Record<string, unknown[]>;

// 시험 도우미(.mjs)의 모양을 여기서 적는다(JSDoc 없이 추론된 인자 형이 좁아서)
const fakeFetch = fakeRules.fakeFetch as unknown as (o: { admin: Admin; tables: Tables; log?: { method: string; url: string }[] }) => typeof fetch;
const FAKE_TABLES = fakeData.FAKE_TABLES as unknown as Tables;
const FAKE_RESULT_ENTRIES = fakeData.FAKE_RESULT_ENTRIES as unknown as Record<string, unknown>[];
const withoutResultTables = fakeData.withoutResultTables as unknown as (t: Tables) => Tables;

const copy = (t: Tables): Tables => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, (v as object[]).map((r) => structuredClone(r))]));

/** supabase-js 의 질의 도구를 가짜 DB 규칙(verify/fake-results.mjs fakeFetch)에 연결. 보낸 요청은 log 에 남는다 */
function fakeClient(admin: Admin, tables: Tables) {
  const log: { method: string; url: string }[] = [];
  const sb = new PostgrestClient('http://fake.local/rest/v1', { fetch: fakeFetch({ admin, tables, log }) }) as unknown as SupabaseClient;
  return { sb, log };
}

const { AUTH_SELECT, maskName: sqlMask } = fakeRules;
const OWNER: Admin = { id: '00000000-0000-4000-8000-0000000000a1', role: 'owner', center_id: null };
const SONGDO: Admin = { id: '00000000-0000-4000-8000-0000000000b1', role: 'manager', center_id: 'songdo' };
const CHEONGNA: Admin = { id: '00000000-0000-4000-8000-0000000000c1', role: 'manager', center_id: 'cheongna' };

test('관리자 칸 = DB authenticated 16칸(방문자 14칸 + 넣은 센터 · 고친 시각)', () => {
  const cols = (s: string) => s.split(',').map((x) => x.trim()).sort();
  assert.deepEqual(cols(ENTRY_ADMIN_COLUMNS), [...AUTH_SELECT].sort());
  assert.ok(ENTRY_ADMIN_COLUMNS.startsWith(ENTRY_PUBLIC_COLUMNS));
});

test('가림 미리보기(maskName) = DB result_mask_name(가짜 규칙)', () => {
  for (const n of ['가나다', '가나다라', '가나', '가', '라마바사아', ' AB CD ', '  가나  ', '가\t나', '김 철 수', '', 'abcdefghijklmnopqrst']) {
    assert.equal(maskName(n), sqlMask(n), JSON.stringify(n));
  }
  assert.equal(btrim('\t가 '), '\t가');
});

const INPUT: EntryInput = { center_id: 'songdo', center_ids: ['songdo'], category: 'science_hs', institution: '[가짜] 다온과학고', school_year: 2027, student_name: ' 가짜새줄 ', origin_school: '[가짜]가람중', origin_grade: 3 };

test('값 검사(checkEntryInput)는 DB 제약과 같은 범위 · 문구에 이름 없음', () => {
  assert.deepEqual(checkEntryInput(INPUT, ['songdo', 'gimpo']), []);
  const bad = checkEntryInput({ ...INPUT, student_name: '가\n나', origin_grade: 7, school_year: 1999, year_before: true, center_ids: ['gimpo'] });
  assert.equal(bad.length, 4);
  assert.ok(bad.every((m) => !m.includes('가\n나')));
  assert.deepEqual(checkEntryInput({ ...INPUT, center_ids: ['songdo', 'songdo'] }), ['보일 센터에 같은 센터가 두 번 있습니다.']);
  assert.deepEqual(checkEntryInput({ ...INPUT, center_ids: ['songdo', 'nowhere'] }, ['songdo']), ['보일 센터에 없는 센터가 있습니다.']);
  assert.deepEqual(checkEntryInput({ ...INPUT, year_before: true, school_year: null }), ['"이전" 묶음은 학년도가 있어야 합니다.']);
  // 빈 이름 · 빈칸뿐인 이름은 "이름이 비었습니다.", 긴 이름 · 줄바꿈은 예전 문구(D-6)
  assert.deepEqual(checkEntryInput({ ...INPUT, student_name: '  ' }), ['이름이 비었습니다.']);
  assert.deepEqual(checkEntryInput({ ...INPUT, student_name: '가'.repeat(21) }), ['이름은 1~20자이고 줄바꿈 · 탭을 넣을 수 없습니다.']);
  const row = toInsertRow({ ...INPUT, detail: '  ', memo: '' });
  assert.equal(row.student_name, '가짜새줄');
  assert.equal(row.detail, null);
  assert.equal('masked_name' in row, false, '가린 이름은 보내지 않는다');
});

test('관리자 읽기: 16칸 · 실명은 rpc 로만(줄의 center_id 를 관리할 때)', async () => {
  const tables = copy(FAKE_TABLES);
  const { sb, log } = fakeClient(CHEONGNA, tables);
  const list = await readAdminEntries(sb);
  assert.ok(list.ok);
  // 청라: 공개 줄 전부 + 청라 숨긴 줄
  const expect = (FAKE_RESULT_ENTRIES as Record<string, unknown>[]).filter((r) => r.is_visible === true || r.center_id === 'cheongna');
  assert.equal(list.data.length, expect.length);
  assert.ok(list.data.every((e) => typeof e.updated_at === 'string' && typeof e.center_id === 'string'));
  assert.ok(log.every((r) => !r.url.includes('student_name')));
  const priv = await readEntryPrivate(sb, list.data.map((e) => e.id));
  assert.ok(priv.ok);
  assert.deepEqual([...priv.data.keys()].sort(), expect.filter((r) => r.center_id === 'cheongna').map((r) => r.id as string).sort(), 'center_ids 에만 든 줄은 빠짐');
  assert.ok([...priv.data.values()].every((p) => p.student_name.length > 0));
  assert.deepEqual(await readEntryPrivate(sb, []), { ok: true, data: new Map() });
  const hidden = await readAdminEntries(sb, { centerId: 'cheongna', visible: false });
  assert.ok(hidden.ok && hidden.data.length === 1);
  const anon = await readEntryPrivate(fakeClient(null, tables).sb, null);
  assert.deepEqual(anon, { ok: false, reason: 'error' });
});

test('관리자 쓰기: 운영실 넣기(숨김) → 고치기(충돌) → 원장님 여러 줄 공개 → 지우기 · 설정', async () => {
  const tables = copy(FAKE_TABLES);
  const m = fakeClient(SONGDO, tables).sb;
  const ins = await insertEntries(m, [INPUT, { ...INPUT, student_name: '가짜둘째' }]);
  assert.ok(ins.ok, JSON.stringify(ins));
  assert.deepEqual(ins.data.map((r) => r.masked_name), ['가OO줄', '가OO째']);
  assert.ok(ins.data.every((r) => r.is_visible === false));
  const [a, b] = ins.data;
  const denied = await insertEntries(m, [{ ...INPUT, is_visible: true }]);
  assert.ok(!denied.ok && denied.message === '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.');
  const bad = await insertEntries(m, [{ ...INPUT, origin_grade: 9 }]);
  assert.ok(!bad.ok && bad.message === '학년은 1~6 입니다.');
  const upd = await updateEntry(m, a.id, { sort_key: 2, student_name: ' 가짜고침 ' }, a.updated_at);
  assert.ok(upd.ok && upd.data.masked_name === '가OO침');
  const stale = await updateEntry(m, a.id, { sort_key: 3 }, a.updated_at);
  assert.deepEqual(stale, { ok: false, reason: 'conflict', message: '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.' });
  const mDel = await deleteEntry(m, b.id);
  assert.ok(!mDel.ok && mDel.message === '실적 줄은 총괄 관리자만 지울 수 있습니다. 숨기기를 쓰세요.');
  const o = fakeClient(OWNER, tables).sb;
  const pub = await setEntriesVisible(o, [a.id, b.id], true);
  assert.ok(pub.ok && pub.data.length === 2 && pub.data.every((r) => r.is_visible));
  const hide = await setEntriesVisible(m, [a.id, b.id], false);
  assert.ok(hide.ok && hide.data.length === 2, '센터 관리자는 공개 줄 숨기기 가능');
  const other = await setEntriesVisible(fakeClient(CHEONGNA, tables).sb, [a.id], true);
  assert.ok(other.ok && other.data.length === 0, '다른 센터 줄은 0줄');
  const del = await deleteEntry(o, b.id);
  assert.deepEqual(del, { ok: true, data: 1 });
  const set = await saveResultSettings(o, { scope: 'all', year_view: true, periods: ['this_year'], current_year: 2027, range_from: null });
  assert.ok(set.ok, JSON.stringify(set));
  const again = await saveResultSettings(o, { scope: 'all', year_view: false, periods: [], current_year: 2027, range_from: null });
  assert.ok(again.ok);
  assert.equal((tables.result_settings as unknown[]).length, 1, 'upsert: 범위마다 한 줄');
  const mSet = await saveResultSettings(m, defaultSettings('songdo'));
  assert.ok(!mSet.ok && mSet.message.startsWith('권한이 없습니다'));
  const missing = await insertEntries(fakeClient(OWNER, withoutResultTables(copy(FAKE_TABLES))).sb, [INPUT]);
  assert.deepEqual(missing, { ok: false, reason: 'missing', message: '합격 실적을 저장하는 자리가 서버에 아직 없습니다(준비 중). 저장하지 않았습니다.' });
});

test('오류 문구', () => {
  assert.equal(entryErrorText({ code: '23514', message: 'new row for relation "result_entries" violates check constraint "result_entries_grade_chk"' }), '학년은 1~6 입니다.');
  assert.equal(entryErrorText({ code: '428C9', message: 'x' }), '가린 이름은 저장할 때 자동으로 만듭니다. 이름 칸만 고치세요.');
  assert.equal(entryErrorText({ code: '42501', message: 'permission denied for table result_entries' }).startsWith('권한이 없습니다'), true);
  assert.equal(entryErrorText({ code: 'PGRST205', message: 'x' }), '합격 실적을 저장하는 자리가 서버에 아직 없습니다(준비 중). 저장하지 않았습니다.');
});

// ── 여러 줄 붙여넣기 해석(result-paste.ts) ─────────────────

const CENTERS = ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon'];

test('붙여넣기 칸 해석: 구분 · 학년도 · 학년', () => {
  assert.equal(parseCategory('영재학교'), 'gifted_school');
  assert.equal(parseCategory(' 자사고 · 외고 · 국제고 '), 'elite_hs');
  assert.equal(parseCategory('자사·외·국제고'), 'elite_hs');
  assert.equal(parseCategory('science_hs'), 'science_hs');
  assert.equal(parseCategory('과학고등학교'), null, '정식 이름 아닌 글자는 모른다고 알린다');
  assert.deepEqual(parseYear('2027'), { ok: true, school_year: 2027, year_before: false });
  assert.deepEqual(parseYear('2027학년도'), { ok: true, school_year: 2027, year_before: false });
  assert.deepEqual(parseYear('2019 이전'), { ok: true, school_year: 2019, year_before: true });
  assert.deepEqual(parseYear(''), { ok: true, school_year: null, year_before: false });
  assert.deepEqual(parseYear('없음'), { ok: true, school_year: null, year_before: false });
  assert.deepEqual(parseYear('27'), { ok: false });
  assert.equal(parseGrade('3'), 3);
  assert.equal(parseGrade('중2'), 2);
  assert.equal(parseGrade(''), null);
  assert.ok(Number.isNaN(parseGrade('7')));
});

test('붙여넣기: 엑셀 줄(탭) → 입력 값 · 칸 이름 줄 건너뜀 · 출신 학교 끝 학년 나눔 · 표시 우/조', () => {
  const text = [
    '학년도\t구분\t합격 학교\t세부\t이름\t출신 학교\t학년\t표시',
    '2027\t영재학교\t[가짜] 가람영재학교\t\t가짜하나\t[가짜]가람중3\t\t우조',
    '',
    '2019 이전\t과학고\t[가짜] 다온과학고\t\t가짜둘\t[가짜]다온중\t2\t',
    '\t경시대회\t[가짜] 누리수학경시대회\t[가짜] 금상\t가짜셋\t\t\t',
  ].join('\r\n');
  const { rows, tooMany } = parsePaste(text, 'songdo', CENTERS);
  assert.equal(tooMany, null);
  assert.deepEqual(rows.map((r) => r.line), [2, 4, 5]);
  assert.deepEqual(rows.map((r) => r.problems), [[], [], []]);
  const [a, b, c] = rows.map((r) => r.input);
  assert.deepEqual(
    { ...a },
    {
      center_id: 'songdo', center_ids: ['songdo'], category: 'gifted_school', institution: '[가짜] 가람영재학교', detail: null, school_year: 2027, year_before: false,
      student_name: '가짜하나', origin_school: '[가짜]가람중', origin_grade: 3, is_priority: true, is_early: true, is_visible: false,
    },
  );
  assert.deepEqual([b.school_year, b.year_before, b.origin_grade, b.is_priority], [2019, true, 2, false]);
  assert.deepEqual([c.category, c.school_year, c.detail, c.origin_school], ['contest', null, '[가짜] 금상', null]);
});

test('붙여넣기: 문제 줄 표시(구분 · 학년도 · 이름 · 연도 없음 규칙 · 칸 수) — 실명은 문구에 없음', () => {
  const text = [
    '2027\t모르는구분\t[가짜] 학교\t\t가짜넷\t\t\t',
    '27\t과학고\t[가짜] 학교\t\t가짜다섯\t\t\t',
    '2027\t과학고\t\t\t\t\t\t',
    '\t과학고\t[가짜] 학교\t\t가짜여섯\t\t\t',
    '2027\t과학고\t[가짜] 학교\t\t가짜일곱\t\t9\t',
    '2027\t과학고\t[가짜] 학교\t\t가짜여덟\t\t\t\t남는칸',
  ].join('\n');
  const { rows } = parsePaste(text, 'songdo', CENTERS);
  assert.equal(rows.length, 6);
  assert.match(rows[0].problems.join(' '), /구분을 알 수 없습니다/);
  assert.match(rows[1].problems.join(' '), /학년도는 2027/);
  // 이름 칸이 빈 줄은 "이름이 비었습니다."(관리자 점검 1219 D-6)
  assert.deepEqual(rows[2].problems, ['합격 학교 · 기관 · 대회 이름은 1~60자입니다.', '이름이 비었습니다.']);
  assert.deepEqual(rows[3].problems, [YEARLESS_TEXT]);
  assert.match(rows[4].problems.join(' '), /학년은 1~6/);
  assert.match(rows[5].problems.join(' '), /칸이 9개입니다/);
  for (const r of rows) for (const p of r.problems) assert.ok(!/가짜[넷다여일]/.test(p), `문제 문구에 실명: ${p}`);
});

test(`붙여넣기: ${PASTE_MAX}줄 넘으면 나눠 넣으라고 알림 · 쉼표 칸도 읽음`, () => {
  const line = '2027\t과학고\t[가짜] 학교\t\t가짜\t\t\t';
  assert.deepEqual(parsePaste(Array(PASTE_MAX + 1).fill(line).join('\n'), 'songdo').rows, []);
  assert.equal(parsePaste(Array(PASTE_MAX + 1).fill(line).join('\n'), 'songdo').tooMany, PASTE_MAX + 1);
  assert.equal(parsePaste(Array(PASTE_MAX).fill(line).join('\n'), 'songdo').rows.length, PASTE_MAX);
  const csv = parsePaste('2026,영재교육원,[가짜] 사랑대 과학영재교육원,[가짜] 중등 수학,가짜열셋,[가짜]사랑초,6,', 'songdo', CENTERS).rows[0];
  assert.deepEqual([csv.problems, csv.input.category, csv.input.origin_grade], [[], 'gifted_center', 6]);
});

test('같은 줄 열쇠: 저장된 줄(가린 이름)과 넣을 값(실명 → 미리보기 가림)이 같은 열쇠', () => {
  const saved = FAKE_RESULT_ENTRIES[0] as Record<string, unknown> & { masked_name: string; category: string; institution: string };
  const input: EntryInput = {
    center_id: 'cheongna', center_ids: ['cheongna'], category: 'gifted_school', institution: ' [가짜] 가람영재학교 ', school_year: 2027, year_before: false,
    student_name: '가짜하나', origin_school: '[가짜]가람중', origin_grade: 3,
  };
  assert.equal(inputKey(input), entryKey(saved));
  assert.notEqual(inputKey({ ...input, origin_grade: 2 }), entryKey(saved));
});
