/**
 * 얼굴 자동 찾기(editor/mask/detect.ts, M2) 단위 시험: 조각 나누기 · 조각 좌표 → 전체 좌표 · 겹친 네모 합치기 · 그림 밖 자르기 ·
 * 25% 넓히기(geometry facesFromBoxes 한 곳) · 실패 갈래(모델 못 받음 · 라이브러리 못 받음 · 끊김) · 불러오기 구조(동적 import · CDN 없음).
 * 실행: node --test src/lib/admin/__tests__/mask-detect.test.ts
 * 실제 모델로 찾는 시험은 mask-detect.e2e.mjs(헤드리스 Chromium).
 */
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
  MERGE_COVER,
  MERGE_IOU,
  MIN_CONFIDENCE,
  TILE_GRID,
  TILE_OVERLAP,
  VENDOR_DIR,
  VENDOR_FILES,
  TELEMETRY_HOST,
  blockLibraryTelemetry,
  clipBoxes,
  detectFaces,
  fetchModel,
  CROWD_GRID,
  removeLoaderScripts,
  shouldStop,
  isTelemetryRequest,
  mergeBoxes,
  sameFace,
  tileRects,
  toFullBox,
} from '../editor/mask/detect.ts';
import { AUTO_GROW, facesFromBoxes } from '../editor/mask/geometry.ts';
import { ANSWER_FIRST, CLOSE_ASK, CROWD_MIN, DETECT_TEXT, NEED_CONFIRM, RECHECK, pendingAsk, pendingLine } from '../editor/mask/record.ts';
import { toneCheck } from '../../tone.ts';

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
/** 주석을 뺀 코드(설명 글의 낱말에 걸리지 않게) */
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('정한 값: 신뢰 0.3 · 2×2 · 20% 겹침 · 25% 넓히기', () => {
  assert.equal(MIN_CONFIDENCE, 0.3);
  assert.equal(TILE_GRID, 2);
  assert.equal(TILE_OVERLAP, 0.2);
  assert.equal(AUTO_GROW, 1.25);
  assert.equal(VENDOR_DIR, '/admin/vendor/mediapipe/1.2.3/');
  assert.equal(VENDOR_FILES.model, 'blaze_face_full_range.tflite');
});

test('조각 나누기: 1600×1200 → 4조각, 조각 폭의 20% 겹침, 그림을 빈틈없이 덮음', () => {
  const tiles = tileRects({ width: 1600, height: 1200 });
  assert.equal(tiles.length, 4);
  // 조각 폭 = 1600 / 1.8 = 888.9 → 889, 높이 = 1200 / 1.8 = 666.7 → 667
  assert.deepEqual(tiles, [
    { x: 0, y: 0, width: 889, height: 667 },
    { x: 711, y: 0, width: 889, height: 667 },
    { x: 0, y: 533, width: 889, height: 667 },
    { x: 711, y: 533, width: 889, height: 667 },
  ]);
  // 겹친 폭 = 889 − 711 = 178 ≈ 889 × 0.2
  assert.ok(Math.abs(889 - 711 - 889 * TILE_OVERLAP) <= 1);
  assert.ok(Math.abs(667 - 533 - 667 * TILE_OVERLAP) <= 1);
  for (const t of tiles) {
    assert.ok(t.x >= 0 && t.y >= 0 && t.x + t.width <= 1600 && t.y + t.height <= 1200, '그림 밖으로 나감');
    assert.ok(Number.isInteger(t.x) && Number.isInteger(t.width));
  }
  // 모든 화소가 어느 조각엔가 든다(경계 화소 몇 개를 찍어 본다)
  for (const [x, y] of [[0, 0], [1599, 1199], [800, 600], [888, 666], [711, 533], [1599, 0], [0, 1199]]) {
    assert.ok(tiles.some((t) => x >= t.x && x < t.x + t.width && y >= t.y && y < t.y + t.height), `${x},${y} 빠짐`);
  }
});

test('조각 나누기: 세로 · 작은 · 빈 그림 · 1칸', () => {
  const tall = tileRects({ width: 1200, height: 1600 });
  assert.equal(tall.length, 4);
  assert.equal(tall[3].x + tall[3].width, 1200);
  assert.equal(tall[3].y + tall[3].height, 1600);
  const tiny = tileRects({ width: 3, height: 2 });
  assert.equal(tiny.length, 4);
  for (const t of tiny) assert.ok(t.width >= 1 && t.height >= 1);
  assert.deepEqual(tileRects({ width: 0, height: 100 }), []);
  assert.deepEqual(tileRects({ width: NaN, height: 100 }), []);
  assert.deepEqual(tileRects({ width: 100, height: 50 }, 1), [{ x: 0, y: 0, width: 100, height: 50 }]);
});

test('좌표 되돌리기: 조각 안 좌표 → 전체 좌표(줄여 그린 조각이면 배율로 나눔), 점수 유지', () => {
  const tile = { x: 711, y: 533, width: 889, height: 667 };
  assert.deepEqual(toFullBox({ x: 10, y: 20, width: 30, height: 40, score: 0.7 }, tile), { x: 721, y: 553, width: 30, height: 40, score: 0.7 });
  assert.deepEqual(toFullBox({ x: 10, y: 20, width: 30, height: 40 }, tile, 0.5), { x: 731, y: 573, width: 60, height: 80 });
  // 배율이 0 · 음수면 1 로
  assert.deepEqual(toFullBox({ x: 1, y: 1, width: 1, height: 1 }, { x: 5, y: 5, width: 9, height: 9 }, 0), { x: 6, y: 6, width: 1, height: 1 });
});

test('같은 얼굴 판정: IoU 0.3 이상 또는 작은 쪽의 절반 이상이 겹침', () => {
  const a = { x: 0, y: 0, width: 100, height: 100 };
  assert.equal(MERGE_IOU, 0.3);
  assert.equal(MERGE_COVER, 0.5);
  assert.equal(sameFace(a, { x: 40, y: 0, width: 100, height: 100 }), true); // IoU 60/140 = 0.43
  assert.equal(sameFace(a, { x: 60, y: 0, width: 100, height: 100 }), false); // IoU 40/160 = 0.25, 덮음 0.4
  assert.equal(sameFace(a, { x: 80, y: 80, width: 20, height: 20 }), true); // 작은 것이 큰 것 안
  assert.equal(sameFace(a, { x: 90, y: 0, width: 20, height: 100 }), true); // 작은 쪽의 50% 겹침(조각 가장자리에 잘린 얼굴)
  assert.equal(sameFace(a, { x: 91, y: 0, width: 20, height: 100 }), false); // 45%
  assert.equal(sameFace(a, { x: 100, y: 0, width: 50, height: 50 }), false); // 맞닿기만
});

test('네모 합치기: 겹치는 것은 감싸는 네모 하나로(점수는 가장 높은 값), 떨어진 것은 따로, 사슬로 이어지면 한 무리', () => {
  const full = { x: 100, y: 100, width: 50, height: 50, score: 0.6 };
  const fromTile = { x: 104, y: 98, width: 50, height: 54, score: 0.9 };
  const edgeHalf = { x: 100, y: 100, width: 26, height: 50, score: 0.4 }; // 조각 가장자리에 반만 잡힌 얼굴
  const other = { x: 400, y: 100, width: 40, height: 40, score: 0.5 };
  const out = mergeBoxes([full, other, fromTile, edgeHalf]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { x: 100, y: 98, width: 54, height: 54, score: 0.9 });
  assert.deepEqual(out[1], other);
  // 사슬: a~b, b~c 겹침(a~c 는 안 겹침) → 하나
  const chain = mergeBoxes([
    { x: 0, y: 0, width: 10, height: 10 },
    { x: 5, y: 0, width: 10, height: 10 },
    { x: 10, y: 0, width: 10, height: 10 },
  ]);
  assert.deepEqual(chain, [{ x: 0, y: 0, width: 20, height: 10 }]);
  // 이상한 값은 버림
  assert.deepEqual(mergeBoxes([{ x: NaN, y: 0, width: 1, height: 1 }, { x: 0, y: 0, width: 0, height: 5 }, null as never]), []);
  assert.deepEqual(mergeBoxes(undefined as never), []);
});

test('그림 밖 자르기: 가장자리 얼굴의 밖 좌표를 잘라 내고, 다 밖이면 뺌', () => {
  const size = { width: 100, height: 80 };
  assert.deepEqual(clipBoxes([{ x: -10, y: 70, width: 30, height: 20, score: 0.5 }], size), [{ x: 0, y: 70, width: 20, height: 10, score: 0.5 }]);
  assert.deepEqual(clipBoxes([{ x: 120, y: 0, width: 10, height: 10 }], size), []);
});

test('25% 넓히기는 geometry facesFromBoxes 한 곳에서: 찾은 네모 100 → 스티커 125, 점선(auto) 상태로', () => {
  const [m] = facesFromBoxes([{ x: 100, y: 100, width: 100, height: 80 }], { width: 1600, height: 1200 }, [], 1);
  assert.equal(m.w, 125);
  assert.equal(m.h, 125);
  assert.equal(m.cx, 150);
  assert.equal(m.cy, 140);
  assert.equal(m.auto, true);
  assert.equal(m.fromAuto, true);
  // detect.ts 는 넓히지 않는다(두 번 넓히지 않게)
  assert.doesNotMatch(code('../editor/mask/detect.ts'), /AUTO_GROW|1\.25/);
});

// ---- 실패 갈래(브라우저 전역을 흉내) ----

function fakeBrowser(fetchImpl: (url: string) => Promise<Response>) {
  const calls: string[] = [];
  const g = globalThis as Record<string, unknown>;
  const saved = { location: g.location, fetch: g.fetch };
  g.location = { origin: 'http://127.0.0.1:9' };
  g.fetch = (url: string) => {
    calls.push(String(url));
    return fetchImpl(String(url));
  };
  return {
    calls,
    restore() {
      g.location = saved.location;
      g.fetch = saved.fetch;
    },
  };
}

const canvas = { width: 100, height: 100 } as HTMLCanvasElement;

test('실패 갈래: 모델 파일 404 → 오류(손으로 가리기 안내는 tool.ts), 다음 부름은 처음부터 다시 받음', async () => {
  const env = fakeBrowser(async () => new Response('', { status: 404 }));
  try {
    await assert.rejects(detectFaces(canvas), /모델 파일을 받지 못했습니다\(404\)|Only URLs with a scheme|ERR_UNSUPPORTED|http/);
    const first = env.calls.length;
    assert.ok(env.calls.some((u) => u === 'http://127.0.0.1:9/admin/vendor/mediapipe/1.2.3/blaze_face_full_range.tflite'), '같이 둔 모델 주소');
    await assert.rejects(detectFaces(canvas));
    assert.ok(env.calls.length > first, '실패한 뒤 다시 받지 않음(열기 약속이 실패로 굳음)');
  } finally {
    env.restore();
  }
});

test('실패 갈래: 연결 끊김(fetch 예외) → 오류', async () => {
  const env = fakeBrowser(async () => {
    throw new TypeError('Failed to fetch');
  });
  try {
    await assert.rejects(detectFaces(canvas));
  } finally {
    env.restore();
  }
});

test('불러오기 구조: tool.ts 는 detect.ts 를 동적 import 로만, detect.ts 는 같이 둔 파일만(CDN 없음)', () => {
  const tool = code('../editor/mask/tool.ts');
  const detect = code('../editor/mask/detect.ts');
  assert.doesNotMatch(tool, /^import[^;]*['"]\.\/detect\.ts['"]/m, 'tool.ts 가 detect.ts 를 정적으로 불러옴(관리자 첫 화면에 들어감)');
  assert.match(tool, /import\('\.\/detect\.ts'\)/);
  assert.doesNotMatch(detect, /^import (?!type )/m, 'detect.ts 의 정적 import 는 타입만');
  assert.doesNotMatch(detect, /jsdelivr|unpkg|https?:\/\//, 'detect.ts 에 바깥 주소');
  // 바깥 호스트 이름은 막을 대상(TELEMETRY_HOST) 하나뿐
  assert.deepEqual([...detect.matchAll(/googleapis\.com/g)].length, 1);
  // 시험 흉내가 아닌 실제 화면(detect 를 비움)은 실제 찾기, null 은 찾지 않음
  assert.match(tool, /options\.detect === undefined \? realDetect : options\.detect/);
});

// ---- 라이브러리 사용 기록 전송 막기 ----

test('막을 요청 판정: 호스트가 정확히 odml.pa.googleapis.com 일 때만(문자열 · URL · Request)', () => {
  assert.equal(TELEMETRY_HOST, 'odml.pa.googleapis.com');
  assert.equal(isTelemetryRequest('https://odml.pa.googleapis.com/v1/log'), true);
  assert.equal(isTelemetryRequest(new URL('https://odml.pa.googleapis.com/v1/log?x=1')), true);
  assert.equal(isTelemetryRequest(new Request('https://ODML.pa.googleapis.com/v1/log', { method: 'POST' })), true);
  for (const url of [
    'https://abc.supabase.co/rest/v1/posts',
    'https://storage.googleapis.com/x',
    'https://x.odml.pa.googleapis.com/v1/log',
    'https://odml.pa.googleapis.com.evil.test/v1/log',
    'https://evil.test/?u=https://odml.pa.googleapis.com/v1/log',
    '/admin/vendor/mediapipe/1.2.3/blaze_face_full_range.tflite',
    'not a url ::',
  ]) {
    assert.equal(isTelemetryRequest(url), false, url);
  }
  assert.equal(isTelemetryRequest(undefined), false);
  assert.equal(isTelemetryRequest(42), false);
});

test('fetch 감싸기: 한 번만 감싸고, 그 호스트만 원래 fetch 를 부르지 않고 거절, 다른 요청은 인자 · this 그대로', async () => {
  const seen: { self: unknown; args: unknown[] }[] = [];
  const original = function (this: unknown, ...args: unknown[]) {
    seen.push({ self: this, args });
    return Promise.resolve(new Response('ok'));
  };
  const target: { fetch?: unknown } = { fetch: original };
  blockLibraryTelemetry(target);
  const guarded = target.fetch as (...a: unknown[]) => Promise<Response>;
  assert.notEqual(guarded, original);
  blockLibraryTelemetry(target);
  assert.equal(target.fetch, guarded, '두 번 감쌈');
  await assert.rejects(guarded('https://odml.pa.googleapis.com/v1/log', { method: 'POST', body: 'x' }), TypeError);
  assert.equal(seen.length, 0, '막을 요청이 원래 fetch 로 감');
  const init = { method: 'POST', headers: { apikey: 'anon' }, body: '{}' };
  const self = { name: 'window' };
  const res = await guarded.call(self, 'https://abc.supabase.co/rest/v1/posts', init);
  assert.equal(await res.text(), 'ok');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].self, self, 'this 가 바뀜');
  assert.equal(seen[0].args[0], 'https://abc.supabase.co/rest/v1/posts');
  assert.equal(seen[0].args[1], init, '인자가 바뀜');
  assert.equal(seen[0].args.length, 2);
  // fetch 가 없는 곳에서는 아무것도 하지 않는다
  const none: { fetch?: unknown } = {};
  blockLibraryTelemetry(none);
  assert.equal(none.fetch, undefined);
});

// ---- 모델 응답 · 로더 태그(값 바꿔 보기 M09 · 다시 열 때 태그가 느는 문제) ----

test('모델 받기만 따로: 404 · 500 이면 오류(그 바이트를 모델로 넘기지 않음), 200 이면 바이트 그대로', async () => {
  const g = globalThis as Record<string, unknown>;
  const saved = g.location;
  g.location = { origin: 'http://127.0.0.1:9' };
  try {
    const asked: string[] = [];
    const reply = (status: number, body = 'not found page') => async (url: string) => {
      asked.push(url);
      return new Response(body, { status });
    };
    await assert.rejects(fetchModel(reply(404)), /^Error: 모델 파일을 받지 못했습니다\(404\)\.$/);
    await assert.rejects(fetchModel(reply(500)), /모델 파일을 받지 못했습니다\(500\)/);
    assert.deepEqual(asked, [
      'http://127.0.0.1:9/admin/vendor/mediapipe/1.2.3/blaze_face_full_range.tflite',
      'http://127.0.0.1:9/admin/vendor/mediapipe/1.2.3/blaze_face_full_range.tflite',
    ]);
    const bytes = await fetchModel(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    assert.deepEqual([...bytes], [1, 2, 3]);
  } finally {
    g.location = saved;
  }
});

test('로더 태그 떼기: 같이 둔 로더 주소의 <script> 만 뗀다(다른 태그는 그대로)', () => {
  const g = globalThis as Record<string, unknown>;
  const saved = g.location;
  g.location = { origin: 'http://127.0.0.1:9' };
  try {
    const removed: string[] = [];
    const el = (src: string) => ({ src, remove: () => removed.push(src) });
    const loader = 'http://127.0.0.1:9/admin/vendor/mediapipe/1.2.3/vision_wasm_internal.js';
    const list = [el(loader), el('http://127.0.0.1:9/_astro/admin.js'), el(loader), el('')];
    const doc = { querySelectorAll: (sel: string) => (sel === 'script' ? list : []) } as unknown as Document;
    assert.equal(removeLoaderScripts(doc), 2);
    assert.deepEqual(removed, [loader, loader]);
  } finally {
    g.location = saved;
  }
});

test('추론 사이 양보 · 그만두기 확인: 추론 한 번마다 화면에 차례를 넘기고, 한 곳(shouldStop)에서 신호 · 캔버스 크기 · 도구를 본다', () => {
  const detect = code('../editor/mask/detect.ts');
  // 추론(detector.detect)은 step(...) 안에서만 — step 은 먼저 양보하고 shouldStop 을 본다
  const step = /const step = async <T>\(fn: \(\) => T\): Promise<\[T, number\]> => \{\s*await yieldToUi\(\);\s*if \(shouldStop\(canvas, size, r, signal\)\) throw new Stopped\(\);/;
  assert.match(detect, step);
  assert.equal([...detect.matchAll(/detector\.detect\(/g)].length, 2, '추론 자리는 전체 1 · 조각 1');
  assert.match(detect, /await step\(\(\) => toBoxes\(r\.detector\.detect\(canvas\)\)\)/);
  assert.equal([...detect.matchAll(/await step\(\(\) => detectTile\(r\.detector, canvas, tile\)\)/g)].length, 2, '조각 추론(2×2 · 사람이 많을 때 3×3) 모두 step 안');
  // GPU → CPU 로 바꾼 직후에도 본다
  assert.match(detect, /runner = r;\s*if \(shouldStop\(canvas, null, r, signal\)\) return \[\];\s*return runOrStop/);
});

// ---- 말투(docs/19 2-1절, tone.ts) ----

/** 소스의 문자열 · 템플릿 글자(주석 빼고). 템플릿의 ${…} 자리는 숫자 3 으로 */
function literals(text: string): string[] {
  const out: string[] = [];
  let i = 0;
  const n = text.length;
  const readStr = (q: string): string => {
    let s = '';
    i++;
    while (i < n && text[i] !== q) {
      if (text[i] === '\\') {
        s += text[i + 1];
        i += 2;
        continue;
      }
      s += text[i++];
    }
    i++;
    return s;
  };
  const readTpl = (): string => {
    let s = '';
    i++;
    while (i < n && text[i] !== '`') {
      if (text[i] === '\\') {
        s += text[i + 1];
        i += 2;
        continue;
      }
      if (text[i] === '$' && text[i + 1] === '{') {
        i += 2;
        let depth = 1;
        while (i < n && depth > 0) {
          const c = text[i];
          if (c === "'" || c === '"') readStr(c);
          else if (c === '`') readTpl();
          else {
            if (c === '{') depth++;
            else if (c === '}') depth--;
            i++;
          }
        }
        s += '3';
        continue;
      }
      s += text[i++];
    }
    i++;
    return s;
  };
  while (i < n) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 2;
    } else if (c === "'" || c === '"') out.push(readStr(c));
    else if (c === '`') out.push(readTpl());
    else i++;
  }
  return out.filter((s) => /[가-힣]/.test(s));
}

const MASK_FILES = ['tool.ts', 'record.ts', 'export.ts', 'stickers.ts', 'geometry.ts', 'detect.ts'];

test('말투: 사진 가리기 도구의 글 전체가 toneCheck 위반 0(부탁은 "~해 주세요", 해요체 · 느낌표 없음, 문장 45자 이하)', () => {
  const texts = MASK_FILES.flatMap((f) => literals(src(`../editor/mask/${f}`)).map((t) => ({ f, t })));
  // 함수로 만드는 글은 실제 값으로도(템플릿 조각이 나뉘지 않게)
  for (const n of [1, 5, 6, 26]) {
    texts.push({ f: 'record.ts', t: DETECT_TEXT.covered(n) }, { f: 'record.ts', t: DETECT_TEXT.found(n) }, { f: 'record.ts', t: pendingLine(n) }, { f: 'record.ts', t: pendingAsk(n) });
  }
  texts.push({ f: 'record.ts', t: DETECT_TEXT.zero }, { f: 'record.ts', t: DETECT_TEXT.failed }, { f: 'record.ts', t: DETECT_TEXT.running });
  assert.ok(texts.length > 60, `글을 다 모으지 못함(${texts.length})`);
  // 모으기가 제대로 되는지: 이 도구의 고정 글 몇 개가 목록에 있다
  for (const must of [RECHECK, ANSWER_FIRST, NEED_CONFIRM, CLOSE_ASK, DETECT_TEXT.zero]) {
    assert.ok(texts.some((x) => x.t === must), `목록에 없음: ${must}`);
  }
  const bad = texts.flatMap(({ f, t }) => toneCheck({ body: t }, { source: 'ai' }).hits.map((h) => `${f}: ${h.rule} "${h.match}" — ${t}`));
  assert.deepEqual(bad, []);
  // 예전 꼴이 다시 들어오지 않게(해요체 부탁)
  const all = texts.map((x) => x.t).join('\n');
  assert.doesNotMatch(all, /(?<!주)세요/);
});

test('사람이 많은 사진 안내: 자동으로 찾은 얼굴이 5곳이면 없고 6곳부터 한 문장 더함(같은 안내 글 — 화면 읽기 도구가 읽는 칸)', () => {
  assert.equal(CROWD_MIN, 6);
  assert.equal(CROWD_GRID, 3);
  assert.ok(!DETECT_TEXT.found(5).includes(DETECT_TEXT.crowd));
  assert.ok(DETECT_TEXT.found(6).endsWith(' ' + DETECT_TEXT.crowd));
  assert.ok(DETECT_TEXT.found(26).endsWith(' ' + DETECT_TEXT.crowd));
  assert.match(DETECT_TEXT.crowd, /뒤쪽/);
  assert.match(DETECT_TEXT.crowd, /\[크게 보기\]/);
  assert.match(DETECT_TEXT.crowd, /확인해 주세요\.$/);
  assert.match(DETECT_TEXT.zero, /^얼굴을 찾지 못했습니다\. /);
  // 찾은 곳이 모두 이미 가려져 있을 때: 찾지 못했다고 하지 않는다
  assert.equal(DETECT_TEXT.covered(2), '자동으로 찾은 얼굴 2곳은 모두 이미 가려져 있습니다. 사진을 크게 보며 한 번 더 확인해 주세요.');
  assert.ok(DETECT_TEXT.covered(6).endsWith(' ' + DETECT_TEXT.crowd));
});

test('사람이 많은 사진의 3×3: 1600×1200 → 9조각(조각 폭의 20% 겹침, 615×462), 그림을 빈틈없이 덮음', () => {
  const tiles = tileRects({ width: 1600, height: 1200 }, CROWD_GRID);
  assert.equal(tiles.length, 9);
  for (const t of tiles) {
    assert.ok(Math.abs(t.width - 1600 / 2.6) <= 1 && Math.abs(t.height - 1200 / 2.6) <= 1, JSON.stringify(t));
    assert.ok(t.x >= 0 && t.y >= 0 && t.x + t.width <= 1600 && t.y + t.height <= 1200);
  }
  assert.equal(Math.max(...tiles.map((t) => t.x + t.width)), 1600);
  assert.equal(Math.max(...tiles.map((t) => t.y + t.height)), 1200);
});

test('그만두기 판정(shouldStop): 신호 · 캔버스 0 · 크기 바뀜 · 도구가 풀렸거나 바뀜이면 멈추고, 아니면 계속(값 바꿔 보기 R05)', () => {
  const c = { width: 1600, height: 1200 } as HTMLCanvasElement;
  const size = { width: 1600, height: 1200 };
  // 지금 연 도구가 없다(runner = null). 그 도구(null)로 찾는 중이면 계속, 다른 도구(풀린 뒤의 옛 도구)면 멈춤
  const current = null as never;
  const stale = { delegate: 'GPU' } as never;
  assert.equal(shouldStop(c, size, current), false, '그대로면 계속');
  assert.equal(shouldStop(c, null, current), false, '크기를 보지 않는 자리(연 뒤)도 계속');
  assert.equal(shouldStop(c, size, stale), true, '도구가 풀렸거나 바뀌었는데 계속 찾음');
  const stop = new AbortController();
  stop.abort();
  assert.equal(shouldStop(c, size, current, stop.signal), true, '그만두기 신호');
  assert.equal(shouldStop({ width: 0, height: 0 } as HTMLCanvasElement, null, current), true, '캔버스를 비움(화면 닫힘)');
  assert.equal(shouldStop({ width: 1600, height: 900 } as HTMLCanvasElement, size, current), true, '크기가 바뀜');
});
test('항상 3×3: 사람 수와 상관없이 전체 1 + 2×2 4 + 3×3 9 = 추론 14번(모두 step 안)', () => {
  const detect = code('../editor/mask/detect.ts');
  assert.doesNotMatch(detect, /firstCount >= CROWD_MIN/, '3×3 을 사람 수에 묶음');
  assert.match(detect, /for \(const tile of tileRects\(size, CROWD_GRID\)\) \{\s*const \[boxes, ms\] = await step\(/);
});
