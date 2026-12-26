/**
 * 공개 날 예행연습(docs/17 "공개 날 순서표"를 가짜 환경에서 처음부터 끝까지) — 운영 DB · 실제 도메인 · 실제 배포를 쓰지 않는다.
 *
 *   node scripts/launch-rehearsal.mjs --db      DB 걸음만(약 20초): 상태 점검 → 접근 규칙 → 목록 → 연습 → 지우기 → 되돌리기 → 다시 지우기 → 사진 목록
 *   node scripts/launch-rehearsal.mjs           배포 걸음까지(약 6분): 그 DB 로 deploy.yml 의 명령을 그대로 돌리고 빌드 결과 · 0건 화면을 본 뒤, 첫 글 1건을 올려 다시 빌드한다
 *
 *   node scripts/launch-rehearsal.mjs --after-build   12번에서 만든 dist 를 그대로 두고 15번부터(약 4분)
 *
 * DB 는 메모리 PostgreSQL(PGlite)에 운영에 들어간 SQL 묶음을 얹은 것이고, 자료(글 23 · 일정 6 · 예약 · 실적)는 지어낸 것이다. 센터 정보는 저장소의 centers.fallback.json.
 * 빌드에 주는 주소 https://weiz-launch-check.kr 는 정식 주소 "꼴"일 뿐이다(접속하지 않는다). 빌드의 DB 요청은 이 PC 의 가짜 서버로 돌린다.
 * dist 를 덮는다 — 끝나면 npm run build 로 되돌린다. 결과 표: reports/launch-rehearsal/result.md, 0건 화면 캡처도 같은 폴더.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeSupabase, answer } from '../verify/fake-postgrest.mjs';
import { BUNDLES, apply, newDb, snapshot } from '../supabase/tests/applied-check-build.mjs';
import { checkLeftovers } from './check/leftovers.mjs';
import { portUsed } from './lib/port-used.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'reports', 'launch-rehearsal');
const SITE = 'https://weiz-launch-check.kr';
const DB_HOST = 'https://weizlaunchrehearsal.supabase.co';
const PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54329);
const DB_ONLY = process.argv.includes('--db');
const AFTER_BUILD = process.argv.includes('--after-build');
const sql = async (f) => (await readFile(path.join(ROOT, 'supabase', `${f}.sql`), 'utf8')).replace(/\r\n/g, '\n');
const EV = (n) => `00000000-0000-4000-8000-0000000000${n}`;
const BK = (n) => `00000000-0000-4000-9000-0000000000${n}`;
const MEDIA = `${DB_HOST}/storage/v1/object/public/media/songdo/posts/2026/`;
/** 공개 뒤 처음 올리는 진짜 글(제목은 지어낸 것) */
const FIRST_TITLE = '첫 수업 이야기';

const steps = [];
/** 걸음 하나: 걸린 시간과 본 것을 적는다. 떨어지면 그 자리에서 멈춘다 */
async function step(name, fn) {
  const from = Date.now();
  const saw = await fn();
  steps.push({ name, sec: ((Date.now() - from) / 1000).toFixed(1), saw });
  console.log(`✓ ${name} (${steps.at(-1).sec}초) — ${saw}`);
}
const last = async (db, text) => (await db.exec(text)).filter((r) => r.fields.length).at(-1).rows;
const fails = async (db, text) => {
  const said = await db.exec(text).then(() => '(멈추지 않음)', (e) => String(e.message));
  await db.exec('rollback').catch(() => {});
  return said;
};

/** 지금 운영과 같은 꼴의 지어낸 자료: 글 23(공개 14 · 확인 대기 1 · 임시저장 8) · 일정 6 · 예약 6 · 실적 6 · 센터 넷과 감춘 산본 */
async function seed(db) {
  const centers = JSON.parse(await readFile(path.join(ROOT, 'src/data/centers.fallback.json'), 'utf8'));
  const at = (d) => `2026-12-${String(d).padStart(2, '0')}T03:00:00Z`;
  const events = [['songdo', 'briefing', 11], ['cheongna', 'briefing', 12], ['baegot', 'meeting', 13], ['gimpo', 'briefing', 14], [null, 'briefing', 15], ['songdo', 'other', 16]].map(([center_id, kind, n]) => ({
    id: EV(n), center_id, kind, title: `[샘플] ${{ briefing: '설명회', meeting: '간담회', other: '행사' }[kind]} ${n}`, event_at: `2027-02-${n}T05:00:00Z`, location: '센터 강의실', is_visible: n !== 16, is_closed: false,
    status: n === 16 ? 'draft' : 'published', published_at: n === 16 ? null : at(3), target: '초5–중2', updated_at: at(3), capacity: 20, enrolled_only: false,
  }));
  const post = (id, type, center_id, title, status, more = {}) => ({
    id, type, center_id, title, body: '샘플 글입니다.\n\n둘째 문단입니다.', status, category: { notice: null, story: '수업 이야기', admission: '입시 뉴스' }[type], images: [], attachments: [], pinned: false, consent_confirmed: false,
    published_at: status === 'published' ? at(id % 20 + 1) : null, created_at: at(id % 20 + 1), updated_at: at(id % 20 + 1), ...more,
  });
  const posts = [
    ...events.map((e, i) => post(i + 1, 'notice', e.center_id, `[샘플] 안내 — ${e.title.slice(5)}`, e.status, { template: 'event_notice', event_id: e.id })),
    post(7, 'admission', null, '[샘플] 과학고 전형 정리', 'published'),
    post(8, 'notice', 'songdo', '[샘플] 겨울방학 운영 시간', 'published'),
    // 머리말 없는 샘플 글 — 자리표시 검사로는 잡히지 않아 목록을 사람이 보아야 한다
    post(9, 'notice', 'songdo', '2027년 1월 소식지', 'published'),
    post(10, 'story', 'songdo', '[샘플] 물의 상태 변화', 'published', { cover_url: `${MEDIA}cover.webp`, images: [{ url: `${MEDIA}a.webp`, alt: '수업' }] }),
    post(11, 'story', 'songdo', '[샘플] 자석 실험', 'published'),
    post(12, 'story', 'cheongna', '[샘플] 도형 수업', 'published'),
    post(13, 'notice', 'gimpo', '[샘플] 주차 안내', 'published'),
    post(14, 'notice', 'baegot', '[샘플] 교재 안내', 'published'),
    post(15, 'story', 'songdo', '[샘플] 확인 기다리는 글', 'pending'),
    ...Array.from({ length: 8 }, (_, i) => post(16 + i, i % 2 ? 'story' : 'notice', 'songdo', `시험 임시저장 ${i + 1}`, 'draft')),
  ].slice(0, 23);
  const book = (n, event_id, student_name, status = 'new') => ({ id: BK(n), center_id: 'songdo', kind: event_id ? 'event' : 'test', event_id, student_name, parent_phone: '010-0000-0000', privacy_agreed: true, status, created_at: at(10) });
  const inquiries = [book(21, EV(11), '시험학생'), book(22, EV(11), '시험둘째', 'canceled'), book(23, EV(12), '시험셋째'), book(24, null, '나래온'), book(25, null, '다온빛', 'booked'), book(26, null, '라온별', 'done')];
  const entry = (n, category, center_id, institution, school_year) => ({ id: `00000000-0000-4000-a000-0000000000${n}`, center_id, center_ids: [center_id], category, institution, school_year, year_before: false, student_name: `지어낸${n}`, is_priority: false, is_early: false, is_visible: true, created_at: at(1), updated_at: at(1) });
  const entries = [entry(31, 'gifted_school', 'songdo', '가람영재학교', 2027), entry(32, 'science_hs', 'songdo', '다온과학고', 2026), entry(33, 'science_hs', 'cheongna', '다온과학고', 2026), entry(34, 'elite_hs', 'baegot', '마루국제고', 2025), entry(35, 'gifted_center', 'gimpo', '사랑대 과학영재교육원', 2027), entry(36, 'gifted_school', 'songdo', '나루과학영재학교', 2026)];
  const put = async (table, rows) => {
    for (const r of rows) {
      const cols = Object.keys(r).join(', ');
      await db.query(`insert into public.${table} (${cols}) overriding system value select ${cols} from jsonb_populate_record(null::public.${table}, $1::jsonb)`, [JSON.stringify(r)]);
    }
  };
  await db.exec('set session_replication_role = replica');
  await db.exec('delete from public.centers');
  await put('centers', centers.map((c) => ({ is_visible: true, subjects: ['math', 'science'], ...c })));
  await put('events', events);
  await put('posts', posts);
  // 번호를 정해 넣었으니 다음 번호도 그 뒤부터(운영은 관리자 화면으로 올려 이미 이어져 있다)
  await db.exec("select setval(pg_get_serial_sequence('public.posts', 'id'), 23)");
  await put('inquiries', inquiries);
  await put('result_entries', entries);
  await db.exec(`insert into public.post_views (post_id, views) values (8, 12), (10, 3); insert into public.post_sources (post_id) values (10);
    insert into public.audit_logs (category, action, target_type, target_id, actor_name, actor_role, summary) values ('post', 'post.create', 'posts', '8', '시험', 'owner', '글 추가'); set session_replication_role = origin;`);
}

const TABLES = ['centers', 'posts', 'events', 'inquiries', 'post_views', 'post_sources', 'post_edit_requests', 'result_entries', 'audit_logs', 'ai_runs', 'admins'];
const dump = async (db) => JSON.stringify(await Promise.all(TABLES.map(async (t) => [t, (await db.query(`select to_jsonb(x) r from public.${t} x order by to_jsonb(x)::text`)).rows])));
/** 방문자(anon) 권한으로 읽은 표 — 빌드의 가짜 서버가 이 자료로 답한다 */
async function asVisitor(db) {
  const read = async (t, cols = '*') => (await db.query(`select to_jsonb(x) r from (select ${cols} from public.${t}) x`)).rows.map((x) => x.r);
  const cols = async (t) => (await db.query(`select string_agg(quote_ident(a.attname), ', ') c from pg_attribute a where a.attrelid = 'public.${t}'::regclass and a.attnum > 0 and not a.attisdropped and has_column_privilege('anon', a.attrelid, a.attnum, 'select')`)).rows[0].c;
  const pick = Object.fromEntries(await Promise.all(['centers', 'posts', 'events', 'result_entries', 'result_settings', 'result_entry_totals'].map(async (t) => [t, await cols(t)])));
  await db.exec('set role anon');
  const data = {};
  for (const [t, c] of Object.entries(pick)) data[t] = await read(t, c);
  await db.exec('reset role');
  return { ...data, results: [], results_total: [] };
}

function fill(text, { mode, counts, list, books }) {
  const put = (s, a, b) => (assert.equal(s.split(a).length, 2, `지우기 파일의 고칠 칸이 달라짐: ${a}`), s.replace(a, () => b));
  let s = put(text, "v_mode            constant text  := '연습'", `v_mode            constant text  := '${mode}'`);
  ['posts    ', 'events   ', 'bookings '].forEach((k, i) => (s = put(s, `v_expect_${k}constant int   := null;`, `v_expect_${k}constant int   := ${counts[i]};`)));
  return put(put(s, `'{"글": {}, "일정": {}}'`, `'${list}'`), "v_bookings        constant jsonb := '{}'", `v_bookings        constant jsonb := '${books}'`);
}

async function dbSteps() {
  const db = await newDb();
  await step('준비: 운영과 같은 꼴의 가짜 DB', async () => {
    for (const b of BUNDLES) if (b.record === 'on') await apply(db, b.id);
    await seed(db);
    return `SQL 묶음 ${BUNDLES.filter((b) => b.record === 'on').length}개 · 글 23 · 일정 6 · 예약 6 · 실적 6 · 센터 5(산본 감춤)`;
  });
  const CHECK = await sql('applied-check');
  const verdict = async () => (await db.query(CHECK)).rows;
  const star = (rows) => rows.filter((r) => /★/.test(JSON.stringify(r))).length;
  await step('1. 운영 적용 점검 SQL', async () => {
    const rows = await verdict();
    assert.equal(star(rows), 0, JSON.stringify(rows.filter((r) => /★/.test(JSON.stringify(r)))));
    return Object.values(rows[0]).filter(Boolean).join(' ');
  });
  const data0 = await dump(db);
  const same = (a, b) => assert.deepEqual([...a].sort(), [...b].sort());
  await step('2. 접근 규칙 확인 → 되돌리기 연습 → 다시 넣기', async () => {
    const GUARD = await sql('access-guard');
    const ask = GUARD.match(/^-- 적용 뒤 확인\(읽기 전용\): (select .*?;)/m)[1];
    // 넣기 전 모양은 접근 규칙만 뺀 DB 를 따로 만들어 견준다 — 저장소 기록이 적용됨이든 미적용이든 같은 걸음이 된다
    const bare = await newDb();
    for (const b of BUNDLES) if (b.record === 'on' && b.id !== 'access-guard') await apply(bare, b.id);
    const before = await snapshot(bare);
    await bare.close();
    const applied = BUNDLES.find((b) => b.id === 'access-guard').record === 'on';
    if (!applied) await db.exec(GUARD);
    assert.equal((await db.query(ask)).rows.length, 2);
    const full = await snapshot(db);
    await db.exec(await sql('access-guard-revert'));
    same(await snapshot(db), before);
    assert.equal((await db.query(ask)).rows.length, 0);
    await db.exec(GUARD);
    same(await snapshot(db), full);
    assert.equal(await dump(db), data0);
    const starred = star(await verdict());
    if (applied) assert.equal(starred, 0);
    return `확인 2줄 · 되돌리면 넣기 전 모양과 같음 · 다시 넣은 뒤 점검 SQL 의 ★ ${starred}줄${applied ? '' : '(저장소 기록이 "미적용"이라 다르다고 나옴)'}`;
  });
  const LIST = await sql('launch-clean-list');
  const DELETE = await sql('launch-clean-delete');
  let rows;
  const of = (k) => rows.filter((r) => r['구분'].startsWith(k));
  await step('3. 샘플 목록 보기', async () => {
    rows = await last(db, LIST);
    assert.equal(await dump(db), data0);
    return of('0').map((r) => `${r['종류']} ${r['번호']}`).join(' · ') + ` · 머리말 없는 글 ${of('1').filter((r) => !/샘플/.test(r['제목'])).length}`;
  });
  const [list, books] = of('6').map((r) => r['제목']);
  const args = { counts: [23, 6, 3], list, books };
  await step('4. 지우기 연습', async () => {
    const said = await fails(db, fill(DELETE, { ...args, mode: '연습' }));
    assert.match(said, /^연습 끝[\s\S]*posts 23 → 0/);
    assert.equal(await dump(db), data0);
    return said.split('\n').slice(1, 5).join(' · ');
  });
  const visitor = await asVisitor(db);
  const wipe = async () => (await last(db, fill(DELETE, { ...args, mode: '지우기' }))).filter((r) => Number(r['지운 수'])).map((r) => `${r['표']} ${r['지우기 전']}→${r['지운 뒤']}`).join(' · ');
  let data1;
  await step('5. 실제 지우기 → 줄 수 확인', async () => {
    const said = await wipe();
    data1 = await dump(db);
    const n = async (t) => Number((await db.query(`select count(*) n from public.${t}`)).rows[0].n);
    assert.deepEqual([await n('posts'), await n('events'), await n('inquiries'), await n('result_entries'), await n('centers')], [0, 0, 3, 6, 5]);
    return `${said} · 실제 예약 3 · 실적 6 · 센터 5 그대로`;
  });
  await step('6. 되돌리기 연습(잘못 지웠을 때) → 다시 지우기', async () => {
    const RESTORE = await sql('launch-clean-restore');
    assert.match(await fails(db, RESTORE), /^연습 끝/);
    assert.equal(await dump(db), data1);
    await db.exec(RESTORE.replace("v_mode constant text  := '연습'", "v_mode constant text  := '되돌리기'"));
    assert.equal(await dump(db), data0);
    await wipe();
    assert.equal(await dump(db), data1);
    return '번호 · 시각 · 조회수 · 예약까지 지우기 전과 글자까지 같음';
  });
  const after = await asVisitor(db);
  // 순서표는 떠 둔 것까지 지운 뒤에 첫 글을 올리지만, 로그인은 그 전에 열리므로 먼저 올렸어도 되돌리기 · 사진 목록이 그대로여야 한다
  await step('6-1. 첫 글 1건을 먼저 올려도 되돌리기 · 사진 목록이 안전한가', async () => {
    await db.exec(`set session_replication_role = replica;
      insert into public.posts (type, center_id, title, body, status, category, cover_url, images, published_at) values ('story', 'songdo', '${FIRST_TITLE}', '첫 글입니다.', 'published', '수업 이야기', '${MEDIA}first.webp', '[]', now());
      set session_replication_role = origin;`);
    assert.match(await fails(db, await sql('launch-clean-restore')), /^연습 끝/);
    const ids = (await db.query('select id from public.posts')).rows.map((r) => Number(r.id));
    assert.deepEqual(ids, [24], '첫 글이 지운 샘플의 번호를 다시 씀');
    return `글 번호 ${ids[0]}(지운 샘플 번호를 다시 쓰지 않음)`;
  });
  await step('7. 사진 파일 목록', async () => {
    const files = of('4').map((r) => r['제목']);
    rows = await last(db, LIST);
    const kept = new Set(of('4').map((r) => r['제목']));
    assert.ok([...kept].some((f) => f.endsWith('first.webp')), '첫 글의 사진이 다시 뽑은 목록에 없음(지울 파일과 헷갈린다)');
    assert.ok(files.every((f) => !f.endsWith('first.webp')));
    return `지울 파일 ${files.filter((f) => !kept.has(f)).length}개(${files.join(', ')})`;
  });
  await step('8. 떠 둔 것 지우기(시험 예약의 이름 · 연락처)', async () => {
    const line = (await sql('launch-clean-restore')).match(/drop schema launch_backup cascade;/)[0];
    await db.exec(line);
    assert.equal((await db.query("select to_regnamespace('launch_backup') is null as gone")).rows[0].gone, true);
    return 'launch_backup 없음';
  });
  const first = await asVisitor(db);
  await db.close();
  return { visitor, after, first };
}

/** deploy.yml 의 build 걸음 명령(기다림 · 설치는 뺌). 파일을 읽어 그대로 돌리므로 워크플로가 바뀌면 연습도 바뀐다 */
async function deployCommands() {
  const text = (await readFile(path.join(ROOT, '.github/workflows/deploy.yml'), 'utf8')).replace(/\r\n/g, '\n').split('\n  deploy:')[0];
  return [...text.matchAll(/^\s+(?:- )?run: (.+)$/gm)].map((m) => m[1]).filter((c) => !/^sleep |^npm ci$/.test(c));
}
const JWT = ['{"alg":"HS256","typ":"JWT"}', '{"role":"anon","ref":"weizlaunchrehearsal"}'].map((x) => Buffer.from(x).toString('base64url')).join('.') + '.cmVoZWFyc2Fs';
/** 빌드의 DB 주소(https)를 이 PC 의 가짜 서버로 돌린다. 다른 바깥 주소는 나가지 않는다 */
const HOOK = `const f=globalThis.fetch;globalThis.fetch=(i,o)=>{const u=String(i instanceof Request?i.url:i);if(u.startsWith('${DB_HOST}'))return f(u.replace('${DB_HOST}','http://127.0.0.1:${PORT}'),i instanceof Request?{method:i.method,headers:i.headers,...o}:o);if(/^https?:/.test(u)&&!/^http:\\/\\/(127\\.0\\.0\\.1|localhost)/.test(u))return Promise.reject(new Error('예행연습: 바깥 주소 막음'));return f(i,o)};`;
function run(command) {
  const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', PUBLIC_SITE_URL: SITE, PUBLIC_SUPABASE_URL: DB_HOST, PUBLIC_SUPABASE_ANON_KEY: JWT, PUBLIC_NAVER_SITE_VERIFICATION: '', PUBLIC_GOOGLE_SITE_VERIFICATION: '', NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(HOOK)}` };
  return new Promise((resolve) => {
    let out = '';
    const p = spawn(command, { cwd: ROOT, env, shell: true });
    for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d));
    p.on('exit', (code) => resolve({ code, out }));
  });
}
const text = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const page = (p) => readFile(path.join(DIST, p, 'index.html'), 'utf8');
/** 합격 실적 · 센터 정보(처리방침 표 · 바닥글) · 교습비 화면의 글자 */
async function steadyPages() {
  const out = {};
  for (const p of ['results', 'privacy', ...['songdo', 'cheongna', 'baegot', 'gimpo'].flatMap((c) => [`${c}/results`, `${c}/tuition`])]) out[p] = text(await page(p));
  return out;
}

async function deploySteps({ visitor, after, first }) {
  const { default: sharp } = await import('sharp');
  const webp = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#7a8899' } }).webp().toBuffer();
  const files = Object.fromEntries(['cover.webp', 'a.webp', 'first.webp'].map((f) => [new URL(MEDIA + f).pathname, { type: 'image/webp', body: webp }]));
  const commands = await deployCommands();
  const [env, build, ...rest] = commands;
  assert.match(env, /site-url\.mjs --env/);
  assert.equal(build, 'npm run build');
  const gate = rest.find((c) => /site-url\.mjs --dist/.test(c));
  const serve = async (data, fn) => {
    const server = await startFakeSupabase({ port: PORT, data, files });
    try {
      return await fn();
    } finally {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
  };
  const good = async (c) => {
    const r = await run(c);
    assert.equal(r.code, 0, `${c}\n${r.out.slice(-1500)}`);
    return r.out;
  };
  await step('9. 배포 걸음 1: 주소 · 공개 값 검사', async () => (await good(env)).trim().split('\n').at(-1));
  let steady;
  if (!AFTER_BUILD) {
    await step('10. 샘플이 남은 채 배포하면 막히는가', async () => {
      await serve(visitor, () => good(build));
      steady = await steadyPages();
      const r = await run(gate);
      assert.equal(r.code, 1, '샘플 글이 남았는데 배포 검사가 지나감');
      assert.match(r.out, /샘플 글이 아직 공개 중/);
      return r.out.split('\n').filter((l) => l.startsWith('✗')).map((l) => l.slice(2, 60)).join(' / ');
    });
    await step('11. DB 가 답하지 않을 때 배포하면 막히는가', async () => {
      const r = await run(build);
      assert.notEqual(r.code, 0, 'DB 를 못 읽었는데 빌드가 성공함');
      return r.out.match(/DB 를 읽지 못한 채[^\n]*/)[0].slice(0, 120);
    });
    await step('12. 지운 뒤 빌드', async () => {
      await serve(after, () => good(build));
      return `쪽 ${(await readdir(DIST, { recursive: true })).filter((f) => f.endsWith('index.html')).length}개`;
    });
    await step('13. 합격 실적 · 센터 정보 · 교습비가 그대로인가', async () => {
      const now = await steadyPages();
      for (const k of Object.keys(steady)) assert.equal(now[k], steady[k], `${k} 화면이 달라짐`);
      return `${Object.keys(now).length}쪽 글자까지 같음`;
    });
    await step('14. 배포 직전 검사: 시행일이 비어 있으면 막히는가', async () => {
      const r = await run(gate);
      const left = r.out.split('\n').filter((l) => l.startsWith('✗'));
      // 시행일을 채운 뒤에는 코드가 바뀌어 여기서 지나간다
      if (r.code === 0) return '자리표시 없음 — 지나감';
      assert.ok(left.every((l) => /시행일 — 확정 필요/.test(l)), left.join('\n'));
      const tmp = path.join(OUT, 'dist-filled');
      await rm(tmp, { recursive: true, force: true });
      await cp(DIST, tmp, { recursive: true });
      const f = path.join(tmp, 'privacy/index.html');
      await writeFile(f, (await readFile(f, 'utf8')).replaceAll('[시행일 — 확정 필요]', '(시행일 자리)'));
      assert.deepEqual(await checkLeftovers(tmp), []);
      await rm(tmp, { recursive: true, force: true });
      return `막힘: ${left.map((l) => l.slice(2)).join(' / ')} → 그 칸만 채우면 지나감`;
    });
  }
  for (const c of rest.filter((x) => x !== gate).flatMap((x) => x.split(' && '))) await step(`15. 배포 걸음의 나머지 검사: ${c}`, async () => (await good(c)) && '통과');
  const sitemap = async () => [...(await readFile(path.join(DIST, 'sitemap.xml'), 'utf8')).matchAll(/<loc>([^<]+)/g)].map((m) => m[1].slice(SITE.length));
  await step('16. 검색 막힘이 풀렸는가 · sitemap', async () => {
    const robots = await readFile(path.join(DIST, 'robots.txt'), 'utf8');
    assert.doesNotMatch(robots, /^Disallow: \/$/m);
    assert.match(robots, new RegExp(`Sitemap: ${SITE}/`));
    assert.doesNotMatch(await readFile(path.join(DIST, '_headers'), 'utf8').catch(() => ''), /noindex/);
    for (const p of ['', 'songdo', 'privacy', 'results']) assert.doesNotMatch(await page(p), /name="robots" content="noindex/);
    const urls = await sitemap();
    assert.ok(urls.length > 10 && urls.every((u) => u.startsWith('/') && !/admin|sanbon/.test(u)));
    return `sitemap ${urls.length}쪽(관리자 · 산본 없음) · noindex 없음`;
  });
  await step('17. 글 0건 화면(360 · 1280)', () => emptyScreens(after));
  const zero = await sitemap();
  await step('18. 첫 글 1건을 올린 직후(다시 빌드하기 전)', () => firstPost(first));
  await step('19. 다시 빌드 → 배포 검사 → 첫 글의 주소 · sitemap · RSS', async () => {
    await serve(first, () => good(build));
    const r = await run(gate);
    const left = r.out.split('\n').filter((l) => l.startsWith('✗'));
    assert.ok(left.every((l) => /시행일 — 확정 필요/.test(l)) && (r.code === 0 || left.length > 0), r.out.slice(-1500));
    const added = (await sitemap()).filter((u) => !zero.includes(u)).sort();
    const at = added.find((u) => /^\/songdo\/stories\/\d+\/$/.test(u));
    assert.deepEqual(added, ['/songdo/stories/', at], '첫 글과 그 목록만 sitemap 에 더해져야 한다');
    assert.match(text(await page(at)), new RegExp(FIRST_TITLE));
    for (const p of ['songdo', 'songdo/stories']) assert.match(text(await page(p)), new RegExp(FIRST_TITLE), p);
    assert.match(await readFile(path.join(DIST, 'songdo/rss.xml'), 'utf8'), new RegExp(`<link>${SITE}${at}</link>`));
    return `글 주소 ${at} · sitemap ${zero.length}→${zero.length + added.length}쪽(글 · 센터 이야기 목록) · RSS 에 있음${left.length ? ' · 시행일은 아직 비어 있어 막힘' : ''}`;
  });
}

/** 정식 주소로 연 것처럼 dist 와 가짜 DB 로 답하는 브라우저를 폭마다 한 번씩 넘긴다 */
async function eachWidth(data, fn) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', woff2: 'font/woff2', json: 'application/json' };
  try {
    for (const width of [360, 1280]) {
      const ctx = await browser.newContext({ viewport: { width, height: 800 }, locale: 'ko-KR' });
      await ctx.route('**/*', async (route) => {
        const u = new URL(route.request().url());
        if (u.origin === DB_HOST) {
          const r = answer(u.href, data, { method: route.request().method(), accept: route.request().headers().accept });
          return route.fulfill({ status: r.status, json: r.json ?? null, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': 'content-range', ...r.headers } });
        }
        if (u.origin !== SITE) return route.abort();
        const file = path.join(DIST, decodeURIComponent(u.pathname.endsWith('/') ? `${u.pathname}index.html` : u.pathname));
        const body = await readFile(file).catch(() => null);
        return body ? route.fulfill({ body, contentType: TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream' }) : route.fulfill({ status: 404, body: '' });
      });
      await fn(ctx, width);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
}

/** 첫 글은 다시 빌드하기 전에도 목록에 뜨고, 누르면 읽힌다(정적 주소가 없어 대체 주소) */
async function firstPost(data) {
  const links = new Set();
  await eachWidth(data, async (ctx, width) => {
    const tab = await ctx.newPage();
    await tab.goto(`${SITE}/songdo/stories/`);
    const link = tab.locator('[data-list] a', { hasText: FIRST_TITLE }).first();
    await link.waitFor({ timeout: 15_000 });
    const href = await link.getAttribute('href');
    links.add(href);
    await tab.goto(SITE + href);
    await tab.locator('main', { hasText: '첫 글입니다.' }).waitFor({ timeout: 15_000 });
    await tab.screenshot({ path: path.join(OUT, `first-${width}.png`) });
    await tab.close();
  });
  return `목록에 바로 보이고 ${[...links].join(' · ')} 에서 읽힘`;
}

async function emptyScreens(data) {
  const paths = ['/', '/songdo/', '/songdo/notices/', '/songdo/stories/', '/notices/', '/admission/', '/events/', '/results/', '/reserve/'];
  await eachWidth(data, async (ctx, width) => {
    for (const p of paths) {
      const tab = await ctx.newPage();
      const errors = [];
      tab.on('pageerror', (e) => errors.push(e.message));
      await tab.goto(SITE + p);
      await tab.waitForLoadState('networkidle');
      const said = await tab.locator('main').innerText();
      assert.deepEqual(errors, [], `${p} ${width}`);
      assert.doesNotMatch(said, /불러오지 못했|undefined|null|NaN|\[샘플\]/, `${p} ${width}`);
      assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${p} ${width}: 가로로 넘침`);
      if (/notices|stories/.test(p)) assert.match(said, /준비 중|없습니다|아직/, `${p}: 빈 목록 안내가 없음`);
      await tab.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); });
      // 화면 밖 칸은 그리지 않게 해 둔 것(content-visibility)을 풀어야 긴 캡처에 다 나온다
      await tab.addStyleTag({ content: '*{content-visibility:visible!important}' });
      await tab.screenshot({ path: path.join(OUT, `empty${p.replace(/\//g, '-')}${width}.png`), fullPage: true });
      await tab.close();
    }
});
return `${paths.length}쪽 × 2 · 오류 글 0 · 가로 넘침 0`;
}

if (!DB_ONLY && (await portUsed(PORT))) {
  console.error(`✗ 시작하지 않음: 포트 ${PORT} 를 다른 프로그램이 쓰고 있습니다(가짜 DB 서버 자리). 그 프로그램이 끝난 뒤 다시 하거나, 빈 포트를 정해 다시 하세요: FAKE_SUPABASE_PORT=54379 node scripts/launch-rehearsal.mjs`);
  process.exit(1);
}
await mkdir(OUT, { recursive: true });
let failed = null;
try {
const data = await dbSteps();
if (!DB_ONLY) await deploySteps(data);
} catch (e) {
failed = e;
console.error(`✗ ${steps.length + 1}번째 걸음에서 멈춤\n${e.stack ?? e}`);
}
await writeFile(path.join(OUT, 'result.md'), ['| 걸음 | 걸린 시간 | 본 것 |', '|---|---|---|', ...steps.map((s) => `| ${s.name} | ${s.sec}초 | ${String(s.saw).replace(/\|/g, '/').replace(/\s+/g, ' ')} |`)].join('\n') + '\n');
process.exit(failed ? 1 : 0);
