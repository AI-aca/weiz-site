/**
 * 문서 그림 얼굴 찾기 나누기(../doc-images.ts faceVerdict — 총괄 결정 12-23: 애매한 그림은 운영실에 묻는다).
 * 숫자는 12-23 측정(화면과 같은 찾기 · 긴 변 1600 — 보고서 reviews/face-ask-1223): 가상 인물 교실 사진 12장 · F14 포스터 · F12 학습지.
 * 실행: node --test src/lib/admin/__tests__/face-verdict.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../doc-images.ts';

// 고치기 전 판에는 없는 함수 — 없으면 단언으로 떨어진다
const faceVerdict = (boxes: { width: number; height: number; score?: number }[], size: { width: number; height: number }): string => {
  assert.equal(typeof (D as Record<string, unknown>).faceVerdict, 'function', 'faceVerdict 없음');
  return (D as unknown as { faceVerdict: (b: typeof boxes, s: typeof size) => string }).faceVerdict(boxes, size);
};

const box = (side: number, score?: number) => ({ width: side, height: side, ...(score === undefined ? {} : { score }) });
const W = { width: 1600, height: 1200 };
const POSTER = { width: 1200, height: 1500 };

test('애매: 상자 하나 · 낮은 점수 · 아주 작음 — 얼굴 오인 포스터(F14: 22px · 0.32 · 짧은 변의 0.018)', () => {
  assert.equal(faceVerdict([box(22, 0.32)], POSTER), 'unsure');
  assert.deepEqual((D as Record<string, unknown>).FACE_UNSURE, { maxScore: 0.4, maxRel: 0.025 });
});

test('얼굴 그대로(묻지 않음): 실제 사람 사진 꼴 — 상자 여럿(작고 점수 낮은 얼굴이 섞여도) · 하나여도 점수가 높거나 크면', () => {
  // 16명 교실(scene-03): 가장 작은 상자 짧은 변의 0.024 · 점수 0.43, 가장 낮은 점수 0.31
  const crowd = [box(29, 0.43), box(29, 0.31), box(31, 0.39), ...Array.from({ length: 13 }, (_, i) => box(60 + i * 3, 0.6 + i * 0.02))];
  assert.equal(faceVerdict(crowd, W), 'face');
  // 뒷모습 · 비친 얼굴(scene-10 · 12): 상자 4 · 5개, 점수 0.30 ~ 0.65
  assert.equal(faceVerdict([box(45, 0.35), box(87, 0.36), box(44, 0.39), box(100, 0.65)], W), 'face');
  assert.equal(faceVerdict([box(110, 0.3), box(88, 0.3)], W), 'face');
  // 하나뿐: 점수가 기준 이상(학습지 F12 0.52 · 0.055) · 작아도 점수 0.4 · 점수 낮아도 크기 기준 이상
  assert.equal(faceVerdict([box(66, 0.52)], { width: 1200, height: 1600 }), 'face');
  assert.equal(faceVerdict([box(22, 0.4)], POSTER), 'face');
  assert.equal(faceVerdict([box(30, 0.32)], POSTER), 'face', '짧은 변 1200 의 0.025');
  // 점수를 모르는 상자 · 크기를 모르는 그림은 막는 쪽
  assert.equal(faceVerdict([box(22)], POSTER), 'face');
  assert.equal(faceVerdict([box(22, 0.32)], { width: 0, height: 0 }), 'face');
});

test('상자 없음은 none(지금처럼 글자 읽기에 보냄)', () => {
  assert.equal(faceVerdict([], POSTER), 'none');
});
