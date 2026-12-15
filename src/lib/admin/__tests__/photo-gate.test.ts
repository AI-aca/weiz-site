/**
 * 사진 가림 관문 · 기록 · 작은 판 이름(계획서 Kc7Lq2Wx9Tn4Rb8 P3)의 순수 함수 시험.
 * - template-gate.ts maskedPhotos · photoGate: 센터 이야기 글만 · 기록 없는 사진 · 대표 · 사진 수(수업 살펴보기 3~12, 학습노트 1~)
 * - mask/record.ts orderChecks · badgeText: 사진을 빼거나 순서를 바꾸면 기록도 같이, 배지 글
 * - media.ts thumbPath · needsThumb: 작은 판은 원본 옆 {uuid}.w800.webp — 서버 AI 사진 관문(PR #157 photoPath)의 꼴에 맞지 않는다
 * 따로: node --test src/lib/admin/__tests__/photo-gate.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHOTO_GATE_TEXT, maskedPhotos, photoGate } from '../template-gate.ts';
import { NONE_BADGE, badgeText, orderChecks, type PhotoCheck } from '../editor/mask/record.ts';
import { THUMB_EDGE, needsThumb, thumbPath } from '../media.ts';

const BASE = 'https://fakeproj.supabase.co/storage/v1/object/public/media/';
const uuid = (i: number) => `${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}`;
const url = (i: number) => `${BASE}songdo/posts/2026/${uuid(i)}.webp`;
const img = (i: number) => ({ url: url(i), alt: '' });
const check = (i: number, faces = 2, boxes = 0): PhotoCheck => ({ url: url(i), faces, boxes, auto: Math.min(faces, 1), none: faces + boxes === 0 });

test('maskedPhotos: 센터 이야기 글(틀 있음 · 없음)만, 공지 · 입시정보는 아님', () => {
  assert.equal(maskedPhotos('story', 'class_look'), true);
  assert.equal(maskedPhotos('story', 'study_note'), true);
  assert.equal(maskedPhotos('story', null), true, '틀 없이 쓴 센터 이모저모');
  assert.equal(maskedPhotos('notice', null), false);
  assert.equal(maskedPhotos('notice', 'general_notice'), false);
  assert.equal(maskedPhotos('admission', 'admission_info'), false);
  assert.equal(maskedPhotos('admission', null), false);
  // 틀이 정하면 type 칸이 비어도 틀을 따른다
  assert.equal(maskedPhotos(undefined, 'class_look'), true);
});

test('photoGate: 모든 사진에 기록 · 기록 없는 첫 사진 차례 · 공지는 보지 않음', () => {
  const three = [img(1), img(2), img(3)];
  assert.deepEqual(photoGate({ type: 'story', template: 'class_look', images: three, cover_url: null, template_data: { photo_checks: [check(1), check(2), check(3)] } }), { ok: true });
  const bad = photoGate({ type: 'story', template: 'class_look', images: three, cover_url: null, template_data: { lesson: '[가짜]', photo_checks: [check(1), check(3, 0, 0)] } });
  assert.equal(bad.ok, false);
  if (bad.ok) return;
  assert.equal(bad.code, 'unchecked');
  assert.equal(bad.index, 2);
  assert.deepEqual(bad.unchecked, [2]);
  assert.equal(bad.message, PHOTO_GATE_TEXT.unchecked('[이미지 2]'));
  assert.match(bad.message, /^가리기를 거치지 않은 사진이 있습니다\(\[이미지 2\]\)/);
  // 기록 모양이 틀리면(isPhotoCheck) 없는 것과 같다
  const shape = photoGate({ type: 'story', template: null, images: [img(1), img(2)], template_data: { photo_checks: [check(1), { url: url(2), faces: 1, boxes: [[1, 2, 3, 4]], auto: true, none: false }] } });
  assert.equal(!shape.ok && shape.message, PHOTO_GATE_TEXT.unchecked('[이미지 2]'));
  const many = photoGate({ type: 'story', template: null, images: [img(1), img(2), img(3)], template_data: null });
  assert.equal(!many.ok && many.message, PHOTO_GATE_TEXT.unchecked('[이미지 1] 외 2장'));
  // 공지 · 입시정보: 지금대로(기록 없어도 통과)
  assert.deepEqual(photoGate({ type: 'notice', template: 'general_notice', images: [img(1)], template_data: null }), { ok: true });
  assert.deepEqual(photoGate({ type: 'admission', template: null, images: [img(1)], template_data: null }), { ok: true });
});

test('photoGate: 대표 이미지는 기록 있는 사진 중에서만(따로 올린 그림 · AI 그림 안 됨)', () => {
  const td = { photo_checks: [check(1)] };
  assert.deepEqual(photoGate({ type: 'story', template: null, images: [img(1)], cover_url: url(1), template_data: td }), { ok: true });
  const other = photoGate({ type: 'story', template: null, images: [img(1)], cover_url: url(9), template_data: { photo_checks: [check(1), check(9)] } });
  assert.equal(!other.ok && other.code, 'cover', '기록은 있어도 사진 칸에 없는 그림');
  const ai = photoGate({ type: 'story', template: null, images: [], cover_url: `${BASE}songdo/posts/2026/ai.webp`, template_data: null });
  assert.equal(!ai.ok && ai.message, PHOTO_GATE_TEXT.cover);
  // 사진 없는 센터 이야기(틀 없음)는 통과
  assert.deepEqual(photoGate({ type: 'story', template: null, images: [], cover_url: null, template_data: null }), { ok: true });
});

test('photoGate: 사진 수 — 수업 살펴보기 3~12장, 학습노트 1장 이상', () => {
  const run = (template: string, n: number) => {
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    return photoGate({ type: 'story', template, images: ids.map(img), template_data: { photo_checks: ids.map((i) => check(i)) } });
  };
  const two = run('class_look', 2);
  assert.equal(!two.ok && two.message, PHOTO_GATE_TEXT.few(3, 2));
  assert.equal(run('class_look', 3).ok, true);
  assert.equal(run('class_look', 12).ok, true);
  const thirteen = run('class_look', 13);
  assert.equal(!thirteen.ok && thirteen.code, 'many');
  assert.equal(!thirteen.ok && thirteen.index, 13, '넘친 첫 사진으로 초점');
  assert.equal(!thirteen.ok && thirteen.message, PHOTO_GATE_TEXT.many(12, 13));
  const none = run('study_note', 0);
  assert.equal(!none.ok && none.message, PHOTO_GATE_TEXT.few(1, 0));
  assert.equal(run('study_note', 1).ok, true);
  assert.equal(run('study_note', 20).ok, true, '학습노트는 한도 없음');
});

test('orderChecks: 사진 차례대로, 뺀 사진 · 겹친 줄은 버림', () => {
  const c = [check(1), check(2, 0, 1), check(3, 0, 0)];
  assert.deepEqual(orderChecks([url(3), url(1)], c), [c[2], c[0]]);
  assert.deepEqual(orderChecks([url(1), url(1)], c), [c[0]], '같은 주소 두 번이면 한 줄');
  assert.deepEqual(orderChecks([url(1), url(9)], [{ ...c[0], faces: 5, auto: 1 }, c[0]]), [{ ...c[0], faces: 5, auto: 1 }], '같은 주소 기록이 둘이면 처음 것');
  assert.deepEqual(orderChecks([], c), []);
});

test('badgeText: "얼굴 3 · 이름 1 가림" · "가린 곳 없음 — 선생님 확인"', () => {
  assert.equal(badgeText({ faces: 3, boxes: 1, auto: 2, none: false }), '얼굴 3 · 이름 1 가림');
  assert.equal(badgeText({ faces: 2, boxes: 0, auto: 0, none: false }), '얼굴 2 가림');
  assert.equal(badgeText({ faces: 0, boxes: 4, auto: 0, none: false }), '이름 4 가림');
  assert.equal(badgeText({ faces: 0, boxes: 0, auto: 0, none: true }), NONE_BADGE);
  assert.equal(NONE_BADGE, '가린 곳 없음 — 선생님 확인');
});

test('작은 판 이름: 원본 옆 {uuid}.w800.확장자 · 800px 넘는 사진만 · 서버 AI 원본 꼴(uuid.webp|jpg)에 맞지 않음', () => {
  const path = `songdo/posts/2026/${uuid(1)}.webp`;
  assert.equal(thumbPath(path, 'webp'), `songdo/posts/2026/${uuid(1)}.w800.webp`);
  assert.equal(thumbPath(`common/posts/2026/${uuid(2)}.jpg`, 'jpg'), `common/posts/2026/${uuid(2)}.w800.jpg`);
  // PR #157 look-photos.ts photoPath 와 같은 꼴 검사: 원본은 맞고 작은 판은 맞지 않는다
  const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  const original = new RegExp(`^songdo/posts/[0-9]{4}/${UUID}\\.(?:webp|jpg)$`);
  assert.equal(original.test(path), true);
  assert.equal(original.test(thumbPath(path, 'webp')), false);
  // 첫 폴더가 같아 보관함 정책(can_manage(첫 폴더))도 같다
  assert.equal(thumbPath(path, 'webp').split('/')[0], 'songdo');
  assert.equal(THUMB_EDGE, 800);
  assert.equal(needsThumb(1600, 1200), true);
  assert.equal(needsThumb(600, 801), true);
  assert.equal(needsThumb(800, 600), false);
  assert.equal(needsThumb(undefined, undefined), false);
});
