/**
 * 글쓰기 도구 가짜 응답 시험(실제 DB·보관함에 쓰지 않는다. 도구는 mock.mjs).
 * 사진 여러 장(줄이기 · 방향 · 메타데이터 · 순서 · 빼기 · 대표 · 설명 · 실패 다시 시도) · 서식 버튼 · 자동 보관(새로고침 뒤 이어 쓰기) ·
 * 미리보기(방문자 화면 iframe) · 키보드가 올라왔을 때 버튼 줄 · 권한별 선택지 · 목록 상태 표시 · 로그인 화면 폭.
 *
 * 실행: npm run build 후  node src/lib/admin/__tests__/editor.e2e.mjs
 * 조건: .env 에 PUBLIC_SUPABASE_URL(빌드에 들어간 주소의 세션 키 이름을 맞추기 위해)
 * 결과 캡처: reports/editor/after/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { stallSafe } from '../../../../scripts/lib/stall-safe.mjs'; // 멈춤 대비: 쪽 열기 시간 초과면 한 번만 다시
import { trackPages } from '../../../../scripts/lib/close-pages.mjs'; // 연 창을 장면마다 닫는다
import { MANAGER, OWNER, ROOT, api, checkScreen, mock, startPreview, supabaseRef } from './mock.mjs';
import { inspect, photo } from './fixtures.mjs';
import { writeScenarios } from './write.e2e.mjs';
import { writeFactsScenarios } from './write-facts.e2e.mjs';
import { newsletterScenarios } from './newsletter.e2e.mjs';
import { ownerFixScenarios } from './owner-fix.e2e.mjs';
import { aiWriteScenarios } from './ai-write.e2e.mjs';
import { aiOffScenarios } from './ai-off.e2e.mjs';
import { aiOffWalkScenarios } from './ai-off-walk.e2e.mjs';
import { eventTargetScenarios } from './event-target.e2e.mjs';
import { admissionWriteScenarios } from './admission-write.e2e.mjs';
import { nameCheckScenarios } from './name-check.e2e.mjs';
import { photoMaskScenarios } from './photo-mask.e2e.mjs';
import { confirmMask, waitMask } from './photo-mask.e2e.mjs';
import { writeConceptScenarios } from './write-concept.e2e.mjs';
import { reviewBigScenarios } from './review-big.e2e.mjs';
import { lookWriteScenarios } from './look-write.e2e.mjs';
import { aiMoreScenarios } from './ai-more.e2e.mjs';
import { mediaKeepScenarios } from './media-keep.e2e.mjs';
import { slowFnScenarios } from './slow-fn.e2e.mjs';
import { draftOrphanScenarios } from './draft-orphans.e2e.mjs';
import { photoReplaceScenarios } from './photo-replace.e2e.mjs';
import { docPhotoScenarios } from './doc-photos.e2e.mjs';
import { textPicScenarios } from './text-pic.e2e.mjs';
import { walkWriteScenarios } from './walk-write.e2e.mjs';
import { matrixScenarios } from './matrix.e2e.mjs';
import { helpBoxScenarios } from './help-box.e2e.mjs';
import { tightScenarios } from './tight.e2e.mjs';
import { inShard, parseShard } from './editor-shard.mjs';

const OUT = path.join(ROOT, 'reports', 'editor', 'after');
const PORT = Number(process.env.EDITOR_MOCK_PORT ?? 4406);
const BASE = `http://127.0.0.1:${PORT}`;

const ROWS = [
  { id: 7, type: 'story', center_id: 'songdo', category: '센터 이모저모', title: '[가짜] 발행된 글', status: 'published', pinned: true, published_at: '2026-11-20T00:00:00Z', updated_at: '2026-11-21T00:00:00Z', body: '본문', images: [], attachments: [], cover_url: null, consent_confirmed: false },
  { id: 8, type: 'story', center_id: 'songdo', category: '수업 살펴보기', title: '[가짜] 임시저장 글', status: 'draft', pinned: false, published_at: null, updated_at: '2026-11-22T00:00:00Z', body: '쓰는 중', images: [], attachments: [], cover_url: null, consent_confirmed: false },
];

const results = [];
/** 혼자 돌리기: EDITOR_ONLY=정규식 이면 이름이 맞는 시나리오만(CI 는 쓰지 않음) */
const ONLY = process.env.EDITOR_ONLY ? new RegExp(process.env.EDITOR_ONLY) : null;
/** CI 조각: EDITOR_SHARD=1/3 ~ 3/3 이면 그 조각 묶음만(editor-shard.mjs). 값이 없으면 전체 */
const SHARD = parseShard(process.env.EDITOR_SHARD);
/** 목록만: EDITOR_LIST=1 이면 시나리오를 돌리지 않고 "· [묶음] 이름" 만 찍는다(조각 나눔 확인용) */
const LIST = process.env.EDITOR_LIST === '1';
/** 묶음만: EDITOR_GROUP=photo-mask,write 이면 그 묶음만(한 번에 10분 안으로 나눠 돌릴 때 — CI 는 쓰지 않음) */
const GROUP_ONLY = process.env.EDITOR_GROUP ? process.env.EDITOR_GROUP.split(',').map((s) => s.trim()) : null;
/** 지금 돌고 있는 묶음(group 으로 바꾼다). 처음은 이 파일의 시나리오 묶음 */
let current = 'editor';
const listed = [];
async function group(name, run) {
  inShard(name, SHARD); // 모르는 묶음이면 여기서 오류
  // 다른 조각 묶음은 모듈 run() 자체를 부르지 않는다(빈 결과 파일 · 폴더 · 가짜 사진 준비가 돌지 않게)
  if (SHARD && !inShard(name, SHARD)) return;
  if (GROUP_ONLY && !GROUP_ONLY.includes(name)) return;
  current = name;
  try {
    await run();
  } finally {
    current = 'editor';
  }
}
/** 이 시험이 연 창 — 장면이 끝나면(떨어진 때도) 닫는다. 닫지 않으면 531장면의 창이 끝까지 쌓여 크롬 프로세스가 500개를 넘는다(2026-12-26) */
let pages;
async function scenario(name, fn) {
  if (ONLY && !ONLY.test(name)) return;
  if (!inShard(current, SHARD)) return;
  if (GROUP_ONLY && !GROUP_ONLY.includes(current)) return;
  if (LIST) {
    listed.push(name);
    console.log(`· [${current}] ${name}`);
    return;
  }
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`✓ ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.error(`✗ ${name}\n  ${err.stack ?? err}`);
  } finally {
    await pages.closeAll();
  }
}

/** 전체 길이 캡처: 아래에 붙은 버튼 줄은 캡처에서만 제자리(맨 아래)에 둔다(전체 캡처에서 sticky 가 가운데에 찍히지 않게). */
async function fullShot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

const body = (page) => page.getByLabel('본문', { exact: true });
const select = async (page, start, end) => body(page).evaluate((el, [s, e]) => el.setSelectionRange(s, e), [start, end]);

async function main() {
  const ref = await supabaseRef();
  await mkdir(OUT, { recursive: true });
  const big = await photo();
  const server = await startPreview(PORT);
  // 직원 PC 꼴(한국어 날짜·시간 칸)로 찍는다
  const browser = stallSafe(await chromium.launch({ args: ['--lang=ko-KR'] }));
  pages = trackPages(browser);
  const newPage = async (width, { height = 844, init, onDialog, tz } = {}) => {
    const mobile = width < 1024;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'ko-KR', ...(tz ? { timezoneId: tz } : {}) });
    const page = await context.newPage();
    if (init) await page.addInitScript(init);
    page.on('pageerror', (e) => console.error(`  [pageerror] ${e.message}`));
    page.on('dialog', (d) => (onDialog ? onDialog(d) : d.accept()));
    return page;
  };

  try {
    for (const width of [360, 1440]) {
      // 공지사항 글쓰기(사진 올리기 길). 공지도 센터 이야기처럼 장마다 가리기 화면을 거친다(원장님 요구 2026-12-22) — photo-mask.e2e.mjs
      await scenario(`${width}px 사진 3장 한 번에 → 1600px WebP + 800px 작은 판 · 방향 · 메타데이터 없음 → 순서 · 대표 · 빼기 · 서식 → 미리보기 → 확인 요청`, async () => {
        const page = await newPage(width);
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
        await page.goto(`${BASE}/admin/notices/#new`);
        await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 사진 여러 장 글');
        await fullShot(page, `new-${width}.png`);

        // 서식 버튼: 소제목 → 굵게 → 목록 → 링크(틀린 주소는 거절)
        await body(page).fill('수업 소개');
        await page.locator('[data-format="heading"]').click();
        assert.equal(await body(page).inputValue(), '## 수업 소개');
        await body(page).press('End');
        await body(page).pressSequentially('\n\n오늘은 실험');
        const v = await body(page).inputValue();
        await select(page, v.length - 2, v.length);
        await page.locator('[data-format="bold"]').click();
        assert.match(await body(page).inputValue(), /오늘은 \*\*실험\*\*$/);
        await body(page).press('End');
        await body(page).pressSequentially('\n\n준비물\n공책');
        const w = await body(page).inputValue();
        await select(page, w.indexOf('준비물'), w.length);
        await page.locator('[data-format="bullet"]').click();
        assert.match(await body(page).inputValue(), /- 준비물\n- 공책$/);
        await body(page).press('End');
        await body(page).pressSequentially('\n\n');
        await page.locator('[data-format="link"]').click();
        await page.getByLabel('링크로 보일 글자').fill('센터 블로그');
        await page.getByLabel('주소').fill('javascript:alert(1)');
        await page.locator('[data-link-insert]').click();
        await page.getByText('주소를 확인하세요').waitFor();
        await page.getByLabel('주소').fill('example.com/blog');
        await page.locator('[data-link-insert]').click();
        assert.match(await body(page).inputValue(), /\[센터 블로그\]\(https:\/\/example\.com\/blog\)/);

        // 사진 3장을 한 번에
        await page.locator('[data-photo-input]').setInputFiles([1, 2, 3].map((i) => ({ name: `IMG_000${i}.jpg`, mimeType: 'image/jpeg', buffer: big })));
        // 공지 사진도 장마다 가리기 화면을 거친다(원장님 요구 2026-12-22)
        for (let i = 0; i < 3; i++) {
          await waitMask(page);
          await confirmMask(page);
        }
        await page.getByText('사진 3장', { exact: true }).waitFor({ timeout: 30_000 });
        // 원본 3장 + 작은 판 3장(원본 옆 {uuid}.w800.webp, 긴 변 800px)
        await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 3);
        const all = [...log.files.values()];
        const uploads = all.filter((u) => !/\.w800\./.test(u.path));
        const smalls = all.filter((u) => /\.w800\./.test(u.path));
        assert.equal(uploads.length, 3);
        assert.equal(smalls.length, 3);
        for (const up of smalls) {
          assert.ok(uploads.some((o) => o.path.replace(/\.webp$/, '.w800.webp') === up.path), `작은 판 이름이 원본 옆이 아닙니다: ${up.path}`);
          const info = await inspect(up.bytes);
          assert.deepEqual([info.format, info.width, info.height], ['webp', 600, 800], '작은 판 긴 변 800px');
          assert.equal(info.exif, false);
        }
        for (const up of uploads) {
          assert.match(up.path, /^songdo\/posts\/\d{4}\/[0-9a-f-]+\.webp$/, up.path);
          const info = await inspect(up.bytes);
          assert.equal(info.format, 'webp');
          assert.deepEqual([info.width, info.height], [1200, 1600], '세로 사진(EXIF 방향 6)이 긴 변 1600px 세로로');
          assert.equal(info.exif, false, '위치 정보 등 EXIF 가 남았습니다');
          assert.ok(info.topLeft[2] > 150 && info.topLeft[0] < 60, `왼쪽 위가 파랑이어야(돌려 그림): ${info.topLeft}`);
          assert.ok(info.bytes < big.length, '줄인 파일이 원본보다 큽니다');
        }
        for (const n of [1, 2, 3]) await page.getByLabel(`${n}번 사진 설명`).fill(`[가짜] 사진 ${n}`);

        // 본문에 1·3번 넣기 → 3번을 앞으로 → 번호가 따라 바뀐다
        await body(page).press('End');
        await page.locator('.adm-photo').nth(0).locator('[data-insert]').click();
        await page.locator('.adm-photo').nth(2).locator('[data-insert]').click();
        assert.match(await body(page).inputValue(), /\[이미지 1\]\n\[이미지 3\]\n?$/);
        await page.getByRole('button', { name: '3번 사진 위로' }).click();
        assert.match(await body(page).inputValue(), /\[이미지 1\]\n\[이미지 2\]\n?$/, '순서를 바꾸면 본문 번호도 바뀐다');
        // 2번(원래 3번) 대표로, 3번(원래 2번) 빼기
        await page.locator('.adm-photo').nth(1).locator('[data-cover]').click();
        await page.locator('.adm-photo--cover').waitFor();
        await page.locator('.adm-photo').nth(2).locator('[data-remove]').click();
        assert.equal(await page.locator('.adm-photo').count(), 2);
        await fullShot(page, `photos-${width}.png`);
        await checkScreen(page, `글쓰기 사진 ${width}`, width);

        // 미리보기: 방문자 글 페이지와 같은 틀(iframe)
        await page.getByRole('button', { name: '미리보기' }).click();
        const frame = page.frameLocator('[data-preview-frame]');
        await frame.locator('h1', { hasText: '[가짜] 사진 여러 장 글' }).waitFor();
        await frame.locator('.post-body h2', { hasText: '수업 소개' }).waitFor();
        assert.equal(await frame.locator('.post-body').first().locator('figure').count(), 2, '본문 안 사진 2장');
        assert.equal(await frame.locator('.post-body a', { hasText: '센터 블로그' }).getAttribute('href'), 'https://example.com/blog');
        await page.waitForTimeout(800);
        await page.screenshot({ path: path.join(OUT, `preview-${width}.png`) });
        await page.getByRole('button', { name: '닫기' }).click();

        await page.getByRole('button', { name: '확인 요청', exact: true }).click();
        await page.getByText('총괄 관리자에게 확인을 요청했습니다').first().waitFor();
        const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
        assert.equal(post.status, 'pending');
        assert.equal(post.images.length, 2);
        assert.deepEqual(post.images.map((i) => i.alt), ['[가짜] 사진 1', '[가짜] 사진 3']);
        assert.equal(post.cover_url, post.images[1].url);
        assert.deepEqual([post.images[0].width, post.images[0].height], [1200, 1600]);
        assert.ok(post.images.every((i) => i.thumb === i.url.replace(/\.webp$/, '.w800.webp')), '글의 사진 자료에 작은 판 주소(thumb)');
        // 공지 사진도 가림 기록을 남긴다(원장님 요구 2026-12-22) — 사진 차례와 같은 차례
        assert.deepEqual(post.template_data.photo_checks.map((c) => c.url), post.images.map((i) => i.url), '공지 사진 가림 기록');
        assert.match(post.body, /\[이미지 1\]\n\[이미지 2\]$/);
        assert.equal(post.center_id, 'songdo');
        // 뺀 사진 파일은 저장 뒤 보관함에서 지운다(원본 · 작은 판)
        const removed = log.filter((l) => l.table === 'storage' && l.method === 'DELETE');
        assert.equal(removed.length, 2);
      });
    }

    // 본문 표(editor/table.ts): 넣기(칸 수 · 줄 수) → 칸 글자 → 머리 줄 빈 칸 거절 → 표 고치기(커서가 표 줄) · 줄 · 칸 더하기 · 빼기
    // → 미리보기 휴대폰 폭은 줄마다 카드, PC 폭은 보통 표(방문자 화면과 같은 코드) → 저장되는 본문은 표 문법
    for (const width of [360, 1440]) {
      await scenario(`${width}px 본문 표 넣기 · 고치기 → 미리보기(휴대폰 폭 카드 · PC 폭 표) → 저장 본문`, async () => {
        const page = await newPage(width);
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
        await page.goto(`${BASE}/admin/stories/#new`);
        await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 표 글');
        await page.getByLabel('분류').selectOption('수업 살펴보기');
        await body(page).fill('[가짜] 표 앞 문단\n표 앞 둘째 줄');
        await select(page, 3, 3); // 첫 줄 가운데 → 표는 그 줄 끝 뒤가 아니라 문단 사이에 끼지 않게 들어간다

        await page.locator('[data-format="table"]').click();
        const panel = page.locator('[data-table-panel]');
        await panel.waitFor();
        assert.equal(await panel.locator('.adm-table-panel__t').textContent(), '표 넣기');
        await panel.getByLabel('칸 수').selectOption('4');
        await panel.getByLabel('줄 수').selectOption('3');
        assert.equal(await panel.locator('[data-table-row]').count(), 3);
        assert.equal(await panel.locator('[data-table-head] input').count(), 4);
        // 머리 줄을 비우면 넣지 않는다
        await panel.locator('[data-table-insert]').click();
        // 빈 머리 칸마다 빨간 표시, 글은 첫 빈 칸 아래 한 번(PR #150 채점 감점 A) — 묶음 상자는 숨김
        await panel.locator('[data-table-cell="h-0"][aria-invalid="true"]').waitFor();
        assert.equal(await panel.locator('[data-table-head] input[aria-invalid="true"]').count(), 4, '빈 머리 칸마다 빨간 표시');
        assert.equal(await panel.locator('[data-field-error]').count(), 1, '머리 줄 글은 한 번');
        const headErr = await panel.locator('[data-field-error]').getAttribute('id');
        for (let j = 0; j < 4; j++) assert.match(await panel.locator(`[data-table-cell="h-${j}"]`).getAttribute('aria-describedby') ?? '', new RegExp(headErr), '빈 칸마다 같은 글을 가리킴');
        assert.equal(await panel.locator('.adm-form__error').isHidden(), true, '칸 글과 같은 글을 상자에 또 보입니다');
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-table-cell')), 'h-0');
        const heads = ['단계', '시기', '하는 일', '[가짜] 지울 칸'];
        await panel.locator('[data-table-cell="h-0"]').fill(heads[0]);
        assert.equal(await panel.locator('[data-table-cell="h-0"]').getAttribute('aria-invalid'), null, '채운 칸만 표시를 거둔다');
        assert.equal(await panel.locator('[data-table-head] input[aria-invalid="true"]').count(), 3);
        assert.equal(await panel.locator('[data-field-error]').count(), 1, '남은 빈 칸이 있으면 글은 그대로 한 번');
        for (const [j, v] of heads.entries()) if (j) await panel.locator(`[data-table-cell="h-${j}"]`).fill(v);
        assert.equal(await panel.locator('[data-field-error]').count(), 0, '머리 줄을 다 채우면 글을 거둔다');
        assert.equal(await panel.locator('.adm-form__error').isHidden(), true, '머리 줄을 다 채우면 안내 문구를 거둔다');
        // 자료 줄 입력칸 이름은 머리 글자를 따른다
        assert.equal(await panel.locator('[data-table-label="0-1"]').textContent(), '시기');
        const cells = [
          ['[가짜] 1단계', '여름', '서류 a|b', 'x'],
          ['[가짜] 2단계', '', '면접', 'x'],
          ['[가짜] 지울 줄', '-', '-', 'x'],
        ];
        for (const [i, r] of cells.entries()) for (const [j, v] of r.entries()) await panel.locator(`[data-table-cell="${i}-${j}"]`).fill(v);
        await fullShot(page, `table-insert-${width}.png`);
        await checkScreen(page, `표 넣기 ${width}`, width);
        await panel.locator('[data-table-insert]').click();
        assert.equal(await panel.isHidden(), true);
        assert.equal(
          await body(page).inputValue(),
          '[가짜] 표 앞 문단\n\n| 단계 | 시기 | 하는 일 | [가짜] 지울 칸 |\n| --- | --- | --- | --- |\n| [가짜] 1단계 | 여름 | 서류 a\\|b | x |\n| [가짜] 2단계 |  | 면접 | x |\n| [가짜] 지울 줄 | - | - | x |\n\n표 앞 둘째 줄',
        );

        // 표 고치기: 커서를 표 줄에 두고 [표] → 읽어 온 칸 → 줄 · 칸 빼기 · 더하기 · 글자 고치기
        const v = await body(page).inputValue();
        await select(page, v.indexOf('| [가짜] 2단계') + 3, v.indexOf('| [가짜] 2단계') + 3);
        await page.locator('[data-format="table"]').click();
        assert.equal(await panel.locator('.adm-table-panel__t').textContent(), '표 고치기');
        assert.equal(await panel.locator('[data-table-cell="0-2"]').inputValue(), '서류 a|b');
        await panel.getByRole('button', { name: '줄 3 빼기' }).click();
        await panel.getByRole('button', { name: '4번째 칸 빼기' }).click();
        assert.equal(await panel.getByLabel('칸 수').inputValue(), '3');
        assert.equal(await panel.getByLabel('줄 수').inputValue(), '2');
        await panel.locator('[data-table-add-row]').click();
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-table-cell')), '2-0', '더한 줄 첫 칸으로');
        await panel.locator('[data-table-cell="2-0"]').fill('[가짜] 최종');
        await panel.locator('[data-table-cell="2-2"]').fill('발표');
        await panel.locator('[data-table-add-col]').click();
        await panel.locator('[data-table-cell="h-3"]').fill('확인할 곳');
        await panel.locator('[data-table-cell="0-3"]').fill('지원 학교 안내');
        await panel.locator('[data-table-cell="1-1"]').fill('가을');
        await panel.locator('[data-table-insert]').click();
        const table =
          '| 단계 | 시기 | 하는 일 | 확인할 곳 |\n| --- | --- | --- | --- |\n| [가짜] 1단계 | 여름 | 서류 a\\|b | 지원 학교 안내 |\n| [가짜] 2단계 | 가을 | 면접 |  |\n| [가짜] 최종 |  | 발표 |  |';
        assert.equal(await body(page).inputValue(), `[가짜] 표 앞 문단\n\n${table}\n\n표 앞 둘째 줄`, '표 고치기는 그 표 자리만 바꾼다');

        // 미리보기: 휴대폰 폭은 줄마다 카드, PC 폭(1440 화면)은 보통 표
        await page.getByRole('button', { name: '미리보기' }).click();
        const frame = page.frameLocator('[data-preview-frame]');
        const t = frame.locator('.post-body .post-table');
        await t.waitFor();
        const look = () =>
          t.evaluate((el) => ({
            display: getComputedStyle(el).display,
            label: getComputedStyle(el.querySelector('td'), '::before').content,
            rows: el.querySelectorAll('tbody tr').length,
            overflow: el.getBoundingClientRect().right > el.ownerDocument.documentElement.clientWidth + 1 || el.ownerDocument.documentElement.scrollWidth > el.ownerDocument.documentElement.clientWidth,
          }));
        assert.equal(await frame.locator('.post-body td', { hasText: '서류 a|b' }).count(), 1);
        if (width >= 768) {
          // 폭 버튼: 처음은 PC 폭이 눌림. 고른 쪽만 aria-pressed=true 이고 모양(진한 바탕)도 다르다
          const pressed = () =>
            page.locator('[data-preview-width]').evaluateAll((els) =>
              els.map((e) => `${e.textContent}:${e.getAttribute('aria-pressed')}:${getComputedStyle(e).backgroundColor === getComputedStyle(e.closest('dialog')).backgroundColor ? '보통' : '진함'}`),
            );
          assert.deepEqual(await pressed(), ['휴대폰 폭:false:보통', 'PC 폭:true:진함']);
          await page.locator('[data-preview-width="390px"]').click();
          assert.deepEqual(await pressed(), ['휴대폰 폭:true:진함', 'PC 폭:false:보통']);
          await page.waitForTimeout(300);
          assert.deepEqual(await look(), { display: 'block', label: '"시기"', rows: 3, overflow: false }, '휴대폰 폭 미리보기는 카드');
          await t.scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(OUT, `table-preview-phone-${width}.png`) });
          await page.locator('[data-preview-width="100%"]').click();
          await page.waitForTimeout(300);
          assert.deepEqual(await look(), { display: 'table', label: 'none', rows: 3, overflow: false }, 'PC 폭 미리보기는 표');
          await t.scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(OUT, `table-preview-pc-${width}.png`) });
        } else {
          await page.waitForTimeout(300);
          assert.deepEqual(await look(), { display: 'block', label: '"시기"', rows: 3, overflow: false }, '360px 미리보기는 카드');
          await t.scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(OUT, `table-preview-${width}.png`) });
        }
        await page.getByRole('button', { name: '닫기' }).click();

        await page.getByRole('button', { name: '확인 요청', exact: true }).click();
        await page.getByText('총괄 관리자에게 확인을 요청했습니다').first().waitFor();
        const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
        assert.equal(post.body, `[가짜] 표 앞 문단\n\n${table}\n\n표 앞 둘째 줄`);
      });
    }

    await scenario('360px 표 고치기: | 글줄 바로 아래 표도 다시 열림 · 넘친 칸 글자 보존(R4) · 글자 든 칸을 지울 때만 한 번 묻기(R2)', async () => {
      const dialogs = [];
      let answer = false;
      const page = await newPage(360, {
        onDialog: (d) => {
          dialogs.push(d.message());
          return answer ? d.accept() : d.dismiss();
        },
      });
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${BASE}/admin/stories/#new`);
      const src = '| [가짜] 메모 글줄\n| 단계 | 시기 |\n| --- | --- |\n| [가짜] 1단계 | 여름 | [가짜] 넘친 글자 |\n| [가짜] 2단계 |  |';
      await body(page).fill(src);
      await select(page, src.indexOf('| [가짜] 1단계') + 3, src.indexOf('| [가짜] 1단계') + 3);
      await page.locator('[data-format="table"]').click();
      const panel = page.locator('[data-table-panel]');
      await panel.waitFor();
      assert.equal(await panel.locator('.adm-table-panel__t').textContent(), '표 고치기', '| 글줄 바로 아래 표도 다시 연다');
      assert.equal(await panel.locator('[data-table-extra]').isVisible(), true, '넘친 칸 안내');
      assert.equal(await panel.locator('[data-table-cell="0-2"]').inputValue(), '[가짜] 넘친 글자', '넘친 칸 글자를 버리지 않는다');
      assert.equal(await panel.locator('[data-table-cell="h-2"]').inputValue(), '');
      await fullShot(page, 'table-extra-360.png');

      // 글자가 든 칸이 지워지면 묻는다 → 취소하면 그대로
      await panel.getByLabel('칸 수').selectOption('2');
      assert.equal(dialogs.length, 1, '칸 수 줄이기: 한 번 묻는다');
      assert.match(dialogs[0], /1개/);
      assert.equal(await panel.getByLabel('칸 수').inputValue(), '3', '취소 → 칸 수 되돌림');
      assert.equal(await panel.locator('[data-table-cell="0-2"]').inputValue(), '[가짜] 넘친 글자');
      await panel.getByLabel('줄 수').selectOption('1');
      assert.equal(dialogs.length, 2, '줄 수 줄이기: 한 번 묻는다');
      assert.equal(await panel.getByLabel('줄 수').inputValue(), '2', '취소 → 줄 수 되돌림');
      // 빈 칸만 지워지면 묻지 않는다
      await panel.locator('[data-table-add-row]').click();
      await panel.getByLabel('줄 수').selectOption('2');
      await panel.locator('[data-table-add-col]').click();
      await panel.getByRole('button', { name: '4번째 칸 빼기' }).click();
      assert.equal(dialogs.length, 2, '빈 줄 · 빈 칸만 빼면 묻지 않는다');
      assert.equal(await panel.locator('[data-table-row]').count(), 2);
      assert.equal(await panel.locator('[data-table-head] input').count(), 3);
      // 줄 빼기 버튼도 글자가 든 줄이면 묻는다 → 확인하면 뺀다
      answer = true;
      await panel.getByRole('button', { name: '줄 2 빼기' }).click();
      assert.equal(dialogs.length, 3, '글자 든 줄 빼기: 한 번 묻는다');
      assert.equal(await panel.locator('[data-table-row]').count(), 1);
      await panel.locator('[data-table-cell="h-2"]').fill('[가짜] 셋째');
      await panel.locator('[data-table-insert]').click();
      assert.equal(
        await body(page).inputValue(),
        '| [가짜] 메모 글줄\n| 단계 | 시기 | [가짜] 셋째 |\n| --- | --- | --- |\n| [가짜] 1단계 | 여름 | [가짜] 넘친 글자 |',
        '표 자리만 바뀌고 넘친 글자는 남는다',
      );
    });

    await scenario('360px 표 입력에서 Shift+Tab 으로 위로 옮겨도 칸이 위 서식 줄에 가리지 않는다(R3)', async () => {
      const page = await newPage(360);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${BASE}/admin/stories/#new`);
      await page.locator('[data-format="table"]').click();
      const panel = page.locator('[data-table-panel]');
      await panel.waitFor();
      await panel.getByLabel('줄 수').selectOption('6');
      const last = panel.locator('[data-table-cell="5-2"]');
      await last.focus();
      await page.waitForTimeout(150);
      let checked = 0;
      for (let k = 0; k < 40; k += 1) {
        await page.keyboard.press('Shift+Tab');
        await page.waitForTimeout(120);
        const s = await page.evaluate(() => {
          const el = document.activeElement;
          const bar = document.querySelector('.adm-field--body .adm-fmtbar');
          return { cell: el?.getAttribute('data-table-cell'), top: el?.getBoundingClientRect().top, under: bar?.getBoundingClientRect().bottom };
        });
        if (!s.cell) continue;
        checked += 1;
        assert.ok(s.top >= s.under, `칸 ${s.cell} 윗변 ${s.top.toFixed(1)}px 가 서식 줄 아랫변 ${s.under.toFixed(1)}px 위(가림)`);
        if (s.cell === 'h-0') break;
      }
      assert.ok(checked >= 20, `확인한 칸 ${checked}개`);
    });

    await scenario('사진 올리기 실패 → 실패 표시 · 나머지는 계속 → [다시 시도]로 성공', async () => {
      const page = await newPage(390);
      let fails = 1;
      const log = await mock(page, ref, {
        admin: MANAGER,
        tables: { posts: [] },
        storage: (req) => (req.method() === 'POST' && fails-- > 0 ? { status: 500, json: { statusCode: '500', error: 'fail', message: 'Internal error' } } : null),
      });
      await page.goto(`${BASE}/admin/notices/#new`);
      await page.locator('[data-photo-input]').setInputFiles([1, 2].map((i) => ({ name: `p${i}.jpg`, mimeType: 'image/jpeg', buffer: big })));
      // 공지 사진도 장마다 가리기 화면을 거친다(원장님 요구 2026-12-22)
      for (let i = 0; i < 2; i++) {
        await waitMask(page);
        await confirmMask(page);
      }
      await page.getByText('1장을 올리지 못했습니다', { exact: false }).waitFor({ timeout: 30_000 });
      assert.equal(await page.locator('.adm-photo[data-status="ready"]').count(), 1);
      await page.locator('.adm-photo[data-status="failed"]').getByText('실패:', { exact: false }).waitFor();
      await page.screenshot({ path: path.join(OUT, 'photo-retry-390.png'), fullPage: true });
      await page.getByRole('button', { name: '다시 시도' }).click();
      await page.getByText('사진 2장', { exact: true }).waitFor({ timeout: 30_000 });
      assert.equal([...log.files.keys()].filter((k) => !k.includes('.w800.')).length, 2);
    });

    await scenario('자동 보관: 새로고침(창 닫기 흉내) 뒤 [이어 쓰기]로 돌아옴 · 저장하면 보관본 지움 · 목록에 표시', async () => {
      const page = await newPage(390);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: structuredClone(ROWS) } });
      await page.goto(`${BASE}/admin/stories/#new`);
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 쓰다 만 글');
      await body(page).fill('전화가 와서 멈춘 글');
      await page.getByText('이 기기에 자동 보관', { exact: false }).waitFor();
      await page.reload();
      await page.locator('[data-restore]').waitFor();
      await page.locator('[data-restore-use]').click();
      assert.equal(await page.getByLabel(/제목(?! 얹지)/).inputValue(), '[가짜] 쓰다 만 글');
      assert.equal(await body(page).inputValue(), '전화가 와서 멈춘 글');

      // 목록에 "쓰던 새 글"
      await page.goto(`${BASE}/admin/stories/`);
      await page.locator('[data-local-new]').waitFor();
      await page.getByText('[가짜] 발행된 글').waitFor();
      assert.equal(await page.locator('[data-status="published"] .adm-badge--on').count(), 1);
      assert.equal(await page.locator('[data-status="draft"] .adm-badge--draft').count(), 1);
      await page.screenshot({ path: path.join(OUT, 'list-390.png'), fullPage: true });
      await checkScreen(page, '글 목록 390', 390);

      // 이어 쓰기 → 임시저장(서버) → 보관본 지움
      await page.locator('[data-local-new] a').click();
      await page.locator('[data-restore-use]').click();
      await page.getByLabel('분류').selectOption('센터 이모저모');
      await page.getByRole('button', { name: '임시저장' }).click();
      await page.getByText('임시저장했습니다.', { exact: false }).waitFor();
      const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
      assert.equal(post.status, 'draft');
      assert.equal(post.title, '[가짜] 쓰다 만 글');
      const left = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft')));
      assert.deepEqual(left, [], '저장 뒤에도 보관본이 남았습니다');
    });

    await scenario('공개된 글(원장님)을 고치다 나가면 확인 · 다시 열면 [버리기]로 서버 글 그대로', async () => {
      const page = await newPage(390);
      await mock(page, ref, { admin: OWNER, tables: { posts: structuredClone(ROWS) } });
      await page.goto(`${BASE}/admin/stories/#edit-7`);
      await body(page).fill('고치는 중');
      await page.getByText('이 기기에 자동 보관', { exact: false }).waitFor();
      await page.getByRole('link', { name: '← 목록으로' }).click();
      await page.getByText('[가짜] 임시저장 글').waitFor();
      assert.equal(await page.locator('[data-post-id="7"] .adm-badge--local').count(), 1, '목록에 기기 보관 표시');
      await page.goto(`${BASE}/admin/stories/#edit-7`);
      await page.locator('[data-restore-drop]').click();
      await page.locator('[data-restore]').waitFor({ state: 'detached' });
      assert.equal(await body(page).inputValue(), '본문');
    });

    await scenario('키보드가 올라오면 저장 버튼 줄이 보이는 영역 아래에 붙는다(visualViewport 흉내)', async () => {
      const init = () => {
        const target = new EventTarget();
        const vv = { height: innerHeight, width: innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1 };
        for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) vv[k] = target[k].bind(target);
        Object.defineProperty(window, 'visualViewport', { get: () => vv, configurable: true });
        window.__kb = (px) => {
          vv.height = innerHeight - px;
          target.dispatchEvent(new Event('resize'));
        };
      };
      const page = await newPage(360, { height: 740, init });
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${BASE}/admin/stories/#new`);
      await body(page).focus();
      await page.evaluate(() => window.__kb(320));
      const bar = page.locator('[data-post-actions]');
      const box = await bar.boundingBox();
      assert.ok(box.y + box.height <= 740 - 320 + 1, `버튼 줄 아래 끝 ${Math.round(box.y + box.height)}px 이 키보드(420px 부터)에 가려짐`);
      await page.screenshot({ path: path.join(OUT, 'keyboard-360.png') });
      await page.evaluate(() => window.__kb(0));
      const after = await bar.boundingBox();
      assert.ok(after.y + after.height <= 740 + 1 && after.y + after.height > 700);
    });

    await scenario('권한별 선택지: 센터 관리자 공지는 센터 칸 없음 · 통합 관리자 공지는 통합 포함 · 센터 이야기는 통합 없음', async () => {
      const manager = await newPage(390);
      await mock(manager, ref, { admin: MANAGER, tables: { posts: [] } });
      await manager.goto(`${BASE}/admin/notices/#new`);
      await manager.getByLabel(/제목(?! 얹지)/).waitFor();
      assert.equal(await manager.getByLabel('센터', { exact: true }).count(), 0);

      const owner = await newPage(390);
      await mock(owner, ref, { admin: OWNER, tables: { posts: [] } });
      await owner.goto(`${BASE}/admin/notices/#new`);
      await owner.getByLabel('센터', { exact: true }).waitFor();
      const opts = await owner.getByLabel('센터', { exact: true }).locator('option').allTextContents();
      assert.ok(opts[0].startsWith('통합'), opts.join(','));
      await owner.goto(`${BASE}/admin/stories/#new`);
      await owner.reload();
      await owner.getByLabel('센터', { exact: true }).waitFor();
      const storyOpts = await owner.getByLabel('센터', { exact: true }).locator('option').allTextContents();
      assert.ok(!storyOpts.some((o) => o.startsWith('통합')), storyOpts.join(','));
      // 센터를 고르기 전 미리보기는 센터를 고르라고 안내
      await owner.getByLabel(/제목(?! 얹지)/).fill('[가짜]');
      await owner.getByRole('button', { name: '미리보기' }).click();
      await owner.locator('[data-field-error], [data-post-error]:not([hidden])').getByText('미리보기를 보려면 센터를 먼저 고르세요.').waitFor();
    });

    await scenario('내신 우수자: 동의 확인 없이 확인 요청 불가 · 임시저장은 됨(consent=false)', async () => {
      const page = await newPage(390);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${BASE}/admin/stories/#new`);
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 우수자');
      await page.getByLabel('분류').selectOption('내신 우수자');
      await page.getByRole('button', { name: '확인 요청', exact: true }).click();
      await page.locator('[data-field-error]').getByText('확인 요청 전에 [본인·학부모 동의를 받았습니다]에 체크해 주세요.', { exact: true }).waitFor();
      assert.equal(await page.getByLabel('본인·학부모 동의를 받았습니다.').evaluate((el) => document.activeElement === el), true);
      assert.equal(log.filter((l) => l.method === 'POST' && l.table === 'posts').length, 0);
      await page.getByRole('button', { name: '임시저장' }).click();
      await page.getByText('임시저장했습니다.', { exact: false }).waitFor();
      const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
      assert.equal(post.status, 'draft');
      assert.equal(post.consent_confirmed, false);
    });

    // 학급개설안내 틀(editor/classes.ts · src/lib/post-template.ts): 이 화면의 새 글은 틀을 고를 수 없다(틀 글의 새 글은 글 만들기 화면 — write.e2e.mjs).
    // 이미 틀이 있는 글을 이 화면에서 열면(원장님 고쳐서 공개 등) 틀 이름은 고정, 반 목록(더하기 · 순서 · 빼기) → 형식이 틀리면 확인 요청 막힘
    // → 미리보기(방문자 화면과 같은 코드: 휴대폰 폭 카드 · PC 폭 표) → 임시저장(template_data) → 고쳐 확인 요청(template 칸은 보내지 않음)
    for (const width of [360, 1440]) {
      await scenario(`${width}px 학급개설안내: 반 목록 입력 · 형식 검사 · 순서 · 미리보기 · 저장 값 · 틀 고정`, async () => {
        const page = await newPage(width);
        const tplRow = {
          id: 41, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 틀 글', summary: null, body: '', images: [], attachments: [], cover_url: null,
          pinned: false, consent_confirmed: false, status: 'draft', published_at: null, updated_at: '2026-12-05T00:00:00Z', template: 'class_open', template_data: null,
        };
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [tplRow] } });
        await page.goto(`${BASE}/admin/notices/#edit-41`);
        await page.locator('[data-template-fixed="class_open"]').waitFor();
        assert.equal(await page.getByLabel('글 틀').count(), 0, '틀 고르기 칸이 있습니다');
        await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 학급개설안내 입력 시험');
        const panel = page.locator('[data-class-panel]');
        await panel.waitFor();
        assert.equal(await panel.locator('[data-class-row]').count(), 1, '처음 반 1개');
        assert.equal(await panel.locator('[data-class-problem]').count(), 0, '고치기 전에는 문제 목록을 늘어놓지 않음');
        await body(page).fill('[가짜] 안내 문장입니다.');

        const row = (n) => panel.locator(`[data-class-row="${n}"]`);
        const fillRow = async (n, v) => {
          const r = row(n);
          await r.locator('[data-class-field="name"]').fill(v.name);
          await r.locator('[data-class-field="subject"]').selectOption(v.subject);
          if (v.grade) {
            const parts = v.grade.split('~');
            const allBtns = parts.every((g) => /^(?:초[1-6]|중[1-3]|고[1-3])$/.test(g));
            if (allBtns) {
              for (const g of parts) {
                const btn = r.locator(`[data-grade-btn="${g}"]`);
                if (await btn.isHidden()) await r.locator('[data-grade-more]').click();
                await btn.click();
              }
            } else {
              if ((await r.locator('[data-grade-custom-toggle]').getAttribute('aria-expanded')) !== 'true') {
                await r.locator('[data-grade-custom-toggle]').click();
              }
              await r.locator('[data-class-field="grade"]').fill(v.grade);
            }
          }
          for (const d of v.days) await r.locator(`[data-class-day="${d}"]`).check();
          if (v.start) {
            const preset = r.locator(`[data-time-pick="start"] [data-time-preset="${v.start}"]`);
            if (await preset.count()) await preset.click();
            else {
              const [hh, mm] = v.start.split(':');
              if ((await r.locator('[data-time-custom-toggle="start"]').getAttribute('aria-expanded')) !== 'true') {
                await r.locator('[data-time-custom-toggle="start"]').click();
              }
              await r.locator('[data-time-hour="start"]').selectOption(hh);
              await r.locator('[data-time-min="start"]').selectOption(mm);
            }
          }
          if (v.end || v.date || v.desc) {
            const more = r.locator('[data-class-more]');
            if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
            if (v.end) {
              const dur = r.locator('[data-time-pick="end"] [data-time-dur]', { hasText: `(${v.end})` });
              if (await dur.count()) await dur.first().click();
              else {
                const [hh, mm] = v.end.split(':');
                if ((await r.locator('[data-time-custom-toggle="end"]').getAttribute('aria-expanded')) !== 'true') {
                  await r.locator('[data-time-custom-toggle="end"]').click();
                }
                await r.locator('[data-time-hour="end"]').selectOption(hh);
                await r.locator('[data-time-min="end"]').selectOption(mm);
              }
            }
            if (v.date) await r.locator('[data-class-field="start_date"]').fill(v.date);
            if (v.desc) await r.locator('[data-class-field="desc"]').fill(v.desc);
          }
        };
        assert.equal(await row(1).locator('[data-class-more]').getAttribute('aria-expanded'), 'false', '처음 반은 선택 칸 접힘');
        await fillRow(1, { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start: '16:00', end: '17:30', date: '2027-06-07', desc: '[가짜] <심화> & "반 A" 설명' });
        await panel.locator('[data-class-add]').click();
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-focus-key')), '1-name', '더한 반의 이름 칸으로');
        await fillRow(2, { name: '[가짜] 반 B', subject: '과학', grade: '5학년', days: ['토'], start: '', end: '', date: '', desc: '' });
        // 틀린 형식은 고쳐 쓰지 않고 알린다
        const problems = await panel.locator('[data-class-problem]').allTextContents();
        assert.deepEqual(problems, ['2번째 반 · 대상 학년: "5학년" — 초5 · 중1 형식, 범위는 초5~초6처럼 씁니다.', '2번째 반 · 시작 시간: 비어 있습니다.']);
        assert.equal(await row(2).locator('[data-class-field="grade"]').inputValue(), '5학년');
        await fullShot(page, `class-open-problems-${width}.png`);
        await page.getByRole('button', { name: '확인 요청', exact: true }).click();
        await page.getByText('반 목록을 고치세요', { exact: false }).waitFor();
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-focus-key')), '1-grade', '첫 문제 칸으로');
        assert.equal(log.filter((l) => l.method === 'POST' && l.table === 'posts').length, 0, '형식이 틀리면 확인 요청을 보내지 않음');
        await row(2).locator('[data-grade-btn="초6"]').click();
        await row(2).locator('[data-time-custom-toggle="start"]').click();
        await row(2).locator('[data-time-hour="start"]').selectOption('10');
        await row(2).locator('[data-time-min="start"]').selectOption('00');
        assert.equal(await panel.locator('[data-class-problem]').count(), 0);
        // 반 복사: 반 1을 복사해 바로 아래(반 2)에 추가 — 개강일은 비움 · 끝 시각/설명이 있어 [더 넣기] 자동 펼침 · 이름 칸으로 초점
        await row(1).locator('[data-class-copy]').click();
        assert.equal(await panel.locator('[data-class-row]').count(), 3);
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-focus-key')), '1-name', '복사한 반의 이름 칸으로');
        assert.equal(await row(2).locator('[data-class-field="name"]').inputValue(), '[가짜] 반 A');
        assert.equal(await row(2).locator('[data-class-more]').getAttribute('aria-expanded'), 'true', '복사한 반에 끝 시각/설명 있어 자동 펼침');
        assert.equal(await row(2).locator('[data-class-field="start_date"]').inputValue(), '', '복사한 반의 개강일은 비움');
        assert.equal(await row(2).locator('[data-time-value="end"]').textContent(), '17:30');
        // 복사한 반을 빼고 원래 흐름(순서 · 가운데 빼기) 검증
        await row(2).locator('[data-class-drop]').click();
        assert.equal(await panel.locator('[data-class-row]').count(), 2);
        // 순서: 2번째 반을 위로 → 초점은 옮겨 간 반의 같은 버튼(맨 위라 [위로]가 꺼져 이름 칸)
        await row(2).locator('[data-class-up]').click();
        assert.equal(await row(1).locator('[data-class-field="name"]').inputValue(), '[가짜] 반 B');
        assert.equal(await row(1).locator('[data-class-up]').isDisabled(), true);
        // 반 더하기 → 값을 넣고 가운데로 옮김 → 가운데(값 있는 반) 빼기: 앞뒤 반의 이름 · 시간 · 요일 · 설명이 그대로(채점 R9)
        await panel.locator('[data-class-add]').click();
        assert.equal(await panel.locator('[data-class-row]').count(), 3);
        await fillRow(3, { name: '[가짜] 반 C', subject: '수학', grade: '중1', days: ['화'], start: '18:00', end: '19:00', date: '', desc: '[가짜] 반 C 설명' });
        await row(3).locator('[data-class-up]').click();
        assert.equal(await row(2).locator('[data-class-field="name"]').inputValue(), '[가짜] 반 C');
        await row(2).locator('[data-class-drop]').click();
        assert.equal(await panel.locator('[data-class-row]').count(), 2);
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-focus-key')), '1-name', '뺀 자리 다음 반의 이름 칸으로');
        const rowValues = (n) =>
          row(n).evaluate((li) => ({
            name: li.querySelector('[data-class-field="name"]').value,
            start: li.querySelector('[data-time-value="start"]').textContent,
            days: [...li.querySelectorAll('[data-class-day]:checked')].map((x) => x.getAttribute('data-class-day')),
            desc: li.querySelector('[data-class-field="desc"]').value,
          }));
        assert.deepEqual(await rowValues(1), { name: '[가짜] 반 B', start: '10:00', days: ['토'], desc: '' });
        assert.deepEqual(await rowValues(2), { name: '[가짜] 반 A', start: '16:00', days: ['월', '수'], desc: '[가짜] <심화> & "반 A" 설명' });
        await fullShot(page, `class-open-panel-${width}.png`);
        await checkScreen(page, `학급개설안내 반 목록 ${width}`, width);

        // 미리보기: 방문자 글 페이지와 같은 코드 — 반 정보 표 · 예약 상자, 휴대폰 폭은 반마다 카드
        await page.getByRole('button', { name: '미리보기' }).click();
        const frame = page.frameLocator('[data-preview-frame]');
        await frame.locator('h1', { hasText: '[가짜] 학급개설안내 입력 시험' }).waitFor();
        await frame.locator('.post-table--classes').waitFor();
        assert.equal(await frame.locator('.post-table--classes tbody tr').count(), 2);
        assert.equal(await frame.locator('.post-table--classes tbody th').first().textContent(), '[가짜] 반 B');
        assert.equal(await frame.locator('.post-cta-box a').getAttribute('href'), '/reserve/?center=songdo&type=test');
        assert.equal(await frame.locator('[data-f="category"]').textContent(), '개강반');
        // 실제 [미리보기] 화면의 본문 마크업 = 같은 자료를 빌드 쪽 함수(postToHtml)로 만든 마크업(채점 R9).
        // 블록 사이 줄바꿈(>\n<)만 빼고 브라우저가 다시 쓴 모양으로 맞춰 비교한다(특수 문자 < > & " 포함).
        const { postToHtml } = await import('../../post-template.ts');
        const expected = postToHtml(
          {
            template: 'class_open',
            template_data: {
              classes: [
                { name: '[가짜] 반 B', subject: '과학', grade: '초6', days: ['토'], start_time: '10:00', end_time: '', start_date: '', desc: '' },
                { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start_time: '16:00', end_time: '17:30', start_date: '2027-06-07', desc: '[가짜] <심화> & "반 A" 설명' },
              ],
            },
            body: '[가짜] 안내 문장입니다.',
            images: [],
            published_at: null,
          },
          { reserveHref: '/reserve/?center=songdo&type=test' },
        ).body.replace(/>\n</g, '><');
        const same = await frame.locator('[data-f="body"]').evaluate((el, html) => {
          const d = document.createElement('div');
          d.innerHTML = html;
          return { same: d.innerHTML === el.innerHTML, got: el.innerHTML };
        }, expected);
        assert.equal(same.same, true, `미리보기 마크업이 빌드 쪽 마크업과 다름: ${same.got.slice(0, 300)}`);
        assert.match(same.got, /2027년 6월 7일\(월\)/, '공개 전 미리보기는 개강일에 연도(R10)');
        assert.match(same.got, /&lt;심화&gt; &amp; "반 A"/);
        if (width >= 768) {
          await page.locator('[data-preview-width="390px"]').click();
          await page.waitForTimeout(500);
          assert.equal(await frame.locator('.post-table--classes').evaluate((t) => getComputedStyle(t).display), 'block', '휴대폰 폭: 반마다 카드');
          await frame.locator('h2', { hasText: '개설 반' }).scrollIntoViewIfNeeded();
          await frame.locator('h2', { hasText: '개설 반' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
          await page.screenshot({ path: path.join(OUT, `class-open-preview-phone-${width}.png`) });
          await page.locator('[data-preview-width="100%"]').click();
          await page.waitForTimeout(500);
          assert.equal(await frame.locator('.post-table--classes').evaluate((t) => getComputedStyle(t).display), 'table', 'PC 폭: 표');
        } else {
          assert.equal(await frame.locator('.post-table--classes').evaluate((t) => getComputedStyle(t).display), 'block');
        }
        await page.waitForTimeout(500);
        await frame.locator('h2', { hasText: '개설 반' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(OUT, `class-open-preview-${width}.png`) });
        await page.getByRole('button', { name: '닫기' }).click();

        // 임시저장: template_data 를 보내고 template 칸은 보내지 않는다(틀은 바꿀 수 없음)
        await page.getByRole('button', { name: '임시저장' }).click();
        await page.getByText('임시저장했습니다.', { exact: false }).waitFor();
        const sent = log.find((l) => l.method === 'PATCH' && l.table === 'posts').body;
        assert.equal(Object.hasOwn(sent, 'template'), false);
        assert.equal(sent.type, 'notice');
        assert.equal(sent.category, null);
        assert.deepEqual(sent.template_data, {
          classes: [
            { name: '[가짜] 반 B', subject: '과학', grade: '초6', days: ['토'], start_time: '10:00', end_time: '', start_date: '', desc: '' },
            { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start_time: '16:00', end_time: '17:30', start_date: '2027-06-07', desc: '[가짜] <심화> & "반 A" 설명' },
          ],
        });

        // 다시 연 글: 틀은 고정(고르기 칸 없음), 반 목록은 저장된 값
        await page.locator('[data-template-fixed="class_open"]').waitFor();
        assert.equal(await page.getByLabel('글 틀').count(), 0);
        assert.equal(await row(1).locator('[data-class-field="name"]').inputValue(), '[가짜] 반 B');
        await row(2).locator('[data-class-field="desc"]').fill('[가짜] 고친 설명');
        await page.getByRole('button', { name: '확인 요청', exact: true }).click();
        await page.getByText('총괄 관리자에게 확인을 요청했습니다').first().waitFor();
        const patch = log.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1).body;
        assert.equal(Object.hasOwn(patch, 'template'), false, '고칠 때는 template 칸을 보내지 않음(posts_template_lock)');
        assert.equal(patch.template_data.classes[1].desc, '[가짜] 고친 설명');
        assert.equal(patch.status, 'pending');
      });
    }

    await scenario('1440px 글 목록 · 360/1440px 로그인 화면(PC 에서 가운데, 넓게)', async () => {
      const page = await newPage(1440, { height: 900 });
      await mock(page, ref, { admin: MANAGER, tables: { posts: structuredClone(ROWS) } });
      await page.goto(`${BASE}/admin/stories/`);
      await page.getByText('[가짜] 발행된 글').waitFor();
      await page.screenshot({ path: path.join(OUT, 'list-1440.png'), fullPage: true });
      await checkScreen(page, '글 목록 1440', 1440);
      for (const width of [360, 1440]) {
        const login = await newPage(width, { height: 800 });
        await login.route(api(), (r) => r.fulfill({ json: {} }));
        await login.goto(`${BASE}/admin/login/`);
        const box = await login.locator('[data-login-start]').boundingBox();
        if (width === 1440) {
          assert.ok(box.width >= 400, `로그인 폼 폭 ${box.width}`);
          assert.ok(Math.abs(box.x + box.width / 2 - 720) < 40, '로그인 폼이 가운데가 아닙니다');
        } else {
          assert.ok(box.width >= 300, `로그인 폼 폭 ${box.width}`);
        }
        await login.screenshot({ path: path.join(OUT, `login-${width}.png`) });
      }
    });

    // 글 만들기 화면(/admin/write/): 같은 서버 · 브라우저로 이어서(write.e2e.mjs, 캡처 reports/write/)
    // 묶음마다 group('이름', …) 으로 감싼다 — CI 조각(EDITOR_SHARD)이 묶음 단위로 나눈다(editor-shard.mjs EDITOR_GROUPS 와 같은 이름)
    await group('write', () => writeScenarios({ scenario, newPage, ref, base: BASE }));
    await group('write-facts', () => writeFactsScenarios({ scenario, newPage, ref, base: BASE }));
    await group('newsletter', () => newsletterScenarios({ scenario, newPage, ref, base: BASE }));
    // 재채점 N1 ~ N6 · N9(owner-fix.e2e.mjs, 캡처 reports/write/fix-*.png)
    await group('owner-fix', () => ownerFixScenarios({ scenario, newPage, ref, base: BASE }));
    // 7단계 W4 만들기(AI) 걸음 · 원장님 확인 화면 AI 문장(ai-write.e2e.mjs, 가짜 응답, 캡처 reports/write/ai-*.png)
    await group('ai-write', () => aiWriteScenarios({ scenario, newPage, ref, base: BASE }));
    // 통합 입시정보 글 만들기(입시정보 계획서 1-I W-E, admission-write.e2e.mjs, 가짜 응답, 캡처 reports/admission-we/)
    // AI 꺼짐 미리 알리기 · 자료로 만들기 들어온 목록(관리자 점검 1218 F1 · N2, ai-off.e2e.mjs, 캡처 reports/ai-off/)
    await group('ai-off', () => aiOffScenarios({ scenario, newPage, ref, base: BASE }));
    await group('ai-off-walk', () => aiOffWalkScenarios({ scenario, newPage, ref, base: BASE }));
    await group('admission-write', () => admissionWriteScenarios({ scenario, newPage, ref, base: BASE }));
    // PR #250 재채점 2차: 설명회 대상 학년 · 재원생 대상 칸 잠금 · 재원생 알림
    await group('event-target', () => eventTargetScenarios({ scenario, newPage, ref, base: BASE }));
    // 자동 검사 사람 이름 줄 · 센터 위도 경도 범위(최종 점검 2부, name-check.e2e.mjs, 캡처 reports/name-check/)
    await group('name-check', () => nameCheckScenarios({ scenario, newPage, ref, base: BASE }));
    // 사진 칸 ↔ 가리기 화면(계획서 Kc7Lq2Wx9Tn4Rb8 P3, photo-mask.e2e.mjs, 캡처 reports/photo-mask/)
    await group('photo-mask', () => photoMaskScenarios({ scenario, newPage, ref, base: BASE }));
    // 수업 살펴보기 [참고] 지키기 · 확인 관문(P5 PR-1, write-concept.e2e.mjs, 캡처 reports/write-concept/)
    await group('write-concept', () => writeConceptScenarios({ scenario, newPage, ref, base: BASE }));
    await group('look-write', () => lookWriteScenarios({ scenario, newPage, ref, base: BASE }));
    // 일반 공지 · 센터 이모저모 AI(원장님 요구 2026-12-16, ai-more.e2e.mjs — 실제 서버 흐름을 가짜 모드로, 캡처 reports/ai-more/)
    await group('ai-more', () => aiMoreScenarios({ scenario, newPage, ref, base: BASE }));
    // 늦은 서버 함수 응답(12초): 자료 읽기 · AI 대표 이미지 — 연결의 10초 제한이 서버 함수에 다시 걸리면 실패(2026-12-17)
    await group('slow-fn', () => slowFnScenarios({ scenario, newPage, ref, base: BASE }));
    await group('media-keep', () => mediaKeepScenarios({ scenario, newPage, ref, base: BASE, out: OUT }));
    // 기한 지난 기기 보관본에만 있던 새 사진 정리(draft-orphans.e2e.mjs)
    await group('draft-orphans', () => draftOrphanScenarios({ scenario, newPage, ref, base: BASE }));
    // 사진 칸 [바꾸기](photo-replace.e2e.mjs, 캡처 reports/editor/after/photo-swap-*.png)
    await group('photo-replace', () => photoReplaceScenarios({ scenario, newPage, ref, base: BASE, out: OUT }));
    // 원장님 확인 대기 미리보기 [크게 보기](flow-fix-d (나), review-big.e2e.mjs, 캡처 reports/review-big/)
    await group('review-big', () => reviewBigScenarios({ scenario, newPage, ref, base: BASE }));
    await group('doc-photos', () => docPhotoScenarios({ scenario, newPage, ref, base: BASE }));
    // 직접 올린 [글로 옮기기] 그림을 그 자리에서 읽기(원장님 요구 2026-12-22, text-pic.e2e.mjs, 캡처 reports/text-pic/)
    await group('text-pic', () => textPicScenarios({ scenario, newPage, ref, base: BASE }));
    // 관리자 화면 걷기 12-23: 못 본 글 틀을 틀 고르기부터 끝까지(walk-write.e2e.mjs)
    await group('walk-write', () => walkWriteScenarios({ scenario, newPage, ref, base: BASE }));
    // 글 종류 × 올리는 자료 표에서 메운 칸(2026-12-25, matrix.e2e.mjs, 캡처 reports/matrix/)
    await group('matrix', () => matrixScenarios({ scenario, newPage, ref, base: BASE }));
    // 설명 글 바로 아래 안내 상자의 위 간격(help-box.e2e.mjs)
    await group('help-box', () => helpBoxScenarios({ scenario, newPage, ref, base: BASE }));
    // 단추와 위 · 아래 글이 붙어 있던 자리(tight.e2e.mjs)
    await group('tight', () => tightScenarios({ scenario, newPage, ref, base: BASE }));
  } finally {
    await browser.close();
    server.kill();
  }

  const where = SHARD ? ` 조각 ${SHARD.index}/${SHARD.total}` : '';
  if (LIST) {
    console.log(`\n글쓰기 시험 목록${where}: ${listed.length}건(돌리지 않음)`);
    return;
  }
  // 조각인데 0건이면 묶음 이름이 어긋난 것 — 통과로 보지 않는다
  if (SHARD && results.length === 0) {
    console.error(`글쓰기 시험${where}: 돌린 시나리오가 0건입니다(editor-shard.mjs EDITOR_GROUPS 확인).`);
    process.exit(1);
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n글쓰기 가짜 응답 시험${where}: ${results.length - failed.length}/${results.length} 통과(한 번에 열린 창 최대 ${pages.most}). 캡처: reports/editor/after/`);
  if (failed.length) process.exit(1);
}

await main();
