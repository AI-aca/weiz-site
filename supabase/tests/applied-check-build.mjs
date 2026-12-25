/**
 * supabase/applied-check.sql(운영에 어느 묶음이 들어가 있나 보는 읽기 전용 SQL)을 만든다. 운영 DB 에는 접속하지 않는다.
 *   가짜 DB(PGlite)에 저장소의 SQL 을 운영에 넣은 차례대로 하나씩 얹고, 그때마다 카탈로그가 어떻게 바뀌었는지를 그 묶음의 "표식"으로 적는다.
 *   묶음 SQL 을 고치거나 새 묶음을 더하면 BUNDLES 를 맞추고 다시 만든다(안 만들면 applied-check-pglite.test.mjs 가 떨어진다).
 *   node supabase/tests/applied-check-build.mjs --write
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const url = (rel) => new URL(`../${rel}`, import.meta.url);
const read = (file) => readFileSync(url(file), 'utf8').replace(/\r\n/g, '\n');
export const OUT = url('applied-check.sql');

/** Supabase 가 처음부터 갖춘 것(역할 · auth · storage · 새 표와 함수의 기본 권한)의 흉내 */
const SUPABASE_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role supabase_admin nologin;
create schema auth;
create table auth.users (
  id uuid primary key, email text, aud text, role text,
  email_confirmed_at timestamptz, banned_until timestamptz, raw_user_meta_data jsonb, raw_app_meta_data jsonb,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create function auth.role() returns text language sql stable as $$ select ''::text $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
create schema if not exists extensions;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
`;

/** 저장소 기록(파일 머리말 · docs/07): on 적용됨 · off 미적용 · never 적용하지 않기로 함. 차례 = 운영에 넣은 차례.
 * loose: 넣은 차례를 모르거나 아직 안 넣은 것 — 여러 차례로 얹어 본다. 여섯(여러 센터 MC ~ W-HUB)은 2026-12-25 운영에서 이 점검을 돌려 모두 있음을 확인했다 */
export const BUNDLES = [
  ['schema', '기본 표', 'on'],
  ['storage-policies', '사진 보관함', 'on'],
  ['posts', '글 표', 'on'],
  ['review-flow', '확인 흐름 A~H', 'on'],
  ['event-notice', '설명회 5A~5F', 'on'],
  ['event-notice-update', '설명회 5G', 'on'],
  ['result-entries', '합격 실적 9', 'on'],
  ['ai-write', 'AI 기록 7', 'on'],
  ['ai-extract', 'AI 목적 AE', 'on'],
  ['admission-info', '입시정보 IA', 'on'],
  ['media-referenced', '사진 쓰임 MR', 'on'],
  ['google-auth', '구글 로그인 GA', 'on'],
  ['post-views', '조회수 PV', 'on'],
  ['audit-logs', '활동 기록 AL', 'on'],
  ['role-names', '역할 이름 RN', 'on'],
  ['inquiries-hide', '예약 숨기기 HV', 'on'],
  ['inquiries-delete', '예약 삭제 ID', 'on'],
  ['events-target', '대상 학년 ET', 'on'],
  ['seats-export', '정원 · 내려받기 SX', 'on'],
  ['edit-requests', '수정 요청 ER', 'on'],
  ['multi-center', '여러 센터 MC', 'on', 'loose'],
  ['center-closed-days', '휴무 요일 CD', 'on', 'loose'],
  ['inquiry-admin-edit', '예약 고치기 IE', 'on', 'loose'],
  ['honor-roster-guard', '우수자 명단 HR', 'on', 'loose'],
  ['photo-guard-notice', '사진 가림 PG', 'on', 'loose'],
  ['whub-ingest', 'W-HUB 받기', 'on', 'loose'],
  ['access-guard', '접근 규칙 AG', 'on', 'loose'],
  ['center-tuition', '교습비 TU', 'on'],
  ['center-tuition-seen', '교습비 저장 시각 TS', 'off'],
  ['event-autoclose-log', '자동 마감 기록 AC', 'off', 'loose'],
  ['inquiries-retention', '예약 자동 삭제', 'never', 'loose'],
]
  .map(([id, name, record, loose]) => ({ id, name, record, loose: !!loose, file: `${id}.sql` }))
  // 접근 규칙 AG: 파일이 없는 옛 판에서는 표에서 뺀다
  .filter((b) => b.id !== 'access-guard' || existsSync(url(b.file)));
/** 묶음이 아닌 SQL(점검 · 되돌림 · 샘플) */
export const NOT_BUNDLE = /(-revert|-audit|-precheck)\.sql$|^(applied-check|seed-sample|launch-clean-(list|delete|restore))\.sql$/;

/** 가짜 DB 에 얹을 글: 한 거래로 되돌릴 수 있게 begin · commit 을 떼고, 지금 파일이 그때와 달라진 곳만 그때 모양으로 */
export function sqlOf(id) {
  let s = read(`${id}.sql`);
  // schema.sql 은 뒤 묶음(12절 글 표부터)까지 합친 새 DB 용 — 기본 표는 12절 앞까지다
  if (id === 'schema') {
    const cut = s.search(/^-- 12\. 글 표 posts/m);
    if (cut < 0) throw new Error('schema.sql 에서 12절 머리를 찾지 못했습니다.');
    s = s.slice(0, cut);
  }
  // 구글 로그인 GA 가 나중에 더한 칸(admins.is_active)을 ai-write.sql 의 정책이 미리 읽는다 — 그때는 없던 조건
  if (id === 'ai-write') s = s.replace(/create policy "ai_limits_read"[\s\S]*?;/, (m) => m.replace(' and a.is_active', ''));
  // pg_cron 은 가짜 DB 에 없다
  if (id === 'inquiries-retention') s = s.replace(/^create extension .*$/m, '').replace(/^select cron\.schedule.*$/m, '');
  return s.replace(/^\s*(begin|commit);\s*$/gm, '');
}

export async function newDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  return db;
}

// 견주는 글은 public. 과 빈칸을 뗀다(줄바꿈 · 들여쓰기 · search_path 차이를 다름으로 보지 않게). 함수 본문은 주석도 뗀다
const norm = (e) => `regexp_replace(regexp_replace(${e}, '\\mpublic\\.', '', 'g'), '\\s+', '', 'g')`;
const acl = (list, only) => `(select string_agg(coalesce(r.rolname, 'PUBLIC') || ':' || x.privilege_type, ' ' order by coalesce(r.rolname, 'PUBLIC') collate "C", x.privilege_type collate "C")
      from aclexplode(${list}) x left join pg_roles r on r.oid = x.grantee
     where (x.grantee = 0 or r.rolname in ('anon', 'authenticated')) and x.privilege_type in (${only}))`;
const TABLE_PRIVS = "'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'";

/** 지금 DB 에 있는 것: kind(갈래) · name · val(견줄 글) · shown(사람이 읽을 글) */
export const ACTUAL = `
  -- 표 · 보기(줄 단위 보안이 켜졌는지까지)
  select case c.relkind when 'v' then '보기' else '표' end as kind, c.relname::text as name,
         case c.relkind when 'v' then regexp_replace(${norm('pg_get_viewdef(c.oid)')}, '\\m[a-z_]+\\.', '', 'g') || coalesce(array_to_string(c.reloptions, ','), '')
              else 'rls=' || c.relrowsecurity end as val,
         case c.relkind when 'v' then '보기 글' else 'RLS ' || case when c.relrowsecurity then '켜짐' else '꺼짐' end end as shown
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  union all
  select '표 권한', c.relname, a.t, a.t
    from pg_class c, lateral (select coalesce(${acl("coalesce(c.relacl, acldefault('r', c.relowner))", TABLE_PRIVS)}, '없음') as t) a
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  union all
  select '칸', c.relname || '.' || a.attname, ${norm("format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull || ' ' || a.attidentity::text || coalesce(pg_get_expr(d.adbin, d.adrelid), '')")},
         format_type(a.atttypid, a.atttypmod) || case when a.attnotnull then ' not null' else '' end || coalesce(' default ' || pg_get_expr(d.adbin, d.adrelid), '')
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
  union all
  select '칸 권한', c.relname || '.' || a.attname, p.t, p.t
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attacl is not null,
         lateral (select ${acl('a.attacl', TABLE_PRIVS)} as t) p
   where c.relnamespace = 'public'::regnamespace and p.t is not null
  union all
  select '제약', c.relname || '.' || k.conname, ${norm('pg_get_constraintdef(k.oid)')}, pg_get_constraintdef(k.oid)
    from pg_constraint k join pg_class c on c.oid = k.conrelid
   where c.relnamespace = 'public'::regnamespace and k.contype in ('p', 'u', 'c', 'f', 'x')
  union all
  select '색인', i.relname, ${norm('pg_get_indexdef(i.oid)')}, pg_get_indexdef(i.oid)
    from pg_index x join pg_class i on i.oid = x.indexrelid
   where i.relnamespace = 'public'::regnamespace and not exists (select 1 from pg_constraint k where k.conindid = i.oid and k.contype in ('p', 'u', 'x'))
  union all
  -- 함수(확장이 만든 것은 뺀다): 본문 · 누구 권한으로 도는지 · search_path · 인자
  select '함수', f.proname || '(' || oidvectortypes(f.proargtypes) || ')',
         ${norm("regexp_replace(f.prosrc, '--[^\\n]*', '', 'g')")} || ${norm("concat_ws(';', l.lanname, f.prosecdef, f.provolatile::text, f.proisstrict, array_to_string(f.proconfig, ','), pg_get_function_arguments(f.oid), pg_get_function_result(f.oid))")},
         '본문 ' || length(f.prosrc) || '자' || case when f.prosecdef then ' · security definer' else '' end || coalesce(' · ' || array_to_string(f.proconfig, ','), '')
    from pg_proc f join pg_language l on l.oid = f.prolang
   where f.pronamespace = 'public'::regnamespace and not exists (select 1 from pg_depend e where e.classid = 'pg_proc'::regclass and e.objid = f.oid and e.deptype = 'e')
  union all
  select '함수 권한', f.proname || '(' || oidvectortypes(f.proargtypes) || ')', a.t, a.t
    from pg_proc f, lateral (select coalesce(${acl("coalesce(f.proacl, acldefault('f', f.proowner))", "'EXECUTE'")}, '없음') as t) a
   where f.pronamespace = 'public'::regnamespace and not exists (select 1 from pg_depend e where e.classid = 'pg_proc'::regclass and e.objid = f.oid and e.deptype = 'e')
  union all
  select '트리거', case when c.relnamespace = 'public'::regnamespace then '' else c.relnamespace::regnamespace::text || '.' end || c.relname || '.' || t.tgname,
         ${norm("pg_get_triggerdef(t.oid) || case t.tgenabled when 'O' then '' else ' enabled=' || t.tgenabled::text end")},
         pg_get_triggerdef(t.oid) || case t.tgenabled when 'D' then ' (꺼짐)' else '' end
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc f on f.oid = t.tgfoid
   where not t.tgisinternal and (c.relnamespace = 'public'::regnamespace or f.pronamespace = 'public'::regnamespace)
  union all
  select '정책', case p.schemaname when 'public' then '' else p.schemaname || '.' end || p.tablename || '.' || p.policyname,
         ${norm("concat_ws(';', p.permissive, array_to_string(array(select r from unnest(p.roles::text[]) r order by r collate \"C\"), ','), p.cmd, 'using ' || p.qual, 'check ' || p.with_check)")},
         p.cmd || ' to ' || array_to_string(p.roles, ',') || coalesce(' using ' || p.qual, '') || coalesce(' with check ' || p.with_check, '')
    from pg_policies p where p.schemaname in ('public', 'storage')
  union all
  select '버킷', b.id, b.t, b.t
    from (select id, concat_ws(' · ', case when public then '공개' else '비공개' end, file_size_limit, array_to_string(array(select m from unnest(allowed_mime_types) m order by m collate "C"), ',')) as t from storage.buckets) b
  union all
  select '확장', x.extname, 'on', x.extversion from pg_extension x where x.extname = 'pg_cron'`;

/** 기본값 그대로인 표 권한은 표식으로 삼지 않는다(묶음이 정한 것이 아니라 Supabase 새 프로젝트 설정). 함수 실행 권한은 기본값이어도 견준다 — can_manage · is_owner 가 막히면 모든 권한 판정이 멈춘다 */
const defaultAcl = (kind, val) => kind === '표 권한' && val.split(' ').length === 14;

export async function snapshot(db) {
  const { rows } = await db.query(`select kind, name, left(md5(val), 12) as h, val, shown from (${ACTUAL}) a`);
  const map = new Map(rows.filter((r) => !defaultAcl(r.kind, r.val)).map((r) => [`${r.kind}|${r.name}`, r.h]));
  map.policies = new Map(rows.filter((r) => r.kind === '정책').map((r) => [r.name, r.shown]));
  return map;
}
/** 묶음 파일이 다시 만들지만 글이 그대로인 함수— 앞 묶음이 빠져도 있게 되므로 앞 묶음이 들어갔다는 증거로 세지 않는다(shared) */
function remade(id, before, after) {
  const names = new Set([...sqlOf(id).matchAll(/^\s*create (?:or replace )?function public\.(\w+)\s*\(/gim)].map((m) => m[1]));
  return [...after].filter(([k, h]) => /^함수( 권한)?\|/.test(k) && names.has(k.split('|')[1].split('(')[0]) && before.get(k) === h).map(([k]) => k);
}
export function changed(before, after) {
  const out = [];
  for (const [k, h] of after) if (before.get(k) !== h) out.push([k, h]);
  for (const k of before.keys()) if (!after.has(k)) out.push([k, null]);
  return out;
}

/** 묶음 하나를 얹는다. 떨어지면 어느 묶음인지와 까닭만 짧게 */
export async function apply(db, id) {
  try {
    await db.exec(sqlOf(id));
  } catch (e) {
    throw new Error(`${id}.sql: ${e.message}`);
  }
}

/** 묶음마다의 표식: { no, kind, name, h(null = 이 묶음이 없앤 것), want(정책이면 조건 글), shared(뒤 묶음도 똑같이 만드는 것) } */
export async function buildMarks() {
  const db = await newDb();
  const marks = new Map();
  const add = (i, list, at) => {
    for (const [k, h] of list) {
      const [kind, name] = k.split('|');
      marks.set(`${i}|${k}|${h}`, { no: i + 1, kind, name, h, want: kind === '정책' && h ? at.policies.get(name) : null });
    }
  };
  const share = (i, keys) => {
    for (const m of marks.values()) if (m.no <= i && keys.includes(`${m.kind}|${m.name}`)) m.shared = true;
  };
  let now = new Map(); // 빈 DB
  const pending = [];
  for (const [i, b] of BUNDLES.entries()) {
    if (b.loose) {
      pending.push(i);
      continue;
    }
    await apply(db, b.id);
    const next = await snapshot(db);
    add(i, changed(now, next), next);
    const same = remade(b.id, now, next);
    if (b.id !== 'role-names') share(i, same);
    // 역할 이름 RN: 앞 묶음 파일들이 이미 새 이름으로 고쳐져 있다 — 되돌림 파일로 옛 모양을 만들어 처음 만든 묶음의 것으로 적고, 지금 모양은 RN 의 것으로 옮긴다
    if (b.id === 'role-names') {
      await db.exec('begin');
      await apply(db, 'role-names-revert');
      const old = await snapshot(db);
      await db.exec('rollback');
      for (const [k, h] of changed(next, old)) {
        const [id, made] = [...marks].findLast(([, m]) => `${m.kind}|${m.name}` === k);
        marks.delete(id);
        add(made.no - 1, [[k, h]], old);
        add(i, [[k, next.get(k)]], next);
      }
    }
    now = next;
  }
  // loose 묶음은 넣는 차례를 모른다 — 앞에서부터 · 뒤에서부터 · 하나만 넣어 보고 나온 모양을 모두 받아들인다
  for (const order of [pending, [...pending].reverse(), ...pending.map((i) => [i])]) {
    await db.exec('begin');
    let at = now;
    for (const i of order) {
      await apply(db, BUNDLES[i].id);
      const next = await snapshot(db);
      add(i, changed(at, next), next);
      share(i, remade(BUNDLES[i].id, at, next));
      at = next;
    }
    await db.exec('rollback');
  }
  await db.close();
  const cron = BUNDLES.findIndex((b) => b.id === 'inquiries-retention');
  marks.set('cron', { no: cron + 1, kind: '확장', name: 'pg_cron', h: 'any', want: null });
  return [...marks.values()].sort((a, b) => a.no - b.no || (a.kind + a.name < b.kind + b.name ? -1 : 1));
}

const q = (s) => (s === null ? 'null' : `'${s.replaceAll("'", "''")}'`);

export async function buildSql() {
  const marks = await buildMarks();
  const head = readFileSync(new URL('./applied-check-head.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  return head
    .replace('/*BUNDLES*/', () => BUNDLES.map((b, i) => `(${i + 1}, ${q(b.name)}, ${q(b.file)}, ${q(b.record)})`).join(',\n  '))
    .replace('/*MARKS*/', () => marks.map((m) => `(${m.no},${q(m.kind)},${q(m.name)},${q(m.h)},${m.shared ? 1 : 0})`).join(',\n  '))
    .replace('/*POLICIES*/', () => marks.filter((m) => m.want).map((m) => `(${m.no}, ${q(m.name)}, ${q(m.want)})`).join(',\n  '))
    .replace('/*ACTUAL*/', () => ACTUAL.trim());
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const sql = await buildSql();
  if (process.argv.includes('--write')) writeFileSync(OUT, sql);
  console.log(`${process.argv.includes('--write') ? '썼습니다' : '만들어 봄(쓰지 않음)'}: ${sql.length}자`);
}
