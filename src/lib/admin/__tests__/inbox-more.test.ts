/**
 * 예약함 관리자 점검 고침 2차(../inbox-more.ts) 단위 시험 — 설명회 참석 이름(B-6) · 한꺼번에 표시 계획(B-1) · 같은 연락처(A-1) · 설명회 자리 글(A-2 · B-4) · 직접 넣은 예약 처음 상태(A-4).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INQUIRY_STATUS } from '../labels.ts';
import {
  BULK_TEXT,
  CONTACT_TEXT,
  CREATE_STATUS,
  bulkCandidates,
  batchAfterMark,
  batchAfterUndo,
  batchOpen,
  settleInterrupted,
  undoLeft,
  undoPlan,
  bulkPlan,
  parseBatch,
  seatMove,
  contactIndex,
  inquiryStatusLabel,
  phoneKey,
  sameContact,
  seatFilledText,
  seatFreedText,
  seatLine,
  statusOptionsFor,
  createStatusWatch,
  lateStatusText,
  changeStatusChecked,
  STATUS_CHANGE_TEXT,
  offersNoShow,
} from '../inbox-more.ts';

test('B-6: 설명회 참석 예약의 완료(done)는 "참석", 진단 테스트 · 상담은 "완료" 그대로, 다른 상태는 같은 이름', () => {
  assert.equal(inquiryStatusLabel('event', 'done'), '참석');
  assert.equal(inquiryStatusLabel('test', 'done'), '완료');
  assert.equal(inquiryStatusLabel('consult', 'done'), '완료');
  assert.equal(inquiryStatusLabel('event', 'no_show'), '불참');
  assert.equal(inquiryStatusLabel('event', 'booked'), '예약확정');
  // 상태 칩: 종류를 모르면 "완료 · 참석", 설명회면 "참석", 진단이면 "완료"
  const done = (kind: string | null) => statusOptionsFor(INQUIRY_STATUS, kind).find((o) => o.value === 'done')?.label;
  assert.equal(done(null), '완료 · 참석');
  assert.equal(done('event'), '참석');
  assert.equal(done('test'), '완료');
  // 값(DB)은 그대로
  assert.deepEqual(statusOptionsFor(INQUIRY_STATUS, 'event').map((o) => o.value), INQUIRY_STATUS.map((o) => o.value));
});

test('B-1: 한꺼번에 표시 — 취소한 신청은 고르기에서 빼고, 이미 그 상태인 줄은 보내지 않고, 되돌릴 바꾸기 전 상태를 남긴다', () => {
  const rows = [
    { id: 'a', status: 'new' },
    { id: 'b', status: 'done' },
    { id: 'c', status: 'canceled' },
    { id: 'd', status: 'booked' },
  ];
  assert.deepEqual(bulkCandidates(rows).map((r) => r.id), ['a', 'b', 'd']);
  assert.deepEqual(bulkPlan(rows, new Set(['a', 'b', 'd']), 'done'), [
    { id: 'a', from: 'new' },
    { id: 'd', from: 'booked' },
  ]);
  assert.deepEqual(bulkPlan(rows, new Set(['b']), 'no_show'), [{ id: 'b', from: 'done' }]);
  assert.equal(BULK_TEXT.confirm(3, '참석'), '3명을 "참석"으로 표시합니다. 맞으면 [표시하기]를 누르세요.');
  assert.equal(BULK_TEXT.done(3, '불참'), '3명을 "불참"으로 표시했습니다.');
});

test('A-1: 같은 연락처 — 숫자만 견주고(하이픈 무시), 열린 예약끼리만, 자기 줄은 빼고, 짧은 번호는 묶지 않는다', () => {
  assert.equal(phoneKey('010-1234-5678'), '01012345678');
  assert.equal(phoneKey('1234'), '');
  assert.equal(phoneKey(null), '');
  const idx = contactIndex([
    { id: '1', parent_phone: '010-1234-5678', status: 'new' },
    { id: '2', parent_phone: '01012345678', status: 'booked' },
    { id: '3', parent_phone: '01012345678', status: 'canceled' },
    { id: '4', parent_phone: '01012345678', status: 'done' },
    { id: '5', parent_phone: '0109', status: 'new' },
    { id: '6', parent_phone: '0109', status: 'new' },
  ]);
  assert.deepEqual(sameContact(idx, '010 1234 5678', '1').map((r) => r.id), ['2']);
  assert.deepEqual(sameContact(idx, '01012345678', null).map((r) => r.id), ['1', '2']);
  assert.deepEqual(sameContact(idx, '0109', '5'), []);
  // 중복이라고 단정하지 않는 글
  assert.doesNotMatch(CONTACT_TEXT.line(2), /중복/);
  assert.match(CONTACT_TEXT.line(2), /형제 · 남매/);
});

test('A-2 · B-4: 설명회 자리 한 줄 — 정원 · 신청 수 · 마감 까닭, 자리가 난 순간 · 찬 순간 안내', () => {
  assert.equal(seatLine({ capacity: 30, count: 30, closed: true, reason: 'full' }), '정원 30명 중 30명 · 마감됨(정원이 차서 자동 마감)');
  assert.equal(seatLine({ capacity: 30, count: 12, closed: false, reason: null }), '정원 30명 중 12명 · 받는 중');
  assert.equal(seatLine({ capacity: 30, count: 30, closed: false, reason: null }), '정원 30명 중 30명 · 다 참(열려 있음)');
  assert.equal(seatLine({ capacity: null, count: 4, closed: false, reason: null }), '신청 4명 · 정원 없음 · 받는 중');
  assert.equal(seatLine({ capacity: 10, count: 3, closed: true, reason: 'manual' }), '정원 10명 중 3명 · 마감됨');
  // 자동 마감된 일정에 자리가 남: [마감 풀기] 안내 / 관리자 마감 · 아직 찬 일정은 안내 없음
  assert.match(seatFreedText({ capacity: 30, count: 29, closed: true, reason: 'full' }) ?? '', /^자리가 났습니다\(정원 30명 중 29명 · 마감됨\(정원이 차서 자동 마감\)\)\. 다시 받으려면 설명회·간담회 화면에서 \[마감 풀기\]를 누르세요\.$/);
  assert.equal(seatFreedText({ capacity: 30, count: 29, closed: true, reason: 'manual' }), null);
  assert.equal(seatFreedText({ capacity: 30, count: 30, closed: true, reason: 'full' }), null);
  assert.equal(seatFilledText({ capacity: 2, count: 2, closed: true, reason: 'full' }), '이 신청으로 정원이 찼습니다(정원 2명 중 2명 · 마감됨(정원이 차서 자동 마감)).');
  assert.equal(seatFilledText({ capacity: 2, count: 1, closed: false, reason: null }), null);
  assert.equal(seatFilledText({ capacity: null, count: 9, closed: false, reason: null }), null);
});

test('A-4: 관리자가 직접 넣는 예약의 처음 상태는 예약확정(booked — 원장님 결정 2026-12-19)', () => {
  assert.equal(CREATE_STATUS, 'booked');
  assert.equal(INQUIRY_STATUS.find((o) => o.value === CREATE_STATUS)?.label, '예약확정');
});

// 채점 #269 막는 문제 B1 — 일부 실패 · 되돌리기 일부 실패에도 누가 어떻게 남았는지 기록이 남는다
test('묶음 표시 기록: 실패한 사람은 failed(다시 시도), 성공은 marked(표시 전 상태), 되돌리기 성공한 줄만 빠지고 다 빠질 때까지 남는다', () => {
  const tried = [
    { id: 'a', from: 'new' },
    { id: 'b', from: 'booked' },
    { id: 'c', from: 'no_show' },
  ];
  let b = batchAfterMark(null, 'done', tried, ['a', 'c']);
  assert.deepEqual(b, { to: 'done', marked: [tried[0], tried[2]], failed: [tried[1]], undoTried: false, carry: [], running: false, undoing: false, sending: null });
  // 다시 시도: b 성공 → marked 에 더함(표시 전 상태 booked 그대로), failed 비움
  b = batchAfterMark(b, 'done', b.failed, ['b']);
  assert.deepEqual(b.marked.map((m) => [m.id, m.from]), [['a', 'new'], ['c', 'no_show'], ['b', 'booked']]);
  assert.deepEqual(b.failed, []);
  // 되돌리기: a 만 실패 → a 가 남고(표시 전 new), 다시 되돌리기 대상
  b = batchAfterUndo(b, ['c', 'b']);
  assert.deepEqual(b, { to: 'done', marked: [{ id: 'a', from: 'new' }], failed: [], undoTried: true, carry: [], running: false, undoing: false, sending: null });
  assert.equal(batchOpen(b), true);
  b = batchAfterUndo(b, ['a']);
  assert.equal(batchOpen(b), false, '모두 되돌리면 기록이 닫힌다');
  // 되돌리기를 누르면 바꾸지 못한 사람(이미 표시 전 상태)은 목록에서 뺀다
  assert.deepEqual(batchAfterUndo(batchAfterMark(null, 'no_show', tried, ['a']), ['a']).failed, []);
  // prev 로 되돌리기를 누른 기록을 주면 이어 가지 않는다(새 기록) — 앞 기록은 carryFrom 으로만 이어 온다
  assert.deepEqual(batchAfterMark({ to: 'done', marked: [{ id: 'z', from: 'new' }], failed: [], undoTried: true, carry: [], running: false, undoing: false, sending: null }, 'done', [tried[0]], ['a']).marked, [tried[0]]);
});

test('묶음 표시 기록 저장 글: id · 표시 전 상태만, 꼴이 틀리면 null', () => {
  const b = batchAfterMark(null, 'done', [{ id: 'a', from: 'new' }], []);
  assert.deepEqual(parseBatch(JSON.stringify(b)), b);
  assert.equal(JSON.stringify(b).includes('010'), false);
  assert.equal(parseBatch('{"to":"done","marked":[{"id":1}],"failed":[]}'), null);
  assert.equal(parseBatch('not json'), null);
  assert.equal(parseBatch(null), null);
});

test('자리 움직임(채점 #269 권고 R6): 불참 → 참석은 차지, 참석 → 불참은 비움, 새 예약 → 참석은 그대로', () => {
  assert.deepEqual(seatMove([{ from: 'no_show', to: 'done' }]), { taken: true, freed: false });
  assert.deepEqual(seatMove([{ from: 'done', to: 'no_show' }]), { taken: false, freed: true });
  assert.deepEqual(seatMove([{ from: 'new', to: 'done' }]), { taken: false, freed: false });
});

test('일부 실패 글: 사유를 넓게(끊김 · 권한 · 지워짐), 되돌리기 남은 사람 수 · 다시 시도 단추 이름', () => {
  assert.equal(BULK_TEXT.partial(2, 1, '참석'), '2명은 "참석"으로 표시했고, 1명은 표시하지 못했습니다(연결이 끊겼거나, 권한이 없거나, 그 사이 지워졌을 수 있습니다). 아래 사람은 표시 전 상태 그대로입니다.');
  assert.equal(BULK_TEXT.undoPartial(0, 1), '0명은 되돌렸고, 1명은 되돌리지 못했습니다(연결이 끊겼거나, 권한이 없거나, 그 사이 지워졌을 수 있습니다). 아래 1명은 아직 표시한 상태 그대로입니다.');
  assert.equal(BULK_TEXT.retry(1), '실패한 1명 다시 시도');
  assert.equal(BULK_TEXT.undoRetry(1), '남은 1명 다시 되돌리기');
});

// 채점 #269 W1 — 되돌리지 못한 사람이 남은 채 새로 표시해도 그 기록을 잃지 않는다
test('묶음 표시 기록 이어 오기: 되돌리지 못한 사람은 새 표시의 carry 로 남고, 새 [되돌리기]가 함께 되돌린다 · 다시 표시한 사람은 처음 표시 전 상태로', () => {
  // 앞 표시(참석): a(새 예약) · b(예약확정) → 되돌리기에서 a 만 실패
  let prev = batchAfterMark(null, 'done', [{ id: 'a', from: 'new' }, { id: 'b', from: 'booked' }], ['a', 'b']);
  prev = batchAfterUndo(prev, ['b']);
  assert.deepEqual(undoLeft(prev), [{ id: 'a', from: 'new', to: 'done' }]);
  // 그대로 새로 표시(불참): c · a 를 고름 → c 는 새 기록, a 는 처음 표시 전 상태(new)로 marked 에 합쳐짐
  const next = batchAfterMark(null, 'no_show', [{ id: 'c', from: 'booked' }, { id: 'a', from: 'done' }], ['c', 'a'], prev);
  assert.deepEqual(next.marked, [{ id: 'c', from: 'booked' }, { id: 'a', from: 'new' }]);
  assert.deepEqual(next.carry, []);
  // a 를 고르지 않았으면 carry 로 남아 새 되돌리기 대상에 함께 든다
  const kept = batchAfterMark(null, 'no_show', [{ id: 'c', from: 'booked' }], ['c'], prev);
  assert.deepEqual(kept.carry, [{ id: 'a', from: 'new', to: 'done' }]);
  assert.deepEqual(undoLeft(kept), kept.carry, '새 기록은 아직 되돌리기 전 — 남은 사람은 carry 뿐');
  assert.deepEqual(undoPlan(kept), [{ id: 'c', to: 'booked' }, { id: 'a', to: 'new' }]);
  assert.equal(batchOpen({ ...kept, marked: [] }), true, 'carry 만 남아도 기록을 지우지 않는다');
  const undone = batchAfterUndo(kept, ['c']);
  assert.deepEqual(undone.carry, [{ id: 'a', from: 'new', to: 'done' }]);
  assert.equal(batchOpen(batchAfterUndo(undone, ['a'])), false);
  // 앞 기록이 되돌리기 전(모두 되돌릴 수 있음)이면 이어 오지 않는다(새 표시가 바꾼다 — 창 글에 적음)
  assert.deepEqual(batchAfterMark(null, 'no_show', [], [], batchAfterMark(null, 'done', [{ id: 'z', from: 'new' }], ['z'])).carry, []);
});

test('묶음 표시 기록 저장 글: carry · running 을 읽고, 앞 판 기록(칸 없음)도 읽는다', () => {
  const b = { to: 'no_show', marked: [], failed: [], undoTried: false, carry: [{ id: 'a', from: 'new', to: 'done' }], running: true, undoing: false, sending: { id: 'c', from: 'booked' } };
  assert.deepEqual(parseBatch(JSON.stringify(b)), b);
  assert.deepEqual(parseBatch('{"to":"done","marked":[{"id":"a","from":"new"}],"failed":[],"undoTried":true}'), { to: 'done', marked: [{ id: 'a', from: 'new' }], failed: [], undoTried: true, carry: [], running: false, undoing: false, sending: null });
});

test('도중 글 · 이어 오기 글', () => {
  assert.equal(BULK_TEXT.working(3, 30), '표시하는 중… 3 / 30명 — 끝날 때까지 창을 닫을 수 없습니다.');
  assert.equal(BULK_TEXT.carryWarn(1), '앞 표시에서 되돌리지 못한 1명이 있습니다. 새로 표시해도 이 기록은 남아 [되돌리기]로 함께 되돌릴 수 있습니다. 먼저 되돌릴지, 그대로 새로 표시할지 고르세요.');
  assert.equal(BULK_TEXT.carryLine('새 예약', '참석'), '표시 전 "새 예약" (앞 표시 "참석")');
});

// 채점 #272 X1 — 도중에 떠났다가 다시 열 때: 서버의 지금 상태로 바뀜 · 안 바뀜을 가린다(보내던 줄의 표시 전 상태를 잃지 않음)
test('도중에 멈춘 표시: 보내던 줄 · 끊겨 실패로 적힌 줄이 서버에서 바뀌었으면 marked(표시 전 상태 그대로), 아니면 failed — 차례가 오지 않은 줄은 기록에 없음', () => {
  const steps = [{ id: 'a', from: 'done' }, { id: 'b', from: 'new' }, { id: 'c', from: 'booked' }];
  // a 는 답을 받음(바뀜), b 는 보내던 중에 떠남(답 없음), c 는 보내지 않음
  let b = { ...batchAfterMark(null, 'no_show', [], []), running: true };
  b = batchAfterMark(b, 'no_show', [steps[0]], ['a']);
  b = { ...b, sending: steps[1] };
  const server = { a: 'no_show', b: 'no_show', c: 'booked' } as Record<string, string>;
  const s1 = settleInterrupted(b, (id) => server[id]);
  assert.deepEqual(s1.marked, [steps[0], steps[1]], '보내던 b 는 서버에서 바뀜 → 표시 전 "new" 로 되돌리기 대상');
  assert.deepEqual(s1.failed, []);
  assert.equal(s1.running, false);
  assert.equal(s1.sending, null);
  assert.deepEqual(undoPlan(s1), [{ id: 'a', to: 'done' }, { id: 'b', to: 'new' }]);
  // 서버가 받지 못했으면(지금도 new) 실패 — 지금 상태 그대로
  const s2 = settleInterrupted(b, (id) => ({ ...server, b: 'new' })[id]);
  assert.deepEqual(s2.marked, [steps[0]]);
  assert.deepEqual(s2.failed, [steps[1]]);
  // 끊긴 요청이 오류로 끝나 실패로 적혔어도(sending 은 비워짐) 서버에서 바뀌었으면 marked
  const aborted = batchAfterMark({ ...b }, 'no_show', [steps[1]], []);
  assert.equal(aborted.sending, null);
  assert.deepEqual(aborted.failed, [steps[1]]);
  assert.deepEqual(settleInterrupted(aborted, (id) => server[id]).marked, [steps[0], steps[1]]);
  // 목록에 없는 줄(그 사이 취소 등)은 바뀌었다고 하지 않는다
  assert.deepEqual(settleInterrupted(b, (id) => (id === 'b' ? undefined : server[id])).failed, [steps[1]]);
  // 멈춘 기록이 아니면 그대로
  const done = { ...s1 };
  assert.equal(settleInterrupted(done, () => 'x'), done);
});

test('도중에 멈춘 되돌리기: 남은 줄이 서버에서 이미 표시 전 상태면 되돌려진 것으로 뺀다(이어 온 carry 포함)', () => {
  const base = { ...batchAfterMark(null, 'no_show', [{ id: 'a', from: 'done' }, { id: 'b', from: 'new' }], ['a', 'b']), carry: [{ id: 'z', from: 'booked', to: 'done' }] };
  const undoing = { ...base, running: true, undoing: true };
  const after = settleInterrupted(undoing, (id) => ({ a: 'done', b: 'no_show', z: 'booked' })[id]);
  assert.deepEqual(after.marked, [{ id: 'b', from: 'new' }]);
  assert.deepEqual(after.carry, []);
  assert.equal(after.undoTried, true);
  assert.equal(after.undoing, false);
});

test('새 표시가 바꾸는 앞 기록 알림 글(채점 #272 W5)', () => {
  assert.equal(BULK_TEXT.replaceNote(2), '앞 표시 2명의 [되돌리기] 기록은 새 표시로 바뀌어, 새로 표시한 뒤에는 앞 표시를 되돌릴 수 없습니다.');
});

// 채점 #272 W8: 다시 열 때 그 사이 다른 관리자가 바꾼 줄은 지금 받는 값(상태만)으로 가를 수 없다 — 되돌리기 앞에 알림 한 줄
test('되돌리기 앞 확인 글(채점 #272 W8)', () => {
  assert.equal(BULK_TEXT.undoNote, '표시 전 상태로 돌아갑니다. 그 사이 다른 사람이 바꾼 것도 함께 돌아갈 수 있습니다.');
});

// 채점 #280 R2: 창(상세 · 한꺼번에 표시)을 연 뒤에 상태 목록이 와도 단추를 다시 그린다 — 열린 창마다 알림을 걸고 닫으면 뗀다
test('늦게 온 상태 목록(채점 #280 R2): 걸린 창마다 알리고, 뗀 창은 부르지 않고, 알리는 사이에 떼어도 나머지는 불린다', () => {
  const noNoShow = INQUIRY_STATUS.filter((s) => s.value !== 'no_show');
  const w = createStatusWatch(noNoShow);
  const calls: string[] = [];
  const offDetail = w.watch(() => calls.push('상세'));
  let offBulk = (): void => {};
  offBulk = w.watch(() => {
    calls.push('한꺼번에');
    offBulk(); // 한 번 다시 그리면 스스로 뗀다(알리는 도중)
  });
  w.watch(() => calls.push('셋째'));
  assert.equal(w.notify(INQUIRY_STATUS), true);
  assert.deepEqual(calls, ['상세', '한꺼번에', '셋째']);
  offDetail();
  assert.equal(w.notify(noNoShow), true);
  assert.deepEqual(calls, ['상세', '한꺼번에', '셋째', '셋째'], '닫은 창(뗀 알림)은 다시 불리지 않는다');
});

// 관리자 점검 1220 나-1: 상태 바꾸기는 고친 줄 수를 본다 — 0줄이면 다시 읽어 지워졌는지(gone) · 못 바꿨는지(denied)
function statusClient(updated: unknown[] | null, again: unknown, err: { message: string } | null = null) {
  const calls: string[] = [];
  const client = {
    from: (table: string) => ({
      update: (v: Record<string, unknown>) => ({
        eq: (c: string, id: unknown) => ({
          select: async (cols: string) => (calls.push(`update ${table} ${JSON.stringify(v)} ${c}=${String(id)} → ${cols}`), { data: updated, error: err }),
        }),
      }),
      select: (cols: string) => ({
        eq: (c: string, id: unknown) => ({ maybeSingle: async () => (calls.push(`read ${table} ${cols} ${c}=${String(id)}`), { data: again, error: null }) }),
      }),
    }),
  };
  return { client: client as unknown as Parameters<typeof changeStatusChecked>[0], calls };
}

test('상태 바꾸기(관리자 점검 1220 나-1): 고친 줄이 있으면 done, 0줄이고 없으면 gone("이미 지워진 예약"), 0줄이고 있으면 denied', async () => {
  const ok = statusClient([{ id: 'inq-1' }], null);
  assert.deepEqual(await changeStatusChecked(ok.client, 'inquiries', 'inq-1', 'contacted'), { kind: 'done' });
  assert.deepEqual(ok.calls, ['update inquiries {"status":"contacted"} id=inq-1 → id'], '고친 줄을 돌려받는다 · 다시 읽지 않는다');
  const gone = statusClient([], null);
  assert.deepEqual(await changeStatusChecked(gone.client, 'inquiries', 'inq-1', 'contacted'), { kind: 'gone' });
  assert.deepEqual(gone.calls, ['update inquiries {"status":"contacted"} id=inq-1 → id', 'read inquiries id id=inq-1']);
  assert.equal(STATUS_CHANGE_TEXT.gone, '이미 지워진 예약입니다. 목록을 새로 불러왔습니다.');
  const denied = statusClient([], { id: 'inq-1' });
  assert.deepEqual(await changeStatusChecked(denied.client, 'inquiries', 'inq-1', 'contacted'), { kind: 'denied' });
  const failed = statusClient(null, null, { message: 'Failed to fetch' });
  assert.deepEqual(await changeStatusChecked(failed.client, 'inquiries', 'inq-1', 'contacted'), { kind: 'error', error: { message: 'Failed to fetch' } });
});

// 채점 #281 R2: 상태 목록이 전과 같으면 부르지 않는다 — 열린 상세 창의 상태 단추를 괜히 다시 그려 초점을 잃지 않게
test('늦게 온 상태 목록(채점 #281 R2): 목록이 전과 같으면(값 · 차례) 알리지 않고, 바뀐 때만 알린다', () => {
  const noNoShow = INQUIRY_STATUS.filter((s) => s.value !== 'no_show');
  const w = createStatusWatch(noNoShow);
  let calls = 0;
  w.watch(() => (calls += 1));
  assert.equal(w.notify(noNoShow), false, '처음 그린 목록 그대로');
  assert.equal(w.notify(noNoShow.map((s) => ({ ...s }))), false, '새 배열이어도 값이 같으면 그대로');
  assert.equal(calls, 0);
  assert.equal(w.notify(INQUIRY_STATUS), true, '불참이 더해짐');
  assert.equal(calls, 1);
  assert.equal(w.notify(INQUIRY_STATUS), false, '같은 답이 또 와도 다시 그리지 않음');
  assert.equal(calls, 1);
  assert.equal(w.notify([...INQUIRY_STATUS].reverse()), true, '차례가 바뀌면 단추 차례도 바뀌므로 알림');
  assert.equal(calls, 2);
});

// 채점 #281 R1: 창을 연 뒤에 생긴 [불참]을 화면 읽기에 알리는 글(눈에는 숨긴 role=status 줄)
test('늦게 생긴 상태 알림 글(채점 #281 R1): 상세는 생긴 상태 이름, 한꺼번에 표시는 불참 한 줄', () => {
  assert.equal(lateStatusText(['불참']), '"불참" 상태로도 바꿀 수 있습니다.');
  assert.equal(lateStatusText(['불참', '보류']), '"불참" · "보류" 상태로도 바꿀 수 있습니다.');
  assert.equal(BULK_TEXT.noShowReady, '불참으로도 표시할 수 있습니다.');
});

test('한꺼번에 표시 [불참] 단추(채점 #280 R2): 상태 목록에 불참이 있을 때만', () => {
  assert.equal(offersNoShow(INQUIRY_STATUS), true);
  assert.equal(offersNoShow(INQUIRY_STATUS.filter((s) => s.value !== 'no_show')), false, '묶음 확인 답 전 · 묶음 없는 DB');
  assert.equal(offersNoShow([]), false);
});

// PR #337 채점: 다른 관리자가 그 사이 바꾼 상태를 알림 없이 덮어썼다 — 화면이 아는 상태(expected)일 때만 고치고, 다르면 changed + 지금 상태
test('상태 바꾸기(PR #337 채점): 화면이 아는 상태를 고치기 조건으로 걸고, 그 사이 바뀌었으면 고치지 않고 changed 로 지금 상태를 돌려준다', async () => {
  const run = async (server: string | null) => {
    const db = server === null ? null : { id: 'inq-1', status: server };
    const wrote: string[] = [];
    const client = {
      from: () => ({
        update: (v: { status: string }) => {
          const where: Record<string, unknown> = {};
          const q = {
            eq: (c: string, x: unknown) => ((where[c] = x), q),
            select: async () => {
              const hit = db !== null && Object.entries(where).every(([c, x]) => db[c as 'id' | 'status'] === x);
              if (hit) wrote.push((db.status = v.status));
              return { data: hit ? [{ id: 'inq-1' }] : [], error: null };
            },
          };
          return q;
        },
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db && { ...db }, error: null }) }) }),
      }),
    } as unknown as Parameters<typeof changeStatusChecked>[0];
    return { out: await changeStatusChecked(client, 'inquiries', 'inq-1', 'booked', 'no_show'), wrote };
  };
  assert.deepEqual(await run('no_show'), { out: { kind: 'done' }, wrote: ['booked'] });
  assert.deepEqual(await run('canceled'), { out: { kind: 'changed', now: 'canceled' }, wrote: [] }, '덮어쓰지 않는다');
  assert.deepEqual(await run(null), { out: { kind: 'gone' }, wrote: [] });
});
