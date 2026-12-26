/**
 * 답을 잃은 저장(../landed.ts · save.ts · event-pair.ts · inquiry-edit.ts · result-entries.ts · media.ts · ai-gate.ts · ../../supabase.ts)
 * — 관리자 나쁜 통신 걷기 2026-12-26. 가짜 서버가 받은 요청 수와 저장된 건수를 단언한다. 브라우저에서 걷는 시험은 admin-badnet.e2e.mjs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { UNSURE_TEXT, cell, clearSent, isLostReply, landedRow, makeOnce, markSent, readSent } from '../landed.ts';
import { AI_RUNNING_CODE, sendAi } from '../ai-gate.ts';
import { onlyFilled, updatePair } from '../event-pair.ts';
import { createInquiry } from '../inquiry-edit.ts';
import { INSERT_LOST_TEXT, insertEntries, type EntryInput } from '../result-entries.ts';
import { uploadPrepared } from '../media.ts';
import { NOT_SENT, stopAnonAsAdmin } from '../../supabase.ts';

type Row = Record<string, unknown>;
type Reply = { data?: unknown; error?: { message: string; code?: string } | null; status?: number };
const LOST: Reply = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 };
interface Call {
  op: string;
  table: string;
  values?: unknown;
}
/** 가짜 서버: 요청마다 answer 를 부른다. 거는 조건 · 차례 메서드는 그대로 이어진다 */
function server(answer: (c: Call) => Reply): { sb: SupabaseClient; calls: Call[]; sent: (op: string) => number } {
  const calls: Call[] = [];
  const query = (c: Call): unknown => {
    const q: unknown = new Proxy(() => undefined, {
      get: (_t, k) => {
        if (k === 'then') {
          return (ok: (v: Reply) => unknown, no: (e: unknown) => unknown) => {
            calls.push(c);
            return Promise.resolve({ data: null, error: null, status: 200, ...answer(c) }).then(ok, no);
          };
        }
        return (v: unknown) => {
          if (k === 'insert' || k === 'update') Object.assign(c, { op: String(k), values: v });
          return q;
        };
      },
    });
    return q;
  };
  const sb = {
    from: (table: string) => query({ op: 'read', table }),
    rpc: (fn: string, values: unknown) => query({ op: 'rpc', table: fn, values }),
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'u1' } } } }) },
  };
  return { sb: sb as unknown as SupabaseClient, calls, sent: (op) => calls.filter((c) => c.op === op).length };
}

test('답을 잃은 오류: 끊김 · 늦음 · 502 는 모름, 서버가 답한 거절과 보내지 않은 요청은 아님', () => {
  for (const m of ['TypeError: Failed to fetch', 'TypeError: Load failed', 'The network connection was lost.', 'signal timed out', 'NetworkError when attempting to fetch resource.']) assert.equal(isLostReply({ message: m }), true, m);
  assert.equal(isLostReply({ message: '<html>' }, 502), true);
  assert.equal(isLostReply({ message: 'timed out', code: '57014' }, 500), false);
  assert.equal(isLostReply({ message: '권한 없음' }, 403), false);
  assert.equal(isLostReply({ message: NOT_SENT }), false);
  assert.equal(isLostReply(null), false);
});

test('같은 값 견주기: 빈 값 · 시각 꼴 · 칸 차례는 같고, 글자 · 차례가 다르면 다르다', () => {
  assert.equal(cell(''), cell(null));
  assert.equal(cell([]), cell(undefined));
  assert.equal(cell('2099-01-16T01:30:00+00:00'), cell('2099-01-16T01:30:00.000Z'));
  assert.equal(cell({ a: 1, b: [2] }), cell({ b: [2], a: 1 }));
  assert.notEqual(cell([1, 2]), cell([2, 1]));
  assert.notEqual(cell(0), cell(null));
});

test('저장이 들어갔는가: 보낸 값이 있고 다른 칸이 그대로일 때만(다른 사람이 고친 것이 섞이면 아님)', () => {
  const row = { id: 1, title: 'ㄱ', body: 'ㄴ', status: 'draft', updated_at: 'a' };
  assert.equal(landedRow(row, { title: 'ㄷ' }, { ...row, title: 'ㄷ', updated_at: 'b' }), true);
  assert.equal(landedRow(row, { title: 'ㄷ' }, { ...row, title: 'ㄷ', body: '남이 고침', updated_at: 'b' }), false);
  assert.equal(landedRow(row, { title: 'ㄷ' }, row), false);
});

test('새 글: 답을 잃으면 찾아서 잇고, 찾지도 못하면 모른다고 하며, 다시 눌러도 넣기는 한 번', async () => {
  const post = { type: 'notice', title: '[가짜] 글', body: '가짜', template: 'general_notice' };
  const db: Row[] = [];
  let reads = 'cut';
  const s = server((c) => {
    if (c.op === 'insert') {
      db.push({ ...(c.values as Row), id: 7, created_at: new Date().toISOString() });
      return LOST;
    }
    return reads === 'cut' ? LOST : { data: db };
  });
  const press = () => makeOnce<Row>(s.sb, { uid: 'u1', key: 'k1', post, send: () => s.sb.from('posts').insert(post).select('*').single() as never, found: (r) => r });
  assert.deepEqual((await press()).error, { message: UNSURE_TEXT });
  assert.deepEqual((await press()).error, { message: UNSURE_TEXT }, '찾아보지 못했는데 또 넣음');
  reads = 'ok';
  const r = await press();
  assert.equal(r.data?.id, 7);
  assert.equal(r.found, true);
  assert.equal(s.sent('insert'), 1);
  clearSent('k1');
});

test('새 글: 서버가 거절하면 표시를 지우고, 표시에는 글 내용이 남지 않으며, 7일이 지나면 버린다', async () => {
  const s = server(() => ({ error: { message: '권한', code: '42501' }, status: 403 }));
  const r = await makeOnce(s.sb, { uid: 'u1', key: 'k2', post: { title: 'x' }, send: () => s.sb.from('posts').insert({}) as never, found: (x) => x });
  assert.equal(r.error?.code, '42501');
  assert.equal(readSent('k2'), null);
  markSent('k3', { title: '[가짜] 비밀 제목' }, 1000);
  assert.ok(!JSON.stringify(readSent('k3', 2000)).includes('비밀'));
  assert.equal(readSent('k3', 1000 + 7 * 86_400_000), null);
  clearSent('k3');
});

test('설명회 고치기: 읽은 뒤 생긴 일이 정원 자동 마감뿐이면 새로 읽은 줄 위에 한 번 더, 다른 칸이 바뀌었으면 거절 그대로', async () => {
  const post = { id: 5, updated_at: 'p1' };
  const event = { id: 'e', capacity: 20, location: '가짜 3층', is_closed: false, closed_reason: null, updated_at: 'e1' };
  const full = { ...event, is_closed: true, closed_reason: 'full', closed_at: 'x', updated_at: 'e2' };
  assert.equal(onlyFilled(event, full), true);
  assert.equal(onlyFilled(event, { ...full, closed_reason: 'manual' }), false);
  assert.equal(onlyFilled(event, { ...full, location: '가짜 9층' }), false);
  for (const [now, tries, ok] of [[full, 2, true], [{ ...full, location: '가짜 9층' }, 1, false]] as const) {
    const s = server((c) => {
      if (c.op === 'rpc') return (c.values as Row).p_event_updated_at === 'e2' ? {} : { error: { message: '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.', code: 'P0001' }, status: 400 };
      return { data: c.table === 'posts' ? post : now };
    });
    assert.equal((await updatePair(s.sb, post, event, { capacity: 30 }, {}, null)) === null, ok);
    assert.equal(s.sent('rpc'), tries);
  }
});

test('전화 예약 넣기: 답도 확인도 잃고 다시 누르면 이미 들어간 예약을 찾는다(넣기 한 번) · 값을 바꿨으면 들어가 있다고 알린다', async () => {
  const v = { center_id: 'songdo', kind: 'consult', student_name: '가짜학생', parent_phone: '010-0000-0000' };
  for (const [again, kind] of [[v, 'done'], [{ ...v, student_name: '가짜다른학생' }, 'entered']] as const) {
    let cut = true;
    const s = server((c) => (c.op === 'rpc' || cut ? LOST : { data: [{ ...v, id: 'q1', created_at: new Date().toISOString() }] }));
    assert.equal((await createInquiry(s.sb, v, false, 'u1')).kind, 'unsure');
    cut = false;
    assert.equal((await createInquiry(s.sb, again, false, 'u1')).kind, kind);
    assert.equal(s.sent('rpc'), 1);
  }
});

test('합격 실적 넣기: 줄 번호를 정해 보내, 답을 잃고 다시 눌러도 같은 줄이 두 번 들어가지 않는다', async () => {
  const input = { center_id: 'songdo', center_ids: ['songdo'], category: 'science_hs', institution: '[가짜] 과학고', school_year: 2027, student_name: '가짜이름', is_visible: false } as unknown as EntryInput;
  const db = new Map<string, Row>();
  let cut = true;
  const s = server((c) => {
    if (c.op !== 'insert') return cut ? LOST : { data: [...db.values()] };
    for (const r of c.values as Row[]) db.set(String(r.id), { id: r.id, updated_at: 'a', masked_name: '가*', is_visible: false });
    return LOST;
  });
  const first = await insertEntries(s.sb, [input]);
  assert.deepEqual([first.ok, 'message' in first && first.message], [false, INSERT_LOST_TEXT.unsure]);
  cut = false;
  assert.equal((await insertEntries(s.sb, [input])).ok, true);
  assert.equal(db.size, 1);
  assert.equal(s.sent('insert'), 1);
});

test('사진 올리기: 답을 잃고 다시 올리면 같은 자리로 — "이미 있음"은 올라간 것이다(보관함에 한 벌)', async () => {
  const kept = new Set<string>();
  let tries = 0;
  const sb = {
    storage: {
      from: () => ({
        upload: (p: string) => {
          tries += 1;
          const had = kept.has(p);
          kept.add(p);
          return Promise.resolve(had ? { error: { message: 'The resource already exists' } } : tries === 1 ? { error: { message: 'Failed to fetch' } } : { error: null });
        },
        getPublicUrl: (p: string) => ({ data: { publicUrl: `http://127.0.0.1/${p}` } }),
      }),
    },
  } as unknown as SupabaseClient;
  const file = { blob: new Blob(['가짜'], { type: 'image/jpeg' }), type: 'image/jpeg', ext: 'jpg' } as Parameters<typeof uploadPrepared>[1];
  await assert.rejects(uploadPrepared(sb, file, 'songdo', 'posts'), /인터넷 연결이 끊겨/);
  assert.match((await uploadPrepared(sb, file, 'songdo', 'posts')).url, /^http/);
  assert.equal(kept.size, 1);
  assert.equal(tries, 2);
});

test('AI: 답을 잃은 똑같은 요청은 서버가 처리 중이면 보내지 않고, 끝났으면 보낸다 · 다른 요청 · 되찾기가 있는 요청은 막지 않는다', async () => {
  let outcome = 'started';
  let paid = 0;
  const s = server(() => ({ data: [{ id: 1, created_at: '', outcome }] }));
  Object.assign(s.sb, { functions: { invoke: () => ((paid += 1), Promise.resolve({ data: null, error: new Error('Failed to send a request to the Edge Function') })) } });
  const ask = { title: '[가짜] 한 번만' };
  await sendAi(s.sb, 'ai-image', ask);
  assert.equal(paid, 1);
  const again = await sendAi(s.sb, 'ai-image', ask);
  assert.equal(paid, 1, '처리 중인데 유료 호출이 또 나감');
  assert.equal((await ((again.error as { context: Response }).context.json() as Promise<{ code: string }>)).code, AI_RUNNING_CODE);
  await sendAi(s.sb, 'ai-image', { title: '[가짜] 다른 글' });
  assert.equal(paid, 2);
  await sendAi(s.sb, 'ai-image', ask, { recovers: true });
  assert.equal(paid, 3);
  outcome = 'failed';
  await sendAi(s.sb, 'ai-image', ask);
  assert.equal(paid, 4);
});

test('로그인을 새로 받지 못한 관리자 요청은 방문자 열쇠로 보내지 않는다(방문자 화면 · 로그인 없음 · 로그인 서버 · 내 열쇠는 그대로)', () => {
  const at = (o: { url?: string; key?: string; path?: string; login?: boolean } = {}) =>
    stopAnonAsAdmin(`http://127.0.0.1${o.url ?? '/rest/v1/posts'}`, { Authorization: `Bearer ${o.key ?? 'anon'}` }, 'anon', { path: o.path ?? '/admin/write/', hasLogin: () => o.login ?? true });
  assert.equal(at(), true);
  assert.equal(at({ url: '/storage/v1/object/media/a' }), true);
  assert.equal(at({ url: '/auth/v1/token' }), false);
  assert.equal(at({ path: '/reserve/' }), false);
  assert.equal(at({ login: false }), false);
  assert.equal(at({ key: 'mine' }), false);
});
