/**
 * 자료로 만들기 W-H 가짜 응답 시험(실제 DB · 보관함 · AI 에 닿지 않는다. 도구는 mock.mjs).
 * 서버 함수 ai-extract 는 저장소의 실제 흐름(supabase/functions/ai-extract/handler.ts handle)을 가짜 모드(AI_EXTRACT_MODE=fake — 제미나이 부르지 않음)로
 * 이 시험 안에서 돌려 응답을 만든다 — 요청 · 응답 약속이 화면과 서버에서 같은지 함께 본다.
 *
 * - ① 자료 넣기: 파일 · 사진 · 메모 한 화면, 읽지 못한 한글 파일 안내(까닭 + PDF로 저장), PDF · 사진 개인정보 안내, 보내기 전 가리기(전화번호), 사람 이름 물음 → name_answers
 * - ② AI 제안(학급개설안내) · [다른 종류 ▾] · [이대로]
 * - ③ 노란 칸(짐작) · [맞음] 전 다음 막기 · "자료의 어디서" → 원문 자리 · 글에 넣지 않은 것 · 비우기 · [처음부터 다시] · [직접 쓰기로 계속]
 *   · [노란 칸 n곳 모두 맞음] · 되돌리기 · 파일 자료 이름 물음(name_suspects) · 반 40개 접기 · 수업 살펴보기 관문
 *   · 뺀 문장 고쳐 넣기(dropped) · 넣지 않은 표 · 줄(extra) · 빠진 필수 칸 · 소식지 · 센터 이모저모 관문
 * - ④ 글 만들기로 넘기기: 반 칸 · 제목 · 본문 이어받기, 기기 보관본에 자료 원문 없음, 확인 요청 때 post_sources.input.extract(가린 원문 · 사실 조각)
 * - ⑤ 원장님 확인 화면: 원문 · 만든 글 나란히(360 탭 · 1280 두 칸), 사실 조각 → 원문 자리 강조
 * - .docx(이 기기에서 글자 뽑기) · PDF(파일째, 칸은 "확인 필요") · 배포 전(404) 안내
 * - 한글 .hwp(360) · .hwpx(1280): 이 기기에서 글자 · 표 뽑기(hwp-extract.ts, 가짜 바이트는 hwp-fixtures.ts) → 가림 → AI → 노란 칸 → 글 만들기 →
 *   확인 요청 때 post_sources.input.extract.file, 원장님 확인 화면 이름표 "한글(.hwp)에서 뽑은 글자"
 * 360 · 1280 두 폭, 화면 검사(axe · 가로 스크롤 · 44px · 16px). 캡처: MF_SHOT_DIR(기본 reports/make-from/)
 *
 * 실행: node scripts/build-fake.mjs 뒤  PUBLIC_SUPABASE_URL=http://127.0.0.1:54329 node --test --test-concurrency=1 src/lib/admin/__tests__/make-from.e2e.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium, webkit } from 'playwright';
import { stallSafe } from '../../../../scripts/lib/stall-safe.mjs'; // 멈춤 대비: 쪽 열기 시간 초과면 한 번만 다시
import { trackPages } from '../../../../scripts/lib/close-pages.mjs'; // 연 창을 장면마다 닫는다
import { MANAGER, OWNER, ROOT, checkScreen, mock, startPreview, supabaseRef } from './mock.mjs';
import { photo } from './fixtures.mjs';
import { confirmPdf, waitPick } from './pdf-pick-steps.mjs';
import { FACE_MARK, confirmMask, fakeFaces, waitMask } from './photo-mask.e2e.mjs';
import { MF_TEXT } from '../make-from-read.ts';
import { PART_WAIT_TEXT } from '../late-part.ts';
import { docxWithPics, pdfWithText } from './doc-image-fixtures.ts';
import sharp from 'sharp';
import { handle } from '../../../../supabase/functions/ai-extract/handler.ts';
import { HWP_ERROR_TEXT, HWP_WARNING_TEXT } from '../hwp-extract.ts';
import { inlineRow, sheetFile } from './sheet-fixtures.ts';
import { TBL as HWP_TBL, bullet, concat, docInfo, headerXml, hp, hpAs, hwp, hwpBullet, hwpNumbering, hwpx, numbering, para, sec, secPr, sectionDef, subList, t as hwpxT, table, tbl as hwpxTbl, tc as hwpxTc, withCaption } from './hwp-fixtures.ts';

const OUT = process.env.MF_SHOT_DIR ? path.resolve(process.env.MF_SHOT_DIR) : path.join(ROOT, 'reports', 'make-from');
const NOW = new Date('2026-12-09T03:00:00Z');
const PHONE = '010-1234-5678';
const M1 = '[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시';

/**
 * 서버 함수 가짜 모드(파일 받기 열림) — 부른 사람은 MANAGER(송도).
 * build: false(기본) = 응답에서 판 표시(build)를 떼어 지금 운영 판(#166 전 — 파일 하나)처럼, true = 새 판(여러 파일).
 * 돌려준 함수의 seen.begins = 기록(ai_runs) 시작을 부른 수.
 */
function extractFn({ admin = { role: 'manager', center_id: 'songdo' }, build = false, env = {} } = {}) {
  const seen = { begins: 0 };
  const deps = {
    env: { AI_EXTRACT_MODE: 'fake', AI_EXTRACT_FILES: 'on', ...env },
    userId: async () => 'u',
    admin: async () => admin,
    centerName: async (c) => ({ songdo: '송도센터', cheongna: '청라센터' })[c] ?? null,
    centerNames: async () => ['송도센터', '청라센터', '시흥배곧센터', '김포한강센터', '산본센터'],
    post: async () => null,
    schoolNames: async () => [],
    begin: async () => {
      seen.begins++;
      return { data: { run_id: 501, tries_left: null }, error: null };
    },
    finish: async () => ({ error: null }),
    fetch: async () => new Response('{}'),
    now: () => NOW.getTime(),
    sleep: async () => {},
    log: () => {},
  };
  const fn = async (body) => {
    const out = (await handle('POST', 'Bearer t', async () => body, deps)).body;
    if (!build && out && typeof out === 'object') delete out.build;
    return out;
  };
  fn.seen = seen;
  return fn;
}

// ── 아주 작은 .docx(저장 방식 ZIP + word/document.xml) ───────────
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function docx(inner) {
  const xml = Buffer.from(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${inner}</w:body></w:document>`,
  );
  const name = Buffer.from('word/document.xml');
  const crc = crc32(xml);
  const lfh = Buffer.alloc(30);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt32LE(crc, 14);
  lfh.writeUInt32LE(xml.length, 18);
  lfh.writeUInt32LE(xml.length, 22);
  lfh.writeUInt16LE(name.length, 26);
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt32LE(crc, 16);
  cd.writeUInt32LE(xml.length, 20);
  cd.writeUInt32LE(xml.length, 24);
  cd.writeUInt16LE(name.length, 28);
  const local = Buffer.concat([lfh, name, xml]);
  const central = Buffer.concat([cd, name]);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, central, eocd]);
}
const P = (t, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const TC = (t) => `<w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
const TBL = (rows) => `<w:tbl>${rows.map((r) => `<w:tr>${r.map(TC).join('')}</w:tr>`).join('')}</w:tbl>`;
const DOCX = docx(
  [
    P('[가짜] 겨울 독서 행사 운영안', 'Title'),
    P('행사 소개', 'Heading1'),
    P('[가짜] 겨울방학 동안 책을 함께 읽는 행사입니다.'),
    P('진행 방법', 'Heading1'),
    P('[가짜] 매주 한 권을 읽고 이야기를 나눕니다.'),
    TBL([
      ['주', '읽을 책'],
      ['1주', '[가짜] 책 하나'],
      ['2주', '[가짜] 책 둘'],
    ]),
    TBL([
      ['구분', '내용'],
      ['준비물', '[가짜] 공책'],
    ]),
  ].join(''),
);
// ── 아주 작은 한글 파일(시험이 직접 만든 바이트 — hwp-fixtures.ts) ───────────
const HWP_MEMO = `${M1} 문의 ${PHONE}`;
const HWP = Buffer.from(
  hwp([
    concat([
      para(0, ['[가짜] 겨울 새 반 안내']),
      para(0, [HWP_MEMO]),
      para(0, [HWP_TBL], [
        table(1, 2, 2, [
          { row: 0, col: 0, text: '반' },
          { row: 0, col: 1, text: '요일' },
          { row: 1, col: 0, text: '[가짜] 중1 심화수학' },
          { row: 1, col: 1, text: '화목' },
        ]),
      ]),
    ]),
  ]),
);
const HWPX = Buffer.from(
  hwpx([
    sec(
      hp(hwpxT('[가짜] 겨울 새 반 안내')) +
        hp(hwpxT(HWP_MEMO)) +
        hp(hwpxTbl(2, 2, [hwpxTc(0, 0, '반') + hwpxTc(0, 1, '요일'), hwpxTc(1, 0, '[가짜] 중1 심화수학') + hwpxTc(1, 1, '화목')])),
    ),
  ]),
);
/** 자동 번호 · 글머리표 · 개요가 든 .hwpx(번호는 글자가 아니라 header.xml 의 문단 모양에만 있다) */
const HWPX_NUMBERED = Buffer.from(
  hwpx(
    [
      sec(
        hp(secPr(1) + hwpxT('[가짜] 겨울 독서 행사 운영안')) +
          hpAs(1, hwpxT('행사 소개')) +
          hp(hwpxT('[가짜] 겨울방학 동안 책을 함께 읽는 행사입니다.')) +
          hpAs(1, hwpxT('진행 방법')) +
          hpAs(2, hwpxT('[가짜] 매주 한 권을 읽습니다.')) +
          hpAs(3, hwpxT('[가짜] 책은 센터에서 빌려 줍니다.')) +
          hpAs(3, hwpxT('[가짜] 다 읽으면 이야기를 나눕니다.')) +
          hpAs(2, hwpxT('[가짜] 마지막 주에 발표합니다.')) +
          hpAs(4, hwpxT('[가짜] 공책')) +
          hp(withCaption(hwpxTbl(2, 2, [hwpxTc(0, 0, '주') + hwpxTc(0, 1, '읽을 책'), hwpxTc(1, 0, '1주') + hwpxTc(1, 1, '[가짜] 책 하나')]), 'TOP', subList(hp(hwpxT('[가짜] 읽을 책 표'))))),
      ),
    ],
    [
      {
        name: 'Contents/header.xml',
        content: headerXml({
          numberings: [numbering(1, 0, [['ROMAN_CAPITAL', '^1.']]), numbering(2, 0, [['DIGIT', '^1.'], ['HANGUL_SYLLABLE', '^2.']])],
          bullets: [bullet(1, '○')],
          paras: [[1, 'OUTLINE', 0, 0], [2, 'NUMBER', 2, 0], [3, 'NUMBER', 2, 1], [4, 'BULLET', 1, 0]],
        }),
      },
    ],
  ),
);
/** 같은 내용의 .hwp(DocInfo 의 문단 모양) — 번호 모양의 자리가 규격에 없는 단계(bit 5 부터)는 번호를 적지 않는다 */
const HWP_NUMBERED = Buffer.from(
  hwp(
    [
      concat([
        para(0, [{ ext: 2 }, '[가짜] 겨울 독서 행사 운영안'], [sectionDef(1, 1)]),
        para(0, ['행사 소개'], [], { shape: 1 }),
        para(0, ['[가짜] 겨울방학 동안 책을 함께 읽는 행사입니다.']),
        para(0, ['진행 방법'], [], { shape: 1 }),
        para(0, ['[가짜] 매주 한 권을 읽습니다.'], [], { shape: 2 }),
        para(0, ['[가짜] 책은 센터에서 빌려 줍니다.'], [], { shape: 3 }),
        para(0, ['[가짜] 마지막 주에 발표합니다.'], [], { shape: 2 }),
        para(0, ['[가짜] 공책'], [], { shape: 4 }),
        para(0, [HWP_TBL], [table(1, 2, 2, [{ row: 0, col: 0, text: '주' }, { row: 0, col: 1, text: '읽을 책' }, { row: 1, col: 0, text: '1주' }, { row: 1, col: 1, text: '[가짜] 책 하나' }])]),
      ]),
    ],
    {
      info: docInfo({
        numberings: [hwpNumbering([['^1.']]), hwpNumbering([['^1)'], ['^2.', 1, 0x10c]])],
        bullets: [hwpBullet('○')],
        paras: [['outline', 0, 0], ['number', 2, 0], ['number', 2, 1], ['bullet', 1, 0]],
      }),
    },
  ),
);
/** 표 격자 부풀리기(칸 주소 (999,199) 하나짜리 표 n개 — 문서 전체 표 상한 1,000개를 넘김) */
const HWPX_GRID = Buffer.from(
  hwpx([sec(hp(`<hp:tbl rowCnt="1" colCnt="1"><hp:tr><hp:tc><hp:subList>${hp(hwpxT('[가짜]'))}</hp:subList><hp:cellAddr colAddr="199" rowAddr="999"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc></hp:tr></hp:tbl>`.repeat(5000)))]),
);
/** 암호 걸린 .hwp(FileHeader 속성 bit1) */
const HWP_LOCKED = Buffer.from(hwp([para(0, ['[가짜] 잠긴 문서'])], { props: 1 | 2 }));

/** 열리는 빈 쪽 하나(글자 · 그림 없음 — 이 기기에서 글자를 뽑지 못하는 PDF). 열리지 않는 파일이면 보내기 전에 얼굴 확인을 묻는다 */
const PDF = Buffer.from(pdfWithText([[]]));

async function shot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

const stage = (page, s) => page.locator(`[data-mf-stage="${s}"]`).waitFor();
const errorText = (page) => page.locator('[data-mf-error]:not([hidden])').textContent();

/** 걸음 표시를 재 보는 폭(PR #323 채점 B1 — 360 에서 이름이 두 줄로 접혔다). MF_STEP_WIDTHS="360,390" 으로 골라 잴 수 있다 */
const STEP_WIDTHS = process.env.MF_STEP_WIDTHS ? process.env.MF_STEP_WIDTHS.split(",").map(Number) : [320, 360, 390, 768, 1280];
/**
 * 지금 화면의 걸음 표시를 여러 폭으로 바꿔 가며 잰다: 걸음 수 · 지금 걸음 번호, 보이는 이름은 모두 한 줄(글자 범위 줄 수 · 높이) ·
 * 걸음 줄 안 · 화면 안(잘림 없음), 걸음 줄 · 문서 가로 넘침 없음. 768 아래는 지금 걸음 이름 하나만 보이고, 768 부터 모든 이름이 보인다.
 * 스크린리더 트리(aria 스냅숏)에는 폭과 상관없이 모든 걸음 이름이 있다. 끝나면 back 폭으로 돌린다.
 */
async function navCheck(page, where, { total = 7, at, names, widths = STEP_WIDTHS, back = 360 }) {
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 844 });
    await page.waitForFunction((x) => window.innerWidth === x, w);
    const m = await page.evaluate(() => {
      const ol = document.querySelector('[data-step-nav]');
      const lineCount = (node) => {
        const r = document.createRange();
        r.selectNodeContents(node);
        const tops = [...r.getClientRects()].filter((x) => x.width > 0).map((x) => x.top).sort((a, b) => a - b);
        return tops.reduce((n, t, i) => (i === 0 || t - tops[i - 1] > 4 ? n + 1 : n), 0);
      };
      const items = [...ol.querySelectorAll(':scope > li')].map((li) => {
        // 고치기 전 꼴(li 바로 아래 글자)도 같은 잣대로 잰다
        const lab = li.querySelector('.adm-steps__label');
        const node = lab ?? li.firstChild;
        const r = document.createRange();
        r.selectNodeContents(node);
        const b = lab ? lab.getBoundingClientRect() : r.getBoundingClientRect();
        const cs = getComputedStyle(lab ?? li);
        const shown = b.width > 1 && (!lab || cs.clipPath === 'none');
        return { name: node.textContent, shown, lines: shown ? lineCount(node) : 0, height: b.height, lh: parseFloat(cs.lineHeight), left: b.left, right: b.right, current: li.getAttribute('aria-current') === 'step', skip: li.hasAttribute('data-skip') };
      });
      const o = ol.getBoundingClientRect();
      const de = document.documentElement;
      return { items, olOver: ol.scrollWidth - ol.clientWidth, docOver: de.scrollWidth - de.clientWidth, olLeft: o.left, olRight: o.right, vw: window.innerWidth };
    });
    const tag = `${where} ${w}px`;
    assert.equal(m.items.length, total, `${tag}: 걸음 수`);
    if (names) assert.deepEqual(m.items.map((x) => x.name), names, `${tag}: 걸음 이름`);
    assert.equal(m.items.findIndex((x) => x.current) + 1, at, `${tag}: 지금 걸음 번호`);
    assert.ok(m.docOver <= 0 && m.olOver <= 0, `${tag}: 가로 넘침(문서 ${m.docOver} · 걸음 줄 ${m.olOver})`);
    for (const x of m.items.filter((i) => i.shown)) {
      assert.equal(x.lines, 1, `${tag}: "${x.name}" 이 ${x.lines}줄로 접힘`);
      assert.ok(x.height <= x.lh * 1.5, `${tag}: "${x.name}" 높이 ${x.height} (줄 높이 ${x.lh})`);
      assert.ok(x.left >= Math.max(0, m.olLeft) - 0.5 && x.right <= Math.min(m.vw, m.olRight) + 0.5, `${tag}: "${x.name}" 이 잘림(${x.left}~${x.right}, 줄 ${m.olLeft}~${m.olRight})`);
    }
    if (w < 768) assert.deepEqual(m.items.filter((x) => x.shown).map((x) => x.current), [true], `${tag}: 좁은 폭은 지금 걸음 이름 하나만`);
    else assert.ok(m.items.every((x) => x.shown), `${tag}: 넓은 폭은 모든 이름`);
    const tree = await page.locator('[data-step-nav]').ariaSnapshot();
    for (const x of m.items) assert.ok(tree.includes(x.name), `${tag}: 스크린리더 트리에 "${x.name}" 없음`);
  }
  await page.setViewportSize({ width: back, height: 844 });
}
/** 파일 안내(못 읽음 · 형식 · 크기)는 파일 단추 바로 아래 */
const fileErrorText = (page) => page.locator('[data-mf-file-error]').textContent();
/** 파일 안내가 파일 단추 바로 아래(메모 칸보다 위)에 있는지 */
async function fileErrorNearButtons(page) {
  const [btn, err, memo] = await Promise.all(['[data-mf-pick-file]', '[data-mf-file-error]', '[data-mf-memo]'].map((s) => page.locator(s).boundingBox()));
  assert.ok(err && btn && memo && err.y > btn.y && err.y < memo.y, `파일 안내 자리: 단추 ${btn?.y} · 안내 ${err?.y} · 메모 ${memo?.y}`);
  assert.equal(await page.locator('[data-mf-error]:not([hidden])').count(), 0, '아래 묶음 상자에도 같은 안내');
}
// 자료 읽기 요청(source 가 있는 것) — 화면을 열 때의 판 확인 요청({} — AI · 기록 없음)은 따로 센다
const fnCalls = (log) => log.filter((l) => l.method === 'FN' && l.table === 'ai-extract' && l.body && 'source' in l.body);
const probeCalls = (log) => log.filter((l) => l.method === 'FN' && l.table === 'ai-extract' && !(l.body && 'source' in l.body));
/**
 * [자료 읽기] — 짧은 글자 자료면 먼저 뜨는 "빠진 것만 알려 주세요" 상자는 [이대로 읽기]로 지난다.
 * pick: 보낼 그림이 있는 자료 — 그림마다 고르는 화면이 꼭 떠야 하고(없으면 단언으로 떨어짐), drop 에 적은 번호는 빼기 · 나머지는 넣기로 고른 뒤 보낸다
 */
async function readOn(page, pick = null) {
  await page.locator('[data-mf-read]').click();
  // 읽기(사진 줄이기 · 얼굴 찾기 · 가짜 AI)는 PC 가 바쁘면 30초를 넘기도 한다(PR #315 채점 −1 — 1280 ③ 소식지 시간 초과)
  await page.locator('[data-mf-before], [data-pdf-pick], [data-mf-stage="kind"], [data-mf-stage="check"], [data-ai-ask="input"], [data-mf-file-error], [data-mf-error]:not([hidden])').first().waitFor({ timeout: 60_000 });
  if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
  if (pick) await confirmPdf(page, pick);
}
const draftText = (page) =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('weiz.admin.draft'))
      .map((k) => localStorage.getItem(k))
      .join('\n'),
  );

/** 아래 고정 줄 단추 차례: 다른 관리자 화면처럼 [보조(왼쪽)] [주 단추(오른쪽)] — 같은 줄에서 보조가 왼쪽 */
async function secondaryLeft(page, stageName, left, right) {
  const bar = page.locator(`[data-mf-stage="${stageName}"] [data-post-actions]`);
  const [a, b] = [await bar.locator(left).boundingBox(), await bar.locator(right).boundingBox()];
  assert.ok(a && b && a.x + a.width <= b.x && Math.abs(a.y - b.y) < 1, `${stageName} 고정 줄 ${left} ${a?.x},${a?.y} · ${right} ${b?.x},${b?.y}`);
  assert.match(await bar.locator(right).getAttribute('class'), /adm-btn--primary/, `${right} 가 주 단추`);
}

let ref;
let server;
let browser;
let pages; // 연 창 — 시험마다(떨어진 때도) 닫는다
let base;

const newPage = async (width, { height = 844 } = {}) => {
  const mobile = width < 1024;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  page.on('pageerror', (e) => console.error(`  [pageerror] ${e.message}`));
  page.on('dialog', (d) => d.accept());
  return page;
};

test.before(async () => {
  ref = await supabaseRef();
  await mkdir(OUT, { recursive: true });
  server = await startPreview(Number(process.env.MF_MOCK_PORT ?? 0));
  base = server.base;
  browser = stallSafe(await chromium.launch({ args: ['--lang=ko-KR'] }));
  pages = trackPages(browser);
});
test.afterEach(() => pages.closeAll());
test.after(async () => {
  await browser?.close();
  server?.kill();
});

for (const width of [360, 1280]) {
  test(`${width}px 메모 → ① 가리기 · .hwp 안내 → ② AI 제안 → ③ 노란 칸 · 자료의 어디서 → 글 만들기 반 칸 이어받기 · 보관본에 원문 없음`, async () => {
    const page = await newPage(width);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
    await page.goto(`${base}/admin/make-from/`);
    await stage(page, 'input');
    assert.equal(await page.locator('.adm-h1').textContent(), '자료로 만들기');
    for (const name of ['파일 고르기', '사진/캡처']) assert.equal(await page.getByRole('button', { name, exact: true }).count(), 1, name);
    assert.ok((await page.locator('[data-mf-privacy]').textContent()).includes('학생 이름 · 전화번호가 든 자료는 올리지 마세요'));
    assert.equal(await page.locator('[data-mf-photo]').getAttribute('capture'), 'environment');
    // 지금 운영 판(build 없음): 지금 화면 그대로 + 쉬운 말 한 줄, 판 확인은 한 번
    await page.locator('[data-mf-level="old"]').waitFor();
    assert.equal(await page.locator('[data-mf-one]').textContent(), '지금은 파일을 하나씩만 읽습니다.');
    assert.equal(await page.locator('[data-mf-file]').getAttribute('multiple'), null);
    assert.equal(probeCalls(log).length, 1);
    await checkScreen(page, `① 자료 넣기 ${width}`, width);
    await shot(page, `1-input-${width}.png`);
    // 주 단추는 아래 고정 줄(통합 점검 4번) — 메모 칸을 가운데로 올리면 고정 줄이 칸을 가리지 않는다
    const bar = page.locator('[data-mf-stage="input"] [data-post-actions]');
    assert.equal(await bar.evaluate((e) => getComputedStyle(e).position), 'sticky');
    assert.equal(await bar.locator('[data-mf-read]').count(), 1);
    await secondaryLeft(page, 'input', '[data-mf-direct]', '[data-mf-read]');
    await page.locator('[data-mf-memo]').evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const [memoBox, barBox] = [await page.locator('[data-mf-memo]').boundingBox(), await bar.boundingBox()];
    assert.ok(memoBox && barBox && memoBox.y + memoBox.height <= barBox.y, `메모 칸 ${memoBox?.y}+${memoBox?.height} · 고정 줄 ${barBox?.y}`);
    await page.screenshot({ path: path.join(OUT, `1-input-viewport-${width}.png`) });

    // 빈 자료: 메모 칸 바로 아래 오류 글(묶음 상자는 칸 글 하나와 같으면 숨김 — field-error.ts, 4a20428)
    await page.locator('[data-mf-read]').click();
    assert.equal(await page.locator('[data-mf-memo] ~ [data-field-error]').textContent(), '파일을 고르거나 메모를 붙여 넣어 주세요.');
    // 받는 파일 도움말에 한글이 있고, "PDF로 저장"은 읽지 못했을 때만
    const help = await page.locator('[data-mf-file-help]').textContent();
    assert.ok(help.includes('한글(.hwp · .hwpx)') && !help.includes('PDF로 저장'), help);
    // 읽지 못하는 한글 파일: 까닭 + PDF로 저장 안내(보내지 않음)
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 공문.hwp', mimeType: 'application/octet-stream', buffer: Buffer.from('[가짜]') });
    assert.equal(await fileErrorText(page), HWP_ERROR_TEXT.not_hwp);
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 잠긴 공문.hwp', mimeType: 'application/x-hwp', buffer: HWP_LOCKED });
    assert.equal(await fileErrorText(page), HWP_ERROR_TEXT.encrypted);
    assert.equal(await page.locator('[data-mf-file-error]').getAttribute('role'), 'alert');
    await fileErrorNearButtons(page);
    assert.equal(await page.locator('[data-mf-chosen]').count(), 0);
    await checkScreen(page, `.hwp 못 읽음 안내 ${width}`, width);
    await shot(page, `2-hwp-${width}.png`);
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 공문.hwpx', mimeType: 'application/octet-stream', buffer: Buffer.from('[가짜]') });
    assert.equal(await fileErrorText(page), HWP_ERROR_TEXT.not_hwp);
    // 워드 · 사진 · PDF 의 파일 안내도 같은 자리
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 표.zip', mimeType: 'application/octet-stream', buffer: Buffer.from('[가짜]') });
    assert.match(await fileErrorText(page), /파일만 올릴 수 있습니다/);
    await fileErrorNearButtons(page);
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 운영안.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('[가짜]') });
    assert.match(await fileErrorText(page), /워드/);
    await fileErrorNearButtons(page);
    assert.equal(fnCalls(log).length, 0);

    // 메모 + 전화번호 → 가려서 보냄
    await page.getByLabel('메모 붙여넣기').fill(`${M1} 문의 ${PHONE}`);
    await readOn(page);
    await stage(page, 'kind');
    const sent = fnCalls(log)[0].body;
    assert.equal(sent.source, 'memo');
    assert.equal(sent.center_id, 'songdo');
    assert.equal(sent.post_id, null);
    assert.ok(!sent.text.includes(PHONE) && sent.text.includes('[전화번호]'), sent.text);
    assert.equal(sent.screen_masked, 1);

    // ② AI 제안
    assert.equal(await page.locator('[data-mf-suggest]').getAttribute('data-mf-suggest'), 'class_open');
    assert.match(await page.locator('[data-mf-suggest]').textContent(), /AI 제안: 개강반/);
    await page.locator('[data-mf-other] summary').click();
    const kinds = await page.locator('[data-mf-kind]').evaluateAll((els) => els.map((e) => e.dataset.mfKind));
    assert.ok(kinds.includes('general_notice') && kinds.includes('event_notice') && !kinds.includes('class_look') && !kinds.includes('study_note'), kinds.join());
    assert.ok(kinds.includes('newsletter'), '소식지도 고를 수 있음(C2)');
    await checkScreen(page, `② AI 제안 ${width}`, width);
    await shot(page, `3-kind-${width}.png`);
    await page.locator('[data-mf-keep]').click();

    // ③ 노란 칸
    await stage(page, 'check');
    const yellow = await page.locator('[data-mf-yellow]').evaluateAll((els) => els.map((e) => e.dataset.mfYellow));
    assert.deepEqual(yellow.sort(), ['c.0.end_time', 'c.0.start_date', 'c.0.start_time']);
    assert.match(await page.locator('[data-mf-yellow="c.0.start_date"]').textContent(), /연도 짐작/);
    assert.match(await page.locator('[data-mf-field="c.0.grade"]').textContent(), /자료: "중1"/);
    assert.equal(await page.locator('[data-mf-omitted]').count(), 1);
    // 다음 막기
    await page.locator('[data-mf-next]').click();
    assert.match(await errorText(page), /노란 칸 3곳을 아직 확인하지 않았습니다/);
    assert.equal(await page.locator('[data-mf-stage="check"]').count(), 1);
    // 자료의 어디서 → 원문 자리 강조
    await page.locator('[data-mf-field="c.0.days"] [data-mf-quote]').click();
    const active = page.locator('[data-source-mark][data-active]');
    assert.equal(await active.textContent(), '화목');
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-source-mark')), true, '원문 자리로 초점');
    assert.ok((await page.locator('[data-source-text]').textContent()).includes('[전화번호]'), '원문은 가린 뒤 글자');
    await checkScreen(page, `③ 확인 ${width}`, width);
    await secondaryLeft(page, 'check', '[data-mf-to-direct]', '[data-mf-next]');
    await shot(page, `4-check-${width}.png`);
    // 끝 시각은 비우고, 나머지는 [맞음]
    await page.locator('[data-mf-clear="c.0.end_time"]').click();
    assert.match(await page.locator('[data-mf-field="c.0.end_time"]').textContent(), /—/);
    await page.locator('[data-mf-ok="c.0.start_time"]').click();
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.mfOk), 'c.0.start_date', '다음 노란 칸으로 초점');
    await page.locator('[data-mf-ok="c.0.start_date"]').click();
    assert.equal(await page.locator('[data-mf-yellow]').count(), 0);
    assert.equal(await page.locator('[data-mf-pending]').getAttribute('data-mf-pending'), '0');
    await shot(page, `5-check-done-${width}.png`);

    // ④ 글 만들기 주요 정보로
    await page.locator('[data-mf-next]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(new URL(page.url()).pathname, '/admin/write/');
    const r = page.locator('[data-class-row="1"]');
    assert.equal(await r.locator('[data-class-field="name"]').inputValue(), '중1 심화수학');
    assert.equal(await r.locator('[data-class-field="subject"]').inputValue(), '수학');
    assert.equal(await r.locator('[data-class-field="start_date"]').inputValue(), '2027-03-02');
    assert.equal(await r.locator('[data-class-field="end_time"]').inputValue(), '', '비운 칸은 빈칸');
    assert.equal(await page.locator('.adm-h1').textContent(), '글 만들기');
    await page.waitForTimeout(800);
    const kept = await draftText(page);
    assert.ok(kept.includes('class_open'), '기기 보관본이 없음(새로 고침 대비)');
    assert.ok(!kept.includes('[전화번호]') && !kept.includes('문의'), '자료 원문이 기기 보관본에 남음');
    await checkScreen(page, `④ 글 만들기 이어받기 ${width}`, width);
    await shot(page, `6-write-info-${width}.png`);
  });
}

test('360px .docx → 이 기기에서 글자만 보냄 · 자유 글 → 일반 공지 · 글에 넣지 않은 것 → 확인 요청 때 post_sources 에 가린 원문 · 사실 조각', async () => {
  const page = await newPage(360);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
  await page.goto(`${base}/admin/make-from/`);
  await stage(page, 'input');
  await page
    .locator('[data-mf-file]')
    .setInputFiles({ name: '[가짜] 운영안.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: DOCX });
  await page.locator('[data-mf-chosen="docx"]').waitFor();
  assert.match(await page.locator('[data-mf-chosen-note]').textContent(), /표 2개/);
  await readOn(page);
  await stage(page, 'kind');
  const sent = fnCalls(log)[0].body;
  assert.equal(sent.source, 'docx');
  assert.equal(sent.file, undefined, '워드 파일 자체를 보냄');
  assert.ok(sent.text.includes('# 행사 소개') && sent.text.includes('| 주 | 읽을 책 |'), sent.text);
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'general_notice');
  assert.equal(await page.locator('[data-mf-yellow]').count(), 0);
  const omitted = page.locator('details[data-mf-omitted]');
  assert.ok(Number(await omitted.getAttribute('data-mf-omitted')) > 0, '글에 넣지 않은 것 목록이 없음');
  await omitted.locator('summary').click();
  await checkScreen(page, '③ 워드 확인 360', 360);
  // 최종 걸어 보기 1222 G5: 자료로 만들기와 넘어간 글 만들기 화면이 같은 한 줄 걸음(두 벌 아님)
  const FLOW = ['자료 넣기', '무엇을 만들까', '확인', '주요 정보', '만들기', '미리보기', '확인 요청'];
  const navNow = () => page.locator('[data-step-nav] li').evaluateAll((els) => els.map((e) => [e.firstChild.textContent, e.hasAttribute('data-done'), e.getAttribute('aria-current') === 'step']));
  assert.deepEqual((await navNow()).map((x) => x[0]), FLOW);
  assert.deepEqual((await navNow()).map((x) => x[2]), [false, false, true, false, false, false, false], '확인 걸음이 지금');
  await navCheck(page, '③ 확인', { at: 3, names: FLOW });
  await page.locator('[data-mf-next]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  assert.deepEqual((await navNow()).map((x) => x[0]), FLOW, '글 만들기 화면 걸음이 자료로 만들기와 다름');
  assert.deepEqual((await navNow()).map((x) => [x[1], x[2]]), [[true, false], [true, false], [true, false], [false, true], [false, false], [false, false], [false, false]]);
  assert.equal(await page.locator('[data-step-title]').textContent(), '7단계 중 4단계 주요 정보');
  await navCheck(page, '글 만들기 주요 정보', { at: 4, names: FLOW });
  const body = await page.locator('[data-write-step="info"] [data-field="body"]').inputValue();
  assert.ok(body.includes('| 주 | 읽을 책 |'), body);
  // 미리보기 → 확인 요청
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="preview"]').waitFor();
  // 최종 걸어 보기 1222 G4: 만들기 걸음의 [AI 에게 전할 말]에 보낸 자료 글(가린 뒤)이 들어 있다 — 다시 만들 때 "적어 주세요"로 막히지 않는다
  await page.getByRole('button', { name: '이전', exact: true }).click();
  await page.locator('[data-write-step="make"]').waitFor();
  const gMemo = await page.locator('[data-write-step="make"] [data-field="memo"]').inputValue();
  assert.ok(gMemo.includes('행사 소개') && gMemo.includes('읽을 책'), gMemo);
  await navCheck(page, '글 만들기 만들기', { at: 5, names: FLOW });
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="preview"]').waitFor();
  await navCheck(page, '글 만들기 미리보기', { at: 6, names: FLOW });
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
  await navCheck(page, '글 만들기 확인 요청', { at: 7, names: FLOW });
  await page.locator('[data-post-actions] [data-action="request"]').click();
  // [가짜] 대괄호 글자는 한 번 더 누르면 진행(자동 검사의 대괄호 확인)
  const err = page.locator('[data-post-error]:not([hidden])');
  await err.waitFor();
  assert.match(await err.textContent(), /대괄호 글자가 있습니다/);
  await page.locator('[data-post-actions] [data-action="request"]').click();
  await page.locator('[data-write-done]').waitFor();
  const writes = log.filter((l) => (l.table === 'posts' || l.table === 'post_sources') && l.method !== 'GET' && l.method !== 'HEAD');
  assert.deepEqual(
    writes.map((l) => `${l.method} ${l.table}${l.body?.status ? ` ${l.body.status}` : ''}`),
    ['POST posts draft', 'POST post_sources', 'PATCH posts pending'],
  );
  const src = writes[1].body;
  assert.equal(src.input.template, 'general_notice');
  assert.equal(src.input.extract.v, 1);
  assert.equal(src.input.extract.source, 'docx');
  assert.equal(src.input.extract.text, sent.text, '보낸 가린 글이 원문');
  assert.equal(src.input.extract.run_id, 501);
  for (const f of src.input.extract.facts) assert.ok(sent.text.replace(/\s+/g, ' ').includes(f.quote.replace(/\s+/g, ' ')), `자료에 없는 글자: ${f.quote}`);
  assert.equal(src.memo, null);
  assert.equal(src.ai_output.from, 'extract');
  assert.equal(src.ai_output.run_id, 501);
});

for (const [width, name, buffer, format] of [
  [360, '[가짜] 새 반.hwp', HWP, 'hwp'],
  [1280, '[가짜] 새 반.hwpx', HWPX, 'hwpx'],
]) {
  test(`${width}px 한글(.${format}) → 이 기기에서 글자 · 표만 뽑음 → 가림 → AI(가짜) → 노란 칸 → 글 만들기 → 확인 요청 때 자료 기록에 한글 표시`, async () => {
    const page = await newPage(width);
    // 가짜 모드의 워드 응답(fake.ts docxResponse)은 반 칸이 없어, 노란 칸을 보려고 같은 글자를 메모 가짜 응답 길로 돌린다.
    // 화면이 보낸 요청(source docx · 가린 글자)은 log 로 따로 본다 — 서버 맞대기(자료 글자에 quote 가 있는지)는 그대로 돈다.
    const fake = extractFn();
    const log = await mock(page, ref, {
      admin: MANAGER,
      tables: { posts: [], post_sources: [] },
      keepInserts: true,
      functions: { 'ai-extract': (body) => fake({ ...body, source: 'memo' }) },
    });
    await page.goto(`${base}/admin/make-from/`);
    await stage(page, 'input');
    await page.locator('[data-mf-file]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
    await page.locator('[data-mf-chosen="hwp"]').waitFor();
    const note = await page.locator('[data-mf-chosen-note]').textContent();
    assert.match(note, new RegExp(`^한글\\(\\.${format}\\)에서 문단 2개 · 표 1개 · 글자 [0-9,]+자를 읽었습니다\\.$`), note);
    // 두 형식 모두 번호 · 글머리표 · 제목을 읽는다 — 읽지 않는다는 낡은 안내가 없다
    assert.equal(await page.locator('[data-mf-hwp-skip]').textContent(), MF_TEXT.hwpSkip);
    assert.doesNotMatch(await page.locator('[data-mf-chosen]').textContent(), /글머리표|보통 문단으로/);
    assert.match(await page.locator('[data-mf-chosen]').textContent(), /한글 파일은 이 기기에서 글자 · 표만 뽑아 보냅니다/);
    assert.equal(await page.locator('[data-mf-error]:not([hidden])').count(), 0);
    await checkScreen(page, `① 한글 고름 ${width}`, width);
    await shot(page, `9-hwp-chosen-${width}.png`);
    await readOn(page);
    await stage(page, 'kind');
    const sent = fnCalls(log)[0].body;
    assert.equal(sent.source, 'docx', '한글 글자는 워드와 같은 글자 길');
    assert.equal(sent.file, undefined, '한글 파일 자체를 보냄');
    assert.ok(sent.text.includes('| 반 | 요일 |') && sent.text.includes('| [가짜] 중1 심화수학 | 화목 |'), sent.text);
    assert.ok(!sent.text.includes(PHONE) && sent.text.includes('[전화번호]'), '보내기 전에 가리지 않음');
    assert.equal(await page.locator('[data-mf-suggest]').getAttribute('data-mf-suggest'), 'class_open');
    await page.locator('[data-mf-keep]').click();
    await stage(page, 'check');
    const yellow = await page.locator('[data-mf-yellow]').evaluateAll((els) => els.map((e) => e.dataset.mfYellow));
    assert.ok(yellow.includes('c.0.start_date'), yellow.join());
    const kind = page.locator('[data-source-view] [data-source-kind]');
    assert.equal(await kind.getAttribute('data-source-kind'), format);
    const kindText = await kind.textContent();
    assert.ok(kindText.startsWith(`한글(.${format})에서 뽑은 글자`) && !kindText.includes('워드'), kindText);
    await checkScreen(page, `③ 한글 확인 ${width}`, width);
    await shot(page, `9-hwp-check-${width}.png`);
    for (const key of yellow) await page.locator(`[data-mf-ok="${key}"]`).click();
    assert.equal(await page.locator('[data-mf-yellow]').count(), 0);
    await page.locator('[data-mf-next]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.locator('[data-class-row="1"] [data-class-field="start_date"]').inputValue(), '2027-03-02');
    await shot(page, `9-hwp-write-${width}.png`);
    // 개강반: 주요 정보 → 만들기 → 미리보기
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="make"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    // 확인 요청([가짜] 대괄호 확인이 뜨면 한 번 더)
    const requestBtn = page.locator('[data-post-actions] [data-action="request"]');
    const done = page.locator('[data-write-done]');
    await requestBtn.click();
    await Promise.race([done.waitFor(), page.locator('[data-post-error]:not([hidden])').waitFor()]);
    if (!(await done.count())) {
      await shot(page, `9-hwp-request-${width}.png`);
      await requestBtn.click();
      await done.waitFor();
    }
    const src = log.find((l) => l.table === 'post_sources' && l.method === 'POST').body;
    assert.deepEqual([src.input.extract.source, src.input.extract.file], ['docx', format]);
    assert.equal(src.input.extract.text, sent.text, '보낸 가린 글이 원문');
  });
}

for (const width of [360, 1280]) {
  test(`${width}px 자동 번호 · 글머리표 · 개요가 든 .hwp → 번호는 글자로, 개요는 제목으로 보냄 · 모양을 모르는 번호는 적지 않고 견주어 보라고 알림`, async () => {
    const page = await newPage(width);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
    await page.goto(`${base}/admin/make-from/`);
    await stage(page, 'input');
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 운영안.hwp', mimeType: 'application/octet-stream', buffer: HWP_NUMBERED });
    await page.locator('[data-mf-chosen="hwp"]').waitFor();
    assert.match(await page.locator('[data-mf-chosen-note]').textContent(), /^한글\(\.hwp\)에서 제목 2개 · 문단 /);
    const chosen = await page.locator('[data-mf-chosen]').textContent();
    assert.doesNotMatch(chosen, /글머리표 기호|보통 문단으로/);
    assert.ok(chosen.includes('읽지 못한 것: 일부 자동 번호.') && chosen.includes('원본과 견주어 확인해 주세요.'), chosen);
    await checkScreen(page, `① 번호 든 옛 한글 고름 ${width}`, width);
    await shot(page, `11-hwp-number-chosen-${width}.png`);
    await readOn(page);
    await stage(page, 'kind');
    const { text } = fnCalls(log)[0].body;
    for (const want of ['# 1. 행사 소개', '# 2. 진행 방법', '1) [가짜] 매주 한 권을 읽습니다.', '\n[가짜] 책은 센터에서 빌려 줍니다.', '2) [가짜] 마지막 주에 발표합니다.\n○ [가짜] 공책', '| 주 | 읽을 책 |']) assert.ok(text.includes(want), `${want}\n---\n${text}`);
  });

  test(`${width}px 자동 번호 · 글머리표 · 개요가 든 .hwpx → 번호는 글자로, 개요는 제목으로 보냄 → 확인 → 글 만들기 본문에 소제목`, async () => {
    const page = await newPage(width);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
    await page.goto(`${base}/admin/make-from/`);
    await stage(page, 'input');
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 운영안.hwpx', mimeType: 'application/octet-stream', buffer: HWPX_NUMBERED });
    await page.locator('[data-mf-chosen="hwp"]').waitFor();
    assert.match(await page.locator('[data-mf-chosen-note]').textContent(), /^한글\(\.hwpx\)에서 제목 2개 · 문단 /);
    const chosen = await page.locator('[data-mf-chosen]').textContent();
    assert.doesNotMatch(chosen, /글머리표 기호|보통 문단으로/);
    assert.ok(chosen.includes(HWP_WARNING_TEXT.doubt), chosen);
    await checkScreen(page, `① 번호 든 한글 고름 ${width}`, width);
    await shot(page, `11-hwpx-number-chosen-${width}.png`);
    await readOn(page);
    await stage(page, 'kind');
    const { text } = fnCalls(log)[0].body;
    for (const want of ['# I. 행사 소개', '# II. 진행 방법', '1. [가짜] 매주 한 권을 읽습니다.\n  가. [가짜] 책은 센터에서 빌려 줍니다.\n  나. [가짜] 다 읽으면 이야기를 나눕니다.\n2. [가짜] 마지막 주에 발표합니다.\n○ [가짜] 공책', '[가짜] 읽을 책 표\n\n| 주 | 읽을 책 |']) assert.ok(text.includes(want), `${want}\n---\n${text}`);
    await page.locator('[data-mf-keep]').click();
    await stage(page, 'check');
    await checkScreen(page, `③ 번호 든 한글 확인 ${width}`, width);
    await shot(page, `11-hwpx-number-check-${width}.png`);
    await page.locator('[data-mf-next]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    const body = await page.locator('[data-write-step="info"] [data-field="body"]').inputValue();
    assert.ok(body.includes('## I. 행사 소개') && body.includes('## II. 진행 방법'), body);
    await shot(page, `11-hwpx-number-write-${width}.png`);
  });
}

test('360px 무거운 한글 파일: 읽는 중 표시 · 화면이 굳지 않음(일꾼 스레드) · 너무 복잡 안내는 파일 단추 바로 아래', async () => {
  const page = await newPage(360);
  await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn() } });
  await page.goto(`${base}/admin/make-from/`);
  await stage(page, 'input');
  // 가장 긴 멈춤(long task) · 읽는 중 표시가 한 번이라도 떴는지
  await page.evaluate(() => {
    window.__longest = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__longest = Math.max(window.__longest, e.duration);
    }).observe({ type: 'longtask', buffered: false });
    window.__picking = '';
    new MutationObserver(() => {
      const el = document.querySelector('[data-mf-picking] [role="status"]');
      if (el) window.__picking = el.textContent;
    }).observe(document.body, { childList: true, subtree: true });
  });
  const t0 = Date.now();
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 무거운 표.hwpx', mimeType: 'application/octet-stream', buffer: HWPX_GRID });
  await page.locator('[data-mf-file-error]').waitFor();
  const took = Date.now() - t0;
  assert.equal(await fileErrorText(page), HWP_ERROR_TEXT.too_complex);
  await fileErrorNearButtons(page);
  assert.equal(await page.evaluate(() => window.__picking), '[가짜] 무거운 표.hwpx 파일을 읽는 중입니다.');
  const longest = await page.evaluate(() => window.__longest);
  console.log(`  무거운 한글 파일: ${took}ms 만에 안내, 화면 가장 긴 멈춤 ${Math.round(longest)}ms`);
  assert.ok(longest < 500, `화면이 ${longest}ms 굳음`);
  assert.ok(took < 5000, `${took}ms`);
  await checkScreen(page, '무거운 한글 파일 안내 360', 360);
  await shot(page, '10-hwp-too-complex-360.png');
  // 같은 화면에서 읽을 수 있는 파일을 고르면 안내는 사라지고 결과 한 줄
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 새 반.hwp', mimeType: 'application/octet-stream', buffer: HWP });
  await page.locator('[data-mf-chosen="hwp"]').waitFor();
  assert.equal(await page.locator('[data-mf-file-error]').count(), 0);
});

test('360px PDF → 파일째 · 칸은 "확인 필요"(노란 칸) → [직접 쓰기로 계속]는 틀 고르기부터, 본문에 문장 · 표', async () => {
  const page = await newPage(360);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 안내.pdf', mimeType: 'application/pdf', buffer: PDF });
  await page.locator('[data-mf-chosen="pdf"]').waitFor();
  assert.match(await page.locator('[data-mf-chosen]').textContent(), /학생 이름 · 전화번호가 든 자료는 올리지 마세요/);
  await page.locator('[data-mf-read]').click();
  await stage(page, 'kind');
  const sent = fnCalls(log)[0].body;
  assert.deepEqual([sent.source, sent.file.mime, sent.text], ['pdf', 'application/pdf', undefined]);
  assert.equal(Buffer.from(sent.file.data, 'base64').subarray(0, 5).toString(), '%PDF-');
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  const yellow = await page.locator('[data-mf-yellow]').count();
  assert.ok(yellow > 0, 'PDF 칸이 노란 칸이 아님');
  assert.match(await page.locator('[data-mf-yellow]').first().textContent(), /파일에서 읽은 값이라/);
  assert.equal(await page.locator('[data-source-notext]').count(), 1, 'PDF 는 원문 글자 없음 안내');
  const factsTitle = await page.locator('[data-source-view] .adm-progress__t').first().textContent();
  assert.equal(factsTitle, '자료에서 가져온 내용', 'PDF 에 "누르면 원문의 그 자리로" 제목');
  await checkScreen(page, '③ PDF 확인 360', 360);
  await shot(page, '7-check-pdf-360.png');
  await page.locator('[data-mf-to-direct]').click();
  await page.locator('[data-write-step="pick"]').waitFor();
  assert.equal(await page.locator('[data-make-from-link]').count(), 1, '틀 고르기에 자료로 만들기 진입 링크');
});

test('360px 글 만들기 조각이 늦음 · 못 받음(2026-12-27 첫 스크립트 나누기): 누르자마자 여는 중 안내 · 못 받으면 알리고 자료 그대로 → 다시 누르면 한 번만 넘어감', async () => {
  const page = await newPage(360);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
  const held = [];
  let cut = true;
  const url = /\/_astro\/write\.[\w-]+\.js$/;
  await page.route(url, (r) => (cut ? r.abort() : void held.push(r)));
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-file]').waitFor({ state: 'attached', timeout: 12_000 }).catch(() => {});
  assert.equal(await page.locator('[data-mf-file]').count(), 1, '글 만들기 조각이 없으면 자료로 만들기가 열리지 않음');
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 안내.pdf', mimeType: 'application/pdf', buffer: PDF });
  await page.locator('[data-mf-chosen="pdf"]').waitFor();
  await page.locator('[data-mf-read]').click();
  await stage(page, 'kind');
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  const go = page.locator('[data-mf-to-direct]');
  await go.click();
  await page.locator('[data-mf-error]:not([hidden])').waitFor({ timeout: 12_000 }).catch(() => {});
  assert.equal(await page.locator('[data-mf-error]:not([hidden])').count(), 1, '조각을 못 받았는데 알리지 않음(또는 처음부터 받음)');
  assert.equal(await errorText(page), PART_WAIT_TEXT.writeFailed);
  assert.equal(await page.locator('[data-mf-stage="check"]').count(), 1, '넣은 자료가 사라짐');
  await checkScreen(page, '글 만들기 조각 못 받음 360', 360);

  cut = false;
  await go.click();
  const wait = page.locator('[data-mf-opening]');
  await wait.waitFor({ timeout: 3000 });
  assert.equal(await wait.textContent(), PART_WAIT_TEXT.write);
  await go.click({ force: true });
  assert.equal(await wait.count(), 1);
  await page.waitForTimeout(300);
  assert.equal(held.length, 1, '조각을 여러 번 받음');
  await page.unroute(url);
  await held[0].continue();
  await page.locator('[data-write-step="pick"]').waitFor();
  assert.equal(await page.locator('[data-write-step="pick"]').count(), 1);
  assert.equal(await wait.count(), 0, '여는 중 안내가 남음');
  assert.equal(fnCalls(log).length, 1, 'AI 를 다시 부름');
});

test('360px 설명회 자료: 칸 이름(장소 · 정원)을 사람 이름으로 묻지 않고 그대로 읽음 · 미리보기 안내의 단계 번호 = 걸음 줄 번호', async () => {
  const page = await newPage(360);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [], events: [] }, functions: { 'ai-extract': suggestFn('event_notice') } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.getByLabel('메모 붙여넣기').fill('[가짜] 예비 중등 설명회\n일시: 2027년 1월 16일 오전 10시 30분\n대상: 초6 학부모\n장소: [가짜] 강당\n대상: 초6 학생\n정원: 20명');
  await readOn(page);
  await page.locator('[data-mf-stage="kind"], [data-ai-ask="input"]').first().waitFor();
  const asked = await page.locator('[data-ai-ask="input"] [data-ai-ask-item]').evaluateAll((els) => els.map((e) => e.dataset.aiAskItem));
  assert.deepEqual(asked, [], '칸 이름을 사람 이름으로 물음');
  const sent = fnCalls(log)[0].body;
  assert.match(sent.text, /장소: \[가짜\] 강당[\s\S]*정원: 20명/, '칸 이름이 가려짐');
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  for (let i = 0; i < 20 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
  await page.locator('[data-mf-next]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  await page.locator('[data-field="title"]').fill('[가짜] 예비 중등 설명회');
  await page.locator('[data-field="ev_at"]').fill('2027-01-16T10:30');
  await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill('[가짜] 안내 문장입니다.');
  const at = (await page.locator('[data-step-title]').textContent()).match(/(\d)단계 주요 정보/)[1];
  await page.locator('[data-post-actions] [data-action="next"]').click();
  await page.locator('[data-write-step="preview"]').waitFor();
  const told = (await page.locator('main').textContent()).match(/\d단계 주요 정보에서 고칩니다/g);
  assert.deepEqual([...new Set(told)], [`${at}단계 주요 정보에서 고칩니다`], '안내의 단계 번호가 걸음 줄과 다름');
});

for (const width of [360, 1280]) {
  test(`${width}px 설명회 자료의 "신청 마감: …"이 [신청 마감] 칸으로 이어지고 어디서 왔는지 보임 — 비면 방문자가 행사 시작까지 신청한다(하루 따라가기 2026-12-25)`, async () => {
    const page = await newPage(width);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [], events: [] }, functions: { 'ai-extract': suggestFn('event_notice') } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    await page.getByLabel('메모 붙여넣기').fill('[가짜] 예비 중등 설명회\n일시: 2099년 1월 16일 오전 10시 30분\n대상: 초6 학부모\n장소: [가짜] 강당\n신청 마감: 2099년 1월 14일\n정원: 20명');
    await readOn(page);
    await page.locator('[data-mf-stage="kind"]').waitFor();
    await page.locator('[data-mf-keep]').click();
    await stage(page, 'check');
    for (let i = 0; i < 20 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
    await page.locator('[data-mf-next]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    const apply = page.locator('[data-field="ev_apply"]');
    assert.equal(await apply.inputValue(), '2099-01-14', '자료의 신청 마감이 칸으로 이어지지 않음');
    assert.equal(await apply.isVisible(), true, '채운 칸이 접혀 있음');
    const note = page.locator('[data-ev-deadline-note]');
    assert.match(await note.textContent(), /신청 마감: 2099년 1월 14일.*맞는지 보세요/);
    await apply.scrollIntoViewIfNeeded();
    await checkScreen(page, `자료의 신청 마감 ${width}`, width);
    await apply.fill('2099-01-10');
    assert.equal(await note.isHidden(), true, '직접 고친 뒤에도 자료에서 넣었다고 함');
  });
}

test('360px 설명회로 만든 자료 글: 저장 전 새로 고침에도 기기 보관본에 자료 표시(from extract)가 남음 · 자료 원문은 없음', async () => {
  const page = await newPage(360);
  await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [], events: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
  await page.goto(`${base}/admin/make-from/`);
  await stage(page, 'input');
  await page.getByLabel('메모 붙여넣기').fill(`${M1} 문의 ${PHONE}`);
  await readOn(page);
  await stage(page, 'kind');
  await page.locator('[data-mf-other] summary').click();
  await page.locator('[data-mf-kind="event_notice"]').click();
  await stage(page, 'check');
  assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'event_notice');
  for (let i = 0; i < 20 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
  assert.equal(await page.locator('[data-mf-yellow]').count(), 0);
  await page.locator('[data-mf-next]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  await page.waitForTimeout(800);
  const stored = () =>
    page.evaluate(() =>
      Object.keys(localStorage)
        .filter((k) => k.startsWith('weiz.admin.draft'))
        .map((k) => JSON.parse(localStorage.getItem(k) ?? 'null')),
    );
  const before = await stored();
  assert.equal(before.length, 1);
  assert.equal(before[0].template, 'event_notice');
  assert.equal(before[0].ai?.from, 'extract', '설명회 자료 글의 보관본에 자료 표시가 없음');
  assert.ok(!JSON.stringify(before).includes('[전화번호]'), '자료 원문이 기기 보관본에 남음');
  // 새로 고침 → 보관본으로 이어 하기 → 다시 보관해도 자료 표시 유지
  await page.reload();
  await page.locator('[data-resume]').waitFor();
  await page.locator('[data-write-step="info"] [data-field="title"]').fill('[가짜] 설명회 새 제목');
  await page.waitForTimeout(800);
  const after = await stored();
  assert.equal(after[0].fields.title, '[가짜] 설명회 새 제목', '새로 고침 뒤 다시 보관되지 않음');
  assert.equal(after[0].ai?.from, 'extract', '새로 고침 뒤 자료 표시가 사라짐');
  assert.equal(after[0].ai?.run_id, 501);
});

test('360px 사진 → 1600px 로 줄여 인라인 · 사람 이름 물음 → name_answers · 배포 전(404) 안내 · [처음부터 다시]', async () => {
  const page = await newPage(360);
  let n = 0;
  const real = extractFn();
  const log = await mock(page, ref, {
    admin: MANAGER,
    tables: { posts: [] },
    // 판 확인({})은 세지 않는다 — 첫 자료 읽기 요청만 404
    functions: { 'ai-extract': async (b) => (b && 'source' in b && ++n === 1 ? { http: 404, body: { code: 'NOT_FOUND' } } : real(b)) },
  });
  await page.goto(`${base}/admin/make-from/`);
  await page.getByLabel('메모 붙여넣기').fill('[가짜] 민준이가 발표했습니다. 중1 수학반 3월 2일 개강');
  // 짧은 메모: 먼저 "빠진 것만 알려 주세요"(한 번만) → [이대로 읽기] → 보내기 전에 이름을 묻는다(서버에 가지 않음)
  await page.locator('[data-mf-read]').click();
  await page.locator('[data-mf-before]').waitFor();
  assert.equal(fnCalls(log).length, 0);
  await page.locator('[data-mf-before-skip]').click();
  await page.locator('[data-ai-ask="input"] [data-ai-ask-item]').first().waitFor();
  assert.equal(await page.locator('[data-mf-before]').count(), 0, '되묻기는 한 번만');
  assert.equal(await page.locator('[data-ai-ask="input"] .adm-ask__title').textContent(), '사람 이름인지 확인해 주세요', '글 만들기와 같은 제목(통합 점검 2번)');
  // 답하기 전에 다시 누르면 글 만들기와 같은 알림 띠, 답하면 걷힘
  await page.locator('[data-mf-read]').click();
  assert.equal(await page.locator('[data-ai-ask-first]').textContent(), '사람 이름인지 먼저 답해 주세요.');
  assert.equal(fnCalls(log).length, 0);
  assert.equal(fnCalls(log).length, 0);
  await checkScreen(page, '이름 물음 360', 360);
  await page.locator('[data-ai-ask="input"] [data-action="ask-no"]').first().click();
  assert.equal(await page.locator('[data-ai-ask-first]').count(), 0, '다 답하면 알림 띠가 걷힘');
  await page.locator('[data-mf-read]').click();
  assert.equal(await errorText(page), '지금은 자료 읽기를 쓸 수 없습니다. [직접 쓰기]로 칸에 직접 넣어 주세요.');
  assert.deepEqual(fnCalls(log)[0].body.name_answers.not_names.length, 1);
  await page.locator('[data-mf-read]').click();
  await stage(page, 'kind');
  await page.locator('[data-mf-restart]').click();
  await stage(page, 'input');
  // 사진: 4032×3024 → 긴 변 1600
  await page.getByLabel('메모 붙여넣기').fill('');
  await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 캡처.jpg', mimeType: 'image/jpeg', buffer: await photo() });
  await page.locator('[data-mf-chosen="image"]').waitFor();
  await fakeFaces(page);
  await readOn(page, {});
  await stage(page, 'kind');
  const sent = fnCalls(log).at(-1).body;
  assert.equal(sent.source, 'image');
  const dims = await page.evaluate(async (b64) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/webp;base64,${b64}`)).blob());
    return [bmp.width, bmp.height];
  }, sent.file.data);
  assert.equal(Math.max(...dims), 1600, dims.join('x'));
});

// ── 새 판(#166 든 ai-extract — 응답에 build) ───────────
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
/** 반 표 셋(둘은 읽힘 · 하나는 반을 못 읽음) */
const DOCX_CLASSES = docx(
  [
    P('[가짜] 겨울 새 반 안내', 'Title'),
    P('[가짜] 평일반'),
    TBL([
      ['반', '과목', '학년', '요일', '시간', '개강일'],
      ['[가짜] 반1', '수학', '중2', '화, 목', '17:00~19:00', '2027-03-02'],
      ['[가짜] 반2', '과학', '중3', '월, 수', '18:00~20:00', '2027-03-03'],
    ]),
    P('[가짜] 주말반'),
    TBL([
      ['반', '학년', '요일', '시간'],
      ['[가짜] 주말반', '초6', '토', '13:00~15:00'],
    ]),
    TBL([
      ['반', '대상', '비고'],
      ['[가짜] 안내', '[가짜] 모두', '[가짜] 자세한 것은 따로'],
    ]),
  ].join(''),
);

for (const width of [360, 1280]) {
  test(`${width}px 새 판: 판 확인은 탭마다 한 번(AI · 기록 없음) · 수업 살펴보기는 보내지 않고 글 만들기로 · 사진 2장 + 워드 + 메모 → 목록 · 차례 · 빼기 · "파일 n/5" → files 차례대로`, async () => {
    const page = await newPage(width);
    const fake = extractFn({ build: true });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': fake } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    assert.equal(probeCalls(log).length, 1);
    assert.deepEqual(probeCalls(log)[0].body, {}, '판 확인은 빈 요청');
    assert.equal(fake.seen.begins, 0, '판 확인이 기록(ai_runs)을 시작함');
    assert.equal(await page.locator('[data-mf-one]').count(), 0);
    assert.equal(await page.locator('[data-mf-file]').getAttribute('multiple'), '');
    assert.equal(await page.locator('[data-mf-count-files]').textContent(), 'PDF · 사진 0/6');
    // 같은 탭에서 다시 열어도 판 확인은 다시 하지 않는다
    await page.reload();
    await page.locator('[data-mf-level="new"]').waitFor();
    assert.equal(probeCalls(log).length, 1);

    // 수업 살펴보기: 보내지 않고 글 만들기(사진 얼굴 가리기)로
    const hint = page.locator('[data-mf-hint]');
    const hintTags = await page.locator('[data-mf-hint] option').evaluateAll((els) => els.map((e) => e.value));
    assert.ok(hintTags.includes('class_look') && hintTags.includes('study_note') && hintTags.includes('newsletter'), hintTags.join());
    await hint.selectOption('class_look');
    const gate = page.locator('[data-mf-gate="class_look"]');
    assert.match(await gate.textContent(), /사진 얼굴 가리기/);
    assert.equal(await gate.locator('[data-mf-gate-go]').getAttribute('href'), '/admin/write/?template=class_look');
    await page.getByLabel('메모 붙여넣기').fill(`${M1} 문의 ${PHONE}`);
    // 이 종류에서 되지 않는 [자료 읽기] 대신 아래 줄에도 그 화면으로 가는 단추(만들기 걷기 1226)
    assert.ok(await page.locator('[data-mf-read]').isHidden(), '이 종류에서 막히는 [자료 읽기]가 보임');
    assert.deepEqual(await page.locator('[data-post-actions] .adm-btn--primary:visible').allTextContents(), ['글 만들기에서 수업 살펴보기 쓰기']);
    assert.equal((await page.locator('main').textContent()).split('사진 얼굴 가리기를 거쳐야').length, 2, '관문 글은 한 번만');
    assert.match(await gate.textContent(), /^수업 살펴보기는 사진 얼굴 가리기/, '받침에 맞는 조사');
    assert.equal(fnCalls(log).length, 0, '관문 틀인데 보냄');
    await checkScreen(page, `① 관문 ${width}`, width);
    await shot(page, `11-gate-${width}.png`);
    await hint.selectOption('');

    // 여러 파일: 사진 2장(한 번에) + 워드
    const img = await photo();
    await page.locator('[data-mf-photo]').setInputFiles([
      { name: '[가짜] 캡처1.jpg', mimeType: 'image/jpeg', buffer: img },
      { name: '[가짜] 캡처2.jpg', mimeType: 'image/jpeg', buffer: img },
    ]);
    await page.locator('[data-mf-item="1"][data-mf-chosen="image"]').waitFor();
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 운영안.docx', mimeType: DOCX_MIME, buffer: DOCX });
    await page.locator('[data-mf-item="2"][data-mf-chosen="docx"]').waitFor();
    assert.equal(await page.locator('[data-mf-count-files]').textContent(), 'PDF · 사진 2/5 · 문서 1개', '워드 · 메모와 함께면 5개까지 · 워드는 따로 셈(G1)');
    assert.equal(await page.locator('[data-mf-pick-file]').textContent(), '파일 고르기(더 고르기)');
    // 차례: 워드를 위로 → 캡처1 · 워드 · 캡처2, 캡처1 빼기 → 워드 · 캡처2
    await page.locator('[data-mf-item="2"] [data-mf-up]').click();
    assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-mf-item]')?.getAttribute('data-mf-item')), '1', '옮긴 줄로 초점');
    await page.locator('[data-mf-item="0"] [data-mf-drop]').click();
    const kinds = await page.locator('[data-mf-item]').evaluateAll((els) => els.map((e) => e.dataset.mfChosen));
    assert.deepEqual(kinds, ['docx', 'image']);
    assert.equal(await page.locator('[data-mf-count-files]').textContent(), 'PDF · 사진 1/5 · 문서 1개');
    assert.equal(await page.locator('[data-mf-item="0"] [data-mf-up]').isDisabled(), true);
    await checkScreen(page, `① 여러 파일 ${width}`, width);
    await shot(page, `12-files-${width}.png`);

    await fakeFaces(page);
    await readOn(page, {});
    await stage(page, 'kind');
    const sent = fnCalls(log)[0].body;
    assert.equal(sent.source, 'docx');
    assert.equal(sent.file, undefined, '옛 모양 file 로 보냄');
    assert.equal(sent.files.length, 1);
    assert.match(sent.files[0].mime, /^image\//);
    assert.ok(sent.text.startsWith('== 문서 1 ==') && sent.text.includes('== 메모 ==') && sent.text.includes('[전화번호]') && !sent.text.includes(PHONE), sent.text);
    assert.ok(!sent.text.includes('운영안.docx'), '파일 이름을 보냄');
    assert.equal(sent.kind_hint, undefined, '모름인데 kind_hint');
    assert.equal(fake.seen.begins, 1);
    await shot(page, `12-files-kind-${width}.png`);
  });
}

test('360px 새 판: 반 표 여럿 → 프로그램이 모두 읽어 반 칸에(classes_read) · 못 읽은 표는 ③ 에 [반 더하기] 안내 · kind_hint', async () => {
  const page = await newPage(360);
  const fake = extractFn({ build: true });
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': fake } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-hint]').selectOption('class_open');
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 새 반.docx', mimeType: DOCX_MIME, buffer: DOCX_CLASSES });
  await page.locator('[data-mf-chosen="docx"]').waitFor();
  assert.match(await page.locator('[data-mf-chosen-note]').textContent(), /표 3개/);
  await readOn(page);
  await stage(page, 'kind');
  const sent = fnCalls(log)[0].body;
  assert.deepEqual([sent.kind_hint, sent.classes_read], ['class_open', true]);
  // 가짜 워드 응답은 반 칸이 비어 있다 → 프로그램이 읽은 반을 넣는다
  if ((await page.locator('[data-mf-suggest]').getAttribute('data-mf-suggest')) !== 'class_open') {
    await page.locator('[data-mf-other] summary').click();
    await page.locator('[data-mf-kind="class_open"]').click();
  } else await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'class_open');
  for (const [i, name] of ['[가짜] 반1', '[가짜] 반2', '[가짜] 주말반'].entries()) assert.match(await page.locator(`[data-mf-field="c.${i}.name"]`).textContent(), new RegExp(name.replace(/[[\]]/g, '\\$&')));
  assert.equal(await page.locator('[data-mf-field="c.3.name"]').count(), 0);
  const notes = page.locator('[data-mf-class-notes]');
  assert.equal(await notes.getAttribute('data-mf-class-notes'), '1');
  assert.match(await notes.textContent(), /반 표 3\(반 · 대상 · 비고\)에서 반을 읽지 못했습니다\..*\[반 더하기\]/);
  await checkScreen(page, '③ 반 표 여럿 360', 360);
  await shot(page, '13-classes-360.png');
});

test('360px 새 판: 짧은 메모 → "빠진 것만 알려 주세요" 한 번 → 넣은 값은 보낼 글 끝 줄로 · [넣고 읽기]', async () => {
  const page = await newPage(360);
  const fake = extractFn({ build: true });
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': fake } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.getByLabel('메모 붙여넣기').fill('[가짜] 겨울 설명회 합니다');
  await page.locator('[data-mf-read]').click();
  const box = page.locator('[data-mf-before]');
  await box.waitFor();
  assert.equal(await box.getAttribute('data-mf-before'), '4', '종류를 몰라도 네 칸');
  assert.equal(await page.locator('[data-mf-before-pick]').count(), 1);
  await page.locator('[data-mf-hint]').selectOption('event_notice');
  assert.equal(await page.locator('[data-mf-before]').getAttribute('data-mf-before'), '4');
  await page.locator('[data-mf-before-field="b.date"]').fill('2027-01-16');
  await page.locator('[data-mf-before-field="b.place"]').fill('[가짜] 3층 강의실');
  assert.equal(fnCalls(log).length, 0);
  // 위 칸 이름과 다른 제목 · 주 단추는 [넣고 읽기] 하나(아래 [자료 읽기]는 흐리게 막음)
  assert.equal(await page.locator('#mf-before-h').textContent(), '빠진 것만 알려 주세요');
  const readBtn = page.locator('[data-mf-read]');
  assert.ok(await readBtn.isDisabled(), '되묻기 동안 아래 [자료 읽기] 막힘');
  assert.equal(await readBtn.getAttribute('aria-describedby'), 'mf-before-help', '막힌 까닭을 위 상자 안내로 읽음');
  assert.ok(!(await readBtn.getAttribute('class')).includes('adm-btn--primary'));
  assert.equal(await page.locator('.adm-btn--primary:visible').count(), 1, '짙은 주 단추 하나');
  await checkScreen(page, '① 되묻기 360', 360);
  await shot(page, '14-before-360.png');
  await page.locator('[data-mf-before-send]').click();
  await stage(page, 'kind');
  const sent = fnCalls(log)[0].body;
  assert.ok(sent.text.endsWith('날짜: 2027-01-16\n장소: [가짜] 3층 강의실'), sent.text);
  assert.equal(sent.kind_hint, 'event_notice');
  // 처음부터 다시 → 되묻기도 처음부터
  await page.locator('[data-mf-restart]').click();
  await stage(page, 'input');
  assert.equal(await page.locator('[data-mf-before]').count(), 0);
});

for (const width of [360, 1280]) {
  test(`${width}px 종류 "모름" + 짧은 메모: 고르지 않아도 메모에 없는 칸만 묻는다 → 넣은 값은 보낼 글 끝 줄로 · 종류를 골라도 답이 남음 · 읽은 뒤 다시 묻지 않음`, async () => {
    const page = await newPage(width);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': suggestFn('event_notice') } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    await page.getByLabel('메모 붙여넣기').fill('[가짜] 1월 16일 중2 설명회');
    await page.locator('[data-mf-read]').click();
    await page.locator('[data-mf-before]').waitFor();
    const keys = () => page.locator('[data-mf-before-field]').evaluateAll((els) => els.map((e) => e.dataset.mfBeforeField));
    assert.deepEqual(await keys(), ['b.start_time', 'b.place'], '메모에 있는 날짜 · 대상은 묻지 않음');
    assert.match(await page.locator('[data-mf-before-pick]').textContent(), /종류에 맞는 칸으로 바뀝니다/);
    await checkScreen(page, `① 모름 되묻기 ${width}`, width);
    await shot(page, `60-before-unknown-${width}.png`);
    await page.locator('[data-mf-before-field="b.place"]').fill('[가짜] 3층 강의실');
    await page.locator('[data-mf-hint]').selectOption('event_notice');
    assert.equal(await page.locator('[data-mf-before-field="b.place"]').inputValue(), '[가짜] 3층 강의실', '종류를 골라도 적은 답은 그대로');
    await page.locator('[data-mf-hint]').selectOption('');
    await page.locator('[data-mf-before-field="b.start_time"]').fill('14:00');
    await page.locator('[data-mf-before-send]').click();
    await stage(page, 'kind');
    const sent = fnCalls(log)[0].body;
    assert.ok(sent.text.includes('시간: 14:00') && sent.text.includes('장소: [가짜] 3층 강의실'), sent.text);
    assert.equal(sent.kind_hint, undefined);
    await page.locator('[data-mf-keep]').click();
    await stage(page, 'check');
    const again = await page.locator('[data-mf-missing-field]').evaluateAll((els) => els.map((e) => e.dataset.mfMissingField));
    assert.ok(!again.includes('ev.start_time') && !again.includes('ev.place'), again.join());
  });
}

test('360px 종류 "모름": 날짜 · 시각 · 장소 · 대상이 다 있는 짧은 메모는 묻지 않고 바로 읽는다', async () => {
  const page = await newPage(360);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn({ build: true }) } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.getByLabel('메모 붙여넣기').fill('[가짜] 1월 16일 오후 2시 중2 설명회\n장소: [가짜] 3층');
  await page.locator('[data-mf-read]').click();
  await page.locator('[data-mf-before], [data-mf-stage="kind"]').first().waitFor({ timeout: 60_000 });
  assert.equal(await page.locator('[data-mf-before]').count(), 0);
  assert.equal(fnCalls(log).length, 1);
});

for (const width of [360, 1280]) {
  test(`${width}px 아이폰 HEIC 를 [파일 고르기]로: 이 기기가 열 수 있으면 사진으로 바꿔 넣고 보낸다 · 못 열면 [사진/캡처] 안내`, async () => {
    const page = await newPage(width);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn({ build: true }) } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    // 허용 목록: [파일 고르기]에만 HEIC · HEIF
    const accept = (sel) => page.locator(sel).getAttribute('accept');
    for (const t of ['.heic', '.heif', 'image/heic', 'image/heif']) assert.ok((await accept('[data-mf-file]')).split(',').includes(t), `[파일 고르기] 허용 목록에 ${t} 없음`);
    assert.ok(!/hei[cf]/i.test(await accept('[data-mf-photo]')), '[사진/캡처]에는 넣지 않음(아이폰이 JPG 로 바꿔 줌)');
    // 이 브라우저는 HEIC 를 열지 못한다 — 깨진 자료는 안내, 이름만 HEIC 인 열리는 사진은 아이폰처럼 바꿔 넣는다
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 못 여는.heic', mimeType: 'image/heic', buffer: Buffer.from('ftypheic fake'.repeat(40)) });
    const told = page.locator('[data-mf-stage="input"]').getByText(/아이폰 사진\(HEIC\)/).first();
    await told.waitFor();
    assert.match(await told.textContent(), /이 기기에서는 아이폰 사진\(HEIC\)을 열지 못해.*\[사진\/캡처\]/);
    assert.equal(await page.locator('[data-mf-chosen]').count(), 0);
    await checkScreen(page, `① HEIC 안내 ${width}`, width);
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 일정.HEIC', mimeType: 'image/heic', buffer: await photo() });
    await page.locator('[data-mf-chosen="image"]').waitFor();
    assert.match(await page.locator('[data-mf-chosen="image"] strong').locator('..').textContent(), /\[가짜\] 일정\.(webp|jpg)/);
    assert.match(await page.locator('[data-mf-chosen-note]').textContent(), /올릴 수 있는 사진으로 바꿔 넣었습니다/);
    await checkScreen(page, `① HEIC 바꿈 ${width}`, width);
    await shot(page, `62-heic-${width}.png`);
    await fakeFaces(page);
    await readOn(page, {});
    await stage(page, 'kind');
    const sent = fnCalls(log)[0].body;
    const files = sent.files ?? [sent.file];
    assert.deepEqual(files.map((f) => /^image\/(webp|jpeg)$/.test(f.mime)), [true]);
  });
}

test('360px 자료 읽기 꺼짐(mode_off): 화면이 깨지지 않고 쉬운 말 안내 + [직접 쓰기]만 · 판 확인이 늦어도 메모 칸은 바로 쓸 수 있음', async () => {
  const page = await newPage(360);
  const off = extractFn({ build: true, env: { AI_EXTRACT_MODE: 'off' } });
  let release;
  const gate = new Promise((r) => (release = r));
  const log = await mock(page, ref, {
    admin: MANAGER,
    tables: { posts: [] },
    functions: { 'ai-extract': async (b) => (await gate, off(b)) },
  });
  await page.goto(`${base}/admin/make-from/`);
  // 판 확인을 기다리는 동안: 옛 화면 그대로, 메모 칸에 바로 쓸 수 있음
  await page.locator('[data-mf-level="checking"]').waitFor();
  const memo = page.getByLabel('메모 붙여넣기');
  await memo.fill('[가짜] 쓰는 중');
  assert.equal(await memo.inputValue(), '[가짜] 쓰는 중');
  release();
  await page.locator('[data-mf-level="off"]').waitFor();
  assert.match(await page.locator('[data-mf-off]').textContent(), /^자료 읽기가 지금 꺼져 있습니다\..*\[직접 쓰기\]/);
  assert.ok(!(await page.locator('[data-mf-stage="input"]').textContent()).includes('서버'));
  assert.equal(await page.locator('[data-mf-read]').count(), 0);
  assert.equal(await page.locator('[data-mf-direct]').getAttribute('href'), '/admin/write/');
  assert.equal(off.seen.begins, 0);
  assert.equal(fnCalls(log).length, 0);
  await checkScreen(page, '① 꺼짐 360', 360);
  await shot(page, '15-off-360.png');
});

// ── ③ 확인(C1): 이름 물음 · 모두 맞음 · 반 접기 · 관문 ───────────
for (const width of [360, 1280]) {
  test(`${width}px 새 판 ③ 이름 물음(파일 자료 name_suspects): 수업 살펴보기와 같은 상자 · 글자, 답 전에는 다음 막음, "이름 아님"이면 그 문장을 다시 넣음`, async () => {
    const page = await newPage(width);
    const fake = extractFn({ build: true });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': fake } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 안내문.jpg', mimeType: 'image/jpeg', buffer: await photo() });
    await page.locator('[data-mf-chosen="image"]').waitFor();
    await page.getByLabel('메모 붙여넣기').fill('[가짜:이름의심] 3월 2일 개강 중1 심화수학 화목 5시~7시 안내입니다');
    await fakeFaces(page);
    await readOn(page, {});
    await stage(page, 'kind');
    assert.equal(fnCalls(log)[0].body.files.length, 1);
    // 사진 자료는 가짜 응답이 소식지를 제안한다(C2) → 반 칸이 있는 개강반으로
    if ((await page.locator('[data-mf-suggest]').getAttribute('data-mf-suggest')) !== 'class_open') {
      await page.locator('[data-mf-other] summary').click();
      await page.locator('[data-mf-kind="class_open"]').click();
    } else await page.locator('[data-mf-keep]').click();
    await stage(page, 'check');
    const box = page.locator('[data-ai-ask="output"]');
    assert.equal(await box.locator('.adm-ask__title').textContent(), '사람 이름인지 확인해 주세요(AI 가 쓴 글)');
    assert.deepEqual(await box.locator('[data-ai-ask-item]').evaluateAll((els) => els.map((e) => e.dataset.aiAskItem)), ['노가비', '도가람']);
    assert.match(await box.locator('[data-ai-ask-item="노가비"]').textContent(), /요점 1에서 찾음/);
    assert.ok(!(await page.locator('[data-mf-made]').textContent()).includes('노가비'), '답 전에 이름 의심 문장이 글에 있음');
    // 답 전에는 다음으로 가지 않는다: [다음]은 옅게 · 막힘 · 까닭은 물음 상자 안내(글 만들기 [다음]과 같은 규칙 — ask-hold.ts)
    const mfNext = page.locator('[data-mf-next]');
    assert.equal(await mfNext.isDisabled(), true, '이름 물음 답 전에 [다음]이 눌림');
    assert.doesNotMatch(await mfNext.getAttribute('class'), /adm-btn--primary/);
    assert.equal(await mfNext.getAttribute('aria-describedby'), await box.locator('[data-ai-ask-help]').getAttribute('id'));
    // 진한 단추는 물음에 답하는 단추만(이름 물음 [이름입니다] · 노란 칸 [맞음] · [n곳 모두 맞음] · 빠진 칸 [넣기])
    assert.deepEqual(await page.locator('.adm-btn--primary:visible').evaluateAll((els) => els.filter((e) => !e.matches('[data-action="ask-yes"], [data-mf-ok], [data-mf-ok-all], [data-mf-missing-put]')).map((e) => e.textContent)), []);
    await checkScreen(page, `③ 이름 물음 ${width}`, width);
    await shot(page, `16-names-${width}.png`);
    await box.locator('[data-ai-ask-item="노가비"] [data-action="ask-no"]').click();
    await box.locator('[data-ai-ask-item="도가람"] [data-action="ask-yes"]').click();
    assert.equal(await box.locator('[data-ai-ask-left]').getAttribute('data-ai-ask-left'), '0');
    assert.ok(await page.locator('[data-mf-error]').isHidden(), '다 답했는데 "먼저 답해 주세요"가 남음');
    assert.ok((await page.locator('[data-mf-made]').textContent()).includes('담임 노가비 안내입니다'), '"이름 아님" 문장을 다시 넣지 않음');
    assert.equal(await page.locator('[data-mf-next]').isDisabled(), false, '모두 답했는데 [다음]이 막힘');
    assert.match(await page.locator('[data-mf-next]').getAttribute('class'), /adm-btn--primary/);
    await shot(page, `16-names-done-${width}.png`);
    for (let i = 0; i < 20 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
    await page.locator('[data-mf-next]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    // 요약(첫 요점)은 미리보기 칸이라 기기 보관본으로 본다
    await page.waitForTimeout(800);
    const kept = await draftText(page);
    assert.ok(kept.includes('담임 노가비 안내입니다') && !kept.includes('도가람'), kept);
  });
}

test('360px ③ [노란 칸 n곳 모두 맞음] · [모두 맞음 되돌리기](글 만들기 메모 채우기와 같은 글자)', async () => {
  const page = await newPage(360);
  await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn() } });
  await page.goto(`${base}/admin/make-from/`);
  await stage(page, 'input');
  await page.getByLabel('메모 붙여넣기').fill(M1);
  await readOn(page);
  await stage(page, 'kind');
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  const all = page.locator('[data-mf-ok-all]');
  assert.equal(await all.textContent(), '노란 칸 3곳 모두 맞음');
  await shot(page, '17-ok-all-360.png');
  await all.click();
  assert.equal(await page.locator('[data-mf-yellow]').count(), 0);
  assert.equal(await page.locator('[data-mf-pending]').getAttribute('data-mf-pending'), '0');
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-mf-ok-all-undo')), true, '되돌리기로 초점');
  assert.equal(await page.locator('[data-mf-announce]').textContent(), '노란 칸 3곳을 맞음으로 했습니다. 틀린 곳이 있으면 [모두 맞음 되돌리기]를 누르세요.');
  await checkScreen(page, '③ 모두 맞음 360', 360);
  await page.locator('[data-mf-ok-all-undo]').click();
  assert.equal(await page.locator('[data-mf-yellow]').count(), 3);
  assert.equal(await page.locator('[data-mf-announce]').textContent(), '모두 맞음을 되돌렸습니다. 노란 칸을 하나씩 확인해 주세요.');
  // 하나만 남으면 모두 맞음 단추는 없다(하나씩)
  await page.locator('[data-mf-ok="c.0.start_time"]').click();
  await page.locator('[data-mf-ok="c.0.end_time"]').click();
  assert.equal(await page.locator('[data-mf-ok-all]').count(), 0);
});

/** 반 40개 표(반 5 · 17 은 연도 없는 개강일 = 노란 칸, 반 9 는 과목 없음 = 빈 필수 칸) */
const DOCX_40 = docx(
  [
    P('[가짜] 겨울 40반 안내', 'Title'),
    TBL([
      ['반', '과목', '학년', '요일', '시간', '개강일'],
      ...Array.from({ length: 40 }, (_, k) => {
        const i = k + 1;
        return [`[가짜] 반${i}`, i === 9 ? '' : i % 2 ? '수학' : '과학', `중${(i % 3) + 1}`, '화, 목', '17:00~19:00', i === 5 || i === 17 ? '3월 2일' : '2027-03-02'];
      }),
    ]),
  ].join(''),
);

test('360px 반 40개: 반마다 접은 줄(노란 칸 · 빈 필수 칸 수) · 노란 칸 반만 펼침 · [확인할 반] · 막히면 그 반을 펼치고 그 칸으로 · 길이', async () => {
  const page = await newPage(360);
  await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn({ build: true }) } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-hint]').selectOption('class_open');
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 40반.docx', mimeType: DOCX_MIME, buffer: DOCX_40 });
  await page.locator('[data-mf-chosen="docx"]').waitFor();
  await readOn(page);
  await stage(page, 'kind');
  if ((await page.locator('[data-mf-suggest]').getAttribute('data-mf-suggest')) !== 'class_open') {
    await page.locator('[data-mf-other] summary').click();
    await page.locator('[data-mf-kind="class_open"]').click();
  } else await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  const folds = page.locator('details[data-mf-class]');
  assert.equal(await folds.count(), 40);
  const opened = await page.locator('details[data-mf-class][open]').evaluateAll((els) => els.map((e) => e.dataset.mfClass));
  assert.deepEqual(opened, ['4', '16'], '노란 칸이 있는 반만 펼침');
  assert.equal(await page.locator('[data-mf-class="4"] [data-mf-class-line]').textContent(), '노란 칸 1');
  assert.equal(await page.locator('[data-mf-class="8"] [data-mf-class-line]').textContent(), '빈 필수 칸 1', '접은 줄에도 빈 필수 칸');
  assert.equal(await page.locator('[data-mf-class="8"]').getAttribute('open'), null);
  assert.equal(await page.locator('[data-mf-class="0"] [data-mf-class-line]').textContent(), '확인 끝');
  assert.match(await page.locator('[data-mf-class="0"] summary').textContent(), /^반 1 · \[가짜\] 반1 · 화 · 목 · 17:00/);
  const h0 = await page.evaluate(() => document.documentElement.scrollHeight);
  await checkScreen(page, '③ 반 40개 360', 360);
  await shot(page, '18-classes40-360.png');
  // [확인할 반]: 노란 칸 · 빈 필수 칸이 있는 반 셋
  await page.locator('[data-mf-class-filter="todo"]').click();
  assert.deepEqual(await folds.evaluateAll((els) => els.map((e) => e.dataset.mfClass)), ['4', '8', '16']);
  assert.equal(await page.locator('[data-mf-class-filter="todo"]').getAttribute('aria-pressed'), 'true');
  await shot(page, '18-classes40-todo-360.png');
  // 막힘: 노란 칸 반을 접은 채 [이어서 글 만들기] → 그 반을 펼치고 그 [맞음]으로 초점
  await page.locator('[data-mf-class-filter="all"]').click();
  await page.locator('[data-mf-class="4"] > summary').click();
  await page.locator('[data-mf-class="16"] > summary').click();
  assert.equal(await page.locator('details[data-mf-class][open]').count(), 0);
  await page.locator('[data-mf-next]').click();
  assert.match(await errorText(page), /노란 칸 2곳을 아직 확인하지 않았습니다/);
  assert.equal(await page.locator('[data-mf-class="4"]').getAttribute('open'), '');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.mfOk), 'c.4.start_date', '막은 반의 노란 칸으로 초점');
  await page.locator('[data-mf-ok="c.4.start_date"]').click();
  assert.equal(await page.locator('[data-mf-class="16"]').getAttribute('open'), '', '다음 노란 칸의 반도 펼침');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.mfOk), 'c.16.start_date');
  assert.match(await errorText(page), /노란 칸 1곳을 아직 확인하지 않았습니다/, '남은 수로 고침');
  await page.locator('[data-mf-ok="c.16.start_date"]').click();
  assert.ok(await page.locator('[data-mf-error]').isHidden(), '다 확인했는데 오류 글이 남음');
  // 노란 칸이 없고 모두 접혔을 때 길이
  for (const i of ['4', '16']) if ((await page.locator(`[data-mf-class="${i}"]`).getAttribute('open')) !== null) await page.locator(`[data-mf-class="${i}"] > summary`).click();
  const h1 = await page.evaluate(() => document.documentElement.scrollHeight);
  const part = (sel) => page.evaluate((q) => Math.round(document.querySelector(q)?.getBoundingClientRect().height ?? 0), sel);
  const [facts, made, src] = [await part('[data-mf-facts]'), await part('[data-mf-made]'), await part('[data-source-view]')];
  console.log(`  반 40개 ③ 길이(360): 처음 ${h0}px · 모두 접음 ${h1}px — 칸(반 접은 줄) ${facts}px · 만든 글 ${made}px · 자료 원문 ${src}px`);
  // 반 칸(접은 줄 40개)은 3,000px 아래. 원문 · 사실 조각 목록 길이는 editor/source-view.ts 몫(보고에 따로)
  assert.ok(facts < 3000, `${facts}px`);
  // 사실 조각이 많으면 접어 둔다(#184 채점에서 넘긴 것 — 접기 전 4,276px)
  const factFold = page.locator('[data-source-view] [data-source-facts-fold]');
  assert.equal(await factFold.getAttribute('open'), null, '사실 조각 목록이 펼쳐져 있음');
  assert.match(await factFold.locator('summary').textContent(), /^자료에서 가져온 내용 \d+개 보기$/);
  assert.ok(src < 1500, `자료 원문 ${src}px`);
  await shot(page, '18-classes40-folded-360.png');
  await page.locator('[data-mf-next]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  assert.equal(await page.locator('[data-class-row]').count(), 40);
});

test('360px AI 가 수업 살펴보기로 보면 ② · ③ 에 글 만들기로 가는 관문(글자 · 사진을 넘긴다고 알림)', async () => {
  const page = await newPage(360);
  const real = extractFn();
  await mock(page, ref, {
    admin: MANAGER,
    tables: { posts: [] },
    functions: { 'ai-extract': async (b) => {
      const out = await real(b);
      if (out?.extracted) out.extracted.kind_suggest = 'class_look';
      return out;
    } },
  });
  await page.goto(`${base}/admin/make-from/`);
  await page.getByLabel('메모 붙여넣기').fill(`${M1} 문의 ${PHONE}`);
  await readOn(page);
  await stage(page, 'kind');
  const gate = page.locator('[data-mf-gate="class_look"]');
  assert.match(await gate.textContent(), /사진 얼굴 가리기를 거쳐야 해서 글 만들기 화면에서 씁니다/);
  assert.match(await gate.locator('[data-mf-gate-pass]').textContent(), /\[AI 에게 전할 말\]로, 넣은 사진 · 문서 속 그림은 사진 후보로/);
  assert.equal(await gate.locator('[data-mf-gate-go]').getAttribute('href'), '/admin/write/?template=class_look');
  assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-stage'), 'kind');
  await checkScreen(page, '② 관문 360', 360);
  await shot(page, '19-gate-kind-360.png');
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'general_notice');
  assert.equal(await page.locator('[data-mf-gate="class_look"]').count(), 1, '③ 에도 관문');
});

// ── ③ 확인(C2): 뺀 문장 고쳐 넣기 · 넣지 않은 표 · 줄 · 빠진 칸 · 소식지 · 센터 이모저모 관문 ───────────
/** 새 판으로 메모를 읽고 ③ 까지(제안 틀 그대로) */
async function toCheck(page, memo, fake = extractFn({ build: true }), tables = {}) {
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [], ...tables }, keepInserts: true, functions: { 'ai-extract': fake } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.getByLabel('메모 붙여넣기').fill(memo);
  await readOn(page);
  await stage(page, 'kind');
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  return log;
}

for (const width of [360, 1280]) {
  test(`${width}px ③ 뺀 문장(dropped): 까닭과 함께 보이고, 고쳐 쓴 문장은 이 화면에서 다시 검사(AI 0번) — 통과하면 제자리에, 걸리면 그 까닭`, async () => {
    const page = await newPage(width);
    const fake = extractFn({ build: true });
    const log = await toCheck(page, `[가짜:말투] ${M1} 안내입니다. 겨울 특강도 함께 엽니다.`, fake);
    const box = page.locator('[data-mf-dropped]');
    assert.equal(await box.getAttribute('data-mf-dropped'), '2');
    assert.match(await page.locator('[data-mf-fix-item="1"]').textContent(), /걸린 까닭: 공지 · 입시정보는 부드러운 합니다체로 씁니다/);
    // 그대로 넣으면 다시 걸림
    await page.locator('[data-mf-fix="0"]').click();
    assert.match(await page.locator('[data-mf-fix-error="0"]').textContent(), /^아직 걸립니다: 부탁은/);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.mfFixText), '0', '걸리면 그 글 칸으로 초점');
    // 고쳐 쓰면 통과 → 요점 2 자리에
    await page.locator('[data-mf-fix-text="1"]').fill('가짜 응답입니다. 수업이 즐겁습니다.');
    await page.locator('[data-mf-fix="1"]').click();
    await page.locator('[data-mf-fixed="1"]').waitFor();
    assert.ok((await page.locator('[data-mf-made]').textContent()).includes('가짜 응답입니다. 수업이 즐겁습니다.'));
    assert.equal(fnCalls(log).length, 1, '고쳐 넣기는 서버를 부르지 않음');
    assert.equal(fake.seen.begins, 1);
    await checkScreen(page, `③ 뺀 문장 ${width}`, width);
    await shot(page, `20-dropped-${width}.png`);
    for (let i = 0; i < 20 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
    await page.locator('[data-mf-next]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.waitForTimeout(800);
    const kept = await draftText(page);
    assert.ok(kept.includes('수업이 즐겁습니다') && !kept.includes('재미있어요') && !kept.includes('주시기 바랍니다'), kept);
  });
}

test('360px ③ 고쳐 넣기 학교 이름(재작업 1): 목록을 못 읽으면 막음 → 목록에만 있는 학교 이름은 걸림 · 글에 안 들어감 · 빈 글 안내 · [넣은 것 빼기]로 되돌림', async () => {
  const page = await newPage(360);
  const school = '누리고';
  const log = await toCheck(page, `[가짜:말투] ${M1} 안내입니다. 겨울 특강도 함께 엽니다.`, extractFn({ build: true }), {
    results: [{ id: 901, center_id: 'songdo', year: 2027, category: '고입', school, count: 1, is_visible: true, created_at: '2027-01-01T00:00:00Z' }],
  });
  const made = () => page.locator('[data-mf-made]').textContent();
  const err = () => page.locator('[data-mf-fix-error="1"]').textContent();
  // 목록 읽기 실패(네트워크): 통과시키지 않는다
  const failRead = (route) => route.fulfill({ status: 500, json: { message: '가짜 실패' } });
  await page.route('**/rest/v1/results**', failRead);
  await page.locator('[data-mf-fix-text="1"]').fill(`${school} 대비 수업을 안내합니다.`);
  await page.locator('[data-mf-fix="1"]').click();
  assert.equal(await err(), '학교 이름 목록을 읽지 못해 넣지 않았습니다. 다시 누르거나 다음 걸음 본문에 직접 넣어 주세요.');
  assert.ok(!(await made()).includes(school));
  // 다시 누르면 다시 읽는다: 낱말 꼴로는 안 잡히는 이름도 목록(서버와 같은 줄)에 있으면 걸림
  await page.unroute('**/rest/v1/results**', failRead);
  await page.locator('[data-mf-fix="1"]').click();
  await page.waitForFunction(() => /^아직 걸립니다: /.test(document.querySelector('[data-mf-fix-error="1"]')?.textContent ?? ''));
  assert.ok(!(await made()).includes(school), '학교 이름이 글에 들어감');
  const reads = log.filter((l) => l.table === 'results' && l.method === 'GET');
  assert.ok(reads.length >= 1, '학교 이름 목록을 읽지 않음');
  // 빈 칸 · 띄어쓰기만
  await page.locator('[data-mf-fix-text="1"]').fill('   ');
  await page.locator('[data-mf-fix="1"]').click();
  assert.equal(await err(), '고쳐 쓸 문장을 넣어 주세요.');
  // 통과 → 제자리에, [넣은 것 빼기] → 글에서 빠지고 고친 글은 칸에 남음
  await page.locator('[data-mf-fix-text="1"]').fill('가짜 응답입니다. 수업이 즐겁습니다.');
  await page.locator('[data-mf-fix="1"]').click();
  await page.locator('[data-mf-fixed="1"]').waitFor();
  assert.ok((await made()).includes('수업이 즐겁습니다'));
  assert.equal(await page.locator('[data-mf-fix-out="1"]').textContent(), '넣은 것 빼기');
  await page.locator('[data-mf-fix-out="1"]').click();
  assert.ok(!(await made()).includes('수업이 즐겁습니다'), '빼기 뒤에도 글에 있음');
  assert.equal(await page.locator('[data-mf-fix-text="1"]').inputValue(), '가짜 응답입니다. 수업이 즐겁습니다.');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.mfFixText), '1');
  await checkScreen(page, '③ 고쳐 넣기 학교 이름 360', 360);
  await shot(page, '20-dropped-school-360.png');
});

test('360px ③ 넣지 않은 표 · 줄(extra): [글에 넣기]로 그 표 끝 · 새 표로, [넣은 것 빼기]로 되돌림 → 글 만들기 본문', async () => {
  const page = await newPage(360);
  await toCheck(page, `[가짜:넘침] ${M1} 안내입니다. 겨울 특강도 함께 엽니다.`);
  const rowsOf = () => page.locator('[data-mf-made] .adm-mf-table').evaluateAll((els) => els.map((e) => e.querySelectorAll('tbody tr').length));
  assert.deepEqual(await rowsOf(), [12, 12]);
  assert.equal(await page.locator('[data-mf-extra]').count(), 4, '줄 묶음 2 · 표 2');
  await page.locator('[data-mf-extra="r.0"]').click();
  assert.deepEqual(await rowsOf(), [20, 12]);
  assert.equal(await page.locator('[data-mf-extra="r.0"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.mfExtra), 'r.0');
  await page.locator('[data-mf-extra="t.1"]').click();
  assert.deepEqual(await rowsOf(), [20, 12, 20]);
  await checkScreen(page, '③ 넣지 않은 표 360', 360);
  await shot(page, '21-extra-360.png');
  await page.locator('[data-mf-extra="r.0"]').click();
  assert.deepEqual(await rowsOf(), [12, 12, 20], '빼면 원래대로');
  for (let i = 0; i < 20 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
  await page.locator('[data-mf-next]').click();
  await page.locator('[data-write-step="info"]').waitFor({ timeout: 60_000 });
});

test('360px ③ 빠진 필수 칸: 한 번만 묻고 [칸에 넣기]면 사람이 쓴 값(노란 칸 아님) · [나중에 넣기]면 다시 묻지 않음', async () => {
  const page = await newPage(360);
  await toCheck(page, '[가짜] 중1 수학반을 새로 엽니다. 자세한 안내는 따로 드립니다. 겨울방학 전에 시작합니다.');
  const box = page.locator('[data-mf-missing]');
  const keys = await box.locator('[data-mf-missing-field]').evaluateAll((els) => els.map((e) => e.dataset.mfMissingField));
  assert.ok(keys.includes('c.0.days') && keys.includes('c.0.start_time'), keys.join());
  assert.match(await box.locator('#mf-missing-h').textContent(), /^빠진 것 \d가지$/);
  assert.match(await box.locator('[data-mf-missing-help]').textContent(), /^자료에 없어 비워 둔 필수 칸입니다\./, '개강반은 필수 칸');
  await checkScreen(page, '③ 빠진 칸 360', 360);
  await shot(page, '22-missing-360.png');
  await box.locator('[data-mf-missing-field="c.0.days"]').fill('화, 목');
  await box.locator('[data-mf-missing-field="c.0.start_time"]').fill('17:00');
  await box.locator('[data-mf-missing-put]').click();
  assert.equal(await page.locator('[data-mf-missing]').count(), 0, '한 번만');
  assert.match(await page.locator('[data-mf-field="c.0.days"]').textContent(), /화 · 목/);
  assert.equal(await page.locator('[data-mf-yellow="c.0.days"]').count(), 0, '사람이 넣은 값은 노란 칸이 아님');
  assert.equal(await page.locator('[data-mf-announce]').textContent(), '넣은 값을 칸에 넣었습니다.');
  for (let i = 0; i < 20 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
  await page.locator('[data-mf-next]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  assert.equal(await page.locator('[data-class-row="1"] [data-class-field="start_time"]').inputValue(), '17:00');
});

for (const width of [360, 1280]) {
  test(`${width}px ③ 소식지: 사진 자료 → 소식지 틀(AI 문장 없이) · 달 · 주요 일정 · 노란 칸 [맞음] → 글 만들기 소식지 자료`, async () => {
    const page = await newPage(width);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn({ build: true }) } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 이달 일정.jpg', mimeType: 'image/jpeg', buffer: await photo() });
    await page.locator('[data-mf-chosen="image"]').waitFor();
    await fakeFaces(page);
    await readOn(page, {});
    await stage(page, 'kind');
    assert.equal(await page.locator('[data-mf-suggest]').getAttribute('data-mf-suggest'), 'newsletter');
    assert.match(await page.locator('[data-mf-suggest]').textContent(), /소식지로 만듭니다/);
    await page.locator('[data-mf-keep]').click();
    await stage(page, 'check');
    assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'newsletter');
    assert.equal(await page.locator('[data-mf-nl-month]').inputValue(), '2027-03');
    assert.equal(await page.locator('[data-mf-nl-event]').count(), 2);
    assert.equal(await page.locator('[data-mf-made]').count(), 0, '소식지는 AI 글을 쓰지 않음');
    assert.ok((await page.locator('[data-mf-yellow]').count()) > 0, '짐작한 일정 날짜는 노란 칸');
    await checkScreen(page, `③ 소식지 ${width}`, width);
    await shot(page, `23-newsletter-${width}.png`);
    await page.locator('[data-mf-next]').click();
    assert.match(await errorText(page), /노란 칸 \d곳을 아직 확인하지 않았습니다/);
    const all = page.locator('[data-mf-ok-all]');
    if (await all.count()) await all.click();
    for (let i = 0; i < 20 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
    await page.locator('[data-mf-next]').click();
    await page.locator('[data-write-step="info"]').waitFor({ timeout: 60_000 });
    // 보관본은 화면이 그린 뒤 저장된다 — 정해진 800ms 대신 들어올 때까지 기다린다(PR #315 채점 −1)
    await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('weiz.admin.draft') && localStorage.getItem(k).includes('"template":"newsletter"')), null, { timeout: 30_000 });
    const kept = await draftText(page);
    assert.ok(kept.includes('"template":"newsletter"') && kept.includes('2027-03') && kept.includes('새 학기 개강'), kept.slice(0, 400));
    assert.ok(!kept.includes('가짜 응답 센터 일정 안내'), 'AI 제목이 소식지에 들어감');
    await shot(page, `23-newsletter-write-${width}.png`);
  });
}

for (const width of [360, 1280]) {
  test(`${width}px 아이폰 HEIC 를 바꾸는 동안: 바꾸는 중 표시 · [자료 읽기] · 고르기 · 되묻기 단추 막힘 · 앞 오류 지움 → 끝나면 그 사진까지 보낸다(PR 340 채점 −2)`, async () => {
    const page = await newPage(width);
    // 이름이 HEIC 인 자료만 그림 열기를 멈춰 둔다
    await page.addInitScript(() => {
      const real = window.createImageBitmap.bind(window);
      const gate = new Promise((r) => (window.__goHeic = r));
      window.createImageBitmap = async (src, ...a) => {
        if (src instanceof File && /\.heic$/i.test(src.name) && src.size > 1000) await gate;
        return real(src, ...a);
      };
    });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn({ build: true }) } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    await page.getByLabel('메모 붙여넣기').fill('[가짜] 짧은 소식');
    await page.locator('[data-mf-read]').click();
    await page.locator('[data-mf-before]').waitFor();
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 못 여는.heic', mimeType: 'image/heic', buffer: Buffer.from('ftypheic fake') });
    await page.locator('[data-mf-file-error]').waitFor();
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 일정.heic', mimeType: 'image/heic', buffer: await photo() });
    // 정해진 300ms 대신 바꾸는 중 표시가 뜰 때까지(PR 342 채점)
    await page.locator('[data-mf-picking]', { hasText: '일정.heic' }).waitFor();
    assert.equal(await page.locator('[data-mf-picking]').count(), 1, '바꾸는 중 표시가 없음');
    assert.match(await page.locator('[data-mf-picking]').textContent(), /일정\.heic 사진을 올릴 수 있게 바꾸는 중입니다/);
    assert.equal(await page.locator('[data-mf-file-error]').count(), 0, '앞 오류가 남음');
    for (const sel of ['[data-mf-read]', '[data-mf-before-send]', '[data-mf-before-skip]', '[data-mf-pick-file]', '[data-mf-pick-photo]']) assert.ok(await page.locator(sel).isDisabled(), `바꾸는 동안 ${sel} 가 눌림`);
    await checkScreen(page, `① HEIC 바꾸는 중 ${width}`, width);
    await shot(page, `63-heic-busy-${width}.png`);
    assert.equal(fnCalls(log).length, 0);
    await page.evaluate(() => window.__goHeic());
    await page.locator('[data-mf-chosen="image"]').waitFor();
    assert.equal(await page.locator('[data-mf-picking]').count(), 0);
    assert.ok(await page.locator('[data-mf-pick-file]').isEnabled());
    await fakeFaces(page);
    await readOn(page, {});
    await stage(page, 'kind');
    const sent = fnCalls(log)[0].body;
    assert.equal((sent.files ?? [sent.file]).filter(Boolean).length, 1, '바꾼 사진이 빠짐');
  });
}

/** 고른 파일이 모두 끝날 때까지(들어갔든 못 들어갔든) — 개수를 기다리면 하나가 못 들어갔을 때 까닭도 없이 시간만 넘긴다(PR 342 채점) */
const picksDone = (page) => page.waitForFunction(() => document.querySelector('[data-mf-pick-file]') && !document.querySelector('[data-mf-picking]'));
const fileErrors = (page) => page.locator('[data-mf-file-error] p').allTextContents();

/**
 * 이름에 맞는 파일만 여는 것을 멈춰 둔다: __go('heic') · __go('docx') 로 놓는다.
 * 문서 뽑기 상한 15초(file-extract.ts EXTRACT_WAIT_MS)는 여기서 재는 것이 아니므로 뺀다 — 바쁜 PC 에서 상한에 걸리면 파일이 빠진다.
 */
const stallPicks = (page) =>
  page.addInitScript(() => {
    const gates = {};
    const gate = (k) => (gates[k] ??= (() => { let go; const p = new Promise((r) => (go = r)); return { p, go }; })());
    window.__go = (k) => gate(k).go();
    const later = window.setTimeout.bind(window);
    window.setTimeout = (fn, ms, ...a) => (ms === 15_000 ? 0 : later(fn, ms, ...a));
    const bitmap = window.createImageBitmap.bind(window);
    window.createImageBitmap = async (src, ...a) => {
      if (src instanceof File && /\.heic$/i.test(src.name)) await gate('heic').p;
      return bitmap(src, ...a);
    };
    const buf = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function () {
      if (this instanceof File && /느린.*\.docx$/i.test(this.name)) await gate('docx').p;
      return buf.call(this);
    };
  });

for (const width of [360, 1280]) {
  test(`${width}px 아이폰 HEIC 를 바꾸는 중에 수업 살펴보기로 넘기기: 끝날 때까지 막고 까닭을 보임 → 끝나면 사진 후보로 넘어가 얼굴 가리기를 거친다(PR 340 증분 채점 −1)`, async () => {
    const page = await newPage(width);
    await stallPicks(page);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn({ build: true }) } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    await page.locator('[data-mf-hint]').selectOption('class_look');
    await page.getByLabel('메모 붙여넣기').fill('[가짜] 자석으로 철가루 무늬를 보았습니다.');
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 수업.heic', mimeType: 'image/heic', buffer: await photo() });
    await page.locator('[data-mf-picking]').waitFor();
    const go = page.locator('[data-mf-gate-go]');
    assert.ok(await go.isDisabled(), '바꾸는 중에 넘기는 단추가 눌림');
    assert.match(await page.locator('[data-mf-gate-wait]').textContent(), /끝나면 이 단추를 누를 수 있습니다/);
    // 막힌 [자료 읽기] 옆 까닭: 이 종류에서 누를 단추를 가리키고, 종류를 바꾸면 따라 바뀐다(전체 점검 12-24 2절 2번)
    const why = page.locator('[data-post-actions] [data-mf-read-wait]');
    assert.equal(await why.count(), 1, '[자료 읽기]가 막힌 까닭이 단추 옆에 없음');
    assert.equal(await why.textContent(), '사진을 바꾸는 중입니다. 끝나면 위의 [글 만들기에서 수업 살펴보기 쓰기]를 누를 수 있습니다.');
    assert.ok((await page.locator('[data-mf-read]').getAttribute('aria-describedby')).includes('mf-read-wait'));
    assert.ok(!(await page.locator('[data-mf-picking]').textContent()).includes('[자료 읽기]'), '읽지 않는 종류인데 [자료 읽기]를 가리킴');
    await page.locator('[data-mf-hint]').selectOption('newsletter');
    assert.equal(await why.textContent(), '사진을 바꾸는 중입니다. 끝나면 [자료 읽기]를 누를 수 있습니다.');
    await page.locator('[data-mf-hint]').selectOption('class_look');
    await checkScreen(page, `① 관문 기다림 ${width}`, width);
    await shot(page, `65-gate-wait-${width}.png`);
    await page.evaluate(() => window.__go('heic'));
    await page.locator('[data-mf-chosen="image"]').waitFor();
    assert.equal(await page.locator('[data-mf-gate-wait]').count(), 0);
    assert.equal(await why.count(), 0, '끝났는데 까닭이 남음');
    await go.click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.match(await page.locator('[data-write-handoff-note]').textContent(), /사진 후보 1장은 사진 칸 위에서 고르면 장마다 얼굴 가리기를 거쳐 올라갑니다/);
    assert.equal(log.filter((r) => r.table === 'storage').length, 0, '가리기 전에 올림');
  });

  test(`${width}px 워드를 읽는 중에 HEIC · 다른 워드를 고름: 모두 끝날 때까지 [자료 읽기]가 막히고 셋 다 고른 차례로 들어가 사진까지 보낸다(PR 340 증분 채점 −1)`, async () => {
    const page = await newPage(width);
    await stallPicks(page);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn({ build: true }) } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    const file = page.locator('[data-mf-file]');
    await file.setInputFiles({ name: '[가짜] 느린 안내.docx', mimeType: DOCX_MIME, buffer: DOCX });
    await page.locator('[data-mf-picking]').first().waitFor();
    await file.setInputFiles({ name: '[가짜] 사진.heic', mimeType: 'image/heic', buffer: await photo() });
    await page.locator('[data-mf-picking]', { hasText: '사진.heic' }).waitFor();
    await page.evaluate(() => window.__go('docx'));
    await page.locator('[data-mf-chosen="docx"]').first().waitFor();
    assert.ok(await page.locator('[data-mf-read]').isDisabled(), '사진을 바꾸는 중인데 [자료 읽기]가 열림');
    assert.match(await page.locator('[data-mf-picking]').textContent(), /사진\.heic 사진을 올릴 수 있게 바꾸는 중/);
    await file.setInputFiles({ name: '[가짜] 둘째.docx', mimeType: DOCX_MIME, buffer: DOCX });
    assert.equal(await page.locator('[data-mf-picking]').count(), 2, '기다리는 파일도 보임');
    await checkScreen(page, `① 여러 파일 기다림 ${width}`, width);
    await page.evaluate(() => window.__go('heic'));
    await picksDone(page);
    assert.deepEqual(await page.locator('[data-mf-item]').evaluateAll((els) => els.map((e) => e.dataset.mfChosen)), ['docx', 'image', 'docx'], `못 넣은 까닭: ${await fileErrors(page)}`);
    await fakeFaces(page);
    await readOn(page, {});
    await stage(page, 'kind');
    const sent = fnCalls(log)[0].body;
    assert.equal((sent.files ?? [sent.file]).filter(Boolean).length, 1, '사진이 빠짐');
  });

  test(`${width}px 못 읽은 파일 뒤에 다른 파일이 기다림: 이름과 까닭이 다음 파일 뒤에도 남고 알림에도 들어가며, 새로 고르면 지운다(PR 342 채점 −2)`, async () => {
    const page = await newPage(width);
    await stallPicks(page);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn({ build: true }) } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    const file = page.locator('[data-mf-file]');
    const img = await photo();
    const jpg = (name) => ({ name, mimeType: 'image/jpeg', buffer: img });
    const empty = (name) => ({ name, mimeType: 'text/plain', buffer: Buffer.alloc(0) });
    // 깨진 워드를 읽는 중에 빈 텍스트 · 사진을 고른다
    await file.setInputFiles({ name: '[가짜] 느린 깨진.docx', mimeType: DOCX_MIME, buffer: Buffer.from('fake') });
    await page.locator('[data-mf-picking]').first().waitFor();
    await file.setInputFiles(empty('[가짜] 빈.txt'));
    await file.setInputFiles(jpg('[가짜] 뒤.jpg'));
    assert.equal(await page.locator('[data-mf-picking]').count(), 3);
    await page.evaluate(() => window.__go('docx'));
    await picksDone(page);
    assert.deepEqual(await page.locator('[data-mf-item]').evaluateAll((els) => els.map((e) => e.dataset.mfChosen)), ['image']);
    const why = await fileErrors(page);
    assert.equal(why.length, 2, `못 읽은 까닭이 빠짐: ${JSON.stringify(why)}`);
    assert.match(why[0], /^\[가짜\] 느린 깨진\.docx: .*워드/);
    assert.equal(why[1], '[가짜] 빈.txt: 파일이 비어 있습니다.');
    const said = await page.locator('[data-mf-announce]').textContent();
    assert.ok(said.includes('뒤.jpg') && why.every((w) => said.includes(w)), `화면 읽기 알림: ${said}`);
    await fileErrorNearButtons(page);
    await checkScreen(page, `① 못 읽은 파일 까닭 ${width}`, width);
    await shot(page, `66-file-results-${width}.png`);
    // 하는 중인 파일이 없을 때 새로 고르면 앞 까닭을 지운다. 한꺼번에 고른 것 가운데 막히면 읽지 않은 파일도 이름을 남긴다
    await file.setInputFiles(jpg('[가짜] 새.jpg'));
    await page.locator('[data-mf-item="1"]').waitFor();
    assert.equal(await page.locator('[data-mf-file-error]').count(), 0, '앞 까닭이 남음');
    await file.setInputFiles([jpg('[가짜] 셋째.jpg'), empty('[가짜] 빈 둘.txt'), jpg('[가짜] 넷째.jpg')]);
    await page.locator('[data-mf-file-error]').waitFor();
    await picksDone(page);
    assert.equal(await page.locator('[data-mf-item]').count(), 3);
    assert.deepEqual(await fileErrors(page), ['[가짜] 빈 둘.txt: 파일이 비어 있습니다.', '[가짜] 넷째.jpg: 앞 파일을 넣지 못해 이 파일은 읽지 않았습니다. 다시 골라 주세요.']);
  });
}

/** 소식지로 본 응답에 일정을 바꿔 넣는다(값 칸 모양은 서버 결과와 같게) */
function nlFn(dates) {
  const real = suggestFn('newsletter');
  const f = (value) => ({ value, quote: value, status: value ? 'ok' : 'empty', guess: [], problem: null });
  return async (body) => {
    const out = await real(body);
    if (out?.extracted) out.extracted.facts = { ...out.extracted.facts, classes: [], event: null, dates: dates.map(([d, l]) => ({ date: f(d), end_date: f(''), label: f(l) })) };
    return out;
  };
}
const shotView = (page, name) => page.screenshot({ path: path.join(OUT, name) });
const missKeys = (page) => page.locator('[data-mf-missing-field]').evaluateAll((els) => els.map((e) => e.dataset.mfMissingField));

for (const width of [360, 1280]) {
  test(`${width}px 소식지 되묻기(읽은 뒤): 내용 없는 일정 · 긴 일정을 묻고 [칸에 넣기] → 일정에 들어가 글 만들기로`, async () => {
    const page = await newPage(width);
    const long = '[가짜] 겨울 방학 동안 달라지는 수업 시간과 차량 운행을 학부모께 한꺼번에 알려 드리는 날';
    await toCheck(page, '[가짜] 3월 소식입니다. 3월 2일에 개강하고 3월 5일과 3월 9일에도 일정이 있습니다.', nlFn([['2027-03-02', '[가짜] 개강'], ['2027-03-05', ''], ['2027-03-09', long]]));
    assert.equal(await page.locator('[data-mf-missing]').count(), 1, '소식지에서 빠진 것을 묻지 않음');
    assert.deepEqual(await missKeys(page), ['nl.l.1', 'nl.l.2']);
    assert.match(await page.locator('[data-mf-missing]').textContent(), /3월 5일 일정 내용 \(선택\)[\s\S]*3월 9일 일정 내용 \(필수\)/);
    await checkScreen(page, `③ 소식지 되묻기 ${width}`, width);
    await shot(page, `61-nl-missing-${width}.png`);
    await page.locator('[data-mf-missing-field="nl.l.1"]').fill('[가짜] 학부모 모임');
    await page.locator('[data-mf-missing-field="nl.l.2"]').fill(long);
    await page.locator('[data-mf-missing-put]').click();
    // 긴 글은 그대로 두고 까닭을 보인다 — 넣은 것은 들어감
    assert.deepEqual(await missKeys(page), ['nl.l.2']);
    assert.equal(await page.locator('[data-mf-missing-left]').count(), 1);
    assert.equal(await page.locator('[data-mf-missing-field="nl.l.2"]').inputValue(), long, '적은 답을 버리지 않음');
    await checkScreen(page, `③ 소식지 되묻기 남음 ${width}`, width);
    await page.locator('[data-mf-missing-field="nl.l.2"]').fill('[가짜] 방학 안내의 날');
    await page.locator('[data-mf-missing-put]').click();
    assert.equal(await page.locator('[data-mf-missing]').count(), 0);
    assert.deepEqual(await page.locator('[data-mf-nl-event] .adm-mf-field__v').allTextContents(), ['[가짜] 개강', '[가짜] 학부모 모임', '[가짜] 방학 안내의 날']);
    await toWrite(page);
    await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('weiz.admin.draft') && localStorage.getItem(k).includes('"template":"newsletter"')), null, { timeout: 30_000 });
    const kept = await draftText(page);
    assert.ok(kept.includes('[가짜] 학부모 모임') && kept.includes('[가짜] 방학 안내의 날') && !kept.includes(long.slice(0, 41)), kept.slice(0, 600));
  });
}

for (const width of [360, 1280]) {
  test(`${width}px 소식지 되묻기: 물음이 뜰 때 · 넣은 뒤 · Tab 으로 갈 때 [칸에 넣기] · [나중에 넣기]가 아래 고정 줄에 가리지 않는다(높이 844 — PR 340 채점 −1)`, async () => {
    const page = await newPage(width);
    await page.setViewportSize({ width, height: 844 });
    const btns = '[data-mf-missing-put], [data-mf-missing-later]';
    await toCheck(page, '[가짜] 3월 소식입니다. 3월 2일에 개강하고 3월 5일에도 일정이 있습니다. 많은 관심 바랍니다.', nlFn([['2027-03-02', '[가짜] 개강'], ['2027-03-05', '']]));
    assert.deepEqual(await missKeys(page), ['nl.l.1']);
    await aboveBar(page, '[data-mf-title]', btns, '물음이 뜰 때');
    await shotView(page, `64-nl-ask-bar-${width}.png`);
    // 단추가 고정 줄에 반쯤 걸리게 굴린 뒤 Tab
    await page.evaluate(() => {
      const bar = [...document.querySelectorAll('[data-post-actions]')].find((b) => b.getClientRects().length > 0).getBoundingClientRect();
      const b = document.querySelector('[data-mf-missing-put]').getBoundingClientRect();
      window.scrollBy({ top: b.bottom - Math.min(bar.top, innerHeight) - 20, behavior: 'instant' });
    });
    await page.locator('[data-mf-missing-field]').evaluate((e) => e.focus({ preventScroll: true }));
    await page.keyboard.press('Tab');
    await aboveBar(page, '[data-mf-missing-put]', btns, 'Tab 으로 [칸에 넣기]');
    // 넣지 못해 상자가 남을 때
    await page.locator('[data-mf-missing-field]').fill('가'.repeat(41));
    await page.locator('[data-mf-missing-put]').click();
    await aboveBar(page, '#mf-missing-h', btns, '넣지 못해 남은 상자');
  });
}

test('360px 소식지 되묻기: 날짜가 하나도 없으면 달 · 일정 하나를 묻고, 날짜만 넣으면 닫지 않고 알림 · [나중에 넣기]', async () => {
  const page = await newPage(360);
  await toCheck(page, '[가짜] 센터 소식입니다. 새 교재와 새 강의실을 소개합니다. 많은 관심 부탁드립니다. 감사합니다.', nlFn([]));
  assert.deepEqual(await missKeys(page), ['nl.month', 'nl.n.date', 'nl.n.label']);
  await page.locator('[data-mf-missing-field="nl.n.date"]').fill('2027-03-10');
  await page.locator('[data-mf-missing-put]').click();
  assert.equal(await page.locator('[data-mf-nl-month]').inputValue(), '2027-03', '날짜의 달로');
  assert.deepEqual(await missKeys(page), ['nl.n.date', 'nl.n.label']);
  assert.match(await page.locator('[data-mf-missing-left]').textContent(), /날짜와 내용을 함께/);
  assert.equal(await page.locator('[data-mf-nl-event]').count(), 0, '날짜만 있는 일정은 넣지 않음');
  await page.locator('[data-mf-missing-field="nl.n.label"]').fill('[가짜] 학부모 모임');
  await page.locator('[data-mf-missing-put]').click();
  assert.equal(await page.locator('[data-mf-missing]').count(), 0);
  assert.match(await page.locator('[data-mf-nl-event="0"]').textContent(), /2027-03-10[\s\S]*\[가짜\] 학부모 모임/);
  // 일정이 없는 달로 바꾸면 그 달로 다시 묻고, [나중에 넣기]로 넘길 수 있다
  await page.locator('[data-mf-nl-month]').fill('2027-04');
  await page.locator('[data-mf-nl-month]').dispatchEvent('change');
  assert.deepEqual(await missKeys(page), ['nl.n.date', 'nl.n.label']);
  await page.locator('[data-mf-missing-later]').click();
  assert.equal(await page.locator('[data-mf-missing]').count(), 0);
});

for (const width of [360, 1280]) {
  test(`${width}px 소식지 달이 일정과 어긋남: ③ 에서 되묻고 답하기 전에는 넘기지 않음 → [2월로 바꾸기] → 일정 셋이 든 2월 소식지로`, async () => {
    const page = await newPage(width);
    await toCheck(page, '[가짜] 센터 소식입니다. 새 학기 일정을 알려 드립니다. 많은 관심 부탁드립니다. 감사합니다.', nlFn([['2027-02-01', '[가짜] 개강'], ['2027-02-20', '[가짜] 단원 평가'], ['2027-02-27', '[가짜] 설명회']]));
    const month = page.locator('[data-mf-nl-month]');
    assert.equal(await month.inputValue(), '2027-02', '자료의 달을 먼저 넣음');
    assert.equal(await page.locator('[data-mf-nl-month-off]').count(), 0);
    await month.fill('2027-12');
    await month.dispatchEvent('change');
    const off = page.locator('[data-mf-nl-month-off="2027-02"]');
    assert.equal(await off.count(), 1, '어긋난 달을 묻지 않음');
    assert.match(await off.textContent(), /일정이 모두 2월입니다\. 소식지 달을 2월로 바꿀까요\?/);
    if (await page.locator('[data-mf-missing-later]').count()) await page.locator('[data-mf-missing-later]').click();
    await checkScreen(page, `③ 소식지 달 어긋남 ${width}`, width);
    await shot(page, `67-month-off-${width}.png`);
    await page.locator('[data-mf-next]').click();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'mf-month-off-h', '물음으로 초점');
    assert.equal(await page.locator('[data-write-step]').count(), 0, '답하기 전에 넘어감');
    await off.locator('[data-mf-nl-month-change]').click();
    assert.equal(await month.inputValue(), '2027-02');
    assert.equal(await off.count(), 0);
    assert.equal(await page.locator('[data-mf-error]:not([hidden]):not(:empty)').count(), 0, '막은 글이 남음');
    for (let i = 0; i < 20 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
    await page.locator('[data-mf-next]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.locator('[data-nl-month]').inputValue(), '2027-02');
    assert.equal(await page.locator('[data-nl-events] > [data-nl-event]').count(), 3);
  });
}

test('360px 개강반 요일 되묻기: "월수"는 월 · 수로 받고, 요일이 아닌 말은 그 칸에서 알린다(읽기 전 · 읽은 뒤)', async () => {
  const page = await newPage(360);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn({ build: true }) } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-hint]').selectOption('class_open');
  await page.getByLabel('메모 붙여넣기').fill('[가짜] 중1 수학반');
  await page.locator('[data-mf-read]').click();
  const before = page.locator('[data-mf-before-field="b.days"]');
  await before.fill('주 2회');
  await page.locator('[data-mf-before-send]').click();
  const bad = page.locator('[data-mf-days-error="b.days"]');
  assert.equal(await bad.count(), 1, '요일이 아닌 말을 그대로 받음');
  assert.match(await bad.textContent(), /요일을 알아보지 못했습니다/);
  assert.equal(await before.getAttribute('aria-invalid'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.mfBeforeField), 'b.days');
  assert.equal(fnCalls(log).length, 0, '못 읽은 요일을 보냄');
  await checkScreen(page, '① 요일 알림 360', 360);
  await shot(page, '68-days-bad-360.png');
  await before.fill('월수');
  assert.ok(await bad.isHidden(), '고쳤는데 알림이 남음');
  await page.locator('[data-mf-before-send]').click();
  await page.locator('[data-mf-stage="kind"], [data-mf-stage="check"]').first().waitFor();
  assert.match(fnCalls(log)[0].body.text, /^요일: 월, 수$/m);

  // 읽은 뒤(③ 빠진 칸) → 글 만들기에서 막히지 않는 요일로
  const p2 = await newPage(360);
  await toCheck(p2, '[가짜] 중1 수학반을 새로 엽니다. 자세한 안내는 따로 드립니다. 겨울방학 전에 시작합니다.');
  const days = p2.locator('[data-mf-missing-field="c.0.days"]');
  await days.fill('격일');
  await p2.locator('[data-mf-missing-put]').click();
  assert.match(await p2.locator('[data-mf-days-error="c.0.days"]').textContent(), /요일을 알아보지 못했습니다/);
  assert.equal(await days.inputValue(), '격일');
  await days.fill('화목토');
  await p2.locator('[data-mf-missing-put]').click();
  assert.match(await p2.locator('[data-mf-field="c.0.days"]').textContent(), /화 · 목 · 토/);
});

for (const width of [360, 1280]) {
  test(`${width}px 요일 "화-목": 값으로 넣지 않고 그 칸에서 두 뜻을 묻는다 → 고르면 칸에 적고 그대로 넣는다(PR 345 채점 −1)`, async () => {
    const page = await newPage(width);
    await toCheck(page, '[가짜] 중1 수학반을 새로 엽니다. 자세한 안내는 따로 드립니다. 겨울방학 전에 시작합니다.');
    const days = page.locator('[data-mf-missing-field="c.0.days"]');
    await days.fill('화-목');
    await page.locator('[data-mf-missing-put]').click();
    assert.equal(await page.locator('[data-mf-missing]').count(), 1, '"화-목"을 그대로 받음');
    const which = page.locator('[data-mf-days-error="c.0.days"]');
    assert.equal(await which.locator('p').textContent(), '화 · 목인가요, 화 ~ 목(화 · 수 · 목)인가요?');
    assert.deepEqual(await which.locator('button').allTextContents(), ['화 · 목', '화 · 수 · 목']);
    await checkScreen(page, `③ 요일 두 뜻 ${width}`, width);
    await shot(page, `69-days-which-${width}.png`);
    await which.locator('[data-mf-days-pick="list"]').click();
    assert.equal(await days.inputValue(), '화, 목');
    assert.ok(await which.isHidden(), '골랐는데 물음이 남음');
    await page.locator('[data-mf-missing-put]').click();
    assert.match(await page.locator('[data-mf-field="c.0.days"]').textContent(), /화 · 목/);
    assert.doesNotMatch(await page.locator('[data-mf-field="c.0.days"]').textContent(), /수/);
  });

  test(`${width}px 소식지 달: "지난번 2월 소식지에 이어"는 이번 달로 읽지 않고 고르게 한다(PR 345 채점 −2)`, async () => {
    const page = await newPage(width);
    await toCheck(page, '[가짜] 지난번 2월 소식지에 이어 알려 드립니다. 납부와 개강 일정을 확인해 주세요. 많은 관심 부탁드립니다. 감사합니다.', nlFn([['2027-02-25', '[가짜] 납부'], ['2027-03-02', '[가짜] 개강']]));
    assert.equal(await page.locator('[data-mf-nl-month]').inputValue(), '', '다른 호의 달을 넣음');
    assert.equal(await page.locator('[data-mf-nl-month-help]').getAttribute('data-mf-nl-month-help'), 'pick');
    assert.ok((await missKeys(page)).includes('nl.month'), '달을 묻지 않음');
    assert.equal(await page.locator('[data-write-step]').count(), 0);
  });
}

for (const width of [360, 1280]) {
  test(`${width}px 소식지 달: "1월 소식지입니다. …"의 1월을 먼저 넣고, 일정이 많은 2월로 바꿀지 묻는다 · 그 달 일정이 없으면 비워 두고 묻는다(PR 346 채점 −3)`, async () => {
    const page = await newPage(width);
    const memo = '[가짜] 1월 소식지입니다. 새 학기 일정을 알려 드립니다. 납부와 개강 일정을 확인해 주세요. 많은 관심 부탁드립니다.';
    const feb = [['2027-02-02', '[가짜] 개강'], ['2027-02-20', '[가짜] 평가']];
    await toCheck(page, memo, nlFn([['2027-01-05', '[가짜] 납부'], ...feb]));
    assert.equal(await page.locator('[data-mf-nl-month]').inputValue(), '2027-01', '적힌 달을 읽지 않음');
    assert.match(await page.locator('[data-mf-nl-month-off="2027-02"]').textContent(), /일정 3건 가운데 2건이 2월입니다\. 소식지 달을 2월로 바꿀까요\?/);
    await checkScreen(page, `③ 적힌 달 ${width}`, width);
    const p2 = await newPage(width);
    await toCheck(p2, memo, nlFn(feb));
    assert.equal(await p2.locator('[data-mf-nl-month]').inputValue(), '', '적힌 달과 다른 달을 묻지 않고 넣음');
    assert.equal(await p2.locator('[data-mf-nl-month-help]').textContent(), '자료에 적힌 "1월 소식지"와 일정의 달이 다릅니다. 소식지의 달을 골라 주세요.');
    assert.ok((await missKeys(p2)).includes('nl.month'), '달을 묻지 않음');
    await checkScreen(p2, `③ 적힌 달 물음 ${width}`, width);
    await shot(p2, `71-nl-said-month-${width}.png`);
  });
}

test('360px 소식지: 읽기 전에 고른 달은 읽은 뒤 다시 묻지 않는다', async () => {
  const page = await newPage(360);
  await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': nlFn([]) } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-hint]').selectOption('newsletter');
  await page.getByLabel('메모 붙여넣기').fill('[가짜] 센터 소식');
  await page.locator('[data-mf-read]').click();
  await page.locator('[data-mf-before-field="b.month"]').fill('2027-03');
  await page.locator('[data-mf-before-send]').click();
  await stage(page, 'check');
  assert.equal(await page.locator('[data-mf-nl-month]').inputValue(), '2027-03');
  assert.deepEqual(await missKeys(page), ['nl.n.date', 'nl.n.label']);
});

test('360px ① 센터 이모저모: 읽지 않고 글 만들기(AI 이모저모)로 가는 관문 · 글자 · 사진이 넘어간다고 알림', async () => {
  const page = await newPage(360);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn({ build: true }) } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-hint]').selectOption('center_misc');
  const gate = page.locator('[data-mf-gate="center_misc"]');
  assert.equal(await gate.locator('.adm-return-box__t').textContent(), '센터 이모저모는 사진 얼굴 가리기를 거쳐야 해서 글 만들기 화면에서 씁니다.');
  assert.equal(await gate.locator('[data-mf-gate-pass]').textContent(), '자료의 글자는 그 화면의 [AI 에게 전할 말]로, 넣은 사진 · 문서 속 그림은 사진 후보로 넘어갑니다. 사진은 고른 장마다 얼굴 가리기를 거쳐 올라갑니다.');
  assert.equal(await gate.locator('[data-mf-gate-notext]').count(), 0);
  assert.equal(await gate.locator('[data-mf-gate-go]').getAttribute('href'), '/admin/write/?template=center_misc');
  assert.equal(await gate.locator('[data-mf-gate-go]').textContent(), '글 만들기에서 센터 이모저모 쓰기');
  await page.getByLabel('메모 붙여넣기').fill(`${M1} 안내입니다. 겨울 특강도 함께 엽니다.`);
  assert.deepEqual(await page.locator('[data-post-actions] .adm-btn--primary:visible').allTextContents(), ['글 만들기에서 센터 이모저모 쓰기']);
  assert.equal(fnCalls(log).length, 0);
  await checkScreen(page, '① 이모저모 관문 360', 360);
  await shot(page, '24-gate-daily-360.png');
});

// ── 말투 갈래(tone-v5): 센터 이야기로 읽어 해요체로 쓴 자료를 공지 틀로 만들 때 ─────────────────────────────
for (const width of [360, 1280]) {
  test(`${width}px ③ 센터 이모저모로 읽은 해요체 문장은 공지 틀(일반 공지)에 넣지 않고 수를 알린다 — 넘기기는 해요체 그대로`, async () => {
    const page = await newPage(width);
    const log = await toCheck(page, `[가짜:이야기] ${M1} 안내입니다.`);
    assert.equal(await page.locator('[data-mf-story-tone]').getAttribute('data-mf-story-tone'), '2');
    assert.match(await page.locator('[data-mf-story-tone]').textContent(), /문장 2개는 공지 말투가 아니라 글에 넣지 않았습니다/);
    const made = await page.locator('[data-mf-made]').textContent();
    assert.equal(/정리했어요|나눴어요|가짜 응답이에요/.test(made), false, '해요체 문장이 공지 글에 들어감');
    assert.equal(made.includes('실험 도구를 정리했습니다'), false, '서버가 두 말끝 섞임으로 뺀 단락');
    await checkScreen(page, `③ 이야기 말투 공지 ${width}`, width);
    if (width === 360) {
      // [종류 바꾸기] → ② 센터 이모저모(PR #321 E2 — 센터 이야기가 아니라 ①과 같은 글 만들기로): 넘기는 것은 보낸 자료 글 그대로(passSource) —
      // 공지 틀의 말투 거르기(noticeFit)는 넘김에 걸리지 않는다
      await page.locator('[data-mf-rekind]').click();
      await stage(page, 'kind');
      await page.locator('[data-mf-other] summary').click();
      assert.equal(await page.locator('[data-mf-pass="센터 이모저모"]').count(), 0);
      await page.locator('[data-mf-look-list] [data-mf-pass-look="center_misc"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(new URL(page.url()).pathname, '/admin/write/');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-look-make]').waitFor();
      const memo = await page.locator('[data-look-make] [data-field="memo"]').inputValue();
      assert.equal(memo, `[가짜:이야기] ${M1} 안내입니다.`, '넘긴 글이 보낸 자료 글과 다름');
    }
    assert.equal(fnCalls(log).length, 1);
    await page.context().close();
  });
}

// ── D: ②·③ 센터 이모저모 → 센터 이야기 글쓰기에 제목 · 본문만 넘기기 ─────────────────────────────
/** 가짜 응답의 제안을 센터 이모저모(서버 낱말 center_misc)로 바꾼다 — 나머지 응답은 서버 가짜 그대로 */
function dailyFn() {
  const base = extractFn({ build: true });
  const fn = async (body) => {
    const out = await base(body);
    if (out && typeof out === 'object' && out.extracted) out.extracted.kind_suggest = 'center_misc';
    return out;
  };
  fn.seen = base.seen;
  return fn;
}
const HAND_KEY = `weiz.admin.mf-handoff:${MANAGER.id}`;

for (const width of [360, 1280]) {
  test(`${width}px ② [다른 종류]: 센터 이모저모 · 수업 살펴보기 · 학습노트는 ①과 같은 글 만들기로(최종 걸어 보기 1222 E2), 센터 이야기로 넘기기(내신분석)는 제목 · 본문만 sessionStorage 로 넘김(한 번 꺼내면 지움 · 주소에 글자 없음 · 사진 0 · 답 안 한 이름 없음) → 맨 위 안내 · 글쓰기 관문 그대로`, async () => {
    const page = await newPage(width);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': dailyFn() } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 행사 사진.jpg', mimeType: 'image/jpeg', buffer: await photo() });
    await page.locator('[data-mf-chosen="image"]').waitFor();
    await page.getByLabel('메모 붙여넣기').fill('[가짜:이름의심] 3월 2일 개강 중1 심화수학 화목 5시~7시 안내입니다');
    await fakeFaces(page);
    await readOn(page, {});
    await stage(page, 'kind');
    // ②: 제안 이름 · 관문 상자(넘기는 것 안내)
    assert.equal(await page.locator('[data-mf-suggest]').getAttribute('data-mf-suggest'), 'center_misc');
    assert.match(await page.locator('[data-mf-suggest]').textContent(), /AI 제안: 센터 이모저모/);
    // 관문(글 만들기 AI 이모저모 — 글자 · 사진을 넘김)과 따로, [다른 종류] 아래 "센터 이야기로 넘기기"는 제목 · 본문 글자만(PR D 그대로)
    const gate2 = page.locator('[data-mf-gate="center_misc"]');
    assert.equal(await gate2.locator('[data-mf-gate-go]').getAttribute('href'), '/admin/write/?template=center_misc');
    await page.locator('[data-mf-other] summary').click();
    // 최종 걸어 보기 1222 E2: 센터 이모저모는 더 이상 센터 이야기(사진을 잃는 길)로 가지 않고, 관문 세 종류가 ②에도 모두 있다
    assert.equal(await page.locator('[data-mf-pass="센터 이모저모"]').count(), 0, '② 이모저모가 사진을 잃는 센터 이야기로 감');
    assert.deepEqual(await page.locator('[data-mf-look-list] [data-mf-pass-look]').evaluateAll((els) => els.map((e) => e.getAttribute('data-mf-pass-look'))), ['class_look', 'study_note', 'center_misc']);
    // 이름 물음에 답하지 않은 채로 넘긴다 — 그 문장은 글에 없으므로 넘어가지 않는다
    const go = page.locator('[data-mf-pass="내신분석"]');
    assert.equal(await go.getAttribute('href'), '/admin/stories/#new');
    assert.match(await page.locator('[data-mf-pass-list]').textContent(), /자료 그림 1장\(사진 후보\)이 넘어가지 않습니다/);
    if (width === 360) {
      // 이 기기에 쓰던 센터 이야기 새 글이 있으면 먼저 묻는다 → 취소면 넘기지 않고 그대로
      await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ v: 1, savedAt: Date.now(), baseUpdatedAt: null, fields: { center_id: 'songdo', title: '[가짜] 쓰던 글', category: '', summary: '', body: '', pinned: false, consent: false }, cover: null, images: [], files: [], fresh: [] })), `weiz.admin.draft:${MANAGER.id}:story:new`);
      page.removeAllListeners('dialog'); // newPage 의 늘 [확인] 대신 이 시험이 고른다
      page.once('dialog', (d) => void d.dismiss());
      await go.click();
      await page.waitForTimeout(200);
      assert.match(page.url(), /\/admin\/make-from\/$/);
      assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), HAND_KEY), null, '취소했는데 넘김');
      page.once('dialog', (d) => void d.accept());
    }
    await checkScreen(page, `③ 이모저모 관문 ${width}`, width);
    await shot(page, `25-daily-check-${width}.png`);
    await go.click();
    await page.waitForURL(/\/admin\/stories\/#new$/);
    const form = page.locator('[data-post-form]');
    await form.waitFor();
    // 주소 · 저장소: 주소에는 글자가 없고, 넘긴 값은 꺼내자마자 지웠다
    assert.equal(new URL(page.url()).search, '');
    assert.equal(await page.evaluate((k) => sessionStorage.getItem(k), HAND_KEY), null, '꺼낸 뒤에도 남음');
    const title = await page.getByLabel(/제목(?! 얹지)/).inputValue();
    const bodyText = await page.locator('textarea[data-field="body"]').inputValue();
    assert.ok(title.length > 0, '제목이 넘어오지 않음');
    assert.ok(bodyText.length > 0, '본문이 넘어오지 않음');
    assert.equal(await page.getByLabel('분류').inputValue(), '내신분석');
    for (const w of ['노가비', '도가람']) assert.ok(!title.includes(w) && !bodyText.includes(w), `답하지 않은 이름 의심 ${w} 이 넘어옴`);
    assert.equal(await page.locator('.adm-photo').count(), 0, '사진이 넘어옴');
    assert.equal(fnCalls(log).length, 1, '넘기면서 다시 읽음');
    // 맨 위 안내 한 줄(닫을 수 있음)
    const note = page.locator('[data-mf-handoff-note]');
    assert.equal(await note.locator('p').textContent(), '자료로 만들기에서 가져온 제목 · 본문입니다. 사진은 이 화면에서 넣어 주세요.');
    await checkScreen(page, `이모저모 넘겨받음 ${width}`, width);
    await shot(page, `25-daily-write-${width}.png`);
    if (width === 360) {
      // 넘겨받은 글도 이 화면의 관문을 그대로 거친다: 사진 가리기(본문 그림 줄) → 이름 검사 → 저장 0
      const area = page.locator('textarea[data-field="body"]');
      await area.fill(`${bodyText}\n\n![가짜](https://example.test/x.webp)`);
      const req = page.locator('[data-post-actions] button', { hasText: '확인 요청' });
      await req.click();
      await page.getByText(/그림이 가리기를 거친 사진이 아닙니다/).first().waitFor();
      await area.fill(`${bodyText}\n\n[가짜] 하윤이가 발표 순서를 정했습니다.`);
      await req.click();
      await page.locator('[data-check-report] [data-name-hit="하윤"]').waitFor();
      assert.equal(log.filter((l) => (l.table === 'posts' || l.table === 'post_sources') && l.method !== 'GET' && l.method !== 'HEAD').length, 0, '관문 전에 저장됨');
      await page.locator('[data-mf-handoff-close]').click();
      assert.equal(await note.count(), 0);
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'title');
      // 로그아웃하면 이 탭에 남은 넘기기 값을 관리자와 관계없이 지운다
      await page.evaluate(() => sessionStorage.setItem('weiz.admin.mf-handoff:someone', '{}'));
      page.on('dialog', (d) => void d.accept());
      await page.getByRole('button', { name: '로그아웃' }).click();
      await page.waitForURL(/\/admin\/login\//);
      assert.equal(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('weiz.admin.mf-handoff:')).length), 0);
    }
  });
}

for (const width of [360, 1280]) {
  test(`${width}px 원장님 확인 화면: 자료 원문 · 만든 글 나란히(좁으면 탭, 넓으면 두 칸) · 사실 조각 → 원문 자리, 자료 기록 없는 글은 그대로`, async () => {
    const page = await newPage(width);
    const text = `${M1}\n문의 [전화번호]\n\n[가짜] 둘째 문단입니다.`;
    const row = {
      id: 61,
      type: 'notice',
      center_id: 'songdo',
      category: '학급 안내',
      template: 'class_open',
      template_data: {
        classes: [{ name: '중1 심화수학', subject: '수학', grade: '중1', days: ['화', '목'], start_time: '17:00', end_time: '19:00', start_date: '2027-03-02', desc: '' }],
      },
      title: '[가짜] 중1 심화수학 새 반',
      summary: null,
      body: '[가짜] 본문',
      cover_url: null,
      images: [],
      attachments: [],
      pinned: false,
      consent_confirmed: false,
      status: 'pending',
      published_at: null,
      requested_at: '2026-12-08T01:00:00Z',
      reviewed_at: null,
      return_reason: null,
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T01:00:00Z',
    };
    const plain = { ...row, id: 62, title: '[가짜] 직접 쓴 글', template: 'general_notice', template_data: null };
    const fromHwp = { ...row, id: 63, title: '[가짜] 한글 파일로 만든 글' };
    const sources = [
      {
        post_id: 61,
        input: {
          template: 'class_open',
          extract: {
            v: 1,
            source: 'memo',
            text,
            run_id: 501,
            facts: [
              { label: '반 1 요일', value: '화,목', quote: '화목' },
              { label: '반 1 개강일', value: '2027-03-02', quote: '3월 2일' },
              { label: '요점 1', value: '[가짜] 없는 글자', quote: '자료에 없는 글자' },
            ],
            omitted: [],
          },
        },
        memo: null,
        ai_output: { run_id: 501, run_ids: [501], title: '[가짜] 중1 심화수학 새 반', summary: '', body: '[가짜] 본문', passed: true, hits: [], from: 'extract' },
      },
      {
        post_id: 63,
        input: { template: 'class_open', extract: { v: 1, source: 'docx', file: 'hwp', text, run_id: 502, facts: Array.from({ length: 12 }, (_, i) => ({ label: `반 ${i + 1} 요일`, value: '화,목', quote: '화목' })), omitted: [] } },
        memo: null,
        ai_output: { run_id: 502, run_ids: [502], title: '[가짜] 한글 파일로 만든 글', summary: '', body: '[가짜] 본문', passed: true, hits: [], from: 'extract' },
      },
    ];
    await mock(page, ref, { admin: OWNER, tables: { posts: [row, plain, fromHwp], post_sources: sources, events: [], results: [] } });
    await page.goto(`${base}/admin/review/#post-61`);
    const cmp = page.locator('[data-compare]');
    await cmp.waitFor();
    assert.equal(await page.locator('.adm-review').evaluate((el) => el.classList.contains('adm-review--src')), true);
    const visible = (key) => page.locator(`[data-compare-pane="${key}"]`).isVisible();
    if (width < 1024) {
      assert.equal(await page.locator('[data-compare-tabs]').isVisible(), true);
      assert.deepEqual([await visible('source'), await visible('made')], [false, true], '처음은 만든 글');
      await page.locator('[data-compare-tab="source"]').click();
      assert.deepEqual([await visible('source'), await visible('made')], [true, false]);
      assert.equal(await page.locator('[data-compare-tab="source"]').getAttribute('aria-pressed'), 'true');
    } else {
      assert.equal(await page.locator('[data-compare-tabs]').isVisible(), false);
      assert.deepEqual([await visible('source'), await visible('made')], [true, true]);
      const [a, b] = await page.locator('[data-compare-pane]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
      assert.ok(a.right <= b.left && Math.abs(a.top - b.top) < 2, '두 칸이 나란히가 아님');
    }
    assert.equal(await page.locator('[data-source-fact-missing]').count(), 1, '원문에 없는 조각 표시');
    assert.equal(await page.locator('[data-review-source]').count(), 0, '자료 기록을 칸 이름 그대로 늘어놓음');
    await page.locator('[data-source-fact="1"]').click();
    assert.equal(await page.locator('[data-source-mark][data-active]').textContent(), '3월 2일');
    await page.locator('[data-preview-pane] iframe').evaluate((f) => new Promise((r) => (f.contentDocument?.readyState === 'complete' ? r() : f.addEventListener('load', r))));
    await checkScreen(page, `원장님 확인 원문 나란히 ${width}`, width);
    await shot(page, `8-review-${width}.png`);
    if (width < 1024) {
      await page.locator('[data-compare-tab="made"]').click();
      await shot(page, `8-review-made-${width}.png`);
    }
    assert.match(await page.locator('[data-source-kind]').textContent(), /^메모/);
    // 한글 파일로 만든 글: 이름표가 "워드"가 아니라 "한글"
    await page.goto(`${base}/admin/review/#post-63`);
    await page.reload();
    await page.locator('[data-compare]').waitFor();
    const hwpKind = await page.locator('[data-source-kind]').textContent();
    assert.ok(hwpKind.startsWith('한글(.hwp)에서 뽑은 글자') && !hwpKind.includes('워드'), hwpKind);
    assert.equal(await page.locator('[data-source-kind]').getAttribute('data-source-kind'), 'hwp');
    // 사실 조각 12개: 원장님 확인 화면도 처음에 접고 "사실 조각 12개 보기"로 펼침 · 펼친 뒤 원문 자리로
    const fold = page.locator('[data-source-facts-fold]');
    assert.equal(await fold.getAttribute('data-source-facts-fold'), '12');
    assert.equal(await fold.getAttribute('open'), null, '많으면 처음에 접음');
    assert.equal(await fold.locator('summary').textContent(), '자료에서 가져온 내용 12개 보기');
    if (width < 1024) await page.locator('[data-compare-tab="source"]').click();
    await checkScreen(page, `원장님 확인 사실 조각 접음 ${width}`, width);
    await shot(page, `8-review-facts-folded-${width}.png`);
    await fold.locator('summary').click();
    await page.locator('[data-source-fact="0"]').click();
    assert.equal(await page.locator('[data-source-mark][data-active]').textContent(), '화목');
    // 자료 기록 없는 글: 지금처럼 미리보기만
    await page.goto(`${base}/admin/review/#post-62`);
    await page.reload();
    await page.locator('[data-preview-pane]').waitFor();
    assert.equal(await page.locator('[data-compare]').count(), 0);
    assert.equal(await page.locator('.adm-review--src').count(), 0);
  });
}

// ── 개강반: 워드 반 표 → 개설 반 칸만(본문 표 중복 없음) · 반 이름에 학년이 든 표 · 쉼표 요일(점검 K7p3Wx9Rm2Qn6Lv 2) ───────────
const CLS_ROWS = [
  ['[가짜] 중1 심화수학', '수학', '중1', '화, 목', '17:00~19:00', '2027-03-02'],
  ['[가짜] 중2 탐구과학', '과학', '중2', '월, 수', '18:00~20:00', '2027-03-03'],
];
const KIT = [['준비물', '비고'], ['[가짜] 공책', '[가짜] 한 권']];
/** 숫자가 든 반 이름(flow-fix-e) — 개설 반 이름 칸이 차고, 반 표를 본문에서 빼는 판단(줄마다 반 이름이 맞을 때만)은 그대로 */
const DIGIT_ROWS = [
  ['[가짜] 수학2반', '수학', '중1', '월, 수', '17:00~19:00', '2027-03-02'],
  ['[가짜] 초5 심화수학 2반', '수학', '초5', '화·목', '16:00~18:00', '2027-03-03'],
  ['[가짜] A-1반', '과학', '중3', '토', '10:00~12:00', '2027-03-06'],
];
const docxOpen = (rows) => docx([P('[가짜] 새 반 안내', 'Title'), P('[가짜] 평일반'), TBL([['반', '과목', '학년', '요일', '시간', '개강일'], ...rows]), P('[가짜] 준비물'), TBL(KIT)].join(''));

for (const { rows, days, tag, id } of [
  { rows: CLS_ROWS, days: [['화', '목'], ['월', '수']], tag: '30-class-tables', id: 991 },
  { rows: DIGIT_ROWS, days: [['월', '수'], ['화', '목'], ['토']], tag: '31-digit-names', id: 992 },
]) test(`360px 워드 반 표 ${rows.length}개(${tag}) → 개강반: 개설 반 ${rows.length}개 · 이름 · 요일 그대로 · 반 표는 본문에서 빠지고 다른 표는 남음 → 방문자 글에 같은 반 이름은 한 번`, async () => {
  const page = await newPage(360);
  // 가짜 워드 응답은 첫 표만 돌려준다 — AI 가 자료의 표를 둘 다 본문 표로 넣은 경우(점검 화면)를 만들려고 둘째 표(준비물)도 넣는다
  const inner = extractFn({ build: true });
  const fake = async (body) => {
    const out = await inner(body);
    if (out?.extracted?.tables) out.extracted.tables.push({ caption: '가짜 응답 준비물', head: KIT[0], rows: KIT.slice(1) });
    return out;
  };
  fake.seen = inner.seen;
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': fake } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-hint]').selectOption('class_open');
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 새 반.docx', mimeType: DOCX_MIME, buffer: docxOpen(rows) });
  await page.locator('[data-mf-chosen="docx"]').waitFor();
  await readOn(page);
  await stage(page, 'kind');
  if ((await page.locator('[data-mf-suggest]').getAttribute('data-mf-suggest')) !== 'class_open') {
    await page.locator('[data-mf-other] summary').click();
    await page.locator('[data-mf-kind="class_open"]').click();
  } else await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  // ③: 반 둘 · 요일 · 반 표는 개설 반 칸으로만(안내 한 줄), 미리 본 글에 반 표 없음 · 준비물 표는 있음
  for (const [i, [name]] of rows.entries()) assert.ok((await page.locator(`[data-mf-field="c.${i}.name"]`).textContent()).includes(name), name);
  assert.equal(await page.locator(`[data-mf-field="c.${rows.length}.name"]`).count(), 0);
  for (const [i, d] of days.entries()) assert.match(await page.locator(`[data-mf-field="c.${i}.days"]`).textContent(), new RegExp(d.join('.*')));
  assert.equal(await page.locator('[data-mf-class-tables]').textContent(), '반 표 1개는 개설 반 칸으로 넣고 본문 표로는 넣지 않습니다.');
  const made = await page.locator('[data-mf-made]').textContent();
  assert.ok(made.includes('[가짜] 공책') && rows.every(([name]) => !made.includes(name)), made);
  await checkScreen(page, '③ 개강반 반 표 360', 360);
  await shot(page, `${tag}-360.png`);
  for (let i = 0; i < 20 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
  await page.locator('[data-mf-next]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  // ④ 글 만들기: 개설 반 2줄 · 요일 칸
  assert.equal(await page.locator('[data-class-row]').count(), rows.length);
  const checked = (n) => page.locator(`[data-class-row="${n}"] [data-class-day]:checked`).evaluateAll((els) => els.map((e) => e.value));
  for (const [i, d] of days.entries()) assert.deepEqual(await checked(i + 1), d);
  for (const [i, [name]] of rows.entries()) assert.equal(await page.locator(`[data-class-row="${i + 1}"] [data-class-field="name"]`).inputValue(), name);
  const body = await page.locator('[data-write-step="info"] [data-field="body"]').inputValue();
  assert.ok(body.includes('| 준비물 | 비고 |') && rows.every(([name]) => !body.includes(name)), body);
  await shot(page, `${tag}-write-360.png`);
  // 확인 요청 → 저장한 글을 방문자 화면으로(개강반은 주요 정보 → 만들기 → 미리보기)
  for (let i = 0; i < 3 && !(await page.locator('[data-write-step="preview"]').isVisible()); i++) {
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.waitForTimeout(300);
  }
  await page.locator('[data-write-step="preview"]').waitFor();
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
  await page.locator('[data-post-actions] [data-action="request"]').click();
  const err = page.locator('[data-post-error]:not([hidden])');
  await Promise.race([err.waitFor(), page.locator('[data-write-done]').waitFor()]);
  if (await err.isVisible()) await page.locator('[data-post-actions] [data-action="request"]').click();
  await page.locator('[data-write-done]').waitFor();
  const saved = log.find((l) => l.table === 'posts' && l.method === 'POST').body;
  assert.equal(saved.template, 'class_open');
  assert.deepEqual(saved.template_data.classes.map((c) => [c.name, c.days]), rows.map(([name], i) => [name, days[i]]));
  const v = await newPage(360);
  const pub = { ...saved, id, created_at: '2026-12-07T00:00:00Z', updated_at: '2026-12-07T00:00:00Z', status: 'published', published_at: '2026-12-07T00:30:00Z' };
  await v.route((u) => u.href.includes('/rest/v1/posts'), (route) => route.fulfill({ json: route.request().url().includes(`id=eq.${id}`) ? [pub] : [] }));
  await v.goto(`${base}/songdo/notices/view/?no=${id}`);
  const vb = v.locator('[data-f="body"]');
  await vb.locator('h2', { hasText: '개설 반' }).waitFor({ timeout: 15000 });
  const visitor = await vb.innerText();
  for (const [name] of rows) assert.equal(visitor.split(name).length - 1, 1, `방문자 글에 ${name} 이 한 번이 아님`);
  assert.ok(visitor.includes('[가짜] 공책'), '다른 표가 빠짐');
  await checkScreen(v, '방문자 개강반 360', 360);
  await shot(v, `${tag}-visitor-360.png`);
  await v.context().close();
});

// ── 원장님 요구 2026-12-22: 텍스트 파일 · 긴 메모 · 일반 공지 알림 상자 · 되묻기(upload-gaps PR A) ─────────────
// 자료 글은 12-22 실제 시험(ai-trial-1221/runs/live-1222 G1 · G2)의 일반 공지 메모 — 앞에 [가짜] 표시만 붙임
const G1_MEMO =
  '[가짜] 겨울방학 동안 센터 수업 시간이 바뀝니다.\n방학에는 낮 시간 수업이 늘어 반마다 시작 시간이 앞당겨집니다. 바뀐 시간표는 반마다 따로 보내 드립니다.\n방학 중에도 자습실은 평소처럼 열고, 자습실 이용 신청은 안내 데스크에서 받습니다.\n가족 여행 등으로 수업에 빠지게 되면 미리 센터로 알려 주시면 보충 수업 날을 함께 정합니다.\n방학이 끝나면 학기 중 시간표로 돌아갑니다.';
const G2_MEMO = '[가짜] 건물 승강기 점검이 있는 날에는 승강기를 쓸 수 없어 계단으로 오르내려야 합니다.';
// G2 메모를 옛 메모장 "ANSI"(한글 완성형 CP949)로 저장한 바이트(iconv 로 미리 뽑음)
const G2_CP949 = Buffer.from(
  '5bb0a1c2a55d20b0c7b9b020bdc2b0adb1e220c1a1b0cbc0cc20c0d6b4c220b3afbfa1b4c220bdc2b0adb1e2b8a620beb520bcf620bef8beee20b0e8b4dcc0b8b7ce20bfc0b8a3b3bbb7c1bedf20c7d5b4cfb4d92e',
  'hex',
);
/** 메모장 "유니코드" 저장(UTF-16LE + BOM) */
const utf16le = (s) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
const TXT_MIME = 'text/plain';

/** ③ 의 빠진 칸 상자에서 묻는 칸 열쇠 */
const missingKeys = (page) => page.locator('[data-mf-missing] [data-mf-missing-field]').evaluateAll((els) => els.map((e) => e.dataset.mfMissingField));

/** ③ → 글 만들기: 노란 칸 모두 [맞음] 뒤 [다음] */
async function toWrite(page) {
  for (let i = 0; i < 20 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
  await page.locator('[data-mf-next]').click();
  await page.locator('[data-write-step="info"]').waitFor({ timeout: 60_000 });
}

/** 글 만들기 화면 일반 공지 알림 상자 값(알림 종류 · 시작 날짜 · 대상) */
const writeBox = async (page) => [
  (await page.locator('[data-fact="kind"] [data-fact-choice][aria-pressed="true"]').allTextContents()).join(),
  await page.locator('[data-fact-input="start_date"]').inputValue(),
  await page.locator('[data-fact-input="target"]').inputValue(),
];

for (const width of [360, 1280]) {
  test(`${width}px 엑셀 · CSV · GIF 를 그대로 올린다: 표 글자 · 날짜 · 시각을 읽고, 학생 이름으로 보이는 열은 보내기 전에 확인받아 고른 열만 뺀다(안내 글 · 준비물은 남음), 옛 엑셀은 저장 방법을 말한다`, async () => {
    const page = await newPage(width);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn({ build: true }) } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    const file = page.locator('[data-mf-file]');
    for (const t of ['.xlsx', '.csv', '.gif']) assert.ok((await file.getAttribute('accept')).split(',').includes(t), t);
    await file.setInputFiles({ name: '[가짜] 옛 표.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('[가짜]') });
    assert.match(await fileErrorText(page), /옛 엑셀\(\.xls\).*\.xlsx.*저장해 올려 주세요/);
    await fileErrorNearButtons(page);
    const rows = [
      inlineRow(1, ['[가짜] 겨울방학 보강 안내']),
      inlineRow(3, ['날짜', '시간', '장소', '학생 이름']),
      '<row r="4"><c r="A4" s="2"><v>46387</v></c><c r="B4" s="1"><v>0.708333333333333</v></c><c r="C4" t="inlineStr"><is><t>[가짜] 3층</t></is></c><c r="D4" t="inlineStr"><is><t>[가짜]갑돌</t></is></c></row>',
      inlineRow(5, ['숨긴 내용'], 'hidden="1"'),
    ];
    await file.setInputFiles({ name: '[가짜] 보강.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(sheetFile([{ name: '보강', rows }])) });
    await page.locator('[data-mf-chosen="sheet"]').waitFor();
    // 머리 말이 분명한 열은 미리 체크, 첫 값이 보인다 — 한 번 누르면 끝
    const box = (n) => page.locator(`[data-mf-item="${n}"] [data-mf-people]`);
    assert.equal(await box(0).count(), 1, '보내지 않을 열을 묻지 않음');
    assert.equal(await box(0).locator('[data-mf-people-col]').isChecked(), true);
    assert.match(await box(0).locator('li').textContent(), /'학생 이름' 열.*\[가짜\]갑돌/);
    assert.match(await page.evaluate(() => document.activeElement?.id ?? ''), /^mf-people-h-/, '초점이 고르기 상자로');
    assert.equal(await box(0).locator('[data-mf-people-ok]').textContent(), '체크한 1개 빼고 넣기');
    await box(0).locator('[data-mf-people-ok]').click();
    assert.match(await page.locator('[data-mf-people-done]').textContent(), /AI 에 보내지 않습니다: '학생 이름' 열\./);
    assert.match(await page.locator('[data-mf-chosen-note]').textContent(), /^엑셀에서 시트 1개 · 표 1개 · 글자 [\d,]+자를 읽었습니다\.$/);
    assert.match(await page.locator('[data-mf-chosen-warn]').textContent(), /^숨긴 줄은 읽지 않았습니다/);
    await file.setInputFiles({ name: '[가짜] 준비물.csv', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('접수방법,전화\n일시,1월 5일 14:00\n장소,[가짜] 강당\n준비물,실내화') });
    await page.locator('[data-mf-chosen="sheet"] >> nth=1').waitFor();
    assert.equal(await box(1).count(), 0, '이름 열이 없는 안내표는 묻지 않는다');
    // 이름이 첫 열이고 머리가 두 줄로 합쳐진 명단 · 저장된 값이 없는 계산식 칸(PR 355 채점): 화면이 뺐다고 한 이름은 보낸 글에 없다
    const roster = [
      inlineRow(1, ['이름', '수업']),
      inlineRow(2, ['', '학교', '시간']),
      '<row r="3"><c r="A3" t="inlineStr"><is><t>박다솜</t></is></c><c r="B3" t="inlineStr"><is><t>[가짜]학교</t></is></c><c r="C3"><f>1+1</f></c></row>',
      inlineRow(5, ['최도담', '[가짜]학교', '18:00']),
      inlineRow(7, ['색연필을 가져오세요']),
      inlineRow(9, ['반', '명단']),
      inlineRow(10, ['유레카', '이가온, 정마루']),
    ];
    await file.setInputFiles({ name: '[가짜] 명단.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(sheetFile([{ name: '명단', merges: ['A1:A2', 'B1:C1'], rows: roster }])) });
    await page.locator('[data-mf-chosen="sheet"] >> nth=2').waitFor();
    // 확정하기 전에는 [자료 읽기]가 보내지 않고 고르기 상자로 데려간다
    await page.locator('[data-mf-read]').click();
    assert.equal(fnCalls(log).length, 0, '확정하기 전에 보냄');
    assert.equal(await page.locator('[data-mf-error]').textContent(), '엑셀에서 AI 에 보내지 않을 열을 먼저 확인해 주세요.');
    assert.match(await page.evaluate(() => document.activeElement?.id ?? ''), /^mf-people-h-/);
    // 애매한 열(한 칸에 여럿)은 체크하지 않은 채 "확인해 주세요"
    assert.deepEqual(await box(2).locator('[data-mf-people-col]').evaluateAll((l) => l.map((x) => x.checked)), [true, false]);
    assert.match(await box(2).locator('li >> nth=1').textContent(), /'명단' 열.*이가온, 정마루.*확실하지 않습니다/s);
    for (const l of await box(2).locator('label').all()) assert.ok((await l.boundingBox()).height >= 44, '체크 줄 누름 자리');
    await checkScreen(page, `① 엑셀 열 고르기 ${width}`, width);
    await shot(page, `74-sheet-people-${width}.png`);
    await box(2).locator('li >> nth=1').locator('label').click();
    assert.equal(await box(2).locator('[data-mf-people-ok]').textContent(), '체크한 2개 빼고 넣기');
    await box(2).locator('[data-mf-people-ok]').click();
    const told = await page.locator('[data-mf-item="2"]').textContent();
    assert.match(told, /AI 에 보내지 않습니다: '이름' 열, '명단' 열\..*값을 읽지 못한 칸 1개는 비워 두었습니다\(C3\)/s);
    // 다시 고르기: 체크를 풀면 그 열은 그대로 넣었다고 말한다 → 되돌려 둔다
    await page.locator('[data-mf-item="2"] [data-mf-people-change]').click();
    await box(2).locator('li >> nth=1').locator('label').click();
    await box(2).locator('[data-mf-people-ok]').click();
    assert.match(await page.locator('[data-mf-item="2"] [data-mf-people-done]').textContent(), /보내지 않습니다: '이름' 열\.확인하고 그대로 넣었습니다: '명단' 열\./);
    await page.locator('[data-mf-item="2"] [data-mf-people-change]').click();
    await box(2).locator('li >> nth=1').locator('label').click();
    await box(2).locator('[data-mf-people-ok]').click();
    await file.setInputFiles({ name: '[가짜] 포스터.gif', mimeType: 'image/gif', buffer: await sharp(await photo()).gif().toBuffer() });
    await page.locator('[data-mf-chosen="image"]').waitFor();
    assert.match(await page.locator('[data-mf-chosen="image"]').textContent(), /\[가짜\] 포스터\.(webp|jpg).*사진으로 바꿔 넣었습니다/s);
    await checkScreen(page, `① 엑셀 · GIF ${width}`, width);
    await shot(page, `74-sheet-${width}.png`);
    await fakeFaces(page);
    await readOn(page, {});
    await stage(page, 'kind');
    const sent = fnCalls(log)[0].body;
    assert.equal(sent.source, 'docx');
    for (const w of ['2026-12-31', '17:00', '[가짜] 3층', '접수방법 | 전화', '1월 5일 14:00', '[가짜] 강당', '실내화', '색연필을 가져오세요', '유레카']) assert.ok(sent.text.includes(w), w);
    assert.doesNotMatch(sent.text, /갑돌|숨긴|박다솜|최도담|이가온|정마루/, '화면은 뺐다고 한 이름을 보냄');
    assert.ok(sent.text.includes('18:00'), '이름 말고 다른 칸까지 빠짐');
    assert.deepEqual(sent.files.map((f) => /^image\/(webp|jpeg)$/.test(f.mime)), [true]);
    await page.context().close();
  });
  test(`${width}px 텍스트 파일(.txt): UTF-16 · 한글 완성형(CP949)을 깨짐 없이 읽어 보내고, 글자가 아닌 파일은 쉬운 말로 막음 → 일반 공지 알림 상자 · 빠진 것 한 번 묻기 → 글 만들기 상자`, async () => {
    const page = await newPage(width);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn({ build: true }) } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    assert.match(await page.locator('[data-mf-file-help]').textContent(), /텍스트\(\.txt\)/);
    assert.match(await page.locator('[data-mf-file]').getAttribute('accept'), /\.txt/);
    // 글자가 아닌 .txt(그림 바이트) → 쉬운 말, 받지 않음
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 사진.txt', mimeType: TXT_MIME, buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 1, 2, 3, 4]) });
    assert.equal(await fileErrorText(page), '텍스트 파일이 아닙니다. 글자만 든 .txt 파일을 올려 주세요.');
    // 판별할 수 없는 글자 → 메모장에서 다시 저장 · 메모 칸에 붙여 넣기 안내
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 깨짐.txt', mimeType: TXT_MIME, buffer: Buffer.from([0xff, 0xff, 0xc0, 0xc0, 0xfe, 0x80, 0x81]) });
    // 앞 파일 안내가 바뀔 때까지 기다린다(채점 #308 권고 — 1280 에서 앞 안내를 읽어 흔들리던 것)
    await page.locator('[data-mf-file-error]', { hasText: '메모장에서 열어' }).waitFor();
    assert.match(await fileErrorText(page), /메모장에서 열어 \[다른 이름으로 저장\]/);
    assert.equal(await page.locator('[data-mf-chosen]').count(), 0);
    // UTF-16(메모장 "유니코드") · CP949(옛 메모장 "ANSI")
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 방학 안내.txt', mimeType: TXT_MIME, buffer: utf16le(G1_MEMO) });
    await page.locator('[data-mf-chosen="txt"]').waitFor();
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 승강기.txt', mimeType: '', buffer: G2_CP949 });
    await page.locator('[data-mf-chosen="txt"] >> nth=1').waitFor();
    const notes = await page.locator('[data-mf-chosen="txt"] [data-mf-chosen-note]').allTextContents();
    assert.match(notes[0], /^텍스트\(UTF-16\)에서 글자 [\d,]+자를 읽었습니다\.$/);
    assert.match(notes[1], /^텍스트\(한글 완성형\(CP949\)\)에서 글자 [\d,]+자를 읽었습니다\.$/);
    await checkScreen(page, `① 텍스트 파일 ${width}`, width);
    await shot(page, `30-txt-${width}.png`);
    await readOn(page);
    await stage(page, 'kind');
    const sent = fnCalls(log)[0].body;
    assert.equal(sent.source, 'docx');
    assert.ok(sent.text.includes(G1_MEMO.split('\n')[0]) && sent.text.includes(G2_MEMO), sent.text);
    assert.ok(!sent.text.includes('\uFFFD'), '깨진 글자가 보낸 글에 있음');
    await page.locator('[data-mf-keep]').click();
    await stage(page, 'check');
    assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'general_notice');
    // 글 맨 위 알림 상자: 자료 낱말("시간이 바뀝니다")로 고른 알림 종류
    assert.match(await page.locator('[data-mf-general-box]').textContent(), /^글 맨 위 알림 상자/);
    assert.match(await page.locator('[data-mf-field="gn"]').textContent(), /일정 변경/);
    assert.equal(await page.locator('[data-mf-unused]').count(), 0, '일반 공지에 "설명회 일정 칸은 넣지 않습니다"가 나오지 않음');
    // 빠진 것(언제 · 누구에게)만 한 번
    assert.deepEqual(await missingKeys(page), ['ev.date', 'ev.target']);
    // 일반 공지 칸은 모두 (선택) — "필수 칸"이라 하지 않는다(채점 #308 −1)
    assert.equal(await page.locator('[data-mf-missing-help]').textContent(), '자료에 없어 비워 둔 칸입니다. (선택) 칸이라 모두 넣지 않아도 됩니다. 아는 것만 넣으세요. 모르면 [나중에 넣기] — 다음 걸음에서 넣어도 됩니다.');
    await checkScreen(page, `③ 일반 공지 빠진 것 ${width}`, width);
    await shot(page, `31-general-missing-${width}.png`);
    await page.locator('[data-mf-missing-field="ev.date"]').fill('2027-01-05');
    await page.locator('[data-mf-missing-field="ev.target"]').fill('[가짜] 전체 학부모');
    await page.locator('[data-mf-missing-put]').click();
    assert.equal(await page.locator('[data-mf-missing]').count(), 0, '한 번만');
    assert.match(await page.locator('[data-mf-field="ev.date"]').textContent(), /2027-01-05/);
    await shot(page, `32-general-box-${width}.png`);
    await toWrite(page);
    assert.deepEqual(await writeBox(page), ['일정 변경', '2027-01-05', '[가짜] 전체 학부모']);
    await checkScreen(page, `④ 일반 공지 상자 이어받기 ${width}`, width);
    await shot(page, `33-general-write-${width}.png`);
  });
}

test('360px 긴 메모: 1,000자 넘게 붙여 넣어도 말없이 잘리지 않고 글자 자료로 보냄 · 문서 상한을 넘으면 잘랐다고 알림', async () => {
  const page = await newPage(360);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn({ build: true }) } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  const memo = page.getByLabel('메모 붙여넣기');
  assert.equal(await memo.getAttribute('maxlength'), null, '1,000자 상한(말없이 잘림)이 없음');
  // 문서 상한(40,000자)을 넘김 → 앞 40,000자만 · 잘랐다고 알림
  const huge = `${G1_MEMO}\n`.repeat(Math.ceil(41000 / (G1_MEMO.length + 1)));
  await memo.fill(huge);
  assert.equal([...(await memo.inputValue())].length, 40000);
  assert.match(await page.locator('[data-mf-memo-cut]').textContent(), /가운데 앞 40,000자만 넣었습니다/);
  await checkScreen(page, '① 긴 메모 잘림 360', 360);
  await shot(page, '34-memo-cut-360.png');
  // 1,000자 넘는 메모 → 잘리지 않고 글자 자료(docx)로
  const long = `${G1_MEMO}\n`.repeat(6).trim();
  assert.ok(long.length > 1000);
  await memo.fill(long);
  assert.equal(await page.locator('[data-mf-memo-cut]').isVisible(), false);
  await readOn(page);
  await stage(page, 'kind');
  const sent = fnCalls(log)[0].body;
  assert.equal(sent.source, 'docx');
  assert.equal(sent.text, long);
});

test('360px 일반 공지 되묻기(읽기 전): 짧은 메모 → 일반 공지를 고르면 무슨 알림 · 언제 · 누구에게 칸 → 읽은 뒤 다시 묻지 않고 상자에', async () => {
  const page = await newPage(360);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn({ build: true }) } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.getByLabel('메모 붙여넣기').fill(G2_MEMO);
  await page.locator('[data-mf-read]').click();
  const box = page.locator('[data-mf-before]');
  await box.waitFor();
  await page.locator('[data-mf-hint]').selectOption('general_notice');
  assert.equal(await page.locator('[data-mf-before]').getAttribute('data-mf-before'), '3', '일반 공지도 넣을 칸이 있음');
  const labels = await page.locator('[data-mf-before] label').allTextContents();
  assert.ok(['무슨 알림인가요', '언제인가요(날짜)', '누구에게 알리나요(대상)'].every((l) => labels.some((x) => x.includes(l))), labels.join('|'));
  await checkScreen(page, '① 일반 공지 되묻기 360', 360);
  await shot(page, '35-general-before-360.png');
  await page.locator('[data-mf-before-field="b.kind"]').fill('안내');
  await page.locator('[data-mf-before-field="b.date"]').fill('2027-01-12');
  await page.locator('[data-mf-before-field="b.target"]').fill('[가짜] 전체 학부모');
  await page.locator('[data-mf-before-send]').click();
  await page.locator('[data-mf-stage="kind"], [data-mf-stage="check"]').first().waitFor();
  assert.ok(fnCalls(log)[0].body.text.endsWith('알림 종류: 안내\n날짜: 2027-01-12\n대상: [가짜] 전체 학부모'));
  if (await page.locator('[data-mf-stage="kind"]').count()) {
    await page.locator('[data-mf-other] summary').click();
    await page.locator('[data-mf-kind="general_notice"]').click();
  }
  await stage(page, 'check');
  assert.equal(await page.locator('[data-mf-missing]').count(), 0, '읽기 전에 답한 것을 다시 묻지 않음');
  assert.match(await page.locator('[data-mf-field="gn"]').textContent(), /안내/);
  assert.match(await page.locator('[data-mf-field="ev.date"]').textContent(), /2027-01-12/);
  await toWrite(page);
  assert.deepEqual(await writeBox(page), ['안내', '2027-01-12', '[가짜] 전체 학부모']);
});

test('360px PDF · 사진만 올린 자료: 읽은 뒤 고른 틀(개강반 · 설명회 · 일반 공지)의 빠진 필수 칸을 묻는다', async () => {
  const page = await newPage(360);
  await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn({ build: true }) } });
  const pick = async (kind) => {
    await page.locator('[data-mf-rekind]').click();
    await stage(page, 'kind');
    await page.locator('[data-mf-other] summary').click();
    await page.locator(`[data-mf-kind="${kind}"]`).click();
    await stage(page, 'check');
  };
  // PDF(설명회 안내 — 날짜 · 시각 · 장소 · 대상은 읽음)
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 안내.pdf', mimeType: 'application/pdf', buffer: PDF });
  await page.locator('[data-mf-chosen="pdf"]').waitFor();
  await readOn(page);
  await stage(page, 'kind');
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  assert.equal(await page.locator('[data-mf-missing]').count(), 0, '설명회 칸을 모두 읽음');
  await pick('general_notice');
  assert.deepEqual(await missingKeys(page), ['gn.kind'], 'PDF → 일반 공지: 무슨 알림인지만');
  await pick('class_open');
  assert.deepEqual(await missingKeys(page), ['c.0.name', 'c.0.subject', 'c.0.grade', 'c.0.days', 'c.0.start_time']);
  // 사진(일정 띠 — 날짜 둘) — 새로 연 화면에서 사진만
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 안내문.jpg', mimeType: 'image/jpeg', buffer: await photo() });
  await page.locator('[data-mf-chosen="image"]').waitFor();
  await fakeFaces(page);
  await readOn(page, {});
  await stage(page, 'kind');
  await page.locator('[data-mf-other] summary').click();
  await page.locator('[data-mf-kind="general_notice"]').click();
  await stage(page, 'check');
  assert.deepEqual(await missingKeys(page), ['gn.kind', 'ev.date', 'ev.target'], '사진 → 일반 공지: 날짜가 둘이라 언제인지도');
  await checkScreen(page, '③ 사진만 일반 공지 빠진 것 360', 360);
  await shot(page, '36-photo-general-missing-360.png');
  await pick('event_notice');
  assert.deepEqual(await missingKeys(page), ['ev.date', 'ev.start_time', 'ev.place', 'ev.target']);
});

// ── 원장님 요구 2026-12-22: 수업 살펴보기 · 학습노트 · 이모저모 · 입시정보로 자료 넘기기(upload-gaps PR B) ─────────────
const storageUploads = (log) => log.filter((l) => l.table === 'storage' && l.method !== 'DELETE' && l.method !== 'GET');
/** 가짜 응답의 제안 낱말만 바꾼다(나머지는 서버 가짜 그대로) */
function suggestFn(kind, opts = { build: true }) {
  const real = extractFn(opts);
  const fn = async (body) => {
    const out = await real(body);
    if (out && typeof out === 'object' && out.extracted) out.extracted.kind_suggest = kind;
    return out;
  };
  fn.seen = real.seen;
  return fn;
}

for (const width of [360, 1280]) {
  test(`${width}px AI 가 수업 살펴보기로 본 자료: [글 만들기에서 수업 살펴보기 쓰기] → 자료 글은 AI 에게 전할 말로 · 사진은 사진 후보(얼굴 가리기를 거쳐야만 올라감) · 어떤 수업 한 줄은 그 화면이 묻는다`, async () => {
    const page = await newPage(width);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': suggestFn('class_look') } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 수업 사진.jpg', mimeType: 'image/jpeg', buffer: await photo() });
    await page.locator('[data-mf-chosen="image"]').waitFor();
    await page.getByLabel('메모 붙여넣기').fill(`${M1}\n자석으로 철가루 무늬를 보았습니다. 문의 ${PHONE}`);
    await fakeFaces(page);
    await readOn(page, {});
    await stage(page, 'kind');
    const gate = page.locator('[data-mf-gate="class_look"]');
    assert.equal(await gate.locator('[data-mf-gate-pics]').textContent(), '수업 살펴보기로 넣은 사진 · 문서 속 그림 1장이 사진 후보로 넘어갑니다.');
    await gate.locator('[data-mf-gate-go]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(new URL(page.url()).pathname, '/admin/write/');
    assert.match(await page.locator('[data-write-handoff-note]').textContent(), /\[AI 에게 전할 말\]에 넣었습니다\. 사진 후보 1장은 사진 칸 위에서 고르면 장마다 얼굴 가리기를 거쳐 올라갑니다/);
    // 넘긴 자료 글 · 사진 후보는 화면 메모리에만 — 사라질 수 있다고 알리고, 새로 고치거나 떠나려 하면 브라우저가 묻는다(채점 #309 −3)
    assert.equal(await page.locator('[data-write-handoff-keep]').textContent(), '넘겨받은 자료 글 · 사진 후보는 이 화면에만 있습니다. 새로 고치거나 이 화면을 떠나면 사라집니다(임시저장에도 담지 않습니다).');
    const leaveAsks = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    assert.equal(await leaveAsks(), true, '떠나기 전에 묻지 않음');
    assert.equal(await page.locator('[data-doc-pics]').getAttribute('data-doc-pics'), '1');
    assert.equal(await page.locator('.adm-photo').count(), 0, '고르지 않았는데 사진 칸에');
    assert.equal(storageUploads(log).length, 0);
    await checkScreen(page, `글 만들기 수업 살펴보기 넘겨받음 ${width}`, width);
    await shot(page, `40-look-pass-${width}.png`);
    // 최종 걸어 보기 1222 E3: 필수 한 줄(어떤 수업)은 자료(검사를 통과한 AI 제목 → 자료 첫 줄)에서 채우고 맞는지 보라고 알린다 — 그 칸이 막지 않는다
    // PR #321 채점 D2: AI 가 쓴 글 제목이 아니라 자료 첫 줄(수업 이름)
    const lesson = await page.locator('[data-fact-input="lesson"]').inputValue();
    assert.equal(lesson, M1);
    assert.match(await page.locator('[data-write-handoff-note]').textContent(), /"어떤 수업이었나요\?" 칸은 자료에서 채웠습니다/);
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-look-make]').waitFor();
    const memo = await page.locator('[data-look-make] [data-field="memo"]').inputValue();
    assert.ok(memo.includes('자석으로 철가루 무늬') && memo.includes('[전화번호]') && !memo.includes(PHONE), memo);
    // 사진이 모자라면 어디서 고르는지(B4)
    assert.match(await page.locator('[data-look-few-pics]').textContent(), /사진 후보 1장이 사진 칸 위에 있습니다/);
    await shot(page, `41-look-make-${width}.png`);
    // 사진 후보를 고르면 얼굴 가리기 화면 — 닫으면 올리지 않는다(건너뛰는 길 없음)
    await page.locator('[data-action="look-photos-go"], [data-look-photos-go]').first().click();
    const box = page.locator('[data-doc-pics]');
    await box.locator('[data-doc-pic="0"]').check();
    await box.locator('[data-doc-pics-use]').click();
    await waitMask(page);
    assert.equal(storageUploads(log).length, 0, '가리기 전에 올림');
    await page.locator('[data-mask-close]').click();
    // 가린 곳(자동 스티커)이 있으면 한 번 묻는다 → [닫기]
    const yes = page.locator('[data-mask-ask]:not([hidden]) [data-mask-ask-yes]');
    if (await yes.isVisible().catch(() => false)) await yes.click();
    await page.locator('[data-mask-dialog]').waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
    assert.equal(storageUploads(log).length, 0, '가리기를 닫았는데 올림');
    assert.equal(await page.locator('.adm-photo').count(), 0);
  });
}

test('360px ① 센터 이모저모를 고르고 [글 만들기에서 센터 이모저모 쓰기]: AI 를 부르지 않고 메모 · 사진을 글 만들기 AI 이모저모로', async () => {
  const page = await newPage(360);
  const fake = extractFn({ build: true });
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': fake } });
  await page.goto(`${base}/admin/make-from/?from=story&kind=center_misc`);
  await page.locator('[data-mf-level="new"]').waitFor();
  assert.equal(await page.locator('[data-mf-hint]').inputValue(), 'center_misc', '?kind= 로 골라 둠');
  await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 교실 꾸미기.jpg', mimeType: 'image/jpeg', buffer: await photo() });
  await page.locator('[data-mf-chosen="image"]').waitFor();
  await page.getByLabel('메모 붙여넣기').fill(`[가짜] 겨울 맞이 교실 꾸미기\n아이들이 눈송이를 오려 붙였습니다. 문의 ${PHONE}`);
  const gate = page.locator('[data-mf-gate="center_misc"]');
  assert.equal(await gate.locator('[data-mf-gate-pics]').getAttribute('data-mf-gate-pics'), '1');
  await gate.locator('[data-mf-gate-go]').click();
  // 이름일 수 있는 낱말("눈송이를"의 눈송)은 [자료 읽기]와 같은 상자로 먼저 묻는다 — "이름이 아닙니다"면 그대로 넘긴다
  assert.deepEqual(await page.locator('[data-ai-ask-item]').evaluateAll((els) => els.map((e) => e.dataset.aiAskItem)), ['눈송']);
  await page.locator('[data-ai-ask-item="눈송"] [data-action="ask-no"]').click();
  await gate.locator('[data-mf-gate-go]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  assert.equal(fnCalls(log).length, 0, '읽지 않고 넘김');
  assert.equal(await page.locator('[data-doc-pics]').getAttribute('data-doc-pics'), '1');
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-look-make]').waitFor();
  const memo = await page.locator('[data-look-make] [data-field="memo"]').inputValue();
  assert.ok(memo.startsWith('[가짜] 겨울 맞이 교실 꾸미기\n') && memo.includes('눈송이를') && memo.includes('[전화번호]') && !memo.includes(PHONE), memo);
  await checkScreen(page, '이모저모 넘겨받음 360', 360);
  await shot(page, '42-misc-pass-360.png');
});

test('360px ① 수업 살펴보기 · 학습노트: "어떤 수업" 은 자료 첫 줄에서 채움, 못 채우면(60자 넘음) · 학습노트 "좋은 점"은 직접 넣으라고 한 번 알림(최종 걸어 보기 1222 E3)', async () => {
  const cases = [
    ['class_look', '[가짜] 자석으로 철가루 무늬 보기\n아이들이 무늬를 그렸습니다.', '[가짜] 자석으로 철가루 무늬 보기', /"어떤 수업이었나요\?" 칸은 자료에서 채웠습니다/],
    ['class_look', `[가짜] ${'긴 수업 이름 '.repeat(10)}\n둘째 줄`, '', /"어떤 수업이었나요\?" 한 줄은 AI 가 채우지 않습니다\. \[다음\]을 누르기 전에 직접 넣어 주세요/],
    // PR #321 재채점 D2: 첫 줄이 인사 · 안내 문장이면 채우지 않고 알림(방문자 상자에 인사말이 가지 않게)
    ['class_look', '[가짜] 안녕하세요, 이번 주 수업 사진 보내 드립니다.\n물의 상태 변화 실험을 했습니다.', '', /"어떤 수업이었나요\?" 한 줄은 AI 가 채우지 않습니다/],
    ['study_note', '[가짜] 중2 함수 오답노트\n풀이를 다시 적었습니다.', null, /"이 노트의 좋은 점은 무엇인가요\?" 한 줄은 AI 가 채우지 않습니다/],
  ];
  for (const [kind, memo, want, note] of cases) {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn({ build: true }) } });
    await page.goto(`${base}/admin/make-from/?from=story&kind=${kind}`);
    await page.locator('[data-mf-level="new"]').waitFor();
    await page.getByLabel('메모 붙여넣기').fill(memo);
    await page.locator(`[data-mf-gate="${kind}"] [data-mf-gate-go]`).click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(fnCalls(log).length, 0, '읽지 않고 넘김');
    assert.match(await page.locator('[data-write-handoff-note]').textContent(), note);
    if (want !== null) assert.equal(await page.locator('[data-fact-input="lesson"]').inputValue(), want);
    await page.close();
  }
});

test('360px ② [다른 종류] → [센터 이모저모 — 글 만들기에서 쓰기]: ①과 같은 글 만들기 AI 이모저모로 · 읽은 자료 글은 AI 에게 전할 말 · 사진은 사진 후보(최종 걸어 보기 1222 E2)', async () => {
  const page = await newPage(360);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': dailyFn() } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 교실 꾸미기.jpg', mimeType: 'image/jpeg', buffer: await photo() });
  await page.locator('[data-mf-chosen="image"]').waitFor();
  await page.getByLabel('메모 붙여넣기').fill(`[가짜] 겨울 맞이 교실 꾸미기\n창문에 종이 장식을 붙였습니다. 문의 ${PHONE}`);
  await fakeFaces(page);
  await readOn(page, {});
  await stage(page, 'kind');
  await page.locator('[data-mf-other] summary').click();
  const look = page.locator('[data-mf-look-list]');
  assert.match(await look.textContent(), /사진 글로 만들기/);
  await checkScreen(page, '② 다른 종류 사진 글 360', 360);
  await look.locator('[data-mf-pass-look="center_misc"]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  assert.equal(new URL(page.url()).pathname, '/admin/write/');
  assert.equal(fnCalls(log).length, 1, '넘기면서 다시 읽음');
  assert.equal(await page.locator('[data-doc-pics]').getAttribute('data-doc-pics'), '1', '사진이 넘어오지 않음');
  assert.equal(await page.locator('.adm-photo').count(), 0, '고르지 않았는데 사진 칸에(얼굴 가리기를 건너뜀)');
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-look-make]').waitFor();
  const memo = await page.locator('[data-look-make] [data-field="memo"]').inputValue();
  assert.ok(memo.includes('창문에 종이 장식') && !memo.includes(PHONE), memo);
  await checkScreen(page, '② 이모저모 넘겨받음 360', 360);
});

for (const width of [360, 1280]) {
  test(`${width}px 통합 입시정보: 원장님만 종류 목록에 · AI 가 입시정보로 본 자료 → ③ 입시정보 칸 → 글 만들기 분류 · 어떤 내용 · 일정 · 참고 글`, async () => {
    const page = await newPage(width);
    const fake = suggestFn('admission_story', { build: true, admin: { role: 'owner', center_id: null } });
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': fake } });
    await page.goto(`${base}/admin/make-from/?from=admission`);
    await page.locator('[data-mf-level="new"]').waitFor();
    const opts = await page.locator('[data-mf-hint] option').evaluateAll((els) => els.map((e) => e.value));
    assert.ok(opts.includes('admission_info'), opts.join());
    const memoText = '[가짜] 과학고 입학전형 안내\n3월 2일 원서 접수를 시작합니다. 과학고 자기주도학습전형은 서류와 면담으로 뽑습니다.';
    await page.getByLabel('메모 붙여넣기').fill(memoText);
    await readOn(page);
    await stage(page, 'kind');
    assert.equal(fnCalls(log)[0].body.center_id, null);
    assert.equal(await page.locator('[data-mf-suggest]').getAttribute('data-mf-suggest'), 'admission_story');
    await page.locator('[data-mf-keep]').click();
    await stage(page, 'check');
    assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'admission_info', '일반 공지로 바뀌지 않음');
    assert.match(await page.locator('[data-mf-field="ad.category"]').textContent(), /과학고/);
    assert.ok((await page.locator('[data-mf-field="ad.topic"]').textContent()).includes('가짜 응답'));
    assert.equal(await page.locator('[data-mf-missing]').count(), 0, '분류 · 어떤 내용을 앎');
    await checkScreen(page, `③ 입시정보 ${width}`, width);
    await shot(page, `43-admission-check-${width}.png`);
    await toWrite(page);
    assert.equal(new URL(page.url()).search, '?from=admission');
    assert.equal(await page.locator('[data-adm-category="과학고"]').getAttribute('aria-pressed'), 'true');
    assert.ok((await page.locator('[data-adm="topic"]').inputValue()).includes('가짜 응답'));
    assert.match(await page.locator('[data-write-handoff-note]').textContent(), /분류 · 어떤 내용 · 일정 · 요점을 칸에 넣고/);
    const more = page.locator('[data-adm="more"]');
    if ((await more.evaluate((e) => e.tagName)) === 'DETAILS' && !(await more.evaluate((e) => e.open))) await more.locator('summary').click();
    assert.equal(await page.locator('[data-adm="schedules.0.start_date"]').inputValue(), '2027-03-02');
    assert.equal(await page.locator('[data-adm="reference"]').inputValue(), memoText);
    await checkScreen(page, `④ 입시정보 넘겨받음 ${width}`, width);
    await shot(page, `44-admission-write-${width}.png`);
  });
}

test('360px 통합 입시정보: 센터 관리자에게는 종류 목록에 없음 · 분류를 모르면 묻는다 · 입시정보 글 만들기에 [자료로 만들기] 고리', async () => {
  const page = await newPage(360);
  await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn({ build: true }) } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  const opts = await page.locator('[data-mf-hint] option').evaluateAll((els) => els.map((e) => e.value));
  assert.ok(!opts.includes('admission_info'), opts.join());
  await page.context().close();
  const owner = await newPage(360);
  await mock(owner, ref, { admin: OWNER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': suggestFn('admission_story', { build: true, admin: { role: 'owner', center_id: null } }) } });
  await owner.goto(`${base}/admin/write/?from=admission`);
  await owner.locator('[data-write-step="info"]').waitFor();
  const link = owner.locator('[data-make-from-entry="admission_info"] [data-make-from-link]');
  assert.equal(await link.getAttribute('href'), '/admin/make-from/?from=admission&kind=admission_info');
  await shot(owner, '45-admission-link-360.png');
  await link.click();
  await owner.locator('[data-mf-level="new"]').waitFor();
  assert.equal(await owner.locator('[data-mf-hint]').inputValue(), 'admission_info');
  // 분류 낱말이 없는 자료 → 읽은 뒤 분류를 묻는다
  await owner.getByLabel('메모 붙여넣기').fill('[가짜] 고입 전형 안내입니다. 3월 2일 원서 접수를 시작합니다. 서류와 면담으로 뽑습니다. 자세한 것은 요강을 보세요.');
  await readOn(owner);
  await stage(owner, 'check');
  assert.deepEqual(await missingKeys(owner), ['ad.category']);
  await owner.locator('[data-mf-missing-field="ad.category"]').fill('영재교육원');
  await owner.locator('[data-mf-missing-put]').click();
  assert.match(await owner.locator('[data-mf-field="ad.category"]').textContent(), /영재교육원/);
});

// ── 원장님 요구 2026-12-22: 문서 속 그림 글자 읽기(C3) · 그림 갈래(글자 중심 그림은 글로) ─────────────
/** 무늬가 든 그림(크기 · 바이트가 사진만큼 — 글자 읽기 고르기 DOC_READ 를 넘게). 포스터는 세로로 긴 PNG(가짜 AI 가 text 로 봄) */
async function patterned(width, height, fmt, bg) {
  const sh = Math.min(240, Math.floor(height / 2));
  const strip = Buffer.alloc(width * sh * 3);
  for (let i = 0; i < strip.length; i++) strip[i] = (i * 2654435761) >>> 24;
  return sharp({ create: { width, height, channels: 3, background: bg } })
    .composite([{ input: strip, raw: { width, height: sh, channels: 3 }, left: 0, top: Math.floor(height / 2) }])
    [fmt]()
    .toBuffer();
}

test('360px 워드 속 그림(포스터 · 사람 사진 · 사물 사진): 글자가 있을 만한 그림만 같은 부르기에 함께(얼굴 찾은 그림은 보내지 않음) → 글 만들기 사진 후보 — 포스터는 "글로 옮긴 그림" 접힌 칸, 사람 · 사물은 후보 → 고르면 갈래 물음 없이 가리기', async () => {
  const page = await newPage(360);
  const [poster, still] = await Promise.all([patterned(1131, 1600, 'png', '#1d3b6a'), patterned(1600, 1067, 'jpeg', '#d9d4c7')]);
  // 사람 사진: 얼굴 찾기 흉내 도구(fakeFaces)가 얼굴로 보는 바탕색 — 가상 인물 폴더가 없어도 같은 결과(PR #312 채점 −1)
  const person = await patterned(1600, 1200, 'jpeg', FACE_MARK);
  const doc = docxWithPics(['[가짜] 겨울 특강 안내', '[가짜] 포스터와 수업 사진을 붙입니다.'], [
    { file: 'image1.png', bytes: poster },
    { file: 'image2.jpeg', bytes: person },
    { file: 'image3.jpeg', bytes: still },
    { file: 'image4.jpeg', bytes: await patterned(1200, 200, 'jpeg', '#336699') },
    { file: 'image5.png', bytes: await sharp({ create: { width: 64, height: 64, channels: 3, background: '#cc0000' } }).png().toBuffer() },
  ]);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': suggestFn('general_notice') } });
  await fakeFaces(page);
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 겨울 특강.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(doc) });
  await page.locator('[data-mf-chosen="docx"]').waitFor();
  assert.match(await page.locator('[data-mf-doc-pics]').textContent(), /^문서 속 그림 4장을 꺼냈습니다\. 글자가 있을 만한 그림은 문서당 3장까지 보내기 전에 보여 드리고 넣기로 고른 것만 AI 가 읽고/);
  // 그림을 함께 보내는 문서에 "글자 · 표만 보냅니다"(옛 안내)를 남기지 않는다(PR #312 채점 −1)
  assert.equal(await page.locator('[data-mf-chosen-send]').textContent(), MF_TEXT.docPicsNote('워드'));
  assert.doesNotMatch(await page.locator('[data-mf-chosen]').textContent(), /글자 · 표만 뽑아 보냅니다/);
  await readOn(page, {});
  await stage(page, 'kind');
  // 부르기는 한 번 — 문서 글자 + 글자가 있을 만한 그림(아이콘은 빼고, 얼굴을 찾은 사람 사진도 빼고). 그림은 긴 변 1600 이하로 줄여 보냄
  const calls = fnCalls(log);
  assert.equal(calls.length, 1);
  const body = calls[0].body;
  assert.equal(body.source, 'docx');
  const sent = body.files ?? [];
  assert.equal(sent.length, 2, '얼굴을 찾은 사람 사진은 AI 에 보내지 않는다(포스터 · 사물 사진만)');
  for (const f of sent) assert.ok(/^image\/(webp|jpeg)$/.test(f.mime) && f.data.length < 4_000_000, f.mime);
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  await toWrite(page);
  // 사진 후보: 4장(아이콘은 빠짐 · 가로로 긴 띠 그림은 AI 에 보내지 않아 갈래 모름). 포스터는 접힌 "글로 옮긴 그림" 칸
  const box = page.locator('[data-doc-pics]');
  await box.waitFor();
  const fold = box.locator('[data-doc-pics-text]');
  assert.equal(await fold.getAttribute('data-doc-pics-text'), '1');
  assert.equal(await fold.evaluate((d) => d.open), false, '글로 옮긴 그림은 접혀 있음(기본으로 사진 후보에서 뺌)');
  assert.match(await fold.locator('summary').textContent(), /^글로 옮긴 그림 1장 — 사진으로 넣지 않습니다/);
  assert.equal(await fold.locator('[data-doc-pic="0"]').count(), 1, '포스터(문서 첫 그림)');
  await fold.locator('summary').click();
  await checkScreen(page, '사진 후보 글로 옮긴 그림 360', 360);
  await shot(page, '50-doc-text-pic-360.png');
  // 사람 · 사물 사진을 고르면 장마다 가리기 — AI 가 갈래를 알려 줬으므로 갈래 물음 없음
  await box.locator('[data-doc-pic="1"]').check();
  await box.locator('[data-doc-pic="2"]').check();
  await box.locator('[data-doc-pics-use]').click();
  const before = storageUploads(log).length;
  for (let i = 0; i < 2; i++) {
    await waitMask(page);
    assert.equal(await page.locator('[data-mask-kind]').count(), 0, '갈래를 아는 그림에 물음');
    if (i === 0) assert.equal(storageUploads(log).length, before, '가리기 전에 올림');
    await confirmMask(page);
  }
  await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 2 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 60_000 });
  // 띠 그림(갈래 모름)을 고르면 가리기 창에서 "글로 옮기겠습니까, 사진으로 넣겠습니까?"
  // 고른 그림이 빠지면 칸 번호를 다시 매긴다: 남은 것은 포스터(0, 접힌 칸) · 띠 그림(1)
  assert.equal(await box.locator('[data-doc-pic]').count(), 2);
  await box.locator('[data-doc-pic="1"]').check();
  await box.locator('[data-doc-pics-use]').click();
  await waitMask(page);
  assert.equal(await page.locator('[data-mask-kind]').count(), 1, '갈래를 모르는 그림은 묻는다');
  await page.locator('[data-mask-kind-text]').click();
  await page.waitForFunction(() => !document.querySelector('[data-mask-dialog]'));
  assert.equal(await page.locator('[data-text-pics]').getAttribute('data-text-pics'), '1');
  assert.equal(await page.locator('.adm-photo[data-status="ready"]').count(), 2, '글로 옮긴 그림은 올리지 않음');
  await page.context().close();
});

// ── 실제 시험 12-24: 서버 판 확인이 늦으면(2.7초) 옛 판으로 보고 워드 속 포스터를 말없이 빼고 글자만 보냈다 ─────────────
// 이 파일의 다른 시험은 모두 [data-mf-level="new"]를 기다린 뒤 올려 이 틈을 보지 못했다 — 여기서는 기다리지 않는다
const posterDoc = async () =>
  Buffer.from(docxWithPics(['[가짜] 겨울 특강 안내를 드립니다. 많은 관심 부탁드립니다.', '[가짜] 날짜 · 시간 · 장소는 아래 포스터에 있습니다.'], [{ file: 'image1.png', bytes: await patterned(1131, 1600, 'png', '#1d3b6a') }]));
for (const width of [360, 1280]) {
  test(`${width}px 워드 속 글자 그림은 서버 판 확인이 늦어도 서버 요청에 실린다(실제 시험 12-24 F14)`, async () => {
    const page = await newPage(width);
    const real = suggestFn('event_notice');
    let release;
    const late = new Promise((res) => (release = res));
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': async (b) => (b && 'source' in b ? real(b) : (await late, real(b))) } });
    await fakeFaces(page);
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="checking"]').waitFor();
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 포스터.docx', mimeType: DOCX_MIME, buffer: await posterDoc() });
    // 사람처럼 되는 대로 바로 누른다: 판 확인은 1.5초 뒤에야 온다
    setTimeout(release, 1500);
    await page.locator('[data-mf-chosen="docx"]').waitFor();
    // 그림을 읽는다는 말은 한 번만(최종 걸어 보기 1222 G8)
    const helps = await page.locator('[data-mf-chosen] .adm-help').allTextContents();
    assert.equal(helps.filter((t) => t.includes('문서당 3장까지 보내기 전에 보여 드리고')).length, 1, helps.join(' / '));
    await readOn(page, {});
    await stage(page, 'kind');
    const calls = fnCalls(log);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.files?.length, 1, '워드 속 글자 그림이 요청에 없음');
    assert.match(calls[0].body.files[0].mime, /^image\/(webp|jpeg)$/);
    assert.ok(calls[0].body.files[0].data.length > 1000);
    assert.equal(probeCalls(log).length, 1);
    await page.context().close();
  });
}

test('360px 메모만: 판 확인이 늦으면 [자료 읽기]가 기다렸다가 새 판으로 보낸다(고른 종류 kind_hint 가 빠지지 않음) · 기다리는 사이 꺼짐이 오면 보내지 않는다', async () => {
  for (const off of [false, true]) {
    const page = await newPage(360);
    const real = extractFn(off ? { build: true, env: { AI_EXTRACT_MODE: 'off' } } : { build: true });
    let release;
    const late = new Promise((res) => (release = res));
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': async (b) => (b && 'source' in b ? real(b) : (await late, real(b))) } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="checking"]').waitFor();
    await page.locator('[data-mf-hint]').selectOption('general_notice');
    await page.getByLabel('메모 붙여넣기').fill('[가짜] 겨울방학 동안 자습실을 3층 세미나실로 옮깁니다. 1월 9일부터 2월 27일까지 오전 10시부터 오후 1시까지 엽니다.');
    await page.locator('[data-mf-read]').click();
    await page.locator('[data-mf-wait]').waitFor();
    assert.equal(fnCalls(log).length, 0, '판을 모르는 채 보냄');
    release();
    if (off) {
      await page.locator('[data-mf-off]').waitFor();
      assert.equal(fnCalls(log).length, 0);
    } else {
      await page.locator('[data-mf-stage="kind"], [data-mf-stage="check"]').first().waitFor();
      assert.equal(fnCalls(log)[0].body.kind_hint, 'general_notice');
    }
    await page.context().close();
  }
});

test('360px 판 확인에 답이 없으면 읽기 전에 한 번 더 확인한다 → 되면 그림을 싣고, 끝내 옛 판이면 그림을 못 읽었다고 말한다', async () => {
  for (const back of [true, false]) {
    const page = await newPage(360);
    const real = suggestFn('event_notice');
    let n = 0;
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': async (b) => (b && 'source' in b ? real(b) : back && ++n > 1 ? real(b) : { http: 503, body: null }) } });
    await fakeFaces(page);
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-stage="input"]:not([data-mf-level="checking"])').waitFor();
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 포스터.docx', mimeType: DOCX_MIME, buffer: await posterDoc() });
    await page.locator('[data-mf-chosen="docx"]').waitFor();
    if (!back) assert.doesNotMatch(await page.locator('[data-mf-chosen]').textContent(), /것만 AI 가 읽/, '보내지 않을 그림을 읽는다고 함');
    await readOn(page, back ? {} : null);
    await stage(page, 'kind');
    assert.equal(fnCalls(log)[0].body.files?.length ?? 0, back ? 1 : 0);
    assert.equal(await page.locator('[data-mf-pics-unread]').count(), back ? 0 : 1, '그림을 말없이 뺌');
    await page.context().close();
  }
});

test('360px 판 확인에 JSON 본문 오류(503 · 401)가 오면 옛 판으로 기억하지 않고 다시 확인해 그림을 싣는다(PR 347 채점 −2)', async () => {
  for (const [http, code] of [[503, 'BOOT_ERROR'], [401, 'UNAUTHORIZED']]) {
    const page = await newPage(360);
    const real = suggestFn('event_notice');
    let n = 0;
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': async (b) => (b && 'source' in b ? real(b) : ++n > 1 ? real(b) : { http, body: { code, message: '[가짜] 오류' } }) } });
    await fakeFaces(page);
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-stage="input"]:not([data-mf-level="checking"])').waitFor();
    assert.equal(await page.evaluate(() => sessionStorage.getItem('weiz.admin.mf-level')), null, `${http} 오류를 판으로 기억함`);
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 포스터.docx', mimeType: DOCX_MIME, buffer: await posterDoc() });
    await page.locator('[data-mf-chosen="docx"]').waitFor();
    await readOn(page, {});
    await stage(page, 'kind');
    assert.equal(fnCalls(log)[0].body.files?.length, 1, `${http} 뒤 그림이 요청에 없음`);
    assert.equal(probeCalls(log).length, 2);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('weiz.admin.mf-level')), 'new', '답한 판은 기억');
    await page.context().close();
  }
});

/** 얼굴 확인 프로그램이 열리지 않는 화면에서 포스터 든 워드를 올려 그림 고르는 화면까지 */
async function noToolPick(width, fails = 0) {
  const page = await newPage(width);
  const real = suggestFn('event_notice');
  let n = 0;
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': async (b) => (b && 'source' in b && ++n <= fails ? { http: 500, body: { code: 'server', message: '[가짜] 서버 오류' } } : real(b)) } });
  await page.route(/\/admin\/vendor\/mediapipe\//, (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 포스터.docx', mimeType: DOCX_MIME, buffer: await posterDoc() });
  await page.locator('[data-mf-chosen="docx"]').waitFor();
  await readOn(page);
  const box = await waitPick(page, () => fnCalls(log).length);
  return { page, log, box };
}
const pics = (log, i) => fnCalls(log)[i]?.body.files?.length ?? 0;
const serverError = (page) => page.locator('[data-mf-error]:not([hidden]):not(:empty)').waitFor({ timeout: 60_000 });

for (const width of [360, 1280]) {
  test(`${width}px 얼굴 확인 프로그램이 열리지 않으면: 그렇다고 적고 그림을 보여 준다 → 넣기로 고르면 싣고, 빼기로 고르면 글자만 보내고 뺐다고 말한다(PR 347 채점 −2 · PR 391 문-2)`, async () => {
    for (const keep of [true, false]) {
      const { page, log, box } = await noToolPick(width);
      assert.match(await box.textContent(), /이 기기에서 얼굴 찾기를 쓸 수 없어/);
      assert.ok(await box.evaluate((el) => el.contains(document.activeElement)), '초점이 고르는 화면으로 가지 않음');
      assert.equal(await box.locator('[data-pdf-page="1"] [data-pdf-choose][aria-pressed="true"]').count(), 0, '처음부터 골라 둠');
      await checkScreen(page, `얼굴 확인 못 함 그림 고르기 ${width}`, width);
      if (keep) await shot(page, `72-pick-no-tool-${width}.png`);
      // 고르지 않고 보내면 보내지 않는다
      await box.locator('[data-pdf-pick-send]').click();
      assert.equal(fnCalls(log).length, 0, '고르지 않은 그림이 있는데 보냄');
      await confirmPdf(page, { drop: keep ? [] : [1] });
      await stage(page, 'kind');
      assert.equal(fnCalls(log).length, 1);
      assert.equal(pics(log, 0), keep ? 1 : 0);
      const unread = page.locator('[data-mf-pics-unread]');
      assert.equal(await unread.count(), keep ? 0 : 1);
      if (!keep) {
        assert.match(await unread.textContent(), /^그림 1장은 보내지 않았습니다/);
        await checkScreen(page, `② 그림 빼고 읽음 ${width}`, width);
      }
      assert.equal(storageUploads(log).length, 0);
      await page.context().close();
    }
  });

  test(`${width}px 그림을 고르고 읽다 서버 오류: 고르는 화면을 치우고, [자료 읽기]를 다시 누르면 고른 표시가 남은 화면에서 다시 확인해야만 보낸다(PR 348 채점 −1 · PR 391 문-1)`, async () => {
    for (const keep of [true, false]) {
      const { page, log } = await noToolPick(width, 1);
      await confirmPdf(page, { drop: keep ? [] : [1] });
      await serverError(page);
      assert.equal(fnCalls(log).length, 1);
      assert.equal(await page.locator('[data-pdf-pick]').count(), 0, '이미 고른 화면이 남음');
      await checkScreen(page, `그림 고르고 서버 오류 ${width}`, width);
      await readOn(page);
      const box = await waitPick(page, () => fnCalls(log).length - 1);
      assert.equal(await box.locator(`[data-pdf-page="1"] [data-pdf-choose="${keep ? 'keep' : 'drop'}"]`).getAttribute('aria-pressed'), 'true', '고른 표시가 없음');
      // 이번에는 거꾸로 고른다 — 앞에서 넣기로 고른 그림도 빼면 나가지 않는다
      await box.locator(`[data-pdf-page="1"] [data-pdf-choose="${keep ? 'drop' : 'keep'}"]`).click();
      await box.locator('[data-pdf-pick-send]').click();
      await stage(page, 'kind');
      assert.equal(fnCalls(log).length, 2);
      assert.deepEqual([pics(log, 0), pics(log, 1)], keep ? [1, 0] : [0, 1]);
      assert.equal(await page.locator('[data-mf-pics-unread]').count(), keep ? 1 : 0);
      await page.context().close();
    }
  });
}

test('360px 서버 오류 뒤 문서를 하나 더 넣으면 두 문서의 그림을 함께 보여 주고, 뺀 그림 수만 말한다(PR 348 채점 −2 · PR 350 채점 −1)', async () => {
  const { page, log } = await noToolPick(360, 1);
  await confirmPdf(page, { drop: [1] });
  await serverError(page);
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 둘째 포스터.docx', mimeType: DOCX_MIME, buffer: await posterDoc() });
  await page.locator('[data-mf-chosen="docx"]').nth(1).waitFor();
  await readOn(page);
  const box = await waitPick(page, () => fnCalls(log).length - 1);
  assert.equal(await box.locator('[data-pdf-page]').count(), 2);
  assert.equal(await box.locator('[data-pdf-page="1"] [data-pdf-choose="drop"]').getAttribute('aria-pressed'), 'true');
  await box.locator('[data-pdf-page="2"] [data-pdf-choose="keep"]').click();
  await box.locator('[data-pdf-pick-send]').click();
  await stage(page, 'kind');
  assert.equal(pics(log, 1), 1, '둘째 문서의 그림만 실려야 함');
  assert.match(await page.locator('[data-mf-pics-unread]').textContent(), /^그림 1장은 보내지 않았습니다/);
  await page.context().close();
});

// ── 총괄 결정 12-23: 얼굴인지 애매한 그림(얼굴 오인 포스터)은 프로그램이 혼자 정하지 않고 사람이 고른다 ─────────────
// 찾기 흉내: 왼쪽 위 · 오른쪽 아래 모서리에 표시 색이 있는 그림(조각이 아닌 전체 그림만 둘 다 보인다)에 상자 하나 · 22px · 점수 0.32
// (12-23 실제 F14 포스터 측정과 같은 꼴 — ../doc-images.ts faceVerdict unsure). FACE_MARK 바탕 그림은 지금처럼 또렷한 얼굴
const UNSURE_A = '#ff00ff';
const UNSURE_B = '#00ffff';
async function fakeFacesUnsure(page) {
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const body = `const near = (d, c) => Math.abs(d[0] - c[0]) <= 24 && Math.abs(d[1] - c[1]) <= 24 && Math.abs(d[2] - c[2]) <= 24;
export const FaceDetector = { async createFromOptions() { return { detect(c) {
    const x = c.getContext('2d'); if (!x || c.width < 8 || c.height < 8) return { detections: [] };
    const px = (X, Y) => x.getImageData(X, Y, 1, 1).data;
    if (near(px(2, 2), ${JSON.stringify(rgb(UNSURE_A))}) && near(px(c.width - 3, c.height - 3), ${JSON.stringify(rgb(UNSURE_B))}))
      return { detections: [{ boundingBox: { originX: 300, originY: 100, width: 22, height: 22 }, categories: [{ score: 0.32 }] }] };
    if (!near(px(2, 2), ${JSON.stringify(rgb(FACE_MARK))})) return { detections: [] };
    const s = Math.round(Math.min(c.width, c.height) * 0.3);
    return { detections: [{ boundingBox: { originX: Math.round(c.width / 2 - s / 2), originY: Math.round(c.height / 5), width: s, height: s }, categories: [{ score: 0.9 }] }] };
  }, close() {} }; } };`;
  await page.route('**/admin/vendor/mediapipe/*/vision_bundle.mjs', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body }));
}
async function unsurePoster() {
  const patch = (bg) => ({ create: { width: 8, height: 8, channels: 3, background: bg } });
  return sharp(await patterned(1131, 1600, 'png', '#1d3b6a'))
    .composite([
      { input: patch(UNSURE_A), left: 0, top: 0 },
      { input: patch(UNSURE_B), left: 1123, top: 1592 },
    ])
    .png()
    .toBuffer();
}
/** 애매한 포스터 + 사람 사진(또렷한 얼굴) 워드 → ① [자료 읽기] → 그림 고르는 화면 */
async function unsureDoc(page) {
  const doc = docxWithPics(['[가짜] 겨울 특강 안내', '[가짜] 날짜 · 시간 · 장소는 아래 포스터에 있습니다.'], [
    { file: 'image1.png', bytes: await unsurePoster() },
    { file: 'image2.jpeg', bytes: await patterned(1600, 1200, 'jpeg', FACE_MARK) },
  ]);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': suggestFn('general_notice') } });
  await fakeFacesUnsure(page);
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 겨울 특강.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(doc) });
  await page.locator('[data-mf-chosen="docx"]').waitFor();
  await readOn(page);
  await waitPick(page, () => fnCalls(log).length);
  return log;
}

test('360px 얼굴인지 애매한 워드 속 그림(포스터): 고르는 화면에서 정하지 못했다고 적는다 → [넣기] → 그 그림만 글자 읽기에 · 사진으로 넣으면 그대로 얼굴 가리기 · 답은 자료 기록에', async () => {
  const page = await newPage(360);
  const log = await unsureDoc(page);
  const box = page.locator('[data-pdf-pick]');
  assert.equal(await box.locator('[data-pdf-page]').count(), 2);
  // 또렷한 얼굴 사진은 처음부터 뺌 · 다시 넣을 수 없음
  assert.equal(await box.locator('[data-pdf-page="2"] [data-pdf-choose]').count(), 0, '얼굴이 찾아진 그림을 넣을 수 있음');
  assert.match(await box.locator('[data-pdf-page="1"]').textContent(), /\[가짜\] 겨울 특강 그림 1\.(png|webp|jpg)/);
  // 누르면 크게(보내는 그림 그대로)
  await box.locator('[data-pdf-see="1"]').click();
  assert.ok(await page.locator('dialog[open] img').first().evaluate((el) => el.decode().then(() => el.naturalWidth === 1131, () => false)), '큰 그림이 보이지 않음');
  await page.locator('[data-pdf-big-close]').click();
  await checkScreen(page, '애매한 그림 고르기 360', 360);
  await shot(page, '70-pick-unsure-360.png');
  await confirmPdf(page, { sent: () => fnCalls(log).length });
  await stage(page, 'kind');
  const calls = fnCalls(log);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.files?.length, 1, '넣기로 고른 그림만 글자 읽기에(또렷한 얼굴 사진은 보내지 않음)');
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  await toWrite(page);
  // 사진으로 넣는 길: 넣기로 고른 그림도 고르면 얼굴 가리기 화면을 거친다(가리기 확인 전에는 올리지 않음)
  const pics = page.locator('[data-doc-pics]');
  await pics.waitFor();
  const fold = pics.locator('[data-doc-pics-text]');
  if (await fold.count()) await fold.locator('summary').click();
  await pics.locator('[data-doc-pic="0"]').check();
  await pics.locator('[data-doc-pics-use]').click();
  const before = storageUploads(log).length;
  await waitMask(page);
  assert.equal(await page.locator('[data-mask-dialog]').count(), 1, '가리기 화면 없이 사진으로');
  assert.equal(storageUploads(log).length, before, '가리기 확인 전에 올림');
  await confirmMask(page);
  await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 1 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 60_000 });
  // 답 기록: 그 글의 자료 기록(post_sources.input.extract.face_answers — 누가 · 언제 · 어느 그림)
  await page.locator('[data-post-actions] [data-action="draft"]').first().click();
  await page.waitForFunction(() => /[?&]id=\d+/.test(location.search), null, { timeout: 30_000 });
  for (let i = 0; i < 40 && !log.some((l) => l.table === 'post_sources' && l.method === 'POST'); i++) await page.waitForTimeout(250);
  const src = log.find((l) => l.table === 'post_sources' && l.method === 'POST')?.body;
  assert.ok(src, 'post_sources 기록 없음');
  const answers = src.input.extract.face_answers;
  assert.equal(answers?.length, 1, JSON.stringify(src.input.extract));
  assert.match(answers[0].picture, /^\[가짜\] 겨울 특강 그림 1\./);
  assert.equal(answers[0].answer, 'none');
  assert.equal(answers[0].by, MANAGER.id);
  // 화면 시계는 시험이 고정한 때(NOW) — 답한 때가 ISO 시각으로 남는지
  assert.match(answers[0].at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  assert.ok(Number.isFinite(Date.parse(answers[0].at)), answers[0].at);
  await page.context().close();
});

test('360px 애매한 그림: [빼기]로 고르면 읽지 않고 사진 후보로만', async () => {
  const page = await newPage(360);
  const log = await unsureDoc(page);
  await confirmPdf(page, { drop: [1], sent: () => fnCalls(log).length });
  await stage(page, 'kind');
  const calls = fnCalls(log);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.files, undefined, '빼기로 고른 그림을 보냄');
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  await toWrite(page);
  const pics = page.locator('[data-doc-pics]');
  await pics.waitFor();
  assert.equal(await pics.locator('[data-doc-pics-text]').count(), 0, '읽지 않은 그림을 글로 옮긴 그림으로');
  assert.equal(await pics.locator('[data-doc-pic]').count(), 2, '두 그림 모두 사진 후보');
  await page.context().close();
});

test('360px 그림 고르기 화면이 떠 있을 때 [직접 쓰기]: AI 를 부르지 않고 글자 · 그림을 가져왔다고 말하고, 떠나면 먼저 묻고, 틀을 고르면 본문과 사진 후보에 있다', async () => {
  const page = await newPage(360);
  const log = await unsureDoc(page);
  await page.locator('[data-post-actions] [data-mf-direct]').click();
  await page.locator('[data-write-step="pick"]').waitFor();
  assert.equal(fnCalls(log).length, 0, '고르지 않은 그림을 보냄');
  const box = page.locator('[data-carried]');
  assert.equal(await box.count(), 1, '가져온 자료가 있다는 말이 없음');
  await page.evaluate(() => {
    window.__asked = 0;
    window.confirm = () => ((window.__asked += 1), false);
  });
  await page.locator('[data-action="cancel"]').first().click();
  assert.equal(await page.evaluate(() => window.__asked), 1, '떠나기 전에 묻지 않음');
  await page.locator('[data-template="general_notice"]').click();
  const text = page.locator('[data-write-step="info"] textarea[data-field="body"]');
  await text.waitFor();
  assert.ok((await text.inputValue()).trim().length > 0, '문서 글자가 본문에 없음');
  assert.equal(await page.locator('[data-doc-pics] [data-doc-pic]').count(), 2, '두 그림 모두 사진 후보');
  await page.context().close();
});

// ── PR 331 채점 −1: 물음 상자가 뜨면 초점 간 단추 · 같은 줄 단추가 아래 고정 줄([직접 쓰기] · [자료 읽기]) 위에 보여야 한다 ─────────────
/** focus 가 지금 초점이고, all 단추들이 화면 위 0 과 고정 줄 위 사이에 통째로 보이는지 */
async function aboveBar(page, focus, all, what) {
  const r = await page.evaluate(([focus, all]) => {
    const bar = [...document.querySelectorAll('[data-post-actions]')].find((b) => b.getClientRects().length > 0);
    const top = Math.min(bar ? bar.getBoundingClientRect().top : innerHeight, innerHeight);
    const box = (e) => { const x = e.getBoundingClientRect(); return { top: Math.round(x.top), bottom: Math.round(x.bottom) }; };
    return { bar: Math.round(top), focused: !!document.activeElement?.matches(focus), els: [...document.querySelectorAll(all)].map(box) };
  }, [focus, all]);
  assert.ok(r.focused, `${what}: 초점이 ${focus} 에 없음`);
  assert.ok(r.els.length > 0, `${what}: 단추 없음`);
  for (const e of r.els) assert.ok(e.top >= 0 && e.bottom <= r.bar, `${what}: 단추가 고정 줄(위 ${r.bar}px)에 가림 — ${JSON.stringify(r.els)}`);
}
for (const width of [360, 1280]) {
  test(`${width}px 물음 상자(그림 고르기 · 빠진 것 되묻기 · 사람 이름)가 뜨면 초점 간 단추와 같은 줄 단추가 아래 고정 줄 위에 보임(높이 844)`, async () => {
    const page = await newPage(width);
    await unsureDoc(page);
    await aboveBar(page, '#pdf-face-h', '#pdf-face-h', '그림 고르기');
    await page.screenshot({ path: path.join(OUT, `71-pick-bar-${width}.png`) });
    await page.context().close();

    const p2 = await newPage(width);
    await mock(p2, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn() } });
    await p2.goto(`${base}/admin/make-from/`);
    // 판 확인이 끝난 뒤(checking → old 로 다시 그리면 초점이 옮겨 간다)
    await p2.locator('[data-mf-stage="input"]:not([data-mf-level="checking"])').waitFor();
    await p2.getByLabel('메모 붙여넣기').fill('[가짜] 민준이가 발표했습니다. 중1 수학반 3월 2일 개강');
    await p2.locator('[data-mf-read]').click();
    await p2.locator('[data-mf-before]').waitFor();
    await aboveBar(p2, '[data-mf-before] [data-mf-before-field], #mf-before-h', '[data-mf-before] [data-mf-before-skip]', '빠진 것 되묻기');
    await p2.locator('[data-mf-before-skip]').click();
    await p2.locator('[data-ai-ask="input"] [data-ai-ask-item]').first().waitFor();
    await aboveBar(p2, '[data-ai-ask="input"] [data-action="ask-yes"]', '[data-ai-ask="input"] [data-ai-ask-answer=""]:first-of-type [data-action^="ask-"]', '사람 이름 물음');
    await p2.screenshot({ path: path.join(OUT, `72-name-ask-bar-${width}.png`) });
    await p2.locator('[data-ai-ask="input"] [data-action="ask-no"]').first().click();
    await aboveBar(p2, '[data-ai-ask="input"] [data-action^="ask-"]', '[data-ai-ask="input"] :focus', '사람 이름 답한 뒤');
    await p2.context().close();
  });
}

// ── 판 확인이 늦게 와 화면을 다시 그려도(checking → old) 답하던 물음 · 넣던 글 · 초점이 그대로(PR 333 보고 — 고치기 전부터 있던 일) ─────────────
test('360px 판 확인이 늦게 와 다시 그려도 되묻기 칸의 글 · 초점 · 글자 자리와 이름 물음 단추의 초점이 그대로', async () => {
  for (const where of ['before', 'name']) {
    const page = await newPage(360);
    const real = extractFn();
    let release;
    const late = new Promise((res) => (release = res));
    // 판 확인(빈 본문)만 늦춘다 — 자료 읽기는 보내지 않는다(되묻기 · 이름 물음은 보내기 전)
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': async (b) => (b && 'source' in b ? real(b) : (await late, real(b))) } });
    await page.goto(`${base}/admin/make-from/`);
    assert.equal(await page.locator('[data-mf-stage="input"]').getAttribute('data-mf-level'), 'checking');
    await page.locator('[data-mf-hint]').selectOption('event_notice');
    await page.getByLabel('메모 붙여넣기').fill('[가짜] 민준이가 발표했습니다. 중1 수학반 개강');
    await page.locator('[data-mf-read]').click();
    await page.locator('[data-mf-before]').waitFor();
    let sel;
    if (where === 'before') {
      sel = '[data-mf-before] [data-mf-before-field="b.place"]';
      const f = page.locator(sel).first();
      await f.click();
      await f.pressSequentially('센터 3층');
      await f.press('ArrowLeft');
      await f.press('ArrowLeft');
    } else {
      await page.locator('[data-mf-before-skip]').click();
      await page.locator('[data-ai-ask="input"] [data-ai-ask-item]').first().waitFor();
      sel = '[data-ai-ask="input"] [data-ai-ask-answer=""] [data-action="ask-no"]';
      await page.locator(sel).first().focus();
    }
    const before = await page.evaluate(() => {
      const a = document.activeElement;
      return { html: a?.outerHTML.replace(/ id="[^"]*"| aria-describedby="[^"]*"/g, ''), value: a?.value ?? null, s: a?.selectionStart ?? null };
    });
    release();
    await page.locator('[data-mf-stage="input"]:not([data-mf-level="checking"])').waitFor();
    const after = await page.evaluate(() => {
      const a = document.activeElement;
      return { html: a?.outerHTML.replace(/ id="[^"]*"| aria-describedby="[^"]*"/g, ''), value: a?.value ?? null, s: a?.selectionStart ?? null };
    });
    assert.deepEqual(after, before, `${where}: 다시 그린 뒤 초점 · 글 · 글자 자리가 바뀜`);
    if (where === 'before') assert.deepEqual([after.value, after.s], ['센터 3층', 3]);
    assert.ok(await page.locator(sel).first().evaluate((el) => el === document.activeElement), `${where}: 초점이 그 칸에 없음`);
    await page.context().close();
  }
});

// admin-same "자료로 만들기(빈 채)" 흔들림의 까닭: 판 확인이 오류 글 뒤에 오면 다시 그리며 칸 아래 글 · aria-invalid 가 사라지고 상자에만 남았다
for (const width of [360, 1280]) {
  for (const fixed of [false, true]) {
    test(`${width}px 빈 채 [자료 읽기] 뒤 판 확인이 늦게 와 다시 그려도 ${fixed ? '이미 고친 오류 글은 되살아나지 않는다' : '메모 칸 아래 오류 글 · 표시 · 초점이 남는다'}`, async () => {
      const page = await newPage(width);
      const real = extractFn();
      let release;
      const late = new Promise((res) => (release = res));
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': async (b) => (b && 'source' in b ? real(b) : (await late, real(b))) } });
      const seen = () =>
        page.evaluate(() => {
          const m = document.querySelector('[data-mf-memo]');
          return { invalid: m.getAttribute('aria-invalid'), under: document.querySelector('[data-field-error]')?.textContent ?? null, box: !document.querySelector('[data-mf-error]').hidden, focus: m === document.activeElement };
        });
      await page.goto(`${base}/admin/make-from/`);
      await page.locator('[data-mf-level="checking"]').waitFor();
      await page.locator('[data-mf-read]').click();
      await page.locator('[data-field-error]').waitFor();
      const before = await seen();
      assert.deepEqual([before.invalid, before.box, before.focus], ['true', false, true]);
      if (fixed) await page.locator('[data-mf-memo]').pressSequentially('[가짜] 메모');
      release();
      await page.locator('[data-mf-stage="input"]:not([data-mf-level="checking"])').waitFor();
      assert.deepEqual(await seen(), fixed ? { invalid: null, under: null, box: false, focus: true } : before);
      await page.context().close();
    });
  }
}

// ── 원장님 요구 2026-12-22 "1. 소식 문장까지 알아서. 사진도 필요하면 알아서 인물사진은 확인 후 얼굴 가림" — 소식지 AI 소식 문장 · 사진 칸(C1 화면) ─────────────
// 서버(ai-write newsletter 틀)는 PR #310 — 응답 모양은 그 보고서(reviews/newsletter-ai-1222 "화면이 부를 요청 · 응답") 그대로 흉내 낸다
const NL_INTRO = '[가짜] 송도센터 소식을 전해 드립니다. 새 학기를 앞두고 수업 준비를 시작합니다.';
const NL_NEWS = { card: null, title: '[가짜] 새 학기 준비', desc: '[가짜] 새 학기 수업을 준비합니다. 교재는 센터에서 나눠 드립니다.' };
function nlWriteFn(mode = 'ok') {
  const calls = [];
  const fn = async (body) => {
    calls.push(body);
    if (mode === 'off') return { ok: false, reason: 'off', code: 'template_closed', message: '이 틀은 아직 열리지 않았습니다.' };
    if (body.step === 'first')
      return {
        ok: true, kind: 'questions', run_id: 801, tries_left: null, masked: 0, mode: 'fake', suspects: [], name_suspects: [], dropped: { questions: 0, choices: 0 },
        questions: [
          { id: 'q1', text: '[가짜] 새 학기 준비물이 있습니까?', choices: ['[가짜] 교재만', '[가짜] 없음'] },
          { id: 'q2', text: '[가짜] 이번에 강조할 수업이 있습니까?', choices: [] },
        ],
      };
    return {
      ok: true, kind: 'draft', run_id: 802, intro: NL_INTRO, body: NL_INTRO, news: [NL_NEWS],
      evidence: [{ where: 'intro', text: NL_INTRO, from: ['e1'] }, { where: 'news1', text: NL_NEWS.desc, from: ['a1'] }],
      allowed: [], checks: { passed: true, hits: [] }, name_suspects: [], dropped: { questions: 0, choices: 0 }, tries_left: null, masked: 0, mode: 'fake', suspects: [],
    };
  };
  fn.calls = calls;
  return fn;
}
/** 사진 자료 → 소식지 → 글 만들기(노란 칸은 [맞음]) */
async function toNewsletter(page, nlFn) {
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn({ build: true }), 'ai-write': nlFn } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 이달 일정.jpg', mimeType: 'image/jpeg', buffer: await photo() });
  await page.locator('[data-mf-chosen="image"]').waitFor();
  await page.getByLabel('메모 붙여넣기').fill(`[가짜] 새 학기 개강 준비를 합니다. 문의 ${PHONE}`);
  await fakeFaces(page);
  await readOn(page, {});
  await stage(page, 'kind');
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'newsletter');
  const all = page.locator('[data-mf-ok-all]');
  if (await all.count()) await all.click();
  await toWrite(page);
  return log;
}

for (const width of [360, 1280]) {
  test(`${width}px 소식지 AI 소식 문장: 자료 글 · 일정으로 부름(날짜 · 전화 안 보냄) → 한 번 묻기(고름 · 건너뛰기) → 머리말 · 새 소식 카드 [이 문장 쓰기] → 사진 후보는 소식지 사진 칸에서 가리기 거쳐 → 임시저장`, async () => {
    const page = await newPage(width);
    const nlFn = nlWriteFn();
    const log = await toNewsletter(page, nlFn);
    const sec = page.locator('[data-nl-ai]');
    await sec.waitFor();
    assert.match(await sec.locator('[data-nl-ai-source]').textContent(), /^자료로 만들기에서 넘겨받은 자료 글 [\d,]+자를 함께 보냅니다\.$/);
    assert.equal(await page.locator('[data-doc-pics-unused]').count(), 0, '소식지도 사진 후보를 쓴다');
    assert.equal(await page.locator('[data-doc-pics]').getAttribute('data-doc-pics'), '1');
    await sec.locator('[data-nl-ai-memo]').fill('[가짜] 새 학기 준비를 강조해 주세요');
    await sec.locator('[data-nl-ai-make]').click();
    // 처음 부르기: 틀 · 달 · 일정(제목 · 종류만 — 날짜 칸 없음) · 자료 글(가린 글) · 메모
    const ask = page.locator('[data-nl-ai] [data-look-ask]');
    await ask.waitFor();
    const first = nlFn.calls[0];
    assert.deepEqual([first.template, first.step, first.center_id, first.post_id, first.data.month], ['newsletter', 'first', 'songdo', null, '2027-03']);
    assert.ok(first.data.events.length >= 1 && first.data.events.every((e) => !('start' in e) && !('end' in e)), JSON.stringify(first.data.events));
    assert.ok(first.data.source.includes('새 학기 개강 준비') && !first.data.source.includes(PHONE), first.data.source);
    assert.equal(first.memo, '[가짜] 새 학기 준비를 강조해 주세요');
    assert.equal(first.data.answers, undefined);
    assert.equal(await ask.getAttribute('data-look-ask'), '2');
    // 수업 살펴보기 · 학습노트 · 이모저모와 같은 상자 · 제목 · 단추 이름
    assert.equal(await ask.locator('[data-look-ask-title]').textContent(), '글을 쓰기 전에 2가지만 확인합니다');
    assert.deepEqual([await ask.locator('[data-look-skip]').first().textContent(), await ask.locator('[data-look-use]').textContent(), await ask.locator('[data-look-skipall]').textContent()], ['모름 · 건너뛰기', '이 답으로 글 만들기', '모두 건너뛰고 짧게 만들기']);
    assert.doesNotMatch(await ask.textContent(), /사진/, '소식지 안내에 사진 글 문구');
    assert.ok(await ask.evaluate((e) => e.classList.contains('adm-look-ask')));
    await checkScreen(page, `소식지 AI 물음 ${width}`, width);
    await shot(page, `60-nl-ask-${width}.png`);
    await ask.locator('[data-look-q="q1"]').getByRole('button', { name: '[가짜] 교재만', exact: true }).click();
    await ask.locator('[data-look-q="q2"] [data-look-skip]').click();
    await ask.locator('[data-look-use]').click();
    const result = page.locator('[data-nl-ai-result="passed"]');
    await result.waitFor();
    // 물음은 한 번만: 두 번째 부르기는 answers(고른 답 · 건너뛴 답 null)
    const second = nlFn.calls[1];
    assert.equal(second.step, 'answers');
    assert.deepEqual(second.data.answers.map((a) => [a.id, a.answer]), [['q1', '[가짜] 교재만'], ['q2', null]]);
    assert.equal(nlFn.calls.length, 2);
    assert.equal(await page.locator('[data-look-ask]').count(), 0, '다시 묻지 않음');
    assert.equal(await result.locator('[data-nl-ai-intro]').textContent(), NL_INTRO);
    assert.equal(await result.locator('[data-nl-ai-card="new"]').count(), 1);
    await shot(page, `61-nl-draft-${width}.png`);
    // 머리말 칸에 먼저 쓴 글과 사진 줄이 있으면: 글은 AI 머리말로 바뀌고 사진 줄은 남는다(PR #315 채점 −2)
    await page.locator('textarea[data-nl-intro]').fill('[가짜] 손으로 쓴 머리말\n\n[이미지 1]');
    await page.locator('[data-nl-ai-use]').click();
    await page.locator('[data-nl-ai-note]').waitFor();
    assert.match(await page.locator('[data-nl-ai-note]').textContent(), /^머리말과 소식 카드 1개\(새 카드 1개 포함\)에 넣었습니다\..* 머리말 칸의 사진 줄 1개\(\[이미지 n\]\)는 머리말 뒤에 그대로 두었습니다\.$/);
    assert.equal(await page.locator('textarea[data-nl-intro]').inputValue(), `${NL_INTRO}\n\n[이미지 1]`);
    // 넘겨받은 자료 글 · 사진 후보는 화면 메모리에만 — 소식지도 다른 틀과 같이 알리고 떠나기 전에 묻는다(handoffHeld 의 소식지 예외 뺌)
    assert.equal(await page.locator('[data-write-handoff-keep]').count(), 1);
    assert.equal(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }), true, '떠나기 전에 묻지 않음');
    // 사진 후보 → 소식지 사진 칸에서 가리기를 거쳐야만 올라감
    const pics = page.locator('[data-doc-pics]');
    await pics.locator('[data-doc-pic="0"]').check();
    await pics.locator('[data-doc-pics-use]').click();
    await waitMask(page);
    assert.equal(storageUploads(log).length, 0, '가리기 전에 올림');
    await confirmMask(page);
    await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 1 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 60_000 });
    await checkScreen(page, `소식지 머리말 · 사진 ${width}`, width);
    await shot(page, `62-nl-photo-${width}.png`);
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.getByText('임시저장했습니다', { exact: false }).first().waitFor();
    const saved = log.filter((l) => l.table === 'posts' && (l.method === 'POST' || l.method === 'PATCH')).at(-1).body;
    assert.equal(saved.template, 'newsletter');
    assert.equal(saved.body, `${NL_INTRO}\n\n[이미지 1]`);
    assert.equal(saved.images.length, 1);
    assert.deepEqual(saved.template_data.photo_checks.map((c) => c.url), saved.images.map((i) => i.url), '가림 기록');
    assert.ok(saved.template_data.cards.some((c) => c.title === NL_NEWS.title && c.desc === NL_NEWS.desc), JSON.stringify(saved.template_data.cards));
    await page.context().close();
  });
}

test('360px 소식지 AI 닫힘(template_closed): 쉬운 말로 직접 쓰라고 알림 · 머리말 · 사진 칸은 그대로', async () => {
  const page = await newPage(360);
  const nlFn = nlWriteFn('off');
  await toNewsletter(page, nlFn);
  await page.locator('[data-nl-ai-make]').click();
  const fail = page.locator('[data-nl-ai-fail]');
  await fail.waitFor();
  assert.equal(await fail.textContent(), 'AI 소식 문장을 지금 쓸 수 없습니다. 머리말 · 카드 설명을 직접 쓰세요.');
  assert.equal(await page.locator('textarea[data-nl-intro]').count(), 1);
  assert.equal(await page.locator('[data-photo-input]').count(), 1);
  await shot(page, '63-nl-off-360.png');
  await page.context().close();
});

// ── PR #312 채점 권고 1: 파일 읽기가 닫힌 서버(files_closed) — 그림 든 워드도 글자 · 표는 읽고 "그림 속 글자는 읽지 못했습니다" ─────────────
test('360px 파일 읽기가 닫힌 서버: 그림 든 워드 → 그림을 빼고 글자 · 표만 한 번 더 읽음 · ② · ③ 에 그림 속 글자는 읽지 못했다는 안내 · 글로 옮긴 그림 칸 없음', async () => {
  const page = await newPage(360);
  const poster = await patterned(1131, 1600, 'png', '#1d3b6a');
  const doc = docxWithPics(['[가짜] 겨울 특강 안내', '[가짜] 1월 5일부터 겨울 특강을 엽니다.'], [{ file: 'image1.png', bytes: poster }]);
  const open = suggestFn('general_notice');
  // 서버 handler.ts 의 파일 읽기 닫힘 응답 그대로(AI_EXTRACT_FILES 닫힘 — 200, ok false · reason off · code files_closed)
  const fn = async (body) =>
    Array.isArray(body.files) && body.files.length
      ? { ok: false, reason: 'off', code: 'files_closed', message: 'PDF · 사진 읽기는 아직 열지 않았습니다. 메모로 붙여 넣거나 칸에 직접 넣어 주세요.', run_id: null, masked: null, build: 'ai-extract-build-2026-12-22-a' }
      : open(body);
  fn.seen = open.seen;
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': fn } });
  await fakeFaces(page);
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 겨울 특강.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(doc) });
  await page.locator('[data-mf-chosen="docx"]').waitFor();
  await readOn(page, {});
  await stage(page, 'kind');
  const calls = fnCalls(log);
  assert.equal(calls.length, 2, '그림을 빼고 한 번 더');
  assert.equal(calls[0].body.files?.length, 1);
  assert.equal(calls[1].body.files, undefined, '두 번째는 글자 · 표만');
  assert.equal(calls[1].body.text, calls[0].body.text);
  assert.equal(await page.locator('[data-mf-pics-unread]').textContent(), MF_TEXT.picsUnread);
  await shot(page, '51-files-closed-kind-360.png');
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  assert.equal(await page.locator('[data-mf-pics-unread]').textContent(), MF_TEXT.picsUnread);
  await checkScreen(page, '파일 읽기 닫힘 ③ 360', 360);
  await toWrite(page);
  const box = page.locator('[data-doc-pics]');
  await box.waitFor();
  assert.equal(await box.locator('[data-doc-pics-text]').count(), 0, '읽지 못한 그림을 "글로 옮긴 그림"으로 접음');
  assert.equal(await box.locator('[data-doc-pic]').count(), 1, '그림은 사진 후보로 남음');
  await page.context().close();
});

// ── 채점 #308 −4: "휴강 없이 정상 수업"이 알림 종류 휴원으로 정해지던 것 ─────────────
test('360px 일반 공지: "휴강 없이 방학 내내 정상 수업" — 알림 종류를 휴원으로 정하지 않고 비워 되묻는다 · 글 만들기 상자도 비움', async () => {
  const page = await newPage(360);
  await toCheck(page, '[가짜] 휴강 없이 방학 내내 정상 수업합니다. 1월 5일부터 수업 시간은 그대로입니다.', suggestFn('general_notice'));
  assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'general_notice');
  const kind = page.locator('[data-mf-field="gn"]');
  assert.doesNotMatch(await kind.textContent(), /휴원/, '뜻이 반대인 휴원');
  assert.equal(await kind.getAttribute('data-memo-state'), 'empty');
  assert.ok((await missingKeys(page)).includes('gn.kind'), '알림 종류를 묻지 않음');
  await shot(page, '34-general-not-closed-360.png');
  await page.locator('[data-mf-missing-later]').click();
  await toWrite(page);
  assert.equal(await page.locator('[data-fact="kind"] [data-fact-choice][aria-pressed="true"]').count(), 0, '글 만들기 상자에 휴원이 눌림');
  await page.context().close();
});

// ── 걸음 표시(PR #323 채점 B1 · G5) ─────────────────────────────
/**
 * 자료로 만들기 → 소식지 → 글 만들기: 걸음 수는 처음부터 끝까지 7(소식지는 만들기 걸음 자리를 "건너뜀"으로), 번호가 흐름 가운데 바뀌지 않는다.
 * 320 · 360 · 390 · 768 · 1280 에서 이름 접힘 · 잘림 · 가로 넘침 없음. MF_STEP_WEBKIT=1 이면 WebKit(iPhone 꼴)로도 같은 길을 걷는다(CI 는 Chromium 만 설치).
 */
for (const engine of process.env.MF_STEP_WEBKIT === '1' ? ['chromium', 'webkit'] : ['chromium']) {
  test(`걸음 표시(${engine}): 소식지 길도 7걸음 그대로(만들기 자리 건너뜀) · 320 · 360 · 390 · 768 · 1280 에서 이름이 한 줄 · 잘림 · 넘침 없음 · 좁은 폭은 지금 걸음 이름 하나만`, async () => {
    const wk = engine === 'webkit' ? await webkit.launch() : null;
    const context = wk
      ? await wk.newContext({ viewport: { width: 360, height: 844 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' })
      : null;
    const page = context ? await context.newPage() : await newPage(360);
    if (context) {
      await page.clock.setFixedTime(NOW);
      page.on('dialog', (d) => d.accept());
    }
    try {
      await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn({ build: true }) } });
      await page.goto(`${base}/admin/make-from/`);
      await page.locator('[data-mf-level="new"]').waitFor();
      // ① 종류를 모를 때도 7걸음(만들기 포함)
      const ALL = ['자료 넣기', '무엇을 만들까', '확인', '주요 정보', '만들기', '미리보기', '확인 요청'];
      await navCheck(page, '① 자료 넣기', { at: 1, names: ALL });
      await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 이달 일정.jpg', mimeType: 'image/jpeg', buffer: await photo() });
      await page.locator('[data-mf-chosen="image"]').waitFor();
      await fakeFaces(page);
      await readOn(page, {});
      await stage(page, 'kind');
      assert.equal(await page.locator('[data-mf-suggest]').getAttribute('data-mf-suggest'), 'newsletter');
      // ② 소식지로 읽어도 7걸음 — 만들기 자리는 건너뜀(번호 그대로)
      await navCheck(page, '② 소식지', { at: 2, names: ALL });
      const skip = () => page.locator('[data-step-nav] li[data-skip]').evaluateAll((els) => els.map((e) => [e.dataset.step, e.textContent]));
      assert.deepEqual(await skip(), [['make', '만들기 (이 글은 건너뜀)']]);
      await page.setViewportSize({ width: 360, height: 844 });
      await shot(page, `25-steps-kind-${engine}-360.png`);
      await page.setViewportSize({ width: 390, height: 844 });
      await shot(page, `25-steps-kind-${engine}-390.png`);
      await page.setViewportSize({ width: 1280, height: 844 });
      await shot(page, `25-steps-kind-${engine}-1280.png`);
      await page.setViewportSize({ width: 360, height: 844 });
      await page.locator('[data-mf-keep]').click();
      await stage(page, 'check');
      await navCheck(page, '③ 소식지 확인', { at: 3, names: ALL });
      const all = page.locator('[data-mf-ok-all]');
      if (await all.count()) await all.click();
      for (let i = 0; i < 20 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
      await page.locator('[data-mf-next]').click();
      await page.locator('[data-write-step="info"]').waitFor({ timeout: 60_000 });
      // ④ 글 만들기(소식지): 같은 7걸음 · 앞 세 걸음 끝남 · 만들기 자리 건너뜀(끝남 아님) · 제목 "7단계 중 4단계"
      await navCheck(page, '글 만들기 소식지 주요 정보', { at: 4, names: ALL });
      assert.deepEqual(await page.locator('[data-step-nav] li').evaluateAll((els) => els.map((e) => e.hasAttribute('data-done'))), [true, true, true, false, false, false, false]);
      assert.deepEqual(await skip(), [['make', '만들기 (이 글은 건너뜀)']]);
      assert.equal(await page.locator('[data-step-title]').textContent(), '7단계 중 4단계 주요 정보');
      for (const w of [360, 390, 1280]) {
        await page.setViewportSize({ width: w, height: 844 });
        await shot(page, `25-steps-write-${engine}-${w}.png`);
      }
    } finally {
      await page.context().close();
      await wk?.close();
    }
  });
}

// ── PR 326 채점 "확인하지 않은 것" 3번 — 범위 일정(끝 날짜)이 화면마다 보이는가(360 · 1280) ─────────
// 가짜 응답(fake.ts)은 메모 첫 줄의 "M월 D일~M월 D일 …"을 일정 줄 quote 로 주고, 서버 rangeEnd 가 끝 날짜를 채운다
const RANGE_NL = '2월 9일~2월 11일 설 연휴 휴원 [가짜]';
const RANGE_ADM = '3월 2일~3월 6일 원서 접수 [가짜]\n[가짜] 과학고 자기주도학습전형은 서류와 면담으로 뽑습니다.';
for (const width of [360, 1280]) {
  test(`${width}px 범위 일정: ③ 소식지 일정 "시작 ~ 끝" → 글 만들기 소식지 일정 끝 날짜`, async () => {
    const page = await newPage(width);
    await toCheck(page, RANGE_NL, suggestFn('newsletter'));
    assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'newsletter');
    const label = await page.locator('[data-mf-nl-event="0"] .adm-mf-field__l').textContent();
    assert.match(label, /^2027-02-09 ~ 2027-02-11 · /);
    await checkScreen(page, `③ 범위 소식지 ${width}`, width);
    await shot(page, `50-range-nl-check-${width}.png`);
    await toWrite(page);
    await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('weiz.admin.draft') && localStorage.getItem(k).includes('"template":"newsletter"')), null, { timeout: 30_000 });
    const kept = await draftText(page);
    assert.ok(kept.includes('"start":"2027-02-09","end":"2027-02-11"'), kept.slice(0, 600));
    await checkScreen(page, `④ 범위 소식지 ${width}`, width);
    await shot(page, `50-range-nl-write-${width}.png`);
  });

  test(`${width}px 범위 일정: ③ 일반 공지 "일정 1 끝 날짜" 칸 → 글 만들기 알림 상자 끝 날짜 · 본문 일정 표 "시작 ~ 끝"`, async () => {
    const page = await newPage(width);
    await toCheck(page, RANGE_NL, suggestFn('general_notice'));
    assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'general_notice');
    assert.match(await page.locator('[data-mf-field="d.0.end_date"]').textContent(), /2027-02-11|2월 11일/);
    await checkScreen(page, `③ 범위 일반 공지 ${width}`, width);
    await shot(page, `51-range-gn-check-${width}.png`);
    await toWrite(page);
    assert.equal(await page.locator('[data-fact-input="start_date"]').inputValue(), '2027-02-09');
    assert.equal(await page.locator('[data-fact-input="end_date"]').inputValue(), '2027-02-11');
    // 본문 일정 표도 "시작 ~ 끝"
    const body = await page.locator('[data-field="body"]').inputValue();
    assert.ok(body.includes('2027-02-09 ~ 2027-02-11'), body);
    await checkScreen(page, `④ 범위 일반 공지 ${width}`, width);
    await shot(page, `51-range-gn-write-${width}.png`);
  });

  test(`${width}px 범위 일정: ③ 입시정보 "일정: 원서 접수 시작 ~ 끝" → 글 만들기 일정 끝 날짜`, async () => {
    const page = await newPage(width);
    const fake = suggestFn('admission_story', { build: true, admin: { role: 'owner', center_id: null } });
    await mock(page, ref, { admin: OWNER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': fake } });
    await page.goto(`${base}/admin/make-from/?from=admission`);
    await page.locator('[data-mf-level="new"]').waitFor();
    await page.getByLabel('메모 붙여넣기').fill(RANGE_ADM);
    await readOn(page);
    await stage(page, 'kind');
    await page.locator('[data-mf-keep]').click();
    await stage(page, 'check');
    assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'admission_info');
    assert.match(await page.locator('[data-mf-admission-lines]').textContent(), /일정: 원서 접수 \[가짜\] 2027-03-02 ~ 2027-03-06/);
    await checkScreen(page, `③ 범위 입시정보 ${width}`, width);
    await shot(page, `52-range-adm-check-${width}.png`);
    await toWrite(page);
    const more = page.locator('[data-adm="more"]');
    if ((await more.evaluate((e) => e.tagName)) === 'DETAILS' && !(await more.evaluate((e) => e.open))) await more.locator('summary').click();
    assert.equal(await page.locator('[data-adm="schedules.0.start_date"]').inputValue(), '2027-03-02');
    assert.equal(await page.locator('[data-adm="schedules.0.end_date"]').inputValue(), '2027-03-06');
    await checkScreen(page, `④ 범위 입시정보 ${width}`, width);
    await shot(page, `52-range-adm-write-${width}.png`);
  });
}

// ── 만들기 걷기 1226: 같은 것을 두 번 묻지 않기 · 다음에 누를 단추 · 떠나기 전에 묻기 ───────────
const asksOnLeave = (page) => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
const CLASS_AI = { ok: true, run_id: 611, title: '가짜 학급 개설 안내', summary: '가짜 새 반을 안내합니다.', body: '가짜 안내 문장입니다. 반 정보는 아래 표에서 확인해 주세요.\n\n가짜 이어지는 문단입니다.', checks: { passed: true, hits: [] }, tries_left: 2, masked: 0, mode: 'fake' };
for (const width of [360, 1280]) {
  test(`${width}px 종류를 고르고 읽은 개강반: 종류를 다시 묻지 않고 ③ 으로 · 되돌아가도 [다음]이 있음 · AI 글을 말없이 버리지 않음 · 고치지 않은 글은 묻지 않고 바꿈(만들기 걷기 1226)`, async () => {
    const page = await newPage(width);
    const said = [];
    page.on('dialog', (d) => said.push(d.message()));
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': suggestFn('class_open'), 'ai-write': () => CLASS_AI } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    assert.equal(await asksOnLeave(page), false, '넣은 것이 없는데 물음');
    await page.locator('[data-mf-hint]').selectOption('class_open');
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 새 반.docx', mimeType: DOCX_MIME, buffer: docxOpen([['[가짜] 반1', '수학', '중2', '화, 목', '17:00~19:00', '2027-03-02']]) });
    await page.locator('[data-mf-chosen="docx"]').waitFor();
    assert.equal(await asksOnLeave(page), true, '① 넣은 자료가 묻지 않고 사라짐');
    await page.locator('[data-mf-read]').click();
    await page.locator('[data-mf-stage="kind"], [data-mf-stage="check"]').first().waitFor({ timeout: 60_000 });
    assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-stage'), 'check', '① 에서 고른 종류를 ② 에서 또 물음');
    assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'class_open');
    assert.equal(await page.locator('[data-mf-rekind]').count(), 1, '종류를 바꿀 길이 없음');
    assert.equal(await asksOnLeave(page), true, '③ 읽은 결과가 묻지 않고 사라짐');
    await checkScreen(page, `③ 바로 ${width}`, width);
    await toWrite(page);
    const name = await page.locator('[data-write-step="info"] [data-class-panel] input[type="text"]').first().inputValue();
    // [이전] → 틀 고르기: 고른 틀 그대로 앞으로 가는 단추
    await page.locator('[data-post-actions] [data-action="prev"]').click();
    await page.locator('[data-write-step="pick"]').waitFor();
    const next = page.locator('[data-write-step="pick"] [data-action="next"]');
    assert.equal(await next.count(), 1, '틀 고르기로 돌아오면 앞으로 가는 단추가 없음');
    await checkScreen(page, `틀 고르기로 돌아옴 ${width}`, width);
    await shot(page, `80-back-to-pick-${width}.png`);
    await next.click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.locator('[data-write-step="info"] [data-class-panel] input[type="text"]').first().inputValue(), name, '반 값이 사라짐');
    await page.locator('[data-post-actions] [data-action="next"]').click();
    await page.locator('[data-write-step="make"]').waitFor();
    await page.locator('[data-action="ai-make"]').click();
    const use = page.locator('[data-action="ai-use"]');
    await page.locator('[data-action="ai-use"], [data-ai-fail]').first().waitFor();
    assert.equal(await use.count(), 1, await page.locator('[data-write-step="make"]').innerText());
    // [이 글 쓰기] 없이 [다음]: 한 번 멈추고 알린다
    await page.locator('[data-post-actions] [data-action="next"]').click();
    assert.equal(await page.locator('[data-write-step]').getAttribute('data-write-step'), 'make', 'AI 글을 넣지 않은 채 말없이 넘어감');
    assert.match(await page.locator('[data-post-error]').textContent(), /AI 가 쓴 글을 아직 넣지 않았습니다/);
    await checkScreen(page, `AI 글 넣지 않음 ${width}`, width);
    await shot(page, `81-ai-unused-${width}.png`);
    await page.locator('[data-post-actions] [data-action="next"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
    assert.notEqual(await page.locator('[data-field="title"]').inputValue(), CLASS_AI.title, '넣지 않겠다고 했는데 AI 글이 들어감');
    await page.locator('[data-post-actions] [data-action="prev"]').click();
    await use.click();
    await page.locator('[data-write-step="preview"]').waitFor();
    assert.equal(await page.locator('[data-field="title"]').inputValue(), CLASS_AI.title);
    assert.deepEqual(said, [], '사람이 고치지 않은 글인데 바꿀지 물음');
    await page.context().close();
  });

  test(`${width}px 사진 글을 고르면 아래 진한 단추가 그 화면으로 가는 단추 하나 · 사진 후보 [모두 고르기]는 고르기만 하고 장마다 얼굴 가리기를 거친다(만들기 걷기 1226)`, async () => {
    const page = await newPage(width);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn({ build: true }) } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    const shots = [await photo(), await photo()];
    const read = page.locator('[data-mf-read]');
    const bar = page.locator('[data-post-actions] .adm-btn--primary:visible');
    await page.locator('[data-mf-hint]').selectOption('center_misc');
    await page.locator('[data-mf-file]').setInputFiles([1, 2].map((n) => ({ name: `[가짜] 사진${n}.jpg`, mimeType: 'image/jpeg', buffer: shots[n - 1] })));
    await page.waitForFunction(() => document.querySelectorAll('[data-mf-chosen="image"]').length === 2 && !document.querySelector('[data-mf-picking]'));
    assert.deepEqual(await bar.allTextContents(), ['글 만들기에서 센터 이모저모 쓰기'], '아래 진한 단추가 이 종류에서 되지 않는 [자료 읽기]');
    assert.equal(await page.locator('.adm-btn--primary:visible').count(), 1, '진한 단추가 둘');
    await checkScreen(page, `① 사진 글 아래 단추 ${width}`, width);
    await shot(page, `82-gate-bar-${width}.png`);
    // 종류를 바꾸면 따라 바뀐다
    await page.locator('[data-mf-hint]').selectOption('general_notice');
    assert.deepEqual(await bar.allTextContents(), ['자료 읽기']);
    assert.ok(await read.isVisible());
    await page.locator('[data-mf-hint]').selectOption('center_misc');
    await bar.click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(fnCalls(log).length, 0, '사진 글 자료가 AI 로 나감');
    const box = page.locator('[data-doc-pics]');
    const all = box.locator('[data-doc-pics-all]');
    assert.equal(await all.count(), 1, '사진을 한 장씩 골라야 함');
    await all.click();
    assert.equal(await box.locator('[data-doc-pic]:checked').count(), 2);
    assert.equal(await all.textContent(), '모두 고르기 풀기');
    assert.equal(await box.locator('[data-doc-pics-use]').textContent(), '고른 그림 2장 올리기(얼굴 가리기 거침)');
    await all.click();
    assert.equal(await box.locator('[data-doc-pic]:checked').count(), 0);
    await all.click();
    await checkScreen(page, `사진 후보 모두 고르기 ${width}`, width);
    await shot(page, `83-pics-all-${width}.png`);
    await fakeFaces(page);
    await box.locator('[data-doc-pics-use]').click();
    await page.locator('[data-mask-dialog]').waitFor();
    assert.equal(storageUploads(log).length, 0, '얼굴 가리기 전에 올림');
    await page.context().close();
  });
}

test('360px 소식지를 고르고 달을 적은 짧은 메모: 달을 되묻지 않고, 쉰다고 적은 공휴일은 휴원으로 들어가 있다(만들기 걷기 1226)', async () => {
  const page = await newPage(360);
  await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': suggestFn('newsletter') } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level="new"]').waitFor();
  await page.locator('[data-mf-hint]').selectOption('newsletter');
  await page.getByLabel('메모 붙여넣기').fill('3월 1일 삼일절 휴원 [가짜]');
  await page.locator('[data-mf-read]').click();
  await page.locator('[data-mf-before], [data-mf-stage="check"], [data-mf-stage="kind"]').first().waitFor();
  assert.equal(await page.locator('[data-mf-before]').count(), 0, '메모에 적은 달을 또 물음');
  await stage(page, 'check');
  await toWrite(page);
  assert.ok(await page.locator('[data-nl-holiday-open="closed"]').first().isChecked(), '자료에 휴원이라 적었는데 정상수업인지 또 물음');
  await page.context().close();
});

for (const memo of ['3월 1일 삼일절 휴원 없이 정상 수업합니다 [가짜]', '3월 1일 고등부만 휴강 [가짜]'])
  test(`360px 소식지: "${memo.slice(6)}" — 공휴일을 휴원으로 채우지 않고 사람이 고를 때까지 막는다(PR 401 채점)`, async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': suggestFn('newsletter') } });
    await page.goto(`${base}/admin/make-from/`);
    await page.locator('[data-mf-level="new"]').waitFor();
    await page.locator('[data-mf-hint]').selectOption('newsletter');
    await page.getByLabel('메모 붙여넣기').fill(memo);
    await page.locator('[data-mf-read]').click();
    await stage(page, 'check');
    assert.equal(await page.locator('[data-mf-nl-rest="set"]').count(), 0, '휴원으로 넣는다고 알림');
    const told = page.locator('[data-mf-nl-rest="ask"]');
    if (await told.count()) assert.match(await told.textContent(), /3·1절/);
    await toWrite(page);
    assert.equal(await page.locator('[data-nl-holiday-open]:checked').count(), 0, '묻지 않고 공휴일을 정함');
    await page.context().close();
  });
