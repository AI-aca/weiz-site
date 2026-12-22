/**
 * 사진 가림 관문 · 기록 · 작은 판 이름(계획서 Kc7Lq2Wx9Tn4Rb8 P3)의 순수 함수 시험.
 * - template-gate.ts maskedPhotos · photoGate: 사진 칸이 있는 글 모두(센터 이야기 · 공지 · 입시정보 — 원장님 요구 2026-12-22) · 기록 없는 사진 · 대표 · 사진 수(수업 살펴보기 3~12, 학습노트 1~)
 * - mask/record.ts orderChecks · badgeText: 사진을 빼거나 순서를 바꾸면 기록도 같이, 배지 글
 * - media.ts thumbPath · needsThumb: 작은 판은 원본 옆 {uuid}.w800.webp — 서버 AI 사진 관문(PR #157 photoPath)의 꼴에 맞지 않는다
 * 따로: node --test src/lib/admin/__tests__/photo-gate.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHOTO_GATE_TEXT, aiCoverUrl, bodyImageLines, maskedPhotos, photoGate, storageMediaPath, storyPhotos, whubImage } from '../template-gate.ts';
import { postBlocks } from '../../post-template.ts';
import { parseBody } from '../../post-body.ts';
import { NONE_BADGE, badgeText, orderChecks, type PhotoCheck } from '../editor/mask/record.ts';
import { AI_COVER_PREFIX, THUMB_EDGE, mediaPath, needsThumb, thumbPath } from '../media.ts';

const BASE = 'https://fakeproj.supabase.co/storage/v1/object/public/media/';
const uuid = (i: number) => `${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}`;
const url = (i: number) => `${BASE}songdo/posts/2026/${uuid(i)}.webp`;
const img = (i: number) => ({ url: url(i), alt: '' });
const check = (i: number, faces = 2, boxes = 0): PhotoCheck => ({ url: url(i), faces, boxes, auto: Math.min(faces, 1), none: faces + boxes === 0 });

test('maskedPhotos: 사진 칸이 있는 글 모두 — 센터 이야기 · 공지(개강반 · 설명회 · 일반 공지 · 소식지) · 입시정보(원장님 요구 2026-12-22)', () => {
  assert.equal(maskedPhotos('story', 'class_look'), true);
  assert.equal(maskedPhotos('story', 'study_note'), true);
  assert.equal(maskedPhotos('story', null), true, '틀 없이 쓴 센터 이모저모');
  for (const t of ['class_open', 'event_notice', 'general_notice', 'newsletter']) assert.equal(maskedPhotos('notice', t), true, t);
  assert.equal(maskedPhotos('notice', null), true, '틀 없이 쓴 공지');
  assert.equal(maskedPhotos('admission', 'admission_info'), true, '통합 입시정보');
  assert.equal(maskedPhotos('admission', null), true);
  assert.equal(maskedPhotos('zzz', null), false, '모르는 갈래');
  // 틀이 정하면 type 칸이 비어도 틀을 따른다
  assert.equal(maskedPhotos(undefined, 'class_look'), true);
  assert.equal(maskedPhotos(undefined, 'newsletter'), true);
  // 대표 이미지 규칙이 좁은 글(AI 대표 이미지 없음)은 센터 이야기만
  assert.equal(storyPhotos('story', null), true);
  assert.equal(storyPhotos('notice', 'general_notice'), false);
  assert.equal(storyPhotos('admission', 'admission_info'), false);
});

test('photoGate: 모든 사진에 기록 · 기록 없는 첫 사진 차례 · 공지 · 입시정보도 같음', () => {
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
  // 공지 · 소식지 · 입시정보도 기록 없는 사진은 막는다(원장님 요구 2026-12-22 — 가리기를 거치지 않은 사람 사진이 올라가는 길이 없게)
  for (const [type, template] of [['notice', 'general_notice'], ['notice', 'class_open'], ['notice', 'event_notice'], ['notice', 'newsletter'], ['notice', null], ['admission', 'admission_info'], ['admission', null]] as const) {
    const r = photoGate({ type, template, images: [img(1)], template_data: null });
    assert.equal(!r.ok && r.code, 'unchecked', `${type} ${template}`);
    assert.deepEqual(photoGate({ type, template, images: [img(1)], template_data: { photo_checks: [check(1, 0, 0)] } }), { ok: true }, `${type} ${template} 사람 없음 확인`);
  }
});

test('photoGate: 대표 이미지는 기록 있는 사진 중에서만(따로 올린 그림 · AI 그림 안 됨)', () => {
  const td = { photo_checks: [check(1)] };
  assert.deepEqual(photoGate({ type: 'story', template: null, images: [img(1)], cover_url: url(1), template_data: td }), { ok: true });
  const other = photoGate({ type: 'story', template: null, images: [img(1)], cover_url: url(9), template_data: { photo_checks: [check(1), check(9)] } });
  assert.equal(!other.ok && other.code, 'cover', '기록은 있어도 사진 칸에 없는 그림');
  const ai = photoGate({ type: 'story', template: null, images: [], cover_url: `${BASE}songdo/posts/2026/ai.webp`, template_data: null });
  assert.equal(!ai.ok && ai.message, PHOTO_GATE_TEXT.cover);
  // 공지 · 입시정보: 사진 칸 밖의 대표는 AI 대표 이미지 꼴(ai-{uuid}.webp — ai-image.ts uploadCover)만 받는다. 사진 칸에 있는 대표는 가림 기록을 본다
  const aiUrl = `${BASE}songdo/posts/2026/ai-${uuid(7)}.webp`;
  assert.deepEqual(photoGate({ type: 'notice', template: 'general_notice', images: [], cover_url: aiUrl, template_data: null }), { ok: true });
  assert.deepEqual(photoGate({ type: 'admission', template: 'admission_info', images: [img(1)], cover_url: aiUrl, template_data: { photo_checks: [check(1)] } }), { ok: true });
  // PR #311 채점 −1: 사진 칸 밖의 아무 그림(가리기를 거치지 않은 사진 · 바깥 주소)은 대표가 될 수 없다
  for (const bad of [url(9), `${BASE}songdo/posts/2026/ai.webp`, `https://example.com/songdo/posts/2026/ai-${uuid(7)}.webp`, `${BASE}songdo/posts/2026/ai-${uuid(7)}.jpg`]) {
    const r = photoGate({ type: 'notice', template: 'general_notice', images: [], cover_url: bad, template_data: null });
    assert.equal(!r.ok && r.code, 'cover', bad);
  }
  // PR #312 채점 권고 1: 옛 AI 대표(ai- 없는 posts/{연도}/{uuid}.webp)를 단 공지 · 입시정보는 다시 만들라는 문구(막는 것은 그대로)
  for (const tpl of [['notice', 'general_notice'], ['admission', 'admission_info']] as const) {
    const r = photoGate({ type: tpl[0], template: tpl[1], images: [], cover_url: url(9), template_data: null });
    assert.equal(!r.ok && r.code, 'cover');
    assert.equal(!r.ok && r.message, PHOTO_GATE_TEXT.coverOld);
  }
  assert.match(PHOTO_GATE_TEXT.coverOld, /예전에 만든 AI 대표 이미지라면 대표 이미지를 뺀 뒤 \[AI 대표 이미지 만들기\]로 다시 만들어/);
  // 옛 꼴이 아닌 바깥 그림 · 센터 이야기는 지금 문구 그대로
  assert.equal((photoGate({ type: 'notice', template: 'general_notice', images: [], cover_url: 'https://example.com/a.webp', template_data: null }) as { message: string }).message, PHOTO_GATE_TEXT.cover);
  assert.equal((photoGate({ type: 'story', template: null, images: [], cover_url: url(9), template_data: null }) as { message: string }).message, PHOTO_GATE_TEXT.cover);
  // 센터 이야기는 AI 대표 꼴이어도 받지 않는다
  assert.equal(photoGate({ type: 'story', template: null, images: [], cover_url: aiUrl, template_data: null }).ok, false);
  const nCover = photoGate({ type: 'notice', template: 'event_notice', images: [img(1)], cover_url: url(1), template_data: null });
  assert.equal(!nCover.ok && nCover.code, 'unchecked');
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

test('badgeText: 계획서 9-3 그대로 "얼굴 3 · 이름 1 · 자동 2" · "가린 곳 없음 — 올린 관리자 확인"', () => {
  assert.equal(badgeText({ faces: 3, boxes: 1, auto: 2, none: false }), '얼굴 3 · 이름 1 · 자동 2');
  assert.equal(badgeText({ faces: 2, boxes: 0, auto: 0, none: false }), '얼굴 2', '자동 0 이면 쓰지 않음');
  assert.equal(badgeText({ faces: 0, boxes: 4, auto: 0, none: false }), '이름 4');
  assert.equal(badgeText({ faces: 5, boxes: 0, auto: 5, none: false }), '얼굴 5 · 자동 5');
  assert.equal(badgeText({ faces: 0, boxes: 0, auto: 0, none: true }), NONE_BADGE);
  assert.equal(NONE_BADGE, '가린 곳 없음 — 올린 관리자 확인');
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

// ── PR #159 재작업: 본문 그림 줄(X1) · W-HUB 그림 글(X2) ──────────────

const exam = (i: number, center = 'songdo') => `${BASE}${center}/exams/${String(i).padStart(64, 'a')}.png`;
const SERVER = { author_id: null, requested_by: null, center_id: 'songdo', category: '내신 우수자' };
const HUMAN = { author_id: '00000000-0000-0000-0000-00000000000a', requested_by: '00000000-0000-0000-0000-00000000000a', center_id: 'songdo', category: '내신 우수자' };
/** 원장님이 돌려보낸 뒤 운영실이 다시 확인 요청한 W-HUB 글: posts_guard 가 requested_by 를 운영실 계정으로 채운다(author_id 는 null 그대로) */
const MANAGER_ID = '00000000-0000-0000-0000-00000000000b';
const RETURNED = { ...SERVER, requested_by: MANAGER_ID };

test('bodyImageLines: 줄 전체가 ![설명](주소) 인 줄만 · 줄 번호(1부터) · 글자 자리', () => {
  const body = `첫 줄\n  ![사진](${url(1)})  \r\n글 ![안](${url(2)}) 사이\n![](${url(3)})`;
  const lines = bodyImageLines(body);
  assert.deepEqual(lines.map((l) => [l.line, l.url]), [[2, url(1)], [4, url(3)]]);
  assert.equal(body.slice(lines[0].start, lines[0].start + 3), '  !');
  assert.deepEqual(bodyImageLines(null), []);
  // 채점 #317 K2: CR 하나로 나눈 줄 · 탭 · NBSP · BOM 이 앞에 붙은 줄도 방문자 화면(parseBody)처럼 그림 줄로 본다
  const odd = `본문\r![a](${url(1)})\n\t![b](${url(2)})\n\u00a0![c](${url(3)})\u3000\r\n\ufeff![d](${url(4)})`;
  const oddLines = bodyImageLines(odd);
  assert.deepEqual(oddLines.map((l) => [l.line, l.url]), [[2, url(1)], [3, url(2)], [4, url(3)], [5, url(4)]]);
  assert.equal(odd.slice(oddLines[0].start, oddLines[0].start + oddLines[0].length), `![a](${url(1)})`);
  assert.equal(odd.slice(oddLines[2].start, oddLines[2].start + oddLines[2].length), `\u00a0![c](${url(3)})\u3000`);
  // 방문자 화면이 그리는 그림 줄과 같다(같은 본문을 parseBody 에 넣은 그림 주소)
  const drawn = parseBody(odd).blocks.flatMap((b) => (b.t === 'img' ? [b.src] : b.t === 'gallery' ? b.items.map((i) => i.src) : []));
  assert.deepEqual(oddLines.map((l) => l.url), drawn);
});

test('photoGate X1: 센터 이야기 본문 그림 줄은 사진 칸에 있고 기록 있는 사진만 — 공지에 올린 사진 · 바깥 주소 · 기록 없는 사진은 막힘', () => {
  const base = { type: 'story', template: null, images: [img(1)], template_data: { photo_checks: [check(1)] } };
  assert.deepEqual(photoGate({ ...base, body: `가\n![](${url(1)})` }), { ok: true }, '가린 사진 주소');
  const notice = photoGate({ ...base, body: `가\n나\n![수업](${url(7)})` });
  assert.equal(!notice.ok && notice.code, 'body');
  assert.equal(!notice.ok && notice.message, PHOTO_GATE_TEXT.body(3));
  assert.equal(!notice.ok && notice.bodyLine?.line, 3);
  const outside = photoGate({ type: 'story', template: null, images: [], body: '![x](https://example.com/a.jpg)' });
  assert.equal(!outside.ok && outside.code, 'body', '사진 칸이 비어도 본문 그림 줄은 본다');
  const unchecked = photoGate({ type: 'story', template: null, images: [img(1), img(2)], template_data: { photo_checks: [check(1), check(2)] }, body: `![](${url(1)})` });
  assert.equal(unchecked.ok, true);
  // 공지사항 · 입시정보도 본문 그림 줄은 가린 사진만(바깥 주소 그림은 사람이 있는지 볼 수 없다)
  const nBody = photoGate({ type: 'notice', template: null, images: [], body: '![x](https://example.com/a.jpg)' });
  assert.equal(!nBody.ok && nBody.code, 'body');
  const aBody = photoGate({ type: 'admission', template: 'admission_info', images: [], body: '![x](https://example.com/a.jpg)' });
  assert.equal(!aBody.ok && aBody.code, 'body');
  // 이미 공개된 줄(kept)은 그대로 둔다
  assert.deepEqual(photoGate({ type: 'notice', template: null, images: [], body: '![x](https://example.com/a.jpg)', kept: { images: [], body: ['https://example.com/a.jpg'], cover: null } }), { ok: true });
});

test('whubImage X2: 서버가 넣은 글(author_id null) · 분류 내신 우수자 · 사진 칸에 있음 · media/{그 센터}/exams/{sha256}.{jpg|png|webp} — 넷 모두일 때만', () => {
  const images = [{ url: exam(1), alt: '' }];
  assert.equal(whubImage({ ...SERVER, images }, exam(1)), true);
  assert.equal(whubImage({ ...HUMAN, images }, exam(1)), false, '사람이 만든 글');
  assert.equal(whubImage({ ...RETURNED, images }, exam(1)), true, '돌려보낸 뒤 운영실이 다시 확인 요청(requested_by 채워짐)');
  assert.equal(whubImage({ ...HUMAN, requested_by: null, images }, exam(1)), false, '사람이 만든 글(요청 전)');
  assert.equal(whubImage({ center_id: 'songdo', images }, exam(1)), false, '칸이 없는 새 글(화면의 지금 값)');
  assert.equal(whubImage({ ...SERVER, center_id: 'cheongna', images }, exam(1)), false, '다른 센터 폴더');
  assert.equal(whubImage({ ...SERVER, images: [img(1)] }, url(1)), false, 'posts/ 경로');
  assert.equal(whubImage({ ...SERVER, images: [] }, exam(1)), false, '사진 칸에 없는 주소(본문 그림 줄)');
  assert.equal(whubImage({ ...SERVER, images: [{ url: `${BASE}songdo/exams/../posts/x.png`, alt: '' }] }, `${BASE}songdo/exams/../posts/x.png`), false);
});

test('photoGate X2: W-HUB 그림 글은 기록 없이 통과, 사람이 더 올린 사진은 가리기 관문 그대로, 본문 그림 줄로 넣은 exams 주소는 막힘', () => {
  const whub = { ...SERVER, type: 'story', template: null, category: '내신 우수자', images: [{ url: exam(1), alt: '' }], template_data: null, body: '[이미지 1]' };
  assert.deepEqual(photoGate(whub), { ok: true });
  const more = photoGate({ ...whub, images: [...whub.images, img(2)] });
  assert.equal(!more.ok && more.code, 'unchecked');
  assert.equal(!more.ok && more.index, 2);
  assert.deepEqual(photoGate({ ...whub, images: [...whub.images, img(2)], template_data: { photo_checks: [check(2)] } }), { ok: true });
  assert.equal(photoGate({ ...whub, author_id: 'someone' }).ok, false, '사람 글이면 exams 그림도 기록이 있어야');
  assert.equal(photoGate({ ...whub, images: [], body: `![](${exam(1)})` }).ok, false);
});

test('whubImage: 분류가 내신 우수자가 아니면 W-HUB 그림이 아니다', () => {
  const images = [{ url: exam(1), alt: '' }];
  for (const category of ['수업 살펴보기', '내신분석', '', null, undefined]) {
    assert.equal(whubImage({ ...SERVER, category, images }, exam(1)), false, `분류 ${String(category)}`);
    assert.equal(whubImage({ ...RETURNED, category, images }, exam(1)), false, `돌려받은 글 분류 ${String(category)}`);
  }
});

test('whubImage: 경로는 정확히 {센터}/exams/{소문자 16진수 64자}.{jpg|png|webp}(whub-ingest storagePath)만', () => {
  const hex = 'a'.repeat(63) + '1';
  const ok = (u: string) => whubImage({ ...RETURNED, images: [{ url: u, alt: '' }] }, u);
  for (const ext of ['jpg', 'png', 'webp']) assert.equal(ok(`${BASE}songdo/exams/${hex}.${ext}`), true, ext);
  assert.equal(ok(`${BASE}songdo/exams/${hex}.png?t=1`), true, '쿼리스트링은 떼고 본다');
  assert.equal(ok(`${BASE}songdo/exams/fake.png`), false, '임의 파일 이름');
  assert.equal(ok(`${BASE}songdo/exams/${'A'.repeat(64)}.png`), false, '대문자 16진수');
  assert.equal(ok(`${BASE}songdo/exams/${hex.slice(1)}.png`), false, '63자');
  assert.equal(ok(`${BASE}songdo/exams/${hex}a.png`), false, '65자');
  assert.equal(ok(`${BASE}songdo/exams/${hex}.gif`), false, '.gif');
  assert.equal(ok(`${BASE}songdo/exams/${hex}.PNG`), false, '대문자 확장자');
  assert.equal(ok(`${BASE}songdo/exams/../posts/${hex}.png`), false, '../');
  assert.equal(ok(`${BASE}songdo/exams/%2E%2E/${hex}.png`), false, '인코딩한 ../');
  assert.equal(ok(`${BASE}songdo/exams/sub/${hex}.png`), false, '하위 폴더');
  assert.equal(ok(`${BASE}songdo/posts/${hex}.png`), false, 'posts/');
  assert.equal(ok(`${BASE}cheongna/exams/${hex}.png`), false, '다른 센터');
  assert.equal(ok(`${BASE}songdo/exams/%E0%A4%A.png`), false, '깨진 % 인코딩');
  assert.equal(ok(`https://example.com/songdo/exams/${hex}.png`), false, '바깥 주소');
});

test('photoGate: 돌려보낸 뒤 운영실이 다시 확인 요청한 W-HUB 글은 통과, 가리지 않은 일반 사진이 섞이면 그 사진에서 막힘', () => {
  const whub = { ...RETURNED, type: 'story', template: null, images: [{ url: exam(1), alt: '' }], template_data: { photo_checks: [] }, body: '[이미지 1]' };
  assert.deepEqual(photoGate(whub), { ok: true });
  const mixed = photoGate({ ...whub, images: [...whub.images, img(2)] });
  assert.equal(!mixed.ok && mixed.code, 'unchecked');
  assert.deepEqual(!mixed.ok && mixed.unchecked, [2]);
  assert.deepEqual(photoGate({ ...whub, images: [...whub.images, img(2)], template_data: { photo_checks: [check(2)] } }), { ok: true }, '가리기를 거친 사진은 기록으로 통과');
  assert.equal(photoGate({ ...whub, category: '수업 살펴보기' }).ok, false, '분류를 바꾸면 exams 그림도 기록이 있어야');
  assert.equal(photoGate({ ...whub, author_id: MANAGER_ID }).ok, false, '사람이 만든 글');
});

test('whubImage 막음(PR #211 채점 #1): 쿼리 · 해시에 끼운 경로, 바깥 호스트의 같은 경로, 다른 버킷 + 쿼리는 W-HUB 그림이 아니다', () => {
  const tail = `/storage/v1/object/public/media/songdo/exams/${'a'.repeat(64)}.png`;
  const pocs = [
    `https://evil.example/face.jpg?x=${tail}`,
    `https://evil.example/face.jpg#${tail}`,
    `https://evil.example${tail}`,
    `https://fakeproj.supabase.co/storage/v1/object/public/other/raw.webp?x=${tail}`,
  ];
  for (const u of pocs) {
    const images = [{ url: u, alt: '' }];
    assert.equal(whubImage({ ...RETURNED, images }, u), false, u);
    assert.equal(whubImage({ ...SERVER, images }, u), false, `서버 글 ${u}`);
    const g = photoGate({ ...RETURNED, type: 'story', template: null, images, template_data: { photo_checks: [] }, body: '[이미지 1]' });
    assert.equal(g.ok, false, `관문 ${u}`);
    assert.equal(!g.ok && g.code, 'unchecked');
  }
  assert.equal(whubImage({ ...RETURNED, images: [{ url: `http://fakeproj.supabase.co${tail}`, alt: '' }] }, `http://fakeproj.supabase.co${tail}`), false, '설정이 없으면 https 만');
  assert.equal(whubImage({ ...RETURNED, images: [{ url: `ftp://fakeproj.supabase.co${tail}`, alt: '' }] }, `ftp://fakeproj.supabase.co${tail}`), false, 'ftp');
  assert.equal(whubImage({ ...RETURNED, images: [{ url: tail, alt: '' }] }, tail), false, '상대 주소');
});

test('storageMediaPath: 경로(pathname)만 · 이 사이트 Supabase origin 과 같을 때만, 설정이 없으면 https://*.supabase.co', () => {
  const hex = 'c'.repeat(64);
  const site = 'https://abcd.supabase.co';
  const tail = `/storage/v1/object/public/media/songdo/exams/${hex}.png`;
  assert.equal(storageMediaPath(`${site}${tail}`, site), `songdo/exams/${hex}.png`);
  assert.equal(storageMediaPath(`${site}${tail}?t=1#x`, site), `songdo/exams/${hex}.png`, '쿼리 · 해시는 떼고 본다');
  assert.equal(storageMediaPath(`https://other.supabase.co${tail}`, site), null, '다른 프로젝트');
  assert.equal(storageMediaPath(`http://abcd.supabase.co${tail}`, site), null, 'origin 의 scheme 다름');
  assert.equal(storageMediaPath(`http://127.0.0.1:54329${tail}`, 'http://127.0.0.1:54329'), `songdo/exams/${hex}.png`, '가짜 서버 주소로 빌드한 사이트');
  assert.equal(storageMediaPath(`http://127.0.0.1:54330${tail}`, 'http://127.0.0.1:54329'), null, '다른 포트');
  assert.equal(storageMediaPath(`${site}/x.jpg?x=${tail}`, site), null, '쿼리에 끼운 경로');
  assert.equal(storageMediaPath(`${site}/x.jpg#${tail}`, site), null, '해시에 끼운 경로');
  assert.equal(storageMediaPath(`${site}/storage/v1/object/public/other/a.png`, site), null, '다른 버킷');
  assert.equal(storageMediaPath(`${site}/storage/v1/object/public/media/songdo/exams/%E0%A4%A.png`, site), null, '깨진 % 인코딩');
  assert.equal(storageMediaPath('not a url', site), null);
  assert.equal(storageMediaPath(`https://fakeproj.supabase.co${tail}`, null), `songdo/exams/${hex}.png`, '설정 없음: supabase.co');
  assert.equal(storageMediaPath(`https://evil.example${tail}`, null), null, '설정 없음: 바깥 호스트');
  assert.equal(storageMediaPath(`https://supabase.co.evil.example${tail}`, null), null, '설정 없음: 이름만 비슷한 호스트');
});

test('photoGate whub_images(PR #211 채점 #2): 저장돼 있던 목록에 없는 exams/ 주소는 기기 보관본으로 들어와도 W-HUB 그림이 아니다', () => {
  const whub = { ...RETURNED, type: 'story', template: null, template_data: { photo_checks: [] }, body: '[이미지 1]' };
  const saved = [{ url: exam(1), alt: '' }];
  assert.deepEqual(photoGate({ ...whub, images: saved, whub_images: saved }), { ok: true }, '저장돼 있던 W-HUB 그림');
  const injected = photoGate({ ...whub, images: [...saved, { url: exam(2), alt: '' }], whub_images: saved });
  assert.equal(!injected.ok && injected.code, 'unchecked', '보관본으로 들어온 새 exams 주소');
  assert.deepEqual(!injected.ok && injected.unchecked, [2]);
  const swapped = photoGate({ ...whub, images: [{ url: exam(2), alt: '' }], whub_images: saved });
  assert.equal(swapped.ok, false, '저장된 그림을 다른 exams 주소로 바꿔치기');
  assert.equal(photoGate({ ...whub, images: [{ url: exam(2), alt: '' }], whub_images: [] }).ok, false, '새 글(저장된 사진 없음)');
  assert.deepEqual(photoGate({ ...whub, images: [{ url: exam(2), alt: '' }] }), { ok: true }, 'whub_images 를 안 주면 images 로 본다(저장된 줄 · 확인 대기 화면)');
});

test('관리자 화면은 exams/ 경로로 올리지 않는다(올리기 종류는 posts 하나)', async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const root = path.resolve(import.meta.dirname, '..');
  const files: string[] = [];
  const walk = async (dir: string) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== '__tests__') await walk(p);
      } else if (p.endsWith('.ts')) files.push(p);
    }
  };
  await walk(root);
  const uploads: string[] = [];
  for (const f of files) {
    const src = await readFile(f, 'utf8');
    for (const m of src.matchAll(/(?:uploadPrepared|uploadMedia|mediaPath)\(([^)]*)\)/g)) uploads.push(`${path.basename(f)}: ${m[1]}`);
    // 코드 문자열의 exams 경로는 판정(template-gate.ts)에만(주석은 보지 않음)
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    if (/['"`][^'"`\n]*exams[^'"`\n]*['"`]/.test(code) && !f.endsWith('template-gate.ts')) assert.fail(`${f} 에 exams 경로가 있습니다`);
  }
  assert.ok(uploads.length >= 3, uploads.join('\n'));
  for (const u of uploads) assert.ok(!/exams/.test(u), u);
  const media = await readFile(path.join(root, 'media.ts'), 'utf8');
  assert.match(media, /export type MediaKind = 'posts';/);
});

test('방문자 화면 X1: 센터 이야기 본문 그림 줄은 사진 칸(images)에 있는 주소만 그림, 공지사항은 지금대로', () => {
  const body = `가\n\n![바깥](https://example.com/a.jpg)\n\n![사진](${url(1)})`;
  const srcs = (type: 'story' | 'notice') =>
    postBlocks({ type, template: null, template_data: null, body, images: [img(1)] }, { reserveHref: '/reserve/' }).blocks.filter((b) => b.t === 'img').map((b) => (b as { src: string }).src);
  assert.deepEqual(srcs('story'), [url(1)]);
  assert.deepEqual(srcs('notice'), ['https://example.com/a.jpg', url(1)]);
});

test('photoGate: 모양이 틀린 기록(가린 곳 없음 표시와 수가 어긋남)은 기록이 없는 것과 같다', () => {
  const bad = { url: url(1), faces: 2, boxes: 0, auto: 0, none: true };
  const r = photoGate({ type: 'story', template: null, images: [img(1)], template_data: { photo_checks: [bad] } });
  assert.equal(!r.ok && r.code, 'unchecked');
  const r2 = photoGate({ type: 'story', template: null, images: [img(1)], template_data: { photo_checks: [{ ...bad, faces: 0, none: false }] } });
  assert.equal(!r2.ok && r2.code, 'unchecked');
});

test('aiCoverUrl: AI 대표 이미지를 올리는 경로(mediaPath + AI_COVER_PREFIX)만 맞고, 사진 경로 · 다른 확장자 · 바깥 주소는 아님', () => {
  const p = mediaPath('songdo', 'posts', 'webp', new Date('2026-12-22T00:00:00Z'), AI_COVER_PREFIX);
  assert.match(p, /^songdo\/posts\/2026\/ai-[0-9a-f-]{36}\.webp$/);
  assert.equal(aiCoverUrl(`${BASE}${p}`), true);
  assert.equal(aiCoverUrl(`${BASE}${mediaPath('songdo', 'posts', 'webp')}`), false, '사진 칸 사진 경로');
  assert.equal(aiCoverUrl(`${BASE}${p}`, 'http://127.0.0.1:54329'), false, '다른 Supabase 주소');
  assert.equal(aiCoverUrl(`http://127.0.0.1:54329/storage/v1/object/public/media/${p}`, 'http://127.0.0.1:54329'), true);
  assert.equal(aiCoverUrl(`${BASE}${p}?x=1`), true, '쿼리는 경로가 아님');
  assert.equal(aiCoverUrl(`${BASE}songdo/exams/ai-${uuid(1)}.webp`), false);
});

test('photoGate kept(공개 글 수정 요청 — PR #259 재채점 권고 6): 이미 공개된 사진 · 본문 그림 · 대표는 기록 없이도 통과, 새 사진은 그대로 막음', () => {
  const post = { type: 'story', template: null, images: [img(1)], cover_url: url(1), body: `글\n![a](${url(1)})`, template_data: null };
  assert.equal(photoGate(post).ok, false, '고치기 전: 옛 사진도 기록이 없으면 막힘');
  const kept = { images: [url(1)], body: [url(1)], cover: url(1) };
  assert.equal(photoGate({ ...post, kept }).ok, true, '공개 글의 옛 사진은 통과');
  const more = photoGate({ ...post, images: [img(1), img(2)], kept });
  assert.equal(more.ok, false, '요청에 새로 넣은 사진은 기록이 있어야 함');
  assert.equal(more.ok === false && more.code, 'unchecked');
  assert.equal(photoGate({ ...post, body: `글\n![b](${url(3)})`, kept }).ok, false, '새 본문 그림 줄');
  assert.equal(photoGate({ ...post, images: [img(1), img(2)], cover_url: url(2), kept, template_data: { photo_checks: [check(2)] } }).ok, true, '새 사진 + 가림 기록');
  assert.equal(photoGate({ ...post, cover_url: url(4), kept }).ok, false, '목록 밖 새 대표');
});
