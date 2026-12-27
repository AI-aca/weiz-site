/**
 * 공개 버튼 자동 검사의 사람 이름 줄(../name-check.ts · ../publish-check.ts)과 학년 범위 이름 물음 고침(../../ai-guard.ts viewOf) 시험.
 * 최종 점검 2부(2026-12-16) 꼭 고칠 것 1 · 3. 글 · 이름은 모두 지어낸 [가짜](./name-check-fixtures.mjs).
 *
 * 실행: node --test src/lib/admin/__tests__/name-check.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskInput } from '../../ai-guard.ts';
import { maskInput as serverMaskInput, personNameSuspects as serverSuspects } from '../../../../supabase/functions/_shared/ai-guard.ts';
import { maskMemo } from '../ai-write.ts';
import { blankRosterNames, personNameHits } from '../name-check.ts';
import {
  NAME_BLOCKED_TEXT,
  NAME_TEXT,
  nameTitle,
  readNameFix,
  nameFixQuery,
  confirmGate,
  nameField,
  nameHits,
  notNameStore,
  publishCheck,
  postCheckFields,
  readNotNames,
  verdict,
  verdictText,
  type CheckField,
} from '../publish-check.ts';
import { FALSE_ASK_LIMIT, NAME_FIXTURES } from './name-check-fixtures.mjs';

type Fixture = { id: string; kind: string; fields: CheckField[]; names: string[]; falseAsk: string[] };
const FIX = NAME_FIXTURES as Fixture[];

test('고정 묶음: 이름 있는 글 놓침 0 · 잘못 물음은 글마다 적은 낱말 안 · 묶음 합계 한도 안', () => {
  assert.ok(FIX.length >= 20, `묶음 ${FIX.length}건`);
  for (const k of ['name', 'clean', 'lookalike']) assert.ok(FIX.some((f) => f.kind === k), k);
  let missed = 0;
  let falseAsks = 0;
  for (const f of FIX) {
    const asked = personNameHits(f.fields).map((x) => x.match);
    const miss = f.names.filter((n) => !asked.includes(n));
    const extra = asked.filter((w) => !f.names.includes(w));
    assert.deepEqual(miss, [], `${f.id} 놓침`);
    assert.deepEqual(extra.filter((w) => !f.falseAsk.includes(w)), [], `${f.id} 묶음에 적지 않은 잘못 물음`);
    missed += miss.length;
    falseAsks += extra.length;
  }
  assert.equal(missed, 0);
  assert.ok(falseAsks <= FALSE_ASK_LIMIT, `잘못 물음 ${falseAsks}건 > 한도 ${FALSE_ASK_LIMIT}`);
});

test('PR 427 채점: 이름 + 점수 줄 · 합격자 표는 막고, 내신 우수자에서는 명단 규칙이 이미 막은 줄의 이름을 다시 적지 않는다', () => {
  const list = '- 김서율 98점\n- 이나래 금상';
  const hits = personNameHits([{ label: '본문', text: list }]);
  assert.equal(verdict(hits), 'blocked');
  assert.deepEqual(hits.map((x) => [x.match, x.sentence]), [['김서율', '- 김서율 98점'], ['이나래', '- 이나래 금상']]);
  assert.deepEqual(personNameHits([{ label: '본문', text: list }], ['김서율', '이나래']), []);
  // 내신 우수자: 점수로 끝나는 줄은 honorHits 가 낱말 없이 막는다 — 이름 줄에는 그 규칙이 못 보는 상 줄만
  const honor: CheckField[] = [{ label: '본문', text: list, kind: 'body', honor: true }];
  assert.deepEqual(publishCheck(honor).map((x) => x.kind), ['roster_name']);
  assert.deepEqual(personNameHits(honor).map((x) => x.match), ['이나래']);
});

test('학년 · 학년 범위는 이름 후보가 아니다 — 화면(src/lib) · 서버(_shared 복사본) 같은 결과', () => {
  const forms = ['초6~중1 학부모 대상', '초6-중1 학부모', '초6 ~ 중1 학부모', '초6/중1 학부모', '초3~초6 학부모', '중3~고1 학부모', '고1~고3 학부모', '예비중1 학부모', '예비 중1 학부모님', '초5-6 학부모', '중등 학부모', '초등 고학년 학부모', '고3 학생'];
  for (const s of forms) {
    assert.deepEqual(maskInput(s).suspects, [], `화면: ${s}`);
    assert.deepEqual(serverMaskInput(s).suspects, [], `서버: ${s}`);
    assert.deepEqual(serverSuspects(s), [], `서버 AI 문장 의심: ${s}`);
    assert.deepEqual(maskMemo(s).asks, [], `자료로 만들기 · AI 메모 물음: ${s}`);
  }
  // 학년 머리 글자는 앞 글자가 한글이 아닐 때만(이름 끝 글자 + 숫자는 학년이 아니다)
  assert.deepEqual(maskInput('[가짜] 중1 윤가온 학생').names, ['윤가온']);
  assert.ok(maskInput('김민고3 학생').suspects.some((x) => x.text === '김민고'));
});

test('가린 이름(김O현)은 묻지 않고, "이름이 아닙니다" 답은 다시 묻지 않는다(확실 · 의심 모두)', () => {
  const f: CheckField[] = [{ label: '본문', text: '김O현 학생과 남궁하린 학생 · 오늘 서연이가 발표했습니다.' }];
  assert.deepEqual(personNameHits(f).map((x) => x.match), ['남궁하린', '서연']);
  assert.deepEqual(personNameHits(f, ['남궁하린', '서연']), []);
  // 같은 낱말은 한 번(처음 나온 칸)
  const twice = personNameHits([{ label: '제목', text: '박서연 학생' }, { label: '본문', text: '박서연 학생이 발표했습니다.' }]);
  assert.deepEqual(twice.map((x) => `${x.field}:${x.match}`), ['제목:박서연']);
  assert.equal(twice[0].sentence, '박서연 학생');
});

test('사람 이름 줄은 막는다(임시저장 길은 검사하지 않음) — 막는 문구 · 확인 문지기', () => {
  const fields = postCheckFields({ title: '[가짜] 수업', body: '박서연 학생이 발표를 잘했습니다.' });
  const hits = [...publishCheck(fields), ...personNameHits(fields)];
  assert.equal(verdict(hits.filter((x) => x.kind !== 'placeholder')), 'blocked');
  assert.equal(verdictText(hits.filter((x) => x.kind !== 'placeholder')), NAME_BLOCKED_TEXT);
  assert.equal(confirmGate().pass(hits), false);
  // 다른 막는 검사(전화번호)와 함께면 일반 문구
  const both = [...publishCheck([{ label: '본문', text: '010-1234-5678' }]), ...hits];
  assert.notEqual(verdictText(both), NAME_BLOCKED_TEXT);
  assert.equal(nameField('제목'), 'title');
  assert.equal(nameField('사진 설명'), null);
});

/** post_sources 한 줄만 흉내(select score · upsert) */
function fakeSupabase(start: Record<string, unknown> | null) {
  const calls: { op: string; value?: unknown }[] = [];
  let row = start;
  const client = {
    from: (table: string) => {
      assert.equal(table, 'post_sources');
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => (calls.push({ op: 'select' }), { data: row, error: null }) }) }),
        upsert: async (value: Record<string, unknown>) => {
          calls.push({ op: 'upsert', value });
          row = { ...(row ?? {}), ...value };
          return { error: null };
        },
      };
    },
  };
  return { client: client as unknown as Parameters<typeof notNameStore>[0], calls, row: () => row };
}

test('"이름이 아닙니다" 답 보관: post_sources.score.name_check.not_names — 다른 score 값은 그대로, 바뀐 것이 없으면 쓰지 않음', async () => {
  assert.deepEqual(readNotNames({ name_check: { not_names: ['가온', 3, ''] } }), ['가온']);
  assert.deepEqual(readNotNames(null), []);
  const db = fakeSupabase({ post_id: 7, score: { other: 1, name_check: { not_names: ['하늘'] } } });
  const store = notNameStore(db.client);
  await store.load(7);
  assert.deepEqual(store.list(), ['하늘']);
  assert.equal(await store.save(7), null);
  assert.equal(db.calls.filter((c) => c.op === 'upsert').length, 0, '바뀐 것이 없으면 쓰지 않는다');
  store.set('고은', true);
  assert.equal(store.dirty(), true);
  assert.equal(await store.save(7), null);
  assert.deepEqual(db.row()?.score, { other: 1, name_check: { not_names: ['하늘', '고은'] } });
  assert.equal(store.dirty(), false);
  // 글 번호가 없으면(새 글) 메모리에만
  const fresh = notNameStore(fakeSupabase(null).client);
  fresh.set('하늘', true);
  assert.equal(await fresh.save(null), null);
  assert.equal(fresh.dirty(), true);
  // 검사가 답을 읽는다
  const hits = await nameHits([{ label: '본문', text: '하늘이와 바다를 그렸습니다. 고은 선생님과 함께' }], store, 7);
  assert.deepEqual(hits, []);
  store.set('하늘', false);
  assert.deepEqual((await nameHits([{ label: '본문', text: '하늘이와 바다를 그렸습니다.' }], store, 7)).map((x) => x.match), ['하늘']);
});

test('재작업 1: ○ · * 로 가린 꼴(docs/07 가운데를 가린 이름)도 묻지 않고, "이름 아님" 답은 확실 이름도 다시 묻지 않는다', () => {
  for (const masked of ['김○현 학생이 발표했습니다.', '김*현 학생이 발표했습니다.', '이○○ 학생이 왔습니다.', '김O현 학생이 발표했습니다.']) {
    assert.deepEqual(personNameHits([{ label: '본문', text: masked }]), [], masked);
  }
  // 가리지 않은 온 이름은 그대로 묻는다
  assert.deepEqual(personNameHits([{ label: '본문', text: '김○현 학생과 박서연 학생' }]).map((x) => x.match), ['박서연']);
  // 확실 이름(이름 + 호칭)은 maskInput 이 답으로 빼지 않는다 — name-check 의 답 거르기만 뺀다(채점 M4)
  assert.deepEqual(personNameHits([{ label: '본문', text: '박서연 학생이 발표를 잘했습니다.' }]).map((x) => x.match), ['박서연']);
  assert.deepEqual(personNameHits([{ label: '본문', text: '박서연 학생이 발표를 잘했습니다.' }], ['박서연']), []);
  assert.deepEqual(personNameHits([{ label: '본문', text: '김 지우 학생이 끝까지 풀었습니다.' }], ['김 지우']), [], '띄어 쓴 답도 같은 낱말');
});

test('재작업 1: 이름 검사 모듈을 받지 못하면 막는다(닫힌 실패) — 줄 제목은 "검사를 불러오지 못했습니다"', async () => {
  const fail = () => Promise.reject(new Error('[가짜] 조각 받기 실패'));
  const hits = await nameHits([{ label: '본문', text: '[가짜] 이름 없는 글입니다.' }], null, null, fail);
  assert.equal(hits.length, 1, '모듈을 못 받았는데 막는 줄이 없습니다(열린 실패)');
  assert.equal(hits[0].kind, 'person_name');
  assert.equal(verdict(hits), 'blocked');
  assert.equal(confirmGate().pass(hits), false);
  assert.equal(verdictText(hits), NAME_TEXT.loadFailed);
  assert.equal(nameTitle(hits), NAME_TEXT.loadFailedTitle);
  assert.notEqual(nameTitle(hits), '사람 이름으로 보이는 낱말 1건');
  // 받으면 평소대로
  const ok = await nameHits([{ label: '본문', text: '[가짜] 이름 없는 글입니다.' }], null, null);
  assert.deepEqual(ok, []);
  assert.equal(nameTitle(ok), '사람 이름으로 보이는 낱말 없음');
});

test('재작업 1: 확인 대기 [이름입니다 · 고치러 가기] → 편집 화면 주소의 낱말 · 칸(name_fix · name_field)', () => {
  const q = nameFixQuery({ match: '한지후', field: '요약' });
  assert.deepEqual(readNameFix(`?from=review&${q}`), { word: '한지후', field: '요약' });
  assert.equal(readNameFix('?from=review'), null);
  assert.equal(nameField(readNameFix(`?${q}`)!.field), 'summary');
});

// 흐름 검수 1217 #3: 내신 우수자 글을 직접 쓰면 [확인 요청]에서 이름 물음이 떴다. 걸린 낱말은 가린 이름(김O현)이 아니라
// "우수 성적을 거둔 학생들"의 "거둔"(두 글자 활용형인데 ai-guard.ts NON_NAME_2 닫힌 목록에 없었음). 목록에 "거둔 · 거둘"만 더했다.
const AUDIT_TITLE = '[가짜] 2027 1학기 중간고사 내신 우수자 명단';
const AUDIT_BODY = '[가짜] 90점 이상 우수 성적을 거둔 학생들입니다.\n\n| 이름 | 학교 | 학년 | 점수 |\n| --- | --- | --- | --- |\n| 김O현 | 가짜중 | 중2 | 98 |';
const hitsOf = (text: string) => personNameHits([{ label: '본문', text }]).map((x) => x.match);

test('흐름 검수 #3: 검수 본문 그대로(가린 이름 표 + "성적을 거둔 학생들")는 이름을 묻지 않는다 — 화면 · 서버 복사본 같은 결과', async () => {
  const fields = postCheckFields({ title: AUDIT_TITLE, body: AUDIT_BODY, images: [], attachments: [] });
  assert.deepEqual(personNameHits(fields), []);
  assert.deepEqual(await nameHits(fields, null), [], '공개 버튼 · 확인 요청 이름 줄');
  for (const s of ['우수 성적을 거둔 학생들입니다.', '좋은 성과를 거둘 학생', '성적을 거둔 학생이 많습니다.']) {
    assert.deepEqual(maskInput(s).suspects, [], `화면: ${s}`);
    assert.deepEqual(serverMaskInput(s).suspects, [], `서버: ${s}`);
    assert.deepEqual(serverSuspects(s), [], `서버 AI 문장 의심: ${s}`);
    assert.deepEqual(maskMemo(s).asks, [], `자료로 만들기 · AI 메모 물음: ${s}`);
  }
});

test('흐름 검수 #3: 가린 5꼴(김O현 · 김OO · 남궁O현 · 김○현 · 김*현)은 글 갈래와 상관없이 묻지 않고, 호칭 붙은 실명은 묻는다', () => {
  for (const m of ['김O현', '김OO', '남궁O현', '김○현', '김*현']) {
    for (const s of [m, `${m} 학생이 98점입니다.`, `| ${m} | 가짜중 | 중2 | 98 |`, `${m} 학생이 성적을 거둔 학생입니다.`]) assert.deepEqual(hitsOf(s), [], s);
    // 같은 줄에 가린 꼴 + 호칭 붙은 실명이면 실명만
    assert.deepEqual(hitsOf(`${m} · 김도현 학생이 우수 성적을 거뒀습니다.`), ['김도현'], `${m} + 실명`);
    assert.deepEqual(hitsOf(`${m}(김도현) 학생`), ['김도현'], `${m}(실명) 학생`);
  }
  assert.deepEqual(hitsOf('우수 성적을 거둔 김도현 학생입니다.'), ['김도현'], '거둔 바로 뒤 실명도 묻는다');
  assert.deepEqual(hitsOf('성적을 거둘 박서연 학생'), ['박서연']);
});

test('흐름 검수 #3: 다른 O 꼴(OO중학교 · O표 · X · O 문제)은 새로 이름이 되지 않는다', () => {
  for (const s of ['O표를 하세요.', 'X · O 문제를 풉니다.', 'O X 퀴즈', '정답에 O 표시']) assert.deepEqual(hitsOf(s), [], s);
  // "OO중학교 학생"은 이전부터 "중학교"를 묻던 동작 그대로 — O 꼴 자체(OO중학교 · OO)는 이름 줄에 없다
  const oo = hitsOf('OO중학교 학생이 왔습니다.');
  assert.ok(oo.every((w) => w === '중학교'), JSON.stringify(oo));
});

test('명단 이름 칸("김민현 학생" · "서연이가")은 사람 이름 줄에 나오지 않고 roster_name 한 곳에서 줄 자리로만 막힌다 — 명단 밖 같은 이름은 그대로 묻는다', async () => {
  const roster = (rows: string[]) => ['[가짜] 우수자 명단입니다.', '', '::: 명단: 중1 · ' + rows.length + '명', '| 이름 | 학교 | 학년 | 점수 |', '| --- | --- | --- | --- |', ...rows.map((n) => `| ${n} | 가짜중 | 중1 | 95 |`), ':::'].join('\n');
  const body = roster(['가O진', '김민현 학생', '서연이가']);
  const fields: CheckField[] = [{ label: '본문', text: body }];
  assert.deepEqual(personNameHits(fields), [], '명단 이름 칸이 사람 이름 줄에 나왔습니다');
  const all = [...publishCheck(fields), ...(await nameHits(fields, null))];
  assert.deepEqual(all.filter((x) => x.kind !== 'placeholder').map((x) => [x.kind, x.where]), [['roster_name', '중1 · 3명 2째 줄'], ['roster_name', '중1 · 3명 3째 줄']]);
  assert.equal(verdict(all), 'blocked');
  for (const w of ['김민현', '서연']) assert.ok(!JSON.stringify(all).includes(w) && !verdictText(all).includes(w), w);
  // 자리는 그대로(빈칸) — 줄 수 · 길이 같음, 다른 칸 글자는 남음
  const blanked = blankRosterNames(body);
  assert.equal(blanked.length, body.length);
  assert.ok(blanked.includes('가짜중') && !blanked.includes('김민현'));
  // 명단 밖 문장의 같은 이름은 지금처럼 묻는다
  assert.deepEqual(personNameHits([{ label: '본문', text: `${body}\n\n[가짜] 김민현 학생이 발표했습니다.` }]).map((x) => x.match), ['김민현']);
  // 칸 수가 맞지 않아 본문 해석이 보통 표로 그리는 표(5칸)는 비우지 않는다(roster_name 도 보지 않으므로 이름 줄이 본다)
  const five = ['::: 명단: 중1 · 1명', '| 이름 | 학교 | 학년 | 점수 | 비고 |', '| --- | --- | --- | --- | --- |', '| 김민현 학생 | 가짜중 | 중1 | 95 | - |', ':::'].join('\n');
  assert.equal(blankRosterNames(five), five);
  assert.ok(personNameHits([{ label: '본문', text: five }]).some((x) => x.match === '김민현'));
});
