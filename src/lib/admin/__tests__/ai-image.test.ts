/**
 * AI 대표 이미지 호출부(../ai-image.ts) 순수 함수 시험 — 서버 · 키 · 브라우저 없이 돈다.
 * checkEdgeNavy(테두리 8% 평균 색 네이비 범위) · 응답 읽기(통과 · 불합격 · 실패 · HTTP 401/404) · 요청 모양 · 문구.
 * 서버 가짜 그림(supabase/functions/ai-image/fake.ts)을 풀어 화면 검사와 같은 판정인지도 본다.
 * 실행: node --test src/lib/admin/__tests__/ai-image.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import {
  EDGE_RATIO,
  FLAG_TEXT,
  IMAGE_FAIL_TEXT,
  IMAGE_POST_LIMIT_TEXT,
  MAX_IMAGE_TRIES,
  buildImageRequest,
  checkEdgeNavy,
  hueOf,
  imageFailText,
  readImageResponse,
  rejectedText,
  triesText,
  type PixelData,
} from '../ai-image.ts';
import { FAKE_IMAGE_LIGHT_PNG, FAKE_IMAGE_PNG } from '../../../../supabase/functions/ai-image/fake.ts';
import { MAX_PER_POST } from '../../../../supabase/functions/ai-image/config.ts';

type RGB = [number, number, number];

/** 가로 w · 세로 h, 테두리(8%) 색 · 안쪽 색으로 채운 화소 */
function pixels(w: number, h: number, edge: RGB, inner: RGB = edge): PixelData {
  const data = new Uint8ClampedArray(w * h * 4);
  const bx = Math.max(1, Math.round(w * EDGE_RATIO));
  const by = Math.max(1, Math.round(h * EDGE_RATIO));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const onEdge = y < by || y >= h - by || x < bx || x >= w - bx;
      const [r, g, b] = onEdge ? edge : inner;
      data.set([r, g, b, 255], (y * w + x) * 4);
    }
  }
  return { data, width: w, height: h };
}

/** 시험용 PNG 풀기(8비트 RGB, 거르기 0 줄만 — fake.ts 그림이 이 모양) */
function decodePng(b64: string): PixelData {
  const buf = Buffer.from(b64, 'base64');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const idat: Buffer[] = [];
  for (let i = 8; i < buf.length; ) {
    const len = buf.readUInt32BE(i);
    if (buf.toString('latin1', i + 4, i + 8) === 'IDAT') idat.push(buf.subarray(i + 8, i + 8 + len));
    i += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * (width * 3 + 1)], 0);
    for (let x = 0; x < width; x++) {
      const o = y * (width * 3 + 1) + 1 + x * 3;
      data.set([raw[o], raw[o + 1], raw[o + 2], 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

test('checkEdgeNavy: 시안 네이비 바탕은 통과(안쪽이 밝은 정물이어도)', () => {
  for (const navy of [
    [0x15, 0x2e, 0x58],
    [0x1a, 0x35, 0x63],
    [0x0e, 0x22, 0x40],
    [0x23, 0x46, 0x80],
  ] as RGB[]) {
    const r = checkEdgeNavy(pixels(120, 80, navy, [240, 220, 160]));
    assert.equal(r.ok, true, JSON.stringify(r));
  }
  const r = checkEdgeNavy(pixels(120, 80, [0x15, 0x2e, 0x58]));
  assert.deepEqual([r.r, r.g, r.b], [0x15, 0x2e, 0x58]);
  // 테두리 화소 수: 전체 - 안쪽(120-2*10) × (80-2*6)
  assert.equal(r.pixels, 120 * 80 - 100 * 68);
});

test('checkEdgeNavy: 남색을 조금 뺀 새 지시 톤(#1E3D6E · #244478 · #2E5594)과 조명으로 15% 밝아진 윗값(#3562AA)도 통과(PR #265 채점 권고 1)', () => {
  for (const navy of [
    [0x1e, 0x3d, 0x6e],
    [0x24, 0x44, 0x78],
    [0x2e, 0x55, 0x94],
    [0x35, 0x62, 0xaa],
  ] as RGB[]) {
    const r = checkEdgeNavy(pixels(120, 80, navy, [240, 220, 160]));
    assert.equal(r.ok, true, JSON.stringify(r));
  }
});

test('checkEdgeNavy: 남색 상한을 넓혀도 남보라 #4020A8 · 보라 #4100AF · 청록 #006E8C · #1E6E96 · 파랑 #146EAF · 원색 파랑 #0000AF 는 거절(색조 208~232도, PR #267 채점 권고 1)', () => {
  for (const bad of [
    [0x40, 0x20, 0xa8],
    [0x41, 0x00, 0xaf],
    [0x00, 0x6e, 0x8c],
    [0x1e, 0x6e, 0x96],
    [0x14, 0x6e, 0xaf],
    [0x00, 0x00, 0xaf],
  ] as RGB[]) {
    const r = checkEdgeNavy(pixels(120, 80, bad, [240, 220, 160]));
    assert.equal(r.ok, false, JSON.stringify(r));
  }
  // 남색 톤(시안 V2 · 새 지시 · 밝힌 윗값 · 청회색)은 색조 216~221도라 그대로 통과
  for (const navy of [
    [0x0e, 0x22, 0x40],
    [0x23, 0x46, 0x80],
    [0x3c, 0x50, 0x6e],
  ] as RGB[]) {
    assert.equal(checkEdgeNavy(pixels(120, 80, navy, [240, 220, 160])).ok, true, navy.join(','));
  }
  assert.equal(hueOf(0x80, 0x80, 0x80), null);
  assert.equal(Math.round(hueOf(0x24, 0x44, 0x78) ?? 0), 217);
});

test('checkEdgeNavy: 흰색 · 밝은 회색 · 초록 · 검정에 가까운 회색 · 보라 · 빨강 바탕은 거절', () => {
  for (const bad of [
    [255, 255, 255],
    [216, 216, 216],
    [40, 140, 60],
    [30, 30, 30],
    [90, 40, 140],
    [160, 30, 40],
    [80, 90, 110],
    [0, 95, 16],
  ] as RGB[]) {
    assert.equal(checkEdgeNavy(pixels(96, 64, bad, [0x15, 0x2e, 0x58])).ok, false, bad.join(','));
  }
});

test('checkEdgeNavy: 빈 그림 · 모자란 화소는 거절, 아주 작은 그림도 테두리 1px 이상', () => {
  assert.equal(checkEdgeNavy({ data: new Uint8ClampedArray(0), width: 0, height: 0 }).ok, false);
  assert.equal(checkEdgeNavy({ data: new Uint8ClampedArray(8), width: 4, height: 4 }).ok, false);
  assert.equal(checkEdgeNavy(pixels(3, 2, [0x15, 0x2e, 0x58])).ok, true);
});

test('checkEdgeNavy: 서버 가짜 그림 — 네이비 정물 통과, [가짜:색틀림] 밝은 회색 그림 거절', () => {
  const navy = decodePng(FAKE_IMAGE_PNG);
  assert.deepEqual([navy.width, navy.height], [48, 32]);
  assert.equal(checkEdgeNavy(navy).ok, true);
  // 가짜 그림도 사이트 새 남색(#244478 바탕 — 다듬기 9차, 옛 #152E58 아님)
  const edge = checkEdgeNavy(navy);
  assert.deepEqual([edge.r, edge.g, edge.b], [0x24, 0x44, 0x78], JSON.stringify(edge));
  assert.equal(checkEdgeNavy(decodePng(FAKE_IMAGE_LIGHT_PNG)).ok, false);
});

test('응답 읽기: 통과 · 불합격 · 실패 · HTTP 401 · 404(배포 전)', () => {
  const passed = readImageResponse({ ok: true, run_id: 61, mode: 'fake', image: { mime: 'image/png', data: FAKE_IMAGE_PNG, width: 48, height: 32, bytes: 222 }, tries_left: 2 });
  assert.equal(passed.kind, 'passed');
  if (passed.kind === 'passed') assert.deepEqual([passed.image.width, passed.tries_left, passed.run_id], [48, 2, 61]);
  const bad = readImageResponse({ ok: true, image: { mime: 'image/gif', data: 'AAAA', width: 1, height: 1 } });
  assert.equal(bad.kind, 'failed');
  const rej = readImageResponse({ ok: false, reason: 'rejected', code: 'quality_failed', flags: ['text', 'person', 'evil'], tries_left: 1, run_id: 62 });
  assert.equal(rej.kind, 'rejected');
  if (rej.kind === 'rejected') {
    assert.deepEqual(rej.flags, ['text', 'person']);
    assert.equal(rej.message, rejectedText(['text', 'person']));
    assert.ok(rej.message.includes('글자 · 사람이 보여'), rej.message);
    assert.ok(!rej.message.includes('이(가)'));
    assert.ok(rej.message.endsWith('[AI 대표 이미지 만들기]를 다시 누르세요.'));
    assert.ok(!rej.message.includes('[다시 만들기]'));
    assert.ok(rejectedText(['text']).startsWith('자동 검사에서 글자가 보여'));
    assert.ok(rejectedText(['person']).startsWith('자동 검사에서 사람이 보여'));
  }
  const lim = readImageResponse({ ok: false, reason: 'limit_ours', code: 'limit_post', tries_left: 0 });
  assert.equal(lim.kind === 'failed' && lim.message, IMAGE_POST_LIMIT_TEXT);
  const own = readImageResponse({ ok: false, reason: 'error', code: 'owner_only' });
  assert.equal(own.kind === 'failed' && own.message, 'AI 대표 이미지 만들기는 총괄 관리자만 쓸 수 있습니다.');
  // 센터 관리자가 남의 센터 · 통합 글(원장님 결정 2026-12-21)
  const other = readImageResponse({ ok: false, reason: 'error', code: 'not_own_center' });
  assert.equal(other.kind === 'failed' && other.message, '자기 센터 글에서만 AI 대표 이미지를 만들 수 있습니다.');
  const day = readImageResponse({ ok: false, reason: 'limit_ours', code: 'ai_limit_user' });
  assert.equal(day.kind === 'failed' && day.message, IMAGE_FAIL_TEXT.limit_ours);
  const auth = readImageResponse({ ok: true }, 401);
  assert.equal(auth.kind === 'failed' && auth.reason, 'auth');
  const gone = readImageResponse(null, 404);
  assert.equal(gone.kind === 'failed' && gone.reason, 'off');
  const odd = readImageResponse({ ok: false, reason: 'strange' }, 504);
  assert.equal(odd.kind === 'failed' && odd.reason, 'timeout');
});

test('요청 모양: 센터 · 글 번호 · 틀 · 분류 · 제목 힌트(200자)만', () => {
  const r = buildImageRequest({ center_id: 'songdo', post_id: 7, template: 'general_notice', category: ' 행사 ', title: `  ${'가'.repeat(250)} ` });
  assert.deepEqual(Object.keys(r).sort(), ['category', 'center_id', 'post_id', 'template', 'theme_hint']);
  assert.equal(r.category, '행사');
  assert.equal([...r.theme_hint].length, 200);
});

test('문구 · 상수: 서버와 같은 글 1건당 횟수 · 불합격 낱말 · 남은 횟수 글', () => {
  assert.equal(MAX_IMAGE_TRIES, MAX_PER_POST);
  assert.deepEqual(Object.keys(FLAG_TEXT).sort(), ['edge', 'logo', 'person', 'shape', 'text']);
  assert.equal(triesText(2), '남은 횟수 2번');
  assert.equal(triesText(0), '남은 횟수 없음');
  assert.equal(imageFailText({ reason: 'timeout' }), IMAGE_FAIL_TEXT.timeout);
});
