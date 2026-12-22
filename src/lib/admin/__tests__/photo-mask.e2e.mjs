/**
 * 사진 칸 ↔ 가리기 화면 연결(계획서 Kc7Lq2Wx9Tn4Rb8 P3) 브라우저 시험 — editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다.
 * 실제 DB · 보관함 · AI 를 부르지 않는다(mock.mjs). 자동 찾기는 실제 찾기(같이 둔 MediaPipe, 이 기기 안)를 그대로 쓴다.
 * 사진: 저장소 밖 가상 인물 교실 그림(~/weiz-qa/fake-faces scene-*.jpg, MASK_FACES), 없으면 코드로 그린 가짜 그림. 실제 학생 사진은 쓰지 않는다.
 *
 * 1. 수업 살펴보기(360 · 1280): 여러 장 고르기 → 장마다 가리기 화면("4장 중 1번째") → 자동 찾기 → 손으로 고치기(네모 더하기) → 확인 →
 *    한 장 건너뛰기 → 사람 없는 사진(수업 살펴보기라 공책 한 줄 없음) → 올림. 올라간 파일 = 가린 그림(원본 바이트 아님 · 네모 자리 화소 진회색 · EXIF 없음),
 *    작은 판(.w800.) · 글의 thumb · photo_checks(사진 차례) → 순서 바꾸기 · 빼기 → 사진 수 관문(3장) → 더 올림 → 확인 요청.
 * 2. 가리기를 거치지 않은 사진이 섞인 글: 확인 요청이 막히고 그 사진 칸으로 초점 → 빼고 다시 올리면 통과.
 * 3. 원장님 확인 화면: 사진마다 작은 그림 + 배지("얼굴 n · 이름 n 가림" / "가린 곳 없음 — 올린 관리자 확인" 먼저) · 확인 칸 없이 [공개] 막힘 →
 *    확인 칸 → 공개. 기록 없는 사진이 섞이면 공개 막힘.
 * 4. 직접 쓰기(센터 이야기, 틀 없음): 가리기 거쳐 올림 · 대표 따로 올리기 없음 · 저장 template_data.photo_checks. 공지사항은 가리기 없이 그대로.
 * 4-1. 공책 안내 한 줄(flow-fix-f 나): 학습노트 · 우수일기 글(직접 쓰기 분류 · 글 만들기 틀)에서만 얼굴 수와 관계없이 보이고, 다른 분류로 바꾸면 없음.
 *      확인 칸 관문은 글 갈래와 관계없이 같다(표시 없이 [이 사진 올리기] → 막힘 · 보관함 요청 0) · 올라간 파일은 원본 바이트가 아님.
 * 5. 휴대폰 흉내(360 · 터치): 가리기 화면에서 손가락으로 스티커 놓기 · 옮기기 · 크기(막대) · 빼기 · 그만두기, 44px.
 * 6. W-HUB 내신 우수자 그림 글(X2): 원장님 돌려보냄 → 운영실 다시 확인 요청(posts_guard 가 requested_by 를 채움 — mock requestedBy) · 요청 취소 ·
 *    또 요청 → 원장님 공개까지 "W-HUB 에서 받은 그림" 그대로. 가리지 않은 일반 사진이 섞이면 막힘.
 * 자동 찾기 걸린 시간(장당 초)은 reports/photo-mask/speed.json, 캡처는 PHOTO_MASK_SHOTS(없으면 reports/photo-mask).
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { MANAGER, OWNER, ROOT, checkScreen, mock, supabaseOrigin } from './mock.mjs';
import { DETECT_TEXT, KIND_ASK, NEED_CONFIRM, NOTEBOOK_ASK, TEXT_PIC_TEXT } from '../editor/mask/record.ts';
import { request } from './write.e2e.mjs';

const OUT = path.resolve(process.env.PHOTO_MASK_SHOTS ?? path.join(ROOT, 'reports', 'photo-mask'));
const FACES_DIR = path.resolve(process.env.MASK_FACES ?? path.join(process.env.USERPROFILE ?? process.env.HOME ?? '.', 'weiz-qa', 'fake-faces'));
const BASE_STORE = 'storage/v1/object/public/media/';

/** 가상 인물 그림(있으면) 또는 코드로 그린 가짜 교실 그림. 이름 · 바이트 */
async function scene(name, fallback) {
  const buffer = await readFile(path.join(FACES_DIR, name)).catch(() => null);
  if (buffer) return { name, mimeType: 'image/jpeg', buffer, real: true };
  return { name, mimeType: 'image/jpeg', buffer: await fallback(), real: false };
}

/** 가짜 그림: 바탕 + 동그라미 몇 개(얼굴 아님) — 가상 인물 그림이 없을 때 */
async function drawn(seed, { width = 1600, height = 1200 } = {}) {
  const dots = Array.from({ length: 6 }, (_, i) => `<circle cx="${200 + i * 220}" cy="${400 + ((i * seed) % 3) * 160}" r="70" fill="#${(0x305080 + seed * 0x101010 + i * 0x0a0a0a).toString(16).slice(-6)}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#e8e2d4"/><rect x="0" y="${height * 0.7}" width="${width}" height="${height * 0.3}" fill="#a07040"/>${dots}</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).withExif({ IFD0: { Make: 'FakePhone' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '37/1 23/1 0/1' } }).toBuffer();
}

/** 글자 중심 그림(포스터 흉내): 큰 제목 · 날짜 줄 · 표 — 사람 없음 */
async function posterImage() {
  const rows = Array.from({ length: 4 }, (_, i) => `<rect x="120" y="${640 + i * 110}" width="1360" height="90" fill="${i % 2 ? '#ffffff' : '#eef2f7'}" stroke="#334" stroke-width="3"/><text x="160" y="${700 + i * 110}" font-size="52" fill="#123">${['12/26 SAT 14:00', '12/27 SUN 10:00', 'ROOM 301', 'TEL 000-0000'][i]}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="100%" height="100%" fill="#fffaf0"/><rect x="80" y="80" width="1440" height="440" fill="#1d3b6a"/><text x="140" y="260" font-size="150" font-weight="700" fill="#fff">WINTER CLASS</text><text x="140" y="430" font-size="96" fill="#ffd54a">OPEN HOUSE 2026</text>${rows}</svg>`;
  return { name: 'poster.png', mimeType: 'image/png', buffer: await sharp(Buffer.from(svg)).png().toBuffer() };
}

/** 사람이 없는 사진(교구 · 실험 도구 흉내): 책상 위 도형 몇 개 */
async function stillLife() {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="100%" height="100%" fill="#d9d4c7"/><rect x="0" y="760" width="1600" height="440" fill="#8a6a44"/><rect x="380" y="520" width="260" height="300" rx="20" fill="#5b8fb9"/><circle cx="900" cy="700" r="130" fill="#c94f4f"/><polygon points="1150,820 1300,480 1450,820" fill="#4f9a62"/></svg>';
  return { name: 'still-life.jpg', mimeType: 'image/jpeg', buffer: await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer() };
}

/**
 * 얼굴 찾기 도구 흉내(가상 인물 폴더가 없는 CI 에서도 같은 결과 — PR #312 채점 −1): 찾기 그림 왼쪽 위 화소가 FACE_MARK 색이면 얼굴 하나, 아니면 없음.
 * 같이 둔 라이브러리 묶음(vision_bundle.mjs)만 바꾼다 — 모델 받기 · 조각 찾기 · 스티커 만들기는 실제 코드 그대로(mask-detect.e2e 실패 흉내와 같은 길).
 */
export const FACE_MARK = '#c828a0';
export async function fakeFaces(page) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(FACE_MARK.slice(i, i + 2), 16));
  const body = `export const FaceDetector = { async createFromOptions() { return { detect(c) {
    const x = c.getContext('2d'); if (!x || c.width < 8 || c.height < 8) return { detections: [] };
    const d = x.getImageData(2, 2, 1, 1).data;
    if (Math.abs(d[0] - ${r}) > 24 || Math.abs(d[1] - ${g}) > 24 || Math.abs(d[2] - ${b}) > 24) return { detections: [] };
    const s = Math.round(Math.min(c.width, c.height) * 0.3);
    return { detections: [{ boundingBox: { originX: Math.round(c.width / 2 - s / 2), originY: Math.round(c.height / 5), width: s, height: s }, categories: [{ score: 0.9 }] }] };
  }, close() {} }; } };`;
  await page.route('**/admin/vendor/mediapipe/*/vision_bundle.mjs', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body }));
}
/** fakeFaces 가 얼굴로 보는 사람 사진 흉내(바탕이 FACE_MARK 색) */
export async function markedPerson(width = 1600, height = 1200) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${FACE_MARK}"/><circle cx="${width / 2}" cy="${height * 0.35}" r="${height * 0.15}" fill="#f1c9a5"/><rect x="${width * 0.3}" y="${height * 0.55}" width="${width * 0.4}" height="${height * 0.45}" fill="#2f4f7f"/></svg>`;
  return { name: 'person.jpg', mimeType: 'image/jpeg', buffer: await sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer() };
}

export async function fakePhotos() {
  return {
    four: await scene('scene-01.jpg', () => drawn(1)),
    eight: await scene('scene-02.jpg', () => drawn(2)),
    side: await scene('scene-04.jpg', () => drawn(4)),
    empty: await scene('scene-11.jpg', () => drawn(11)),
    back: await scene('scene-10.jpg', () => drawn(10)),
  };
}

const sha = (b) => createHash('sha256').update(b).digest('hex');

/** 가리기 화면이 열리고 사진 · 자동 찾기가 끝날 때까지. 걸린 시간(ms, 화면이 열린 때부터 찾기 끝까지) */
export async function waitMask(page) {
  const t0 = Date.now();
  await page.waitForSelector('[data-mask-dialog] .adm-mask__panel:not([hidden]), [data-mask-error]', { timeout: 60_000 });
  await page.waitForFunction(() => !document.querySelector('[data-mask-upload]')?.textContent.includes('찾는 중'), null, { timeout: 60_000 });
  return Date.now() - t0;
}

/** 지금 열린 가리기 화면에서 확인 칸 → [이 사진 올리기](자동 스티커 확인 물음이면 [그대로 올리기]) → 화면이 닫히거나 다음 장 */
export async function confirmMask(page) {
  const before = await page.locator('[data-mask-step]').textContent().catch(() => null);
  await page.locator('[data-mask-confirm]').check();
  await page.locator('[data-mask-upload]').click();
  const ask = page.locator('[data-mask-ask]:not([hidden]) [data-mask-ask-yes]');
  if (await ask.isVisible().catch(() => false)) await ask.click();
  await page.waitForFunction(
    (b) => {
      const d = document.querySelector('[data-mask-dialog]');
      return !d || (b !== null && document.querySelector('[data-mask-step]')?.textContent !== b);
    },
    before,
    { timeout: 30_000 },
  );
}

/** 고른 n장을 모두 그대로 가리기 화면에서 확인해 올림(다른 시험이 사진을 채울 때) */
export async function passMask(page, files) {
  await page.locator('[data-photo-input]').setInputFiles(files);
  for (let i = 0; i < files.length; i += 1) {
    await waitMask(page);
    await confirmMask(page);
  }
  await page.waitForFunction((n) => document.querySelectorAll('.adm-photo[data-status="ready"]').length >= n && !document.querySelector('.adm-photo[data-status="working"]'), files.length, { timeout: 60_000 });
}

/** 사진 칸(가리기 화면) 그림 좌표 → 화면 좌표(1배 보기) */
async function stageMap(page) {
  return page.evaluate(() => {
    const st = document.querySelector('[data-mask-stage]');
    // 도구 단추를 누르면 창이 내려갈 수 있다(맨 위 그림 갈래 물음) — 사진 칸을 화면 안으로 올린 뒤 잰다
    st.scrollIntoView({ block: 'nearest' });
    const r = st.getBoundingClientRect();
    return { left: r.left, top: r.top, width: st.clientWidth, height: st.clientHeight };
  });
}

async function tap(page, pt) {
  if (page.mobile) await page.touchscreen.tap(pt.x, pt.y);
  else await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(80);
}

/** 끌기: 휴대폰 창은 손가락(CDP 터치 — pointerType touch), 컴퓨터 창은 마우스 */
async function drag(page, from, to, steps = 8) {
  if (page.mobile) {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y }] : [] });
    await touch('touchStart', from);
    for (let i = 1; i <= steps; i += 1) await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
    await touch('touchEnd', null);
    await cdp.detach();
  } else {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= steps; i += 1) await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await page.mouse.up();
  }
  await page.waitForTimeout(80);
}

/** 가리기 화면의 누르는 것이 모두 44px 이상(놓인 가림 버튼은 키보드용이라 뺀다) · 가로 넘침 없음 */
async function maskTargets(page, label, width) {
  const facts = await page.evaluate(() => {
    const dlg = document.querySelector('[data-mask-dialog]');
    const visible = (el) => el.checkVisibility() && el.getBoundingClientRect().width > 0;
    const small = [...dlg.querySelectorAll('a[href], button, select, summary, input[type=range]')]
      .filter((el) => visible(el) && !el.classList.contains('adm-mask__mark'))
      .map((el) => [el.textContent.trim().slice(0, 16) || el.getAttribute('aria-label'), el.getBoundingClientRect()])
      .filter(([, r]) => r.width < 43.5 || r.height < 43.5)
      .map(([t, r]) => `${t} ${Math.round(r.width)}x${Math.round(r.height)}`);
    const label = dlg.querySelector('[data-mask-confirm]')?.closest('label');
    if (label && visible(label) && label.getBoundingClientRect().height < 43.5) small.push('확인 칸 높이');
    return { small, doc: document.documentElement.scrollWidth, body: (() => { const b = dlg.querySelector('.adm-mask__body'); return b ? b.scrollWidth - b.clientWidth : 0; })() };
  });
  assert.deepEqual(facts.small, [], `${label}: 터치 영역 44px 미만`);
  assert.ok(facts.doc <= width, `${label}: 문서 가로 넘침 ${facts.doc}`);
  assert.ok(facts.body <= 0, `${label}: 가리기 화면 가로 넘침 ${facts.body}`);
}

/** 올라간 파일(원본 · 작은 판)을 나눠 돌려준다 */
function uploaded(log) {
  const all = [...log.files.values()];
  return { originals: all.filter((u) => !u.path.includes('.w800.')), smalls: all.filter((u) => u.path.includes('.w800.')) };
}

/** 확인 대기 화면 [공개]: 제목의 [가짜] 대괄호 확인(한 번 더 누르면 진행)은 넘긴다 */
async function publishClick(page) {
  const btn = page.locator('[data-post-actions] [data-action="publish"]');
  await btn.click();
  const err = page.locator('[data-post-error]');
  // 막힘 글은 버튼 위 상자 또는 걸린 칸 바로 아래(field-error.ts — 상자 글과 같으면 상자는 숨음)
  await page.waitForFunction(() => {
    const e = document.querySelector('[data-post-error]');
    return (e && !e.hidden) || document.querySelector('[data-field-error]') || location.hash === '';
  });
  if ((await err.count()) && /대괄호 글자가 있습니다/.test((await err.textContent()) ?? '')) await btn.click();
}

/** 지금 보이는 막힘 글(버튼 위 상자 · 칸 아래 글) */
const errorsNow = (page) =>
  page.evaluate(() => [...document.querySelectorAll('[data-post-error], [data-field-error]')].filter((e) => !e.hidden && e.textContent.trim()).map((e) => e.textContent.trim()).join(' / '));
const PHOTO_GATE_OLD = (n) => `이 글의 사진 ${n}장은 얼굴 가리기를 거치지 않았습니다. 확인 요청 · 공개하려면 그 사진을 [빼기]로 빼고 원본을 [사진 고르기]로 다시 올려 가리기를 거쳐 주세요.`;

/** 사진 칸 기록 배지(사진 차례대로) */
const badges = (page) => page.locator('.adm-photo[data-status="ready"] [data-photo-badge]').allTextContents();

export async function photoMaskScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });
  const fx = await fakePhotos();
  const shot = async (page, name) => {
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(OUT, name) });
  };
  const speed = [];

  for (const width of [360, 1280]) {
    await scenario(`${width}px 수업 살펴보기: 여러 장 → 장마다 가리기(자동 찾기 · 손으로 고치기 · 건너뛰기 · 교재 한 줄) → 가린 그림만 올림 · 작은 판 · 기록 → 순서 · 빼기 · 3장 관문 → 확인 요청`, async () => {
      const page = await newPage(width, { height: width < 1024 ? 740 : 800 });
      page.mobile = width < 1024;
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${base}/admin/write/?from=story`);
      await page.locator('[data-template="class_look"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      // 사진 칸이 있고, 가리기 도움말 · 서식 줄 [사진]이 있다(PHOTO_WAIT 없음)
      assert.equal(await page.locator('[data-photo-wait]').count(), 0);
      assert.equal(await page.locator('[data-photos-help="masked"]').count(), 1);
      assert.equal(await page.locator('[data-write-step="info"] [data-format="photo"]').count(), 1);
      assert.equal(await page.locator('[data-ai-image-panel]').count(), 0, '가리는 글에는 AI 대표 이미지 없음');
      await page.getByLabel('제목').fill('[가짜] 가리기 시험 수업');
      await page.locator('[data-fact-input="lesson"]').fill('[가짜] 지렛대의 원리를 실험으로 익힌 수업');
      await page.locator('[data-write-step] [data-field="body"]').fill('가짜 시험 본문입니다.');

      // 네 장을 한 번에: 사람 4명 · 사람 8명(건너뜀) · 사람 없는 교실 · 옆얼굴
      const picked = [fx.four, fx.eight, fx.empty, fx.side];
      const requestsBefore = log.length;
      await page.locator('[data-photo-input]').setInputFiles(picked);

      // 1장째: 자동 찾기 → 스티커 미리 놓임 → 네모 하나 더(이름 칸 흉내, 가운데) → 확인 → 올림
      const t1 = await waitMask(page);
      speed.push({ width, photo: picked[0].name, real: picked[0].real, ms: t1, first: true });
      assert.equal(await page.locator('[data-mask-step]').textContent(), '4장 중 1번째');
      assert.equal(await page.locator('[data-mask-close]').textContent(), '그만두기');
      assert.equal(await page.locator('[data-mask-skip]').textContent(), '이 사진 건너뛰기');
      const auto1 = await page.locator('[data-mark-id]').count();
      if (picked[0].real) assert.ok(auto1 >= 2, `자동 찾기가 얼굴을 거의 못 찾음(${auto1})`);
      // 가리기 화면을 여는 동안 · 가리는 동안 보관함에 아무것도 가지 않는다(원본이 나가지 않음)
      assert.equal(log.slice(requestsBefore).filter((l) => l.table === 'storage').length, 0, '가리기 전 올림');
      await shot(page, `1-mask-auto-${width}.png`);
      await maskTargets(page, `가리기 화면 ${width}`, width);
      await page.locator('[data-mask-tool="rect"]').click();
      // 도구 단추를 누르면 창이 내려갈 수 있다(맨 위 그림 갈래 물음) — 사진 칸 자리는 누른 뒤에 잰다
      await page.locator('[data-mask-stage]').scrollIntoViewIfNeeded();
      const box = await stageMap(page);
      await tap(page, { x: box.left + box.width / 2, y: box.top + box.height / 2 });
      assert.equal(await page.locator('[data-mark-id]').count(), auto1 + 1);
      await shot(page, `2-mask-edited-${width}.png`);
      await confirmMask(page);

      // 2장째: 건너뛰기(가린 곳이 없으면 묻지 않음)
      const t2 = await waitMask(page);
      speed.push({ width, photo: picked[1].name, real: picked[1].real, ms: t2 });
      assert.equal(await page.locator('[data-mask-step]').textContent(), '4장 중 2번째');
      if ((await page.locator('[data-mark-id]').count()) > 0) {
        await page.locator('[data-mask-skip]').click();
        await page.locator('[data-mask-ask]:not([hidden])').waitFor();
        assert.match(await page.locator('[data-mask-ask] p').textContent(), /다음 사진으로 넘어가겠습니까/);
        await shot(page, `3-mask-skip-ask-${width}.png`);
        await page.locator('[data-mask-ask-yes]').click();
      } else {
        await page.locator('[data-mask-skip]').click();
      }

      // 3장째: 사람 없는 교실 — 확인 문구는 "얼굴과 이름이 없습니다". 공책 한 줄은 학습노트 · 우수일기 글에서만이라 수업 살펴보기에는 없다(flow-fix-f 나)
      const t3 = await waitMask(page);
      speed.push({ width, photo: picked[2].name, real: picked[2].real, ms: t3 });
      assert.equal(await page.locator('[data-mask-step]').textContent(), '4장 중 3번째');
      const auto3 = await page.locator('[data-mark-id]').count();
      assert.equal(await page.locator('[data-mask-notebook]').isVisible(), false, '수업 살펴보기 글에 공책 한 줄');
      if (auto3 === 0) {
        assert.match(await page.locator('label[for] [data-mask-confirm] ~ span, .adm-mask__confirm .adm-check span').first().textContent(), /이 사진에는 사람 얼굴과 이름이 없습니다/);
        await shot(page, `4-mask-notebook-${width}.png`);
      }
      await confirmMask(page);

      // 4장째: 옆얼굴 — 자동 스티커 확인 물음 → 그대로 올리기
      const t4 = await waitMask(page);
      speed.push({ width, photo: picked[3].name, real: picked[3].real, ms: t4 });
      assert.equal(await page.locator('[data-mask-step]').textContent(), '4장 중 4번째');
      if ((await page.locator('[data-mark-id]').count()) === 0) {
        // 못 찾았으면 손으로 하나(얼굴 도구)
        await page.locator('[data-mask-tool="face"]').click();
        const b4 = await stageMap(page);
        await tap(page, { x: b4.left + b4.width * 0.3, y: b4.top + b4.height * 0.4 });
      } else {
        assert.equal(await page.locator('[data-mask-notebook]').isVisible(), false, '수업 살펴보기 글에 공책 한 줄');
      }
      await confirmMask(page);
      await page.locator('[data-mask-dialog]').waitFor({ state: 'detached' });
      await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 3 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 60_000 });

      // 올라간 파일: 원본 3 + 작은 판 3. 어느 것도 고른 원본 바이트가 아니고, EXIF 없음, 1600px · 800px
      const { originals, smalls } = uploaded(log);
      assert.equal(originals.length, 3);
      assert.equal(smalls.length, 3);
      const sources = new Set(picked.map((p) => sha(p.buffer)));
      for (const up of [...originals, ...smalls]) {
        assert.equal(sources.has(sha(up.bytes)), false, '원본 파일이 그대로 올라감');
        const md = await sharp(up.bytes).metadata();
        assert.equal(Boolean(md.exif), false, 'EXIF 가 남음');
        assert.equal(Math.max(md.width, md.height), up.path.includes('.w800.') ? 800 : 1600, up.path);
        assert.match(up.path, /^songdo\/posts\/\d{4}\/[0-9a-f-]{36}(\.w800)?\.(webp|jpg)$/, up.path);
      }
      // 화소째 새김: 1장째 가운데 네모 자리 = 진회색 한 덩어리, 원본 같은 자리는 그렇지 않음
      // 올리기는 가린 차례대로 한 장씩(보관함 기록 순서) — 첫 원본 = 1장째
      const firstUp = originals[0];
      const center = async (bytes) => {
        const { data, info } = await sharp(bytes).resize(1600, 1200, { fit: 'fill' }).removeAlpha().extract({ left: 780, top: 580, width: 40, height: 40 }).raw().toBuffer({ resolveWithObject: true });
        let sum = [0, 0, 0];
        let spread = 0;
        for (let i = 0; i < data.length; i += 3) for (let c = 0; c < 3; c += 1) sum[c] += data[i + c];
        const n = data.length / 3;
        const mean = sum.map((v) => v / n);
        for (let i = 0; i < data.length; i += 3) for (let c = 0; c < 3; c += 1) spread = Math.max(spread, Math.abs(data[i + c] - mean[c]));
        return { mean, spread, info };
      };
      const masked = await center(firstUp.bytes);
      const orig = await center(picked[0].buffer);
      assert.ok(masked.spread <= 12, `가운데 네모 자리가 한 덩어리가 아님(흩어짐 ${masked.spread})`);
      // 네모 색 #3A3F47(stickers.ts STICKER_COLORS.box)과 압축 오차 안
      assert.ok([58, 63, 71].every((v, i) => Math.abs(masked.mean[i] - v) <= 10), `가운데 네모 자리 색이 진회색이 아님 ${masked.mean.map(Math.round)}`);
      assert.ok(Math.abs(masked.mean[0] - orig.mean[0]) + Math.abs(masked.mean[1] - orig.mean[1]) + Math.abs(masked.mean[2] - orig.mean[2]) > 20 || orig.spread > 20, '원본과 같은 화소');
      // 작은 판(800px)도 가린 그림에서 만든다: 같은 자리가 같은 진회색(PR #159 채점 D-b — 가리기 전 원본으로 만들면 여기서 떨어진다)
      const firstSmall = smalls.find((u) => u.path === firstUp.path.replace(/\.(webp|jpg)$/, '.w800.$1'));
      assert.ok(firstSmall, '1장째 작은 판이 없음');
      const smallMasked = await center(firstSmall.bytes);
      assert.ok([58, 63, 71].every((v, i) => Math.abs(smallMasked.mean[i] - v) <= 12), `작은 판 가운데 네모 자리 색이 진회색이 아님 ${smallMasked.mean.map(Math.round)}`);

      // 사진 칸: 기록 배지 · 가린 곳 없음은 금색 표시
      const b = await badges(page);
      assert.equal(b.length, 3);
      assert.match(b[0], /^(얼굴 \d+ · )?이름 1( · 자동 \d+)?$/);
      if (auto3 === 0) assert.equal(b[1], '가린 곳 없음 — 올린 관리자 확인');
      assert.equal(await page.locator('.adm-photo[data-photo-check="none"]').count(), auto3 === 0 ? 1 : 0);
      await page.locator('[data-photos]').scrollIntoViewIfNeeded();
      await shot(page, `5-photos-${width}.png`);
      await checkScreen(page, `사진 칸 ${width}`, width);

      // 순서: 3번째(옆얼굴)를 앞으로, 1번째 빼기 → 2장(3장 관문에 걸림)
      await page.getByRole('button', { name: '3번 사진 위로' }).click();
      const after = await badges(page);
      assert.deepEqual(after, [b[0], b[2], b[1]]);
      await page.locator('.adm-photo[data-status="ready"]').nth(0).locator('[data-remove]').click();
      assert.equal(await page.locator('.adm-photo[data-status="ready"]').count(), 2);
      // 대표: 가린 사진 [대표로]
      await page.locator('.adm-photo[data-status="ready"]').nth(0).locator('[data-cover]').click();

      // 확인 요청 걸음으로 → 사진 수 관문(만들기 걸음은 [다음]으로 지난다 — 화면 P5)
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="request"]').waitFor();
      await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
      assert.equal(await page.locator('[data-write-problem]').textContent(), '사진을 3장 이상 올려 주세요. 지금 2장입니다.');
      await page.locator('[data-post-actions] button', { hasText: '확인 요청' }).click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.match(await page.locator('[data-post-error]').textContent(), /사진을 3장 이상 올려 주세요/);
      assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('adm-file-btn') || document.activeElement?.closest('[data-photos]') !== null), true, '사진 칸으로 초점');
      assert.equal(log.filter((l) => l.table === 'posts' && (l.method === 'POST' || l.method === 'PATCH')).length, 0);

      // 한 장 더(뒷모습) → 3장 → 확인 요청
      await passMask(page, [fx.back]);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="request"]').waitFor();
      await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
      assert.equal(await page.locator('[data-write-problem]').count(), 0, '검사 문제');
      await shot(page, `6-request-${width}.png`);
      await request(page);
      const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
      assert.equal(post.status, 'pending');
      assert.equal(post.images.length, 3);
      assert.deepEqual(post.template_data.photo_checks.map((c) => c.url), post.images.map((i) => i.url), '기록이 사진 차례대로');
      for (const c of post.template_data.photo_checks) assert.deepEqual(Object.keys(c).sort(), ['auto', 'boxes', 'faces', 'none', 'url']);
      assert.ok(post.images.every((i) => i.thumb === i.url.replace(/\.(webp|jpg)$/, '.w800.$1')), '사진마다 작은 판 주소');
      assert.equal(post.cover_url, post.images[0].url);
      assert.equal(post.template_data.lesson, '[가짜] 지렛대의 원리를 실험으로 익힌 수업');
      // 뺀 사진은 저장 뒤 원본 · 작은 판 모두 지움, 건너뛴 사진은 아예 올라가지 않았다
      assert.equal(uploaded(log).originals.length, 4);
      const removed = log.filter((l) => l.table === 'storage' && l.method === 'DELETE');
      assert.equal(removed.length, 2);
    });
  }

  await scenario('가리기를 거치지 않은 사진이 섞인 글: 확인 요청 막힘 · 그 사진 칸으로 초점 → 빼고 다시 올리면 통과', async () => {
    const page = await newPage(390);
    page.mobile = true;
    const BASE = `https://fake.supabase.co/${BASE_STORE}songdo/posts/2026/`;
    const u = (i) => `${BASE}${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}.webp`;
    const row = {
      id: 771,
      type: 'story',
      center_id: 'songdo',
      category: '학습노트 및 우수일기',
      title: '[가짜] 기록 없는 사진이 섞인 학습노트',
      status: 'draft',
      template: 'study_note',
      template_data: { strength: '[가짜] 색을 나눠 정리했습니다', photo_checks: [{ url: u(1), faces: 0, boxes: 2, auto: 0, none: false }] },
      images: [{ url: u(1), alt: '' }, { url: u(2), alt: '' }],
      body: '가짜 본문',
      cover_url: null,
      attachments: [],
      pinned: false,
      consent_confirmed: false,
      published_at: null,
      updated_at: '2026-12-16T00:00:00Z',
    };
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [row] } });
    await page.goto(`${base}/admin/write/?id=771`);
    await page.locator('[data-write-step="info"]').waitFor();
    assert.deepEqual(await badges(page), ['이름 2', '가리기 안 거침']);
    assert.equal(await page.locator('.adm-photo[data-photo-check="missing"] [data-cover]').count(), 0, '가리지 않은 사진은 대표로 못 고름');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    assert.match(await page.locator('[data-write-problem]').textContent(), /^가리기를 거치지 않은 사진이 있습니다\(\[이미지 2\]\)/);
    await page.locator('[data-post-actions] button', { hasText: '확인 요청' }).click();
    await page.locator('[data-write-step="info"]').waitFor();
    const focused = await page.evaluate(() => ({ remove: document.activeElement?.hasAttribute('data-remove'), check: document.activeElement?.closest('.adm-photo')?.getAttribute('data-photo-check') }));
    assert.deepEqual(focused, { remove: true, check: 'missing' }, '걸린 사진의 [빼기]에 초점');
    await shot(page, '7-unchecked-blocked-390.png');
    assert.equal(log.filter((l) => l.table === 'posts' && l.method === 'PATCH').length, 0);
    await page.locator('.adm-photo[data-photo-check="missing"] [data-remove]').click();
    await passMask(page, [fx.empty]);
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    assert.equal(await page.locator('[data-write-problem]').count(), 0);
    await request(page);
    const patch = log.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1).body;
    assert.equal(patch.images.length, 2);
    assert.deepEqual(patch.template_data.photo_checks.map((c) => c.url), patch.images.map((i) => i.url));
    assert.equal(patch.template_data.strength, '[가짜] 색을 나눠 정리했습니다');
  });

  for (const width of [360, 1280]) {
    await scenario(`${width}px 원장님 확인 화면: 사진마다 작은 그림 + 기록 배지(가린 곳 없음 먼저) · 확인 칸 없이 공개 막힘 → 공개`, async () => {
      const page = await newPage(width, { height: width < 1024 ? 740 : 800 });
      const BASE = `https://fake.supabase.co/${BASE_STORE}songdo/posts/2026/`;
      const u = (i, small = false) => `${BASE}${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}${small ? '.w800' : ''}.webp`;
      const checks = [
        { url: u(1), faces: 3, boxes: 1, auto: 2, none: false },
        { url: u(2), faces: 0, boxes: 0, auto: 0, none: true },
        { url: u(3), faces: 5, boxes: 0, auto: 5, none: false },
      ];
      const row = {
        id: 772,
        type: 'story',
        center_id: 'songdo',
        category: '수업 살펴보기',
        title: '[가짜] 확인 대기 수업 살펴보기',
        status: 'pending',
        template: 'class_look',
        template_data: { lesson: '[가짜] 비율을 그림으로 익힌 수업', photo_checks: checks },
        images: [1, 2, 3].map((i) => ({ url: u(i), alt: '', width: 1600, height: 1200, thumb: u(i, true) })),
        body: '[이미지 1 2]\n가짜 본문입니다.',
        cover_url: u(1),
        attachments: [],
        pinned: false,
        consent_confirmed: false,
        published_at: null,
        requested_at: '2026-12-16T01:00:00Z',
        updated_at: '2026-12-16T01:00:00Z',
      };
      const tiny = await sharp({ create: { width: 160, height: 120, channels: 3, background: '#7a8899' } }).webp().toBuffer();
      await page.route((url) => url.href.startsWith('https://fake.supabase.co/'), (r) => r.fulfill({ status: 200, contentType: 'image/webp', body: tiny }));
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: [row], post_sources: [] } });
      await page.goto(`${base}/admin/review/#post-772`);
      const sec = page.locator('[data-review-photos]');
      await sec.waitFor();
      const items = sec.locator('[data-photo-review]');
      assert.deepEqual(await items.evaluateAll((els) => els.map((e) => [e.getAttribute('data-photo-n'), e.getAttribute('data-photo-review')])), [
        ['2', 'none'],
        ['1', 'masked'],
        ['3', 'masked'],
      ]);
      assert.deepEqual(await sec.locator('[data-photo-badge]').allTextContents(), ['가린 곳 없음 — 올린 관리자 확인', '얼굴 3 · 이름 1 · 자동 2', '얼굴 5 · 자동 5']);
      // 360 에서 한 줄 2장(그림 폭이 칸의 절반 가까이)
      const w = await sec.locator('[data-photo-open]').first().evaluate((e) => [e.getBoundingClientRect().width, e.closest('ul').getBoundingClientRect().width]);
      assert.ok(w[0] >= w[1] * 0.4, `확인 화면 그림이 작음 ${w}`);
      assert.equal(await sec.locator('img').first().getAttribute('src'), u(2, true), '작은 판으로 보임');
      await sec.scrollIntoViewIfNeeded();
      await shot(page, `8-review-${width}.png`);
      await checkScreen(page, `원장님 확인 사진 ${width}`, width);
      await publishClick(page);
      // "가린 곳 없음" 사진은 한 번 열어 봐야 한다 — 그 사진으로 초점 + 안내
      await page.waitForTimeout(300);
      assert.match(await errorsNow(page), /"가린 곳 없음" 사진은 한 번 크게 열어 봐야 공개할 수 있습니다: \[이미지 2\]/);
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-photo-open')), '2', '열지 않은 사진으로 초점');
      await page.locator('[data-photo-open="2"]').click();
      await page.locator('[data-photo-big][open]').waitFor();
      assert.equal(await page.locator('[data-photo-big] img').getAttribute('src'), u(2), '크게 보기는 원본(가린 뒤)');
      await shot(page, `8c-review-big-${width}.png`);
      await page.locator('[data-photo-big-close]').click();
      await publishClick(page);
      // 칸 바로 아래 글(field-error.ts) — 상자 글과 같으면 상자는 숨는다
      await page.getByText('공개하려면 확인이 필요합니다: 사진의 얼굴과 이름이 모두 가려진 것을 보았습니다').first().waitFor();
      await shot(page, `8b-review-blocked-${width}.png`);
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-photo-seen')), true, '확인 칸으로 초점');
      assert.equal(log.filter((l) => l.method === 'PATCH').length, 0);
      await page.locator('[data-photo-seen]').check();
      await publishClick(page);
      await page.waitForFunction(() => location.hash === '');
      const patch = log.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1).body;
      assert.equal(patch.status, 'published');
    });
  }

  await scenario('원장님 확인 화면: 가리기를 거치지 않은 사진이 섞인 글은 확인 칸을 눌러도 공개 막힘', async () => {
    const page = await newPage(390);
    const BASE = `https://fake.supabase.co/${BASE_STORE}songdo/posts/2026/`;
    const row = {
      id: 773,
      type: 'story',
      center_id: 'songdo',
      category: '센터 이모저모',
      title: '[가짜] 기록 없는 사진 이모저모',
      status: 'pending',
      template: null,
      template_data: null,
      images: [{ url: `${BASE}00000001-aaaa-4bbb-8ccc-000000000001.webp`, alt: '' }],
      body: '가짜 본문',
      cover_url: null,
      attachments: [],
      pinned: false,
      consent_confirmed: false,
      published_at: null,
      requested_at: '2026-12-16T01:00:00Z',
      updated_at: '2026-12-16T01:00:00Z',
    };
    await page.route((url) => url.href.startsWith('https://fake.supabase.co/'), (r) => r.fulfill({ status: 404, body: '' }));
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [row], post_sources: [] } });
    await page.goto(`${base}/admin/review/#post-773`);
    await page.locator('[data-review-photos]').waitFor();
    assert.deepEqual(await page.locator('[data-review-photos] [data-photo-badge]').allTextContents(), ['가리기 안 거침']);
    await page.locator('[data-photo-seen]').check();
    await publishClick(page);
    await page.locator('[data-post-error]').getByText('가리기를 거치지 않은 사진이 있습니다([이미지 1])', { exact: false }).waitFor();
    assert.equal(log.filter((l) => l.method === 'PATCH').length, 0);
  });

  await scenario('직접 쓰기(센터 이야기, 틀 없음): 가리기 거쳐 올림 · 대표 따로 올리기 없음 · 기록 저장 / 공지사항 직접 쓰기도 가리기를 거침', async () => {
    const page = await newPage(390);
    page.mobile = true;
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/stories/#new`);
    await page.getByLabel('제목').fill('[가짜] 센터 이모저모 사진');
    await page.getByLabel('분류').selectOption('센터 이모저모');
    await page.getByLabel('본문', { exact: true }).fill('가짜 본문');
    assert.equal(await page.getByText('대표 이미지 따로 올리기').count(), 0);
    await page.locator('[data-photo-input]').setInputFiles([fx.four]);
    await waitMask(page);
    assert.equal(await page.locator('[data-mask-step]').count(), 0, '한 장이면 몇 장 중 표시 없음');
    assert.equal(await page.locator('[data-mask-close]').textContent(), '닫기');
    await confirmMask(page);
    await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 1 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 60_000 });
    await page.getByRole('button', { name: '확인 요청', exact: true }).click();
    await page.getByText('총괄 관리자에게 확인을 요청했습니다').first().waitFor();
    const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
    assert.equal(post.template_data.photo_checks.length, 1);
    assert.equal(post.template_data.photo_checks[0].url, post.images[0].url);
    assert.ok(post.images[0].thumb?.endsWith('.w800.webp') || post.images[0].thumb?.endsWith('.w800.jpg'));

    // 공지사항 직접 쓰기도 가리기 화면을 거친다(원장님 요구 2026-12-22) — 가리기 전에는 아무것도 올라가지 않고, 대표 따로 올리기도 없다
    const notice = await newPage(390);
    const nlog = await mock(notice, ref, { admin: MANAGER, tables: { posts: [] } });
    await notice.goto(`${base}/admin/notices/#new`);
    assert.equal(await notice.getByText('대표 이미지 따로 올리기').count(), 0);
    await notice.locator('[data-photo-input]').setInputFiles([fx.empty]);
    await waitMask(notice);
    assert.equal(nlog.filter((l) => l.table === 'storage').length, 0, '가리기 전 올림');
    await confirmMask(notice);
    await notice.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 1 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 60_000 });
    assert.equal(await notice.locator('[data-photo-badge]').count(), 1);
    assert.ok([...nlog.files.keys()].length >= 1);
  });

  for (const width of [360, 1280]) {
    await scenario(`${width}px 공책 안내 한 줄: 학습노트 · 우수일기 글에서만(얼굴 수와 관계없이) · 다른 분류로 바꾸면 없음 · 확인 칸 관문은 그대로 · 원본은 나가지 않음`, async () => {
      const page = await newPage(width, { height: width < 1024 ? 740 : 800 });
      page.mobile = width < 1024;
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      const storage = () => log.filter((l) => l.table === 'storage').length;
      await page.goto(`${base}/admin/stories/#new`);
      await page.getByLabel('제목').fill('[가짜] 공책 사진');
      await page.getByLabel('분류').selectOption('학습노트 및 우수일기');
      await page.getByLabel('본문', { exact: true }).fill('가짜 본문');
      const picked = [fx.empty, fx.four];
      await page.locator('[data-photo-input]').setInputFiles(picked);
      for (let i = 0; i < picked.length; i += 1) {
        await waitMask(page);
        const note = page.locator('[data-mask-notebook]');
        assert.equal(await note.isVisible(), true, `학습노트 글 ${i + 1}장째(얼굴 ${await page.locator('[data-mark-id]').count()}곳)에 공책 한 줄이 없음`);
        assert.equal((await note.textContent()).trim(), NOTEBOOK_ASK);
        // 확인 칸 관문 그대로: 표시 없이 올리기 → 막힘(까닭 · 확인 칸 초점) · 보관함에 아무것도 가지 않음
        const before = storage();
        assert.equal(await page.locator('[data-mask-confirm]').isChecked(), false, '확인 칸이 미리 표시됨');
        // aria-disabled 단추라 force(누르면 관문이 까닭을 알린다 — 화면의 실제 동작)
        await page.locator('[data-mask-upload]').click({ force: true });
        await page.locator('[data-mask-msg]', { hasText: NEED_CONFIRM }).waitFor();
        assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-mask-confirm')), true, '확인 칸으로 초점이 가지 않음');
        assert.equal(await page.locator('[data-mask-dialog]').count(), 1, '확인 없이 가리기 화면이 닫힘');
        assert.equal(storage(), before, '확인 없이 보관함에 올림');
        if (i === 0) {
          await checkScreen(page, `공책 한 줄 ${width}`, width);
          await shot(page, `9-mask-notebook-${width}.png`);
        }
        await confirmMask(page);
      }
      await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 2 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 60_000 });
      // 올라간 파일은 어느 것도 고른 원본 바이트가 아니다
      const sources = new Set(picked.map((x) => sha(x.buffer)));
      const { originals, smalls } = uploaded(log);
      assert.equal(originals.length, 2);
      for (const up of [...originals, ...smalls]) assert.equal(sources.has(sha(up.bytes)), false, '원본 파일이 그대로 올라감');
      // 분류를 바꾸면(센터 이모저모) 다음 가리기 창에는 공책 한 줄이 없다 — 확인 칸 관문은 같다
      await page.getByLabel('분류').selectOption('센터 이모저모');
      await page.locator('[data-photo-input]').setInputFiles([fx.side]);
      await waitMask(page);
      assert.equal(await page.locator('[data-mask-notebook]').isVisible(), false, '센터 이모저모 글에 공책 한 줄');
      const before = storage();
      // aria-disabled 단추라 force(누르면 관문이 까닭을 알린다 — 화면의 실제 동작)
      await page.locator('[data-mask-upload]').click({ force: true });
      await page.locator('[data-mask-msg]', { hasText: NEED_CONFIRM }).waitFor();
      assert.equal(storage(), before, '확인 없이 보관함에 올림');
      if (width === 360) await shot(page, '9-mask-no-notebook-360.png');
      await confirmMask(page);
    });
  }

  await scenario('공책 안내 한 줄: 글 만들기 학습노트 틀에서도 보임(틀로 정함)', async () => {
    const page = await newPage(360);
    page.mobile = true;
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=story`);
    await page.locator('[data-template="study_note"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.locator('[data-photo-input]').setInputFiles([fx.four]);
    await waitMask(page);
    assert.equal(await page.locator('[data-mask-notebook]').isVisible(), true, '학습노트 틀 글에 공책 한 줄이 없음');
    await confirmMask(page);
  });

  await scenario('휴대폰 흉내(360 · 터치): 손가락으로 놓기 · 옮기기 · 크기 · 빼기 · 더하기 · 그만두기(남은 장 모두), 44px', async () => {
    const page = await newPage(360, { height: 740 });
    page.mobile = true;
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/stories/#new`);
    await page.locator('[data-photo-input]').setInputFiles([fx.empty, fx.four]);
    await waitMask(page);
    // 확인 칸 · [이 사진 올리기]는 굴리지 않아도 화면 안에 있고 사진 칸을 덮지 않는다(PR #159 채점 B-a)
    const footFacts = await page.evaluate(() => {
      const r = (sel) => document.querySelector(sel).getBoundingClientRect();
      const stage = r('[data-mask-stage]');
      const check = document.querySelector('[data-mask-confirm]').closest('label').getBoundingClientRect();
      const up = r('[data-mask-upload]');
      return { vh: innerHeight, stageBottom: stage.bottom, checkTop: check.top, checkBottom: check.bottom, upBottom: up.bottom, scrolled: document.querySelector('.adm-mask__body').scrollTop };
    });
    assert.equal(footFacts.scrolled, 0);
    assert.ok(footFacts.upBottom <= footFacts.vh && footFacts.checkBottom <= footFacts.vh, `확인 칸 · 올리기가 화면 밖 ${JSON.stringify(footFacts)}`);
    assert.ok(footFacts.checkTop >= footFacts.stageBottom, `확인 칸이 사진 칸을 덮음 ${JSON.stringify(footFacts)}`);
    await shot(page, '9a-touch-foot-360.png');
    // 가린 곳 0 인 장에서 [그만두기]: 남은 장이 있으면 한 번 묻는다(B-b) — [계속 가리기]로 돌아감
    await page.locator('[data-mask-close]').click();
    await page.locator('[data-mask-ask]:not([hidden])').waitFor();
    assert.match(await page.locator('[data-mask-ask] p').textContent(), /^이 사진과 남은 사진 1장은 올라가지 않습니다/);
    await page.locator('[data-mask-ask-no]').click();
    assert.equal(await page.locator('[data-mask-dialog]').count(), 1);
    await page.locator('[data-mask-tool="face"]').click();
    const box = await stageMap(page);
    const at = { x: box.left + box.width * 0.35, y: box.top + box.height * 0.45 };
    // 놓기(손가락)
    await tap(page, at);
    assert.equal(await page.locator('[data-mark-id]').count(), 1);
    const before = await page.locator('[data-mark-id]').first().boundingBox();
    // 옮기기(손가락 끌기)
    await drag(page, { x: before.x + before.width / 2, y: before.y + before.height / 2 }, { x: before.x + before.width / 2 + 60, y: before.y + before.height / 2 + 20 });
    const moved = await page.locator('[data-mark-id]').first().boundingBox();
    assert.ok(moved.x - before.x > 40, `옮겨지지 않음 ${before.x} → ${moved.x}`);
    // 크기(막대)
    const range = page.locator('[data-mask-size]');
    const rb = await range.boundingBox();
    assert.ok(rb.height >= 43.5, `크기 막대 높이 ${rb.height}`);
    await range.fill(String(Number(await range.inputValue()) + 8));
    const bigger = await page.locator('[data-mark-id]').first().boundingBox();
    assert.ok(bigger.width > moved.width, `크기가 커지지 않음 ${moved.width} → ${bigger.width}`);
    // 하나 더 놓고 고른 것 빼기
    await tap(page, { x: box.left + box.width * 0.75, y: box.top + box.height * 0.3 });
    assert.equal(await page.locator('[data-mark-id]').count(), 2);
    await page.locator('[data-mask-remove]').click();
    assert.equal(await page.locator('[data-mark-id]').count(), 1);
    await maskTargets(page, '휴대폰 가리기 화면', 360);
    await shot(page, '9-touch-360.png');
    // 그만두기: 가린 것이 있으면 묻고, 남은 장도 올리지 않는다
    await page.locator('[data-mask-close]').click();
    await page.locator('[data-mask-ask]:not([hidden])').waitFor();
    assert.match(await page.locator('[data-mask-ask] p').textContent(), /남은 사진은 올라가지 않습니다/);
    await page.locator('[data-mask-ask-yes]').click();
    await page.locator('[data-mask-dialog]').waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-mask-dialog]').count(), 0, '그만둔 뒤 다음 장이 열림');
    assert.equal(await page.locator('.adm-photo').count(), 0);
    assert.equal(log.filter((l) => l.table === 'storage').length, 0, '그만둔 사진이 올라감');
  });

  // ── PR #159 재작업 ─────────────────────────────────────────────
  const STORE = 'https://fake.supabase.co/storage/v1/object/public/media/';
  const pu = (i) => `${STORE}songdo/posts/2026/${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}.webp`;
  // W-HUB 그림은 이 사이트 Supabase 보관함 주소여야 한다(template-gate.ts storageMediaPath — 빌드의 PUBLIC_SUPABASE_URL origin)
  const examKey = `songdo/exams/${'b'.repeat(64)}.png`;
  const examUrl = `${supabaseOrigin()}/${BASE_STORE}${examKey}`;
  const storyRow = (o) => ({ id: 780, type: 'story', center_id: 'songdo', category: '센터 이모저모', title: '[가짜] 재작업 시험 글', status: 'draft', template: null, template_data: null, images: [], body: '가짜 본문', cover_url: null, attachments: [], pinned: false, consent_confirmed: false, published_at: null, updated_at: '2026-12-16T00:00:00Z', author_id: MANAGER.id, requested_by: null, ...o });
  const tinyImg = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#7a8899' } }).webp().toBuffer();
  const fakeStore = (page) => page.route((url) => url.href.startsWith('https://fake.supabase.co/'), (r) => r.fulfill({ status: 200, contentType: 'image/webp', body: tinyImg }));
  /** W-HUB 시험의 mock: 보관함 공개 주소 읽기에 W-HUB 그림 파일을 둔다(작은 그림이 깨지지 않게) */
  const whubMock = async (page, opts) => {
    const log = await mock(page, ref, opts);
    log.files.set(examKey, { path: examKey, type: 'image/webp', bytes: tinyImg });
    return log;
  };

  await scenario('글쓰기 화면(#edit-) 확인 요청: 기록 없는 사진 막힘 · [빼기] 초점 · 맨 위 안내 · 첨부 도움말 / 대표 관문은 대표 칸으로 초점', async () => {
    const page = await newPage(390);
    await fakeStore(page);
    const row = storyRow({ images: [{ url: pu(1), alt: '' }, { url: pu(2), alt: '' }], template_data: { photo_checks: [{ url: pu(1), faces: 1, boxes: 0, auto: 1, none: false }] } });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [row] } });
    await page.goto(`${base}/admin/stories/#edit-780`);
    await page.locator('[data-photos]').waitFor();
    assert.deepEqual(await page.locator('[data-unmasked-note]').allTextContents(), [PHOTO_GATE_OLD(1)]);
    assert.equal(await page.locator('[data-attach-help]').textContent(), '첨부 파일에 학생 얼굴 · 이름이 보이면 올리지 마세요.');
    await page.getByRole('button', { name: '확인 요청', exact: true }).click();
    await page.getByText('가리기를 거치지 않은 사진이 있습니다([이미지 2])', { exact: false }).first().waitFor();
    const focus = await page.evaluate(() => ({ remove: document.activeElement?.hasAttribute('data-remove'), check: document.activeElement?.closest('.adm-photo')?.getAttribute('data-photo-check') }));
    assert.deepEqual(focus, { remove: true, check: 'missing' });
    assert.equal(log.filter((l) => l.table === 'posts' && l.method === 'PATCH').length, 0, '기록 없는 사진인데 저장됨');
    await shot(page, '10-posts-edit-unchecked-390.png');

    // 대표 이미지가 가리지 않은 그림(옛 글의 따로 올린 대표) → 초점은 대표 이미지 칸(B-d)
    const p2 = await newPage(390);
    await fakeStore(p2);
    const row2 = storyRow({ id: 781, images: [{ url: pu(1), alt: '' }], cover_url: pu(9), template_data: { photo_checks: [{ url: pu(1), faces: 1, boxes: 0, auto: 1, none: false }] } });
    const log2 = await mock(p2, ref, { admin: MANAGER, tables: { posts: [row2] } });
    await p2.goto(`${base}/admin/stories/#edit-781`);
    await p2.getByRole('button', { name: '확인 요청', exact: true }).click();
    await p2.getByText('대표 이미지가 가리기를 거친 사진이 아닙니다', { exact: false }).first().waitFor();
    assert.equal(await p2.evaluate(() => Boolean(document.activeElement?.closest('[data-cover-box]'))), true, '대표 이미지 칸으로 초점');
    assert.equal(log2.filter((l) => l.table === 'posts' && l.method === 'PATCH').length, 0);
  });

  await scenario('X1 본문 그림 줄: 글 만들기 · 글쓰기 화면에서 막힘(그 줄 고름) · 확인 화면에 띄우고 공개 막힘', async () => {
    // 글쓰기 화면(틀 없음): 사진 칸 비고 본문에 바깥 사진 주소 한 줄
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/stories/#new`);
    await page.getByLabel('제목').fill('[가짜] 본문 그림 줄');
    await page.getByLabel('분류').selectOption('센터 이모저모');
    const body = `가짜 본문\n![수업 사진](${pu(5)})\n끝`;
    await page.getByLabel('본문', { exact: true }).fill(body);
    await page.getByRole('button', { name: '확인 요청', exact: true }).click();
    await page.getByText('본문 2번째 줄의 그림이 가리기를 거친 사진이 아닙니다', { exact: false }).first().waitFor();
    const sel = await page.evaluate(() => { const a = document.activeElement; return a?.tagName === 'TEXTAREA' ? a.value.slice(a.selectionStart, a.selectionEnd) : null; });
    assert.equal(sel, `![수업 사진](${pu(5)})`, '본문 칸의 그 줄에 초점');
    assert.equal(log.filter((l) => l.table === 'posts' && l.method === 'POST').length, 0, '본문 그림 줄 글이 저장됨');
    await shot(page, '11-body-image-posts-360.png');

    // 글 만들기 화면(학습노트): 사진 1장(가림) + 본문에 다른 주소 → 확인 요청 걸음에서 막힘 → 본문 칸 그 줄
    const w = await newPage(360);
    const wlog = await mock(w, ref, { admin: MANAGER, tables: { posts: [] } });
    await w.goto(`${base}/admin/write/?from=story`);
    await w.locator('[data-template="study_note"]').click();
    await w.locator('[data-write-step="info"]').waitFor();
    await w.getByLabel('제목').fill('[가짜] 본문 그림 줄 학습노트');
    await w.locator('[data-fact-input="strength"]').fill('[가짜] 색을 나눠 정리했습니다');
    await w.locator('[data-write-step] [data-field="body"]').fill(`가짜 본문\n\n![노트](${pu(6)})`);
    await passMask(w, [fx.empty]);
    await w.getByRole('button', { name: '다음', exact: true }).click();
    await w.locator('[data-write-step="preview"]').waitFor();
    await w.getByRole('button', { name: '다음', exact: true }).click();
    await w.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    assert.match(await w.locator('[data-write-problem]').textContent(), /^본문 3번째 줄의 그림이 가리기를 거친 사진이 아닙니다/);
    await w.locator('[data-post-actions] button', { hasText: '확인 요청' }).click();
    await w.locator('[data-write-step="info"]').waitFor();
    const wsel = await w.evaluate(() => { const a = document.activeElement; return a?.tagName === 'TEXTAREA' ? a.value.slice(a.selectionStart, a.selectionEnd) : null; });
    assert.equal(wsel, `![노트](${pu(6)})`);
    assert.equal(wlog.filter((l) => l.table === 'posts' && l.method === 'POST').length, 0);

    // 원장님 확인 화면: 본문 그림 줄을 사진 칸과 같이 띄움(가리기 안 거침) · 확인 칸을 눌러도 공개 막힘
    for (const width of [360, 1280]) {
      const r = await newPage(width, { height: width < 1024 ? 740 : 800 });
      await fakeStore(r);
      const rlog = await mock(r, ref, { admin: OWNER, tables: { posts: [storyRow({ id: 782, status: 'pending', requested_at: '2026-12-16T01:00:00Z', body })], post_sources: [] } });
      await r.goto(`${base}/admin/review/#post-782`);
      await r.locator('[data-post-actions] [data-action="publish"]').waitFor();
      assert.equal(await r.locator('[data-review-photos]').count(), 1, '본문 그림 줄만 있는 글에 사진 가림 칸이 없음');
      assert.deepEqual(await r.locator('[data-review-photos] .adm-photo__name').allTextContents(), ['본문 2번째 줄 그림']);
      assert.deepEqual(await r.locator('[data-review-photos] [data-photo-badge]').allTextContents(), ['가리기 안 거침']);
      await r.locator('[data-photo-seen]').check();
      await publishClick(r);
      await r.getByText('본문 2번째 줄의 그림이 가리기를 거친 사진이 아닙니다', { exact: false }).first().waitFor();
      await r.locator('[data-review-photos]').scrollIntoViewIfNeeded();
      await shot(r, `12-body-image-review-${width}.png`);
      assert.equal(rlog.filter((l) => l.method === 'PATCH').length, 0, '본문 그림 줄 글이 공개됨');
    }
  });

  for (const width of [360, 1280]) {
    await scenario(`${width}px X2 W-HUB 내신 우수자 그림 글: 배지 "W-HUB 에서 받은 그림" · 확인 칸 없이 공개 / 사람이 더 올린 사진은 막힘 · 가린 사진이면 확인 칸`, async () => {
      const whubRow = (o) => storyRow({ id: 790, category: '내신 우수자', title: '[가짜] 2학기 중간 내신 우수자', status: 'pending', requested_at: '2026-12-16T01:00:00Z', consent_confirmed: true, author_id: null, requested_by: null, images: [{ url: examUrl, alt: '[가짜] 내신 우수자' }], body: '[가짜] 축하합니다.\n\n[이미지 1]', ...o });
      const page = await newPage(width, { height: width < 1024 ? 740 : 800 });
      await fakeStore(page);
      const log = await whubMock(page, { admin: OWNER, tables: { posts: [whubRow({})], post_sources: [] } });
      await page.goto(`${base}/admin/review/#post-790`);
      await page.locator('[data-review-photos]').waitFor();
      assert.deepEqual(await page.locator('[data-review-photos] [data-photo-badge]').allTextContents(), ['W-HUB 에서 받은 그림']);
      assert.equal(await page.locator('[data-photo-seen]').count(), 0, 'W-HUB 그림뿐인 글에 가림 확인 칸');
      await page.locator('[data-review-photos]').scrollIntoViewIfNeeded();
      await shot(page, `13-whub-review-${width}.png`);
      await publishClick(page);
      await page.waitForFunction(() => location.hash === '');
      assert.equal(log.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1).body.status, 'published');

      // 사람이 사진을 더 올렸는데 가리기를 거치지 않음 → 막힘
      const p2 = await newPage(width, { height: width < 1024 ? 740 : 800 });
      await fakeStore(p2);
      const log2 = await whubMock(p2, { admin: OWNER, tables: { posts: [whubRow({ id: 791, images: [{ url: examUrl, alt: '' }, { url: pu(3), alt: '' }] })], post_sources: [] } });
      await p2.goto(`${base}/admin/review/#post-791`);
      await p2.locator('[data-review-photos]').waitFor();
      assert.deepEqual(await p2.locator('[data-review-photos] [data-photo-badge]').allTextContents(), ['가리기 안 거침', 'W-HUB 에서 받은 그림']);
      await p2.locator('[data-photo-seen]').check();
      await publishClick(p2);
      await p2.getByText('가리기를 거치지 않은 사진이 있습니다([이미지 2])', { exact: false }).first().waitFor();
      assert.equal(log2.filter((l) => l.method === 'PATCH').length, 0);

      // 더 올린 사진이 가린 사진이면 확인 칸을 거쳐 공개
      const p3 = await newPage(width, { height: width < 1024 ? 740 : 800 });
      await fakeStore(p3);
      const log3 = await whubMock(p3, {
        admin: OWNER,
        tables: { posts: [whubRow({ id: 792, images: [{ url: examUrl, alt: '' }, { url: pu(4), alt: '' }], template_data: { photo_checks: [{ url: pu(4), faces: 2, boxes: 0, auto: 2, none: false }] } })], post_sources: [] },
      });
      await p3.goto(`${base}/admin/review/#post-792`);
      await p3.locator('[data-photo-seen]').waitFor();
      await publishClick(p3);
      await p3.getByText('공개하려면 확인이 필요합니다: 사진의 얼굴과 이름이 모두 가려진 것을 보았습니다').first().waitFor();
      await p3.locator('[data-photo-seen]').check();
      await publishClick(p3);
      await p3.waitForFunction(() => location.hash === '');
      assert.equal(log3.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1).body.status, 'published');
    });
  }

  // 돌려보낸 W-HUB 글을 운영실이 다시 확인 요청: posts_guard 가 requested_by 를 운영실 계정으로 채워도(mock requestedBy) W-HUB 그림 그대로
  for (const width of [360, 1280]) {
    await scenario(`${width}px X2 W-HUB 글 돌려보냄 → 운영실 다시 확인 요청(requested_by 채워짐) · 요청 취소 · 또 요청 → 원장님 공개까지 "W-HUB 에서 받은 그림" / 가리지 않은 사진은 막힘`, async () => {
      const height = width < 1024 ? 740 : 800;
      const WHUB_BADGE = 'W-HUB 에서 받은 그림';
      const row = storyRow({ id: 795, category: '내신 우수자', title: '[가짜] 2학기 기말 내신 우수자', status: 'pending', requested_at: '2026-12-16T01:00:00Z', consent_confirmed: true, author_id: null, requested_by: null, images: [{ url: examUrl, alt: '[가짜] 내신 우수자' }], body: '[가짜] 축하합니다.\n\n[이미지 1]' });
      // 한 표를 여러 화면(원장님 · 운영실)이 같이 쓴다 — 앞 화면이 쓴 줄을 다음 화면이 읽는다
      const tables = { posts: [row], post_sources: [] };
      const posts = () => tables.posts[0];

      // 1. 원장님: 확인 대기에서 사유 적고 [돌려보내기]
      const o1 = await newPage(width, { height });
      await fakeStore(o1);
      const olog1 = await whubMock(o1, { admin: OWNER, tables, requestedBy: true });
      await o1.goto(`${base}/admin/review/#post-795`);
      await o1.locator('[data-review-photos]').waitFor();
      assert.deepEqual(await o1.locator('[data-review-photos] [data-photo-badge]').allTextContents(), [WHUB_BADGE]);
      await o1.locator('[data-return-field] summary').click();
      await o1.getByLabel('사유 한 줄').fill('[가짜] 설명을 한 줄 더 적어 주세요');
      await o1.locator('[data-post-actions] [data-action="return"]').click();
      await o1.waitForFunction(() => location.hash === '');
      assert.deepEqual(olog1.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1).body, { status: 'draft', return_reason: '[가짜] 설명을 한 줄 더 적어 주세요' });
      assert.deepEqual([posts().status, posts().author_id, posts().requested_by], ['draft', null, null]);

      // 2. 운영실: 글쓰기 화면에서 고치고 [확인 요청] → posts_guard 처럼 requested_by = 운영실 → 다시 그린 화면도 W-HUB 그림
      const m = await newPage(width, { height });
      await fakeStore(m);
      const mlog = await whubMock(m, { admin: MANAGER, tables, requestedBy: true });
      await m.goto(`${base}/admin/stories/#edit-795`);
      await m.locator('[data-photos]').waitFor();
      assert.deepEqual(await badges(m), [WHUB_BADGE]);
      assert.equal(await m.locator('[data-unmasked-note]').count(), 0);
      await m.getByLabel('본문', { exact: true }).fill('[가짜] 축하합니다. 다음 시험도 응원합니다.\n\n[이미지 1]');
      await m.getByRole('button', { name: '확인 요청', exact: true }).click();
      await m.locator('[data-post-state="pending"]').waitFor();
      const req1 = mlog.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1);
      assert.equal(req1.body.status, 'pending');
      assert.equal('requested_by' in req1.body, false, 'requested_by 는 트리거만 적는다');
      assert.deepEqual([posts().status, posts().author_id, posts().requested_by], ['pending', null, MANAGER.id], 'posts_guard: requested_by := 운영실');
      await m.locator('.adm-photo[data-status="ready"]').first().waitFor();
      assert.deepEqual(await badges(m), [WHUB_BADGE], '다시 요청한 뒤 "가리기 안 거침"으로 바뀜');
      assert.equal(await m.locator('[data-unmasked-note]').count(), 0, '다시 요청한 뒤 옛 글 안내(oldPost)가 보임');
      assert.equal(await m.locator('[data-photo-check="missing"]').count(), 0);
      await m.locator('[data-photos]').scrollIntoViewIfNeeded();
      await shot(m, `whub-remask-edit-${width}.png`);

      // 3. 운영실: [요청 취소하고 고치기](requested_by 는 그대로 남는다) → 또 [확인 요청] 막힘 없이
      await m.getByRole('button', { name: '요청 취소하고 고치기', exact: true }).click();
      await m.locator('[data-post-state="draft"]').waitFor();
      assert.deepEqual([posts().status, posts().requested_by], ['draft', MANAGER.id]);
      await m.locator('.adm-photo[data-status="ready"]').first().waitFor();
      assert.deepEqual(await badges(m), [WHUB_BADGE]);
      assert.equal(await m.locator('[data-unmasked-note]').count(), 0);
      await m.getByRole('button', { name: '확인 요청', exact: true }).click();
      await m.locator('[data-post-state="pending"]').waitFor();
      assert.equal(await errorsNow(m), '', '또 확인 요청이 막힘');
      assert.equal(posts().status, 'pending');

      // 4. 원장님: 확인 대기에서 W-HUB 그림 · 확인 칸 없이 [공개]
      const o2 = await newPage(width, { height });
      await fakeStore(o2);
      const olog2 = await whubMock(o2, { admin: OWNER, tables, requestedBy: true });
      await o2.goto(`${base}/admin/review/#post-795`);
      await o2.locator('[data-review-photos]').waitFor();
      assert.deepEqual(await o2.locator('[data-review-photos] [data-photo-badge]').allTextContents(), [WHUB_BADGE]);
      assert.equal(await o2.locator('[data-photo-seen]').count(), 0, 'W-HUB 그림뿐인 글에 가림 확인 칸');
      // 배지가 보이게(1280 은 오른쪽 칸이 따로 넘겨지는 칸이라 그 칸도 같이 넘긴다)
      await o2.locator('[data-review-photos] [data-photo-badge]').first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await shot(o2, `whub-remask-review-${width}.png`);
      await publishClick(o2);
      await o2.waitForFunction(() => location.hash === '');
      assert.equal(olog2.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1).body.status, 'published');
      assert.equal(posts().status, 'published');

      // 5. 돌려받은 W-HUB 글(requested_by 채워짐)에 가리지 않은 일반 사진이 섞이면: 운영실 확인 요청 · 원장님 공개 모두 막힘
      const mixed = { ...row, id: 796, status: 'draft', requested_by: MANAGER.id, return_reason: '[가짜] 다시 봐 주세요', images: [{ url: examUrl, alt: '' }, { url: pu(5), alt: '' }], template_data: { photo_checks: [] } };
      const m2 = await newPage(width, { height });
      await fakeStore(m2);
      const mlog2 = await whubMock(m2, { admin: MANAGER, tables: { posts: [mixed] }, requestedBy: true });
      await m2.goto(`${base}/admin/stories/#edit-796`);
      await m2.locator('[data-photos]').waitFor();
      assert.deepEqual(await badges(m2), [WHUB_BADGE, '가리기 안 거침']);
      assert.deepEqual(await m2.locator('[data-unmasked-note]').allTextContents(), [PHOTO_GATE_OLD(1)]);
      await m2.getByRole('button', { name: '확인 요청', exact: true }).click();
      await m2.getByText('가리기를 거치지 않은 사진이 있습니다([이미지 2])', { exact: false }).first().waitFor();
      assert.equal(mlog2.filter((l) => l.table === 'posts' && l.method === 'PATCH').length, 0, '가리지 않은 사진인데 저장됨');
      const o3 = await newPage(width, { height });
      await fakeStore(o3);
      const olog3 = await whubMock(o3, { admin: OWNER, tables: { posts: [{ ...mixed, status: 'pending', return_reason: null }] }, requestedBy: true });
      await o3.goto(`${base}/admin/review/#post-796`);
      await o3.locator('[data-review-photos]').waitFor();
      assert.deepEqual(await o3.locator('[data-review-photos] [data-photo-badge]').allTextContents(), ['가리기 안 거침', WHUB_BADGE]);
      await o3.locator('[data-photo-seen]').check();
      await publishClick(o3);
      await o3.getByText('가리기를 거치지 않은 사진이 있습니다([이미지 2])', { exact: false }).first().waitFor();
      assert.equal(olog3.filter((l) => l.method === 'PATCH').length, 0);
    });
  }

  await scenario('X2 사람이 만든 글의 exams/ 그림은 가리기 대상 그대로(글쓰기 화면 배지 · 막힘)', async () => {
    const page = await newPage(390);
    await fakeStore(page);
    const log = await whubMock(page, { admin: OWNER, tables: { posts: [storyRow({ id: 793, category: '내신 우수자', consent_confirmed: true, images: [{ url: examUrl, alt: '' }] })] } });
    await page.goto(`${base}/admin/stories/#edit-793`);
    await page.locator('[data-photos]').waitFor();
    assert.deepEqual(await badges(page), ['가리기 안 거침']);
    await page.getByRole('button', { name: '공개', exact: true }).click();
    await page.getByText('가리기를 거치지 않은 사진이 있습니다([이미지 1])', { exact: false }).first().waitFor();
    assert.equal(log.filter((l) => l.table === 'posts' && l.method === 'PATCH').length, 0);
  });

  await scenario('A-a 글 만들기: 일반 공지 사진도 가리기를 거친다 → 수업 살펴보기로 바꿔도 묻지 않고 사진 · 기록 그대로(원장님 요구 2026-12-22)', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/`);
    await page.locator('[data-template="general_notice"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await passMask(page, [fx.four, fx.side]);
    assert.equal([...log.files.keys()].length, 4, '가린 그림 2 + 작은 판 2');
    await page.evaluate(() => {
      window.__asked = [];
      window.confirm = (m) => {
        window.__asked.push(m);
        return false;
      };
    });
    await page.locator('[data-post-actions] [data-action="prev"]').click();
    await page.locator('[data-template="class_look"]').waitFor();
    await page.locator('[data-template="class_look"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.deepEqual(await page.evaluate(() => window.__asked), [], '가린 사진뿐이라 묻지 않음');
    assert.equal(await page.locator('.adm-photo[data-status="ready"]').count(), 2);
    assert.equal(await page.locator('.adm-photo[data-photo-check="missing"]').count(), 0);
    assert.equal(log.filter((l) => l.table === 'storage' && l.method === 'DELETE').length, 0);
  });

  await scenario('2MB 상한: 가린 사진이 2MB 를 넘으면 화질을 낮춰 2MB 아래로 다시 만들어 올림(가린 자리 그대로)', async () => {
    const page = await newPage(1280);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    // 1600px WebP · JPEG 0.82 는 잡음 그림이어도 약 1.3MB 라 실제로 2MB 를 넘기기 어렵다(sharp 로 잰 값). 그래서 그림 만들기(toBlob)가
    // 화질 0.82 에서 2.5MB 를 덧붙인 큰 파일을 내는 기기를 흉내 낸다 — 다시 만들기(0.72 부터)는 그대로
    await page.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (cb, type, q) {
        orig.call(this, (b) => cb(b && q === 0.82 ? new Blob([b, new Uint8Array(2.5 * 1024 * 1024)], { type: b.type }) : b), type, q);
      };
    });
    const big = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#a8b4c0' } }).jpeg({ quality: 90 }).toBuffer();
    await page.goto(`${base}/admin/stories/#new`);
    await page.locator('[data-photo-input]').setInputFiles([{ name: 'noise.jpg', mimeType: 'image/jpeg', buffer: big }]);
    await waitMask(page);
    await page.locator('[data-mask-tool="rect"]').click();
    const b = await stageMap(page);
    await tap(page, { x: b.left + b.width / 2, y: b.top + b.height / 2 });
    await confirmMask(page);
    await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 1 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 90_000 });
    const { originals } = uploaded(log);
    assert.equal(originals.length, 1);
    assert.ok(originals[0].bytes.length <= 2 * 1024 * 1024, `2MB 넘음 ${originals[0].bytes.length}`);
    const { data } = await sharp(originals[0].bytes).resize(1600, 1200, { fit: 'fill' }).removeAlpha().extract({ left: 785, top: 585, width: 30, height: 30 }).raw().toBuffer({ resolveWithObject: true });
    const mean = [0, 1, 2].map((c) => { let t = 0; for (let i = c; i < data.length; i += 3) t += data[i]; return t / (data.length / 3); });
    assert.ok([58, 63, 71].every((v, i) => Math.abs(mean[i] - v) <= 16), `다시 만든 그림의 네모 자리 ${mean.map(Math.round)}`);
  });

  // ── 공지 · 입시정보 사진 가리기 · 그림 갈래(원장님 요구 2026-12-22 "인물이 있다면 확인 후 얼굴 가림" · "문장 중심 사진(이미지)이면 문장으로")
  //    사람 사진 · 사물 사진 · 포스터 세 장. 얼굴 찾기는 흉내 도구(fakeFaces — 가상 인물 폴더 없이도 같은 결과)
  const poster = await posterImage();
  const still = await stillLife();
  const person = await markedPerson();
  for (const [tpl, admin, width] of [['general_notice', MANAGER, 360], ['class_open', MANAGER, 1280], ['event_notice', MANAGER, 360], ['admission_info', OWNER, 360]]) {
    await scenario(`${width}px 공지 · 입시정보 사진(${tpl}): 사람 사진 → 가리기 창에서 얼굴 가림 · 사물 사진 → [사진으로 넣기] · 가린 곳 없음 확인 · 포스터 → [글로 옮기기](올리지 않음) · 원본은 나가지 않음 · 가림 기록 저장`, async () => {
      const page = await newPage(width, { height: width < 1024 ? 740 : 800 });
      page.mobile = width < 1024;
      const log = await mock(page, ref, { admin, tables: { posts: [] } });
      await fakeFaces(page);
      await page.goto(tpl === 'admission_info' ? `${base}/admin/write/?template=admission_info` : `${base}/admin/write/?from=notice`);
      if (tpl !== 'admission_info') await page.locator(`[data-template="${tpl}"]`).click();
      await page.locator('[data-write-step="info"]').waitFor();
      if (tpl !== 'admission_info') await page.getByLabel('제목').fill(`[가짜] ${tpl} 사진 가리기`);
      // 설명회는 일시가 있어야 임시저장된다
      if (tpl === 'event_notice') await page.locator('[data-field="ev_at"]').fill('2027-01-09T14:00');
      // 사진 칸이 [더 넣기] 안에 있는 틀(개강반 · 설명회 · 입시정보)은 먼저 펼친다(사람이 사진 칸을 여는 것과 같이)
      const fold = page.locator('[data-more]').filter({ has: page.locator('[data-photo-input]') });
      if ((await fold.count()) && !(await fold.evaluate((d) => d.open))) await fold.locator('> summary').click();
      const before = log.length;
      await page.locator('[data-photo-input]').setInputFiles([person, still, poster]);

      // 1장: 사람 사진 — 자동 찾기가 얼굴을 찾았으므로 그림 갈래 물음 없이 가리기(PR #311 채점 −1: 사람 사진에 "글로 옮기겠습니까" 금지)
      await waitMask(page);
      assert.equal(await page.locator('[data-mask-step]').textContent(), '3장 중 1번째');
      assert.equal(await page.locator('[data-mask-kind]').count(), 0, '얼굴을 찾은 사진에 갈래 물음');
      assert.equal(log.slice(before).filter((l) => l.table === 'storage').length, 0, '가리기 전 올림');
      assert.ok((await page.locator('[data-mark-id]').count()) >= 1, '자동으로 찾은 얼굴 스티커');
      await shot(page, `20-notice-mask-person-${tpl}-${width}.png`);
      await confirmMask(page);

      // 2장: 사물 사진 — 얼굴이 없으니 물음이 보인다. [사진으로 넣기]로 물음을 접고 가린 곳 없이 확인
      await waitMask(page);
      assert.equal(await page.locator('[data-mask-kind] .adm-mask__kind-q').textContent(), KIND_ASK.question);
      await page.locator('[data-mask-kind-photo]').click();
      assert.equal(await page.locator('[data-mask-kind]').isHidden(), true);
      await confirmMask(page);

      // 3장: 포스터 — [글로 옮기기]: 창이 닫히고 올리지 않음, 사진 칸 위에 글로 옮길 그림 상자
      await waitMask(page);
      await page.locator('[data-mask-kind-text]').click();
      await page.waitForFunction(() => !document.querySelector('[data-mask-dialog]'));
      await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 2 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 60_000 });
      const box = page.locator('[data-text-pics]');
      assert.equal(await box.getAttribute('data-text-pics'), '1');
      assert.equal(await box.locator('.adm-doc-pics__t').textContent(), TEXT_PIC_TEXT.title(1));
      const kind = tpl;
      // 그 자리에서 읽기(text-pic.e2e.mjs) — 이 시험의 가짜 응답에는 자료 읽기 서버가 없다(404): 지금 안내([자료로 만들기] 고리) 그대로
      await page.locator('[data-text-pics-read]').click();
      await page.locator('[data-text-pics-link]').waitFor();
      assert.equal(await page.locator('[data-text-pics-link]').getAttribute('href'), `/admin/make-from/?from=${tpl === 'admission_info' ? 'admission' : 'notice'}&kind=${kind}`);
      await box.scrollIntoViewIfNeeded();
      await shot(page, `21-notice-text-pic-${tpl}-${width}.png`);
      await checkScreen(page, `공지 사진 가리기 ${tpl} ${width}`, width);

      // 올라간 것: 가린 그림 2장(+ 작은 판)뿐 — 포스터와 원본 바이트는 없다
      const { originals } = uploaded(log);
      assert.equal(originals.length, 2, `올린 원본 수 ${originals.length}`);
      const sent = new Set(originals.map((o) => sha(o.bytes)));
      for (const f of [person, still, poster]) assert.ok(!sent.has(sha(f.buffer)), `${f.name} 원본이 그대로 올라감`);
      // 공지는 AI 대표 이미지를 그대로 쓴다(원장님 결정 2026-12-21 W-J) — 통합 입시정보는 원래 없음
      assert.equal(await page.locator('[data-ai-image-panel]').count(), 1);

      // 사진 칸 배지: 사람 사진은 얼굴 가림, 사물 사진은 가린 곳 없음(올린 관리자 확인)
      const marks = await badges(page);
      assert.equal(marks.length, 2);
      assert.match(marks[0], /^얼굴 \d/);
      assert.match(marks[1], /가린 곳 없음/);
      // 통합 입시정보는 제목이 생긴 뒤(AI 글 · 미리보기)에만 임시저장된다 — 저장 값은 공지 셋으로 본다
      if (tpl === 'admission_info') return void (await page.close());
      // 임시저장: 사진 차례대로 가림 기록(사람 사진 얼굴 ≥ 1 · 사물 사진 가린 곳 없음). 설명회는 일정과 함께 저장(event_notice_create)
      await page.getByRole('button', { name: '임시저장' }).click();
      await page.getByText('임시저장했습니다.', { exact: false }).waitFor();
      const post = tpl === 'event_notice' ? log.filter((l) => l.table === 'event_notice_create').at(-1).body.p_post : log.filter((l) => l.method === 'POST' && l.table === 'posts').at(-1).body;
      assert.equal(post.images.length, 2);
      assert.deepEqual(post.template_data.photo_checks.map((c) => c.url), post.images.map((i) => i.url));
      assert.ok(post.template_data.photo_checks[0].faces >= 1, '사람 사진 얼굴 가림 기록');
      assert.equal(post.template_data.photo_checks[1].none, true, '사물 사진 가린 곳 없음');
      await page.close();
    });
  }

  await scenario('공지 사진: 자동 찾기가 실패해도 "사람 없음"으로 치지 않는다 — 실패 안내 · 확인 칸 없이 못 올림 · 손으로 가려 올림', async () => {
    const page = await newPage(360);
    page.mobile = true;
    // 찾기 모델 파일을 못 받게 해 자동 찾기를 실패시킨다
    await page.route('**/admin/vendor/mediapipe/**', (r) => r.fulfill({ status: 404, body: '' }));
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.locator('[data-photo-input]').setInputFiles([fx.four]);
    await waitMask(page);
    await page.waitForFunction((t) => document.querySelector('[data-mask-note]')?.textContent.includes(t), DETECT_TEXT.failed, { timeout: 60_000 });
    assert.equal(await page.locator('[data-mark-id]').count(), 0);
    // 확인 칸 없이 [이 사진 올리기](aria-disabled — 눌러도 안내만): 올라가지 않는다
    await page.locator('[data-mask-upload]').dispatchEvent('click');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-mask-dialog]').count(), 1, '확인 없이 닫힘');
    assert.equal(log.filter((l) => l.table === 'storage').length, 0, '확인 없이 올림');
    await page.locator('[data-mask-tool="face"]').click();
    await page.locator('[data-mask-stage]').scrollIntoViewIfNeeded();
    const b = await stageMap(page);
    await tap(page, { x: b.left + b.width * 0.3, y: b.top + b.height * 0.35 });
    await shot(page, '22-notice-detect-failed-360.png');
    await confirmMask(page);
    await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 1 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 60_000 });
    assert.deepEqual(await badges(page), ['얼굴 1']);
    await page.close();
  });

  await scenario('공지 · 입시정보 옛 글: 가리기를 거치지 않은 사진은 확인 요청 막힘(글쓰기 · 직접 쓰기 화면) · 공개된 적 있는 사진은 그대로', async () => {
    const noticeRow = (o) => storyRow({ id: 790, type: 'notice', category: '일반 공지', template: 'general_notice', title: '[가짜] 옛 공지 사진', ...o });
    // 글 만들기 화면: 임시저장 글의 기록 없는 사진 → 맨 위 안내 · 확인 요청 막힘
    const page = await newPage(390);
    await fakeStore(page);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [noticeRow({ images: [{ url: pu(1), alt: '' }] })] } });
    await page.goto(`${base}/admin/write/?id=790`);
    await page.locator('[data-write-step="info"]').waitFor();
    assert.deepEqual(await page.locator('[data-unmasked-note]').allTextContents(), [PHOTO_GATE_OLD(1)]);
    assert.deepEqual(await badges(page), ['가리기 안 거침']);
    // 직접 쓰기 화면(#edit-)
    const p2 = await newPage(390);
    await fakeStore(p2);
    const log2 = await mock(p2, ref, { admin: MANAGER, tables: { posts: [noticeRow({ template: null, images: [{ url: pu(1), alt: '' }] })] } });
    await p2.goto(`${base}/admin/notices/#edit-790`);
    await p2.locator('[data-photos]').waitFor();
    await p2.getByRole('button', { name: '확인 요청', exact: true }).click();
    await p2.getByText('가리기를 거치지 않은 사진이 있습니다([이미지 1])', { exact: false }).first().waitFor();
    assert.equal(log2.filter((l) => l.table === 'posts' && l.method === 'PATCH').length, 0, '기록 없는 사진인데 저장됨');
    assert.equal(log.filter((l) => l.table === 'posts' && l.method === 'PATCH').length, 0);
    // 통합 입시정보(직접 쓰기)도 같다
    const p3 = await newPage(390);
    await fakeStore(p3);
    const log3 = await mock(p3, ref, { admin: OWNER, tables: { posts: [storyRow({ id: 791, type: 'admission', center_id: null, category: '입시정보', template: null, title: '[가짜] 옛 입시정보 사진', images: [{ url: pu(2), alt: '' }] })] } });
    await p3.goto(`${base}/admin/admission/#edit-791`);
    await p3.locator('[data-photos]').waitFor();
    assert.equal(await p3.getByText('대표 이미지 따로 올리기').count(), 0);
    await p3.getByRole('button', { name: '공개', exact: true }).click();
    await p3.getByText('가리기를 거치지 않은 사진이 있습니다([이미지 1])', { exact: false }).first().waitFor();
    assert.equal(log3.filter((l) => l.table === 'posts' && l.method === 'PATCH').length, 0, '기록 없는 입시정보 사진인데 공개됨');
    for (const p of [page, p2, p3]) await p.close();
  });

  // 자동 찾기 걸린 시간(장당, 화면이 열린 때부터 찾기 끝까지 — 첫 장은 같이 둔 파일 받기 포함). 휴대폰 실제 값은 미확인
  if (speed.length) {
    const ms = speed.filter((s) => !s.first).map((s) => s.ms);
    const avg = ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : null;
    await writeFile(path.join(OUT, 'speed.json'), JSON.stringify({ note: '이 PC 헤드리스 Chromium(Playwright). 첫 장은 찾기 도구 받기 포함. 휴대폰 값 미확인', perPhoto: speed, avgSecondsAfterFirst: avg && Math.round(avg / 10) / 100 }, null, 2));
    console.log(`  자동 찾기: 첫 장 ${speed.filter((s) => s.first).map((s) => (s.ms / 1000).toFixed(2)).join(' · ')}초, 그 뒤 장당 평균 ${avg ? (avg / 1000).toFixed(2) : '-'}초`);
  }
}
