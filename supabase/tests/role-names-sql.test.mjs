/**
 * 묶음 RN(supabase/role-names.sql — DB 트리거 안내 글의 옛 역할 이름, 운영 DB 미적용)과 되돌림(supabase/role-names-revert.sql)이
 *   - 시험 SQL(supabase/tests/role-names-test.sql)의 본문과 글자 그대로 같은지
 *   - 함수 정의 넷이 저장소 원본(review-flow.sql · event-notice.sql · result-entries.sql 의 마지막 정의)과 raise exception 줄의 글자만 다른지
 *     (되돌림은 원본과 글자 그대로 같은지) — 동작 · 권한 · search_path 그대로
 *   - 적용 전 · 뒤 md5 대조 값이 머리말 · 확인 블록에서 같은지
 * 를 본다. SQL 실행 시험은 role-names-test.sql(DB 에서 — 2026-12-18 PGlite 에서 schema.sql + result-entries.sql 위에 64건 일치).
 * 실행: node --test supabase/tests/role-names-sql.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const between = (text, start, end, label) => {
  const i = text.indexOf(start);
  const j = text.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, `${label}: 표시 줄(${start.trim()} … ${end.trim()})이 없다`);
  return text.slice(i + start.length, j);
};
/** 파일 글에서 public.<name>() 함수 정의(주석 줄 밖, which 번째 — 기본 마지막)를 "create or replace" 부터 끝 "$tag$;" 까지 */
function fnDefs(text, name) {
  const head = `create or replace function public.${name}(`;
  const out = [];
  let i = -1;
  while ((i = text.indexOf(head, i + 1)) >= 0) {
    const ls = text.lastIndexOf('\n', i) + 1;
    if (text.slice(ls, i).includes('--')) continue;
    const tag = /as (\$\w*\$)/.exec(text.slice(i))[1];
    const open = text.indexOf(tag, i);
    const close = text.indexOf(tag + ';', open + tag.length);
    out.push(text.slice(i, close + tag.length + 1));
  }
  return out;
}

const FUNCS = [
  ['posts_guard', 'supabase/review-flow.sql'],
  ['events_guard', 'supabase/event-notice.sql'],
  ['results_guard', 'supabase/review-flow.sql'],
  ['result_entries_guard', 'supabase/result-entries.sql'],
];
const SWAP = [
  ['원장님만', '총괄 관리자만'],
  ['원장님께', '총괄 관리자에게'],
  ['운영실은', '센터 관리자는'],
];
const OLD_ROLE = /원장|운영실|실장/;

const SRC = read('supabase/role-names.sql');
const REV = read('supabase/role-names-revert.sql');
const TEST = read('supabase/tests/role-names-test.sql');
const BODY = between(SRC, '-- ---- 묶음 RN 본문 시작 ----\n', '-- ---- 묶음 RN 본문 끝 ----', 'role-names.sql');
const REVERT = between(REV, '-- ---- 되돌림 RN 본문 시작 ----\n', '-- ---- 되돌림 RN 본문 끝 ----', 'role-names-revert.sql');

test('묶음 RN 본문 · 되돌림 본문이 시험 SQL(적용 · 다시 적용 · 되돌림)과 글자 그대로 같다', () => {
  assert.equal(between(TEST, '-- ---- 묶음 RN 본문 시작 ----\n', '-- ---- 묶음 RN 본문 끝 ----', '시험 적용'), BODY);
  assert.equal(between(TEST, '-- ---- 묶음 RN 본문 다시 시작 ----\n', '-- ---- 묶음 RN 본문 다시 끝 ----', '시험 다시 적용'), BODY);
  assert.equal(between(TEST, '-- ---- 되돌림 RN 본문 시작 ----\n', '-- ---- 되돌림 RN 본문 끝 ----', '시험 되돌림'), REVERT);
});

test('함수 정의 넷: 되돌림은 저장소 원본 그대로, 묶음은 raise exception 줄의 역할 이름만 다르다(동작 · search_path · security 그대로)', () => {
  for (const [name, file] of FUNCS) {
    const orig = fnDefs(read(file), name).at(-1);
    const [inBody] = fnDefs(BODY, name);
    const [inRev] = fnDefs(REVERT, name);
    assert.ok(orig && inBody && inRev, name);
    assert.equal(fnDefs(BODY, name).length, 1, `${name} 정의가 묶음에 한 번`);
    assert.equal(inRev, orig, `${name} 되돌림 = 원본`);
    // schema.sql 의 마지막 정의도 원본과 같다(새 DB 도 같은 본문)
    assert.equal(fnDefs(read('supabase/schema.sql'), name).at(-1) ?? orig, orig, `${name} schema.sql`);
    const a = orig.split('\n');
    const b = inBody.split('\n');
    assert.equal(a.length, b.length, `${name} 줄 수`);
    let changed = 0;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] === b[i]) {
        assert.ok(!(/^\s*raise exception '/.test(b[i]) && OLD_ROLE.test(/'([^']*)'/.exec(b[i])[1])), `${name} 옛 이름 남음: ${b[i]}`);
        continue;
      }
      changed += 1;
      assert.match(a[i], /^\s*raise exception '/, `${name} raise exception 밖이 바뀜: ${a[i]}`);
      assert.equal(SWAP.reduce((t, [x, y]) => t.split(x).join(y), a[i]), b[i], `${name} 바꾸기 표 밖의 글자가 바뀜`);
      assert.doesNotMatch(/'([^']*)'/.exec(b[i])[1], OLD_ROLE);
    }
    assert.ok(changed >= 1, `${name} 바뀐 줄 없음`);
  }
  for (const text of [BODY, REVERT]) {
    assert.doesNotMatch(text, /\b(grant|revoke|alter function|alter table|drop |security definer|create trigger)\b/i, '함수 본문 밖을 바꿈');
    assert.equal((text.match(/create or replace function public\./g) ?? []).length, 4);
    assert.equal((text.match(/language plpgsql set search_path = public as \$\$/g) ?? []).length, 4, 'search_path 그대로');
  }
});

test('md5 대조: 적용은 옛 값 또는 새 값에서만, 되돌림은 그 반대. 머리말 값과 확인 블록 값이 같고 다르면 55000 으로 멈춘다', () => {
  const vals = (label) => {
    const line = SRC.split('\n').find((l) => l.startsWith(`--     ${label}  `));
    assert.ok(line, label);
    return Object.fromEntries([...line.matchAll(/(\w+_guard) ([0-9a-f]{32})/g)].map((m) => [m[1], m[2]]));
  };
  const oldV = vals('옛 값');
  const newV = vals('새 값');
  assert.equal(Object.keys(oldV).length, 4);
  assert.equal(Object.keys(newV).length, 4);
  for (const [name] of FUNCS) {
    assert.notEqual(oldV[name], newV[name]);
    assert.ok(BODY.includes(`('${name}', '${oldV[name]}', '${newV[name]}')`), `${name} 적용 전 확인`);
    assert.ok(BODY.includes(`('${name}', '${newV[name]}')`), `${name} 적용 뒤 확인`);
    assert.ok(REVERT.includes(`('${name}', '${newV[name]}', '${oldV[name]}')`), `${name} 되돌리기 전 확인`);
    assert.ok(REVERT.includes(`('${name}', '${oldV[name]}')`), `${name} 되돌린 뒤 확인`);
    assert.ok(TEST.includes(`public._rn_md5('${name}') = '${oldV[name]}'`) && TEST.includes(`public._rn_md5('${name}') = '${newV[name]}'`), name);
  }
  assert.ok(BODY.startsWith('do $rn$') && REVERT.startsWith('do $rn$'), '맨 앞이 확인 블록');
  for (const text of [BODY, REVERT]) assert.equal((text.match(/using errcode = '55000'/g) ?? []).length, 2);
  // 시험 7xx 가 본문의 확인 블록 그대로를 돌린다
  const guard = (t) => t.slice(0, t.indexOf('$rn$;') + 5);
  assert.ok(TEST.includes(`$g$${guard(BODY)}$g$`) && TEST.includes(`$g$${guard(REVERT)}$g$`));
});

test('머리말 · 시험: 운영 DB 미적용, 한 거래, 시험은 저장하지 않고 가짜 자료만', () => {
  for (const text of [SRC, REV]) {
    const head = text.slice(0, text.indexOf('begin;'));
    assert.ok(head.includes('** 운영 DB 미적용'), '머리말');
    assert.ok(head.includes('적용 전 확인(읽기 전용'));
    assert.ok(text.trimEnd().endsWith('commit;'));
  }
  assert.ok(TEST.trimEnd().endsWith('rollback;') && !/^commit;/m.test(TEST), '시험은 저장하지 않는다');
  assert.ok(TEST.includes("'ROLE_NAMES_TEST total=%s mismatches=%s%s'"));
  for (const m of TEST.matchAll(/@([\w.-]+)'/g)) assert.equal(m[1], 'example.invalid');
  for (const m of TEST.matchAll(/'(\[가짜\][^']*|가나다)'/g)) assert.ok(m[1].startsWith('[가짜]') || m[1] === '가나다');
});
