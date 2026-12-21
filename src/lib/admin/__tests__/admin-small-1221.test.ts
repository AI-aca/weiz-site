/**
 * 관리자 점검 draft-final-1221c 고치면 좋은 것 G1 · G2 시험(G3 은 inquiry-edit.e2e.mjs 예약 고치기 장면).
 * 따로: node --test src/lib/admin/__tests__/admin-small-1221.test.ts
 *   G1 공개 전 검사: 글 화면이 사진으로 그리는 꼴([이미지 1 2] 묶음 · [이미지 1, 2])은 자리표시로 묻지 않는다. 진짜 자리표시는 그대로 묻는다.
 *   G2 이름 물음: 칸 이름이 영어 안쪽 이름(line 등)으로 보이지 않는다 · "셋째 주에 학생들이"의 "주에"를 묻지 않는다(그 한 꼴만).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { publishCheck } from '../publish-check.ts';
import { parseBody } from '../../post-body.ts';
import { ASK_FIELD_LABEL } from '../ai-write.ts';
import { maskInput } from '../../ai-guard.ts';

const IMG = { url: 'https://example.com/a.webp', alt: '가짜 사진', width: 800, height: 600 };
const placeholders = (body: string) => publishCheck([{ label: '본문', text: body }]).filter((x) => x.kind === 'placeholder').map((x) => x.match);

test('G1 공개 전 검사: 사진 묶음 [이미지 1 2] · [이미지 1, 2] · [이미지 2 3 4] 는 자리표시가 아니다(글 화면이 사진으로 그리는 꼴과 같음)', () => {
  for (const ref of ['[이미지 1 2]', '[이미지 1, 2]', '[이미지 2 3 4]', '[이미지 1,2,3]', '[이미지 1]']) {
    assert.deepEqual(placeholders(`가짜 글입니다.\n\n${ref}\n\n끝 글입니다.`), [], ref);
    // 글 화면도 같은 줄을 사진 묶음(글자가 아님)으로 그린다
    const blocks = parseBody(ref, [IMG, IMG, IMG, IMG]).blocks;
    assert.ok(blocks.length === 1 && blocks[0].t !== 'p', `${ref} 를 글 화면이 사진으로 그림`);
  }
});

test('G1 공개 전 검사: 진짜 자리표시 · 사진 꼴이 아닌 대괄호는 그대로 묻는다', () => {
  for (const s of ['[자리표시]', '[이미지]', '[이미지 1 -2]', '[이미지 가]', '[사진 1 2]', '[날짜]']) {
    assert.deepEqual(placeholders(`가짜 글입니다.\n\n${s}\n`), [s], s);
  }
});

test('G2 이름 물음 칸 이름: 이모저모 · 학습노트 칸도 쉬운 말(영어 안쪽 이름이 보이지 않음)', () => {
  assert.equal(ASK_FIELD_LABEL.line, 'AI 에게 전할 말 첫 줄');
  assert.equal(ASK_FIELD_LABEL.strength, '이 노트의 좋은 점');
  assert.equal(ASK_FIELD_LABEL.unit, '단원');
  assert.equal(ASK_FIELD_LABEL.practice, '집에서 따라 해 보기');
  // 서버 이름 물음 칸(look-request.ts InputSuspect.field)이 모두 쉬운 말
  const server = readFileSync(new URL('../../../../supabase/functions/ai-write/look-request.ts', import.meta.url), 'utf8');
  const fields = /field: ((?:'[a-z_]+'(?: \| )?)+);/.exec(server)?.[1].match(/[a-z_]+/g) ?? [];
  assert.ok(fields.length >= 10, `칸 목록 ${fields.join(',')}`);
  for (const f of fields) assert.match(ASK_FIELD_LABEL[f] ?? '', /[가-힣]/, f);
  // 목록에 없는 칸 이름은 그대로 보이지 않는다(ai-ask.ts)
  const ask = readFileSync(new URL('../ai-ask.ts', import.meta.url), 'utf8');
  // 한글로 온 칸 이름(자료로 만들기 "요점 1" — make-from.e2e 새 판 ③ 이름 물음)은 그대로
  assert.match(ask, /ASK_FIELD_LABEL\[x\.field\] \?\? \(\/\[가-힣\]\/\.test\(x\.field\) \? x\.field : '넣은 글'\)/);
});

const suspects = (s: string) => maskInput(s, {}).suspects.map((x) => x.text);

test('G2 "셋째 주에 학생들이"의 "주에"를 이름으로 묻지 않는다(차례 · 이번 · 지난 · 다음 + 주에 — 이 한 꼴만)', () => {
  assert.deepEqual(suspects('12월 셋째 주에 학생들이 교실 창문에 눈꽃 장식을 붙였습니다.'), []);
  for (const p of ['첫째', '둘째', '넷째', '마지막', '이번', '지난', '다음']) assert.deepEqual(suspects(`${p} 주에 학생들이 모였습니다.`), [], p);
  // 그 밖의 꼴은 그대로 묻는다(넓히지 않음)
  assert.deepEqual(suspects('주에 학생이 왔습니다.'), ['주에']);
  assert.deepEqual(suspects('김주에 학생이 왔습니다.'), ['김주에']);
  assert.deepEqual(suspects('어제 주에 학생이 왔습니다.'), ['주에']);
});
