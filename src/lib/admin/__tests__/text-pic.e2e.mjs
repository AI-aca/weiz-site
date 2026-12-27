/**
 * 글 만들기 화면에 직접 올린 글자 중심 그림([글로 옮기기])을 그 자리에서 읽어 넣기(원장님 요구 2026-12-22 "<개떡같이 올려도 찰떡같이>" ·
 * "문장 중심 사진(이미지)이면 문장으로 올려야죠!" — ../text-pic-read.ts · ../screens/text-pic-call.ts). editor.e2e.mjs 가 묶음 text-pic 으로 부른다.
 * 실제 DB · 보관함 · AI 를 부르지 않는다(mock.mjs + ai-extract 가짜 모드). 얼굴 찾기는 흉내 도구(photo-mask.e2e.mjs fakeFaces).
 *
 * 1. 360 일반 공지(새 서버): 포스터 → 가리기 창 [글로 옮기기] → 상자의 [그림 글자 읽기] → 부르기 1번(source image · files 1 · kind_hint · 파일 이름 없음 ·
 *    원본 바이트 아님) → 빈 제목 · 요약 · 본문에 넣음 · 올림 0 → [넣기 전으로 되돌리기].
 * 2. 1280 센터 이모저모: 읽은 글은 [AI 에게 전할 말]로(제목 · 본문은 그대로).
 * 3. 360 옛 서버(파일 하나만): 포스터 2장 → 첫 장만 file 로 보내고 남은 1장은 알림.
 * 4. 360 얼굴 찾기 실패(찾기 부품 404): 그렇다고 적고 고르게 함 · 빼면 부르기 0 · 직접 적으라는 알림.
 * 5. 360 서버 읽기 닫힘(files_closed): 지금 안내([자료로 만들기] 고리) 그대로.
 * 6. 360 · 1280 옛 AI 대표(ai- 없음)를 단 공지 임시저장 글 확인 요청: 다시 만들라는 문구(PR #312 채점 권고 1) · 대표 칸으로 초점 · 저장 0.
 * 8. [문서 올리기(PDF)] — 수업 살펴보기 · 학습노트 · 센터 이모저모 화면에서 PDF 를 바로(자료로 만들기를 거치지 않음): 부르기 1번(source pdf · 이름 없음 · kind_hint) →
 *    [AI 에게 전할 말] · PDF 속 그림은 사진 후보(갈래 물음 · 가리기 거쳐 올림) · 되돌리기, 서버 닫힘이면 직접 적으라는 알림(그림 후보는 그대로), PDF 아닌 파일은 안내.
 * 7. 360 · 1280 소식지 [이 문장 쓰기]: 머리말에 손으로 쓴 글이 있으면 바꾸기 전에 묻고(아니오 = 그대로) · [넣기 전으로 되돌리기] 한 번(PR #315 채점 권고 1).
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import path from 'node:path';
import sharp from 'sharp';
import { MANAGER, ROOT, checkScreen, mock, supabaseOrigin } from './mock.mjs';
import { confirmMask, fakeFaces, waitMask } from './photo-mask.e2e.mjs';
import { pdfWithPics } from './doc-image-fixtures.ts';
import { confirmPdf, waitPick } from './pdf-pick-steps.mjs';
import { TEXT_PIC_DOC, TEXT_PIC_READ, TEXT_PIC_WHERE } from '../text-pic-read.ts';
import { PART_WAIT_TEXT } from '../late-part.ts';
import { TEXT_PIC_TEXT } from '../editor/mask/record.ts';
import { PHOTO_GATE_TEXT } from '../template-gate.ts';
import { NL_AI_TEXT } from '../ai-newsletter.ts';
import { handle as extractHandle } from '../../../../supabase/functions/ai-extract/handler.ts';

const NOW = new Date('2026-12-17T03:00:00Z');
const OUT = path.resolve(process.env.TEXT_PIC_SHOTS ?? path.join(ROOT, 'reports', 'text-pic'));
const sha = (b) => createHash('sha256').update(b).digest('hex');

/** 자료 읽기 가짜 모드(doc-photos.e2e.mjs extractFn 과 같은 deps). build: true = 새 판(files 여러 장), false = 옛 판(file 하나) */
function extractFn({ build = true, closed = false } = {}) {
  const deps = {
    env: { AI_EXTRACT_MODE: 'fake', AI_EXTRACT_FILES: closed ? 'off' : 'on' },
    userId: async () => 'u',
    admin: async () => ({ role: 'manager', center_id: 'songdo' }),
    centerName: async (c) => ({ songdo: '송도센터' })[c] ?? null,
    centerNames: async () => ['송도센터', '청라센터', '시흥배곧센터', '김포한강센터', '산본센터'],
    post: async () => null,
    schoolNames: async () => [],
    begin: async () => ({ data: { run_id: 601, tries_left: null }, error: null }),
    finish: async () => ({ error: null }),
    fetch: async () => {
      throw new Error('가짜 모드에서 실제 fetch 를 부름');
    },
    now: () => NOW.getTime(),
    sleep: async () => {},
    log: () => {},
  };
  return async (body) => {
    const r = await extractHandle('POST', 'Bearer t', async () => body, deps);
    const out = r.body;
    if (!build && out && typeof out === 'object') delete out.build;
    return r.status === 200 ? out : { http: r.status, body: out };
  };
}

/** 글자 중심 그림(포스터 흉내 — 사람 없음) */
export async function poster(n = 1) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="100%" height="100%" fill="#fffaf0"/><rect x="80" y="80" width="1440" height="440" fill="#1d3b6a"/><text x="140" y="300" font-size="140" font-weight="700" fill="#fff">WINTER ${n}</text><text x="140" y="760" font-size="80" fill="#123">12/26 SAT 14:00 ROOM 30${n}</text></svg>`;
  return { name: `[가짜] 겨울 안내 ${n}.png`, mimeType: 'image/png', buffer: await sharp(Buffer.from(svg)).png().toBuffer() };
}

const sends = (log) => log.filter((l) => l.method === 'FN' && l.table === 'ai-extract' && l.body && 'source' in l.body);
const uploads = (log) => log.filter((l) => l.table === 'storage' && l.method !== 'DELETE' && l.method !== 'GET');

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
}

/** 글 만들기 → 틀 → 주요 정보 걸음, 사진 칸을 펼쳐 둔다 */
export async function open(page, base, tpl) {
  await page.goto(tpl === 'center_misc' ? `${base}/admin/write/?template=center_misc` : `${base}/admin/write/?from=notice`);
  if (tpl !== 'center_misc') await page.locator(`[data-template="${tpl}"]`).click();
  await page.locator('[data-write-step="info"]').waitFor();
  const fold = page.locator('[data-more]').filter({ has: page.locator('[data-photo-input]') });
  if ((await fold.count()) && !(await fold.evaluate((d) => d.open))) await fold.locator('> summary').click();
}

/** 그림 n장을 고르고 장마다 가리기 창에서 [글로 옮기기] — 올리지 않고 상자에 n장 */
export async function asText(page, files) {
  await page.locator('[data-photo-input]').setInputFiles(files);
  for (let i = 0; i < files.length; i++) {
    await waitMask(page);
    await page.locator('[data-mask-kind-text]').click();
  }
  await page.waitForFunction(() => !document.querySelector('[data-mask-dialog]'));
  await page.locator(`[data-text-pics="${files.length}"]`).waitFor();
}

export async function textPicScenarios({ scenario, newPage, ref, base }) {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(OUT, { recursive: true });

  await scenario('360px 일반 공지: [글로 옮기기] 그림 → [그림 글자 읽기] 부르기 1번(그림만 · 이름 없음) → 빈 제목 · 요약 · 본문에 넣음 · 올림 0 → 되돌리기', async () => {
    const page = await newPage(360, { height: 740 });
    page.mobile = true;
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn() } });
    await fakeFaces(page);
    await open(page, base, 'general_notice');
    const p = await poster(1);
    await asText(page, [p]);
    const box = page.locator('[data-text-pics]');
    assert.equal(await box.locator('.adm-doc-pics__t').textContent(), TEXT_PIC_TEXT.title(1));
    assert.equal(await box.locator('[data-text-pics-help]').textContent(), TEXT_PIC_READ.help(TEXT_PIC_WHERE.body));
    assert.equal(await box.locator('[data-text-pics-link]').count(), 0, '읽을 수 있는데 [자료로 만들기]로 보냄');
    await box.scrollIntoViewIfNeeded();
    await shot(page, '10-text-pic-box-360.png');
    await checkScreen(page, '그림 글자 읽기 상자 360', 360);
    assert.equal(sends(log).length, 0, '누르기 전에 보냄');

    await box.locator('[data-text-pics-read]').click();
    // 보내기 전에 그림을 보여 주고 고르게 한다(PR 391 문-2)
    const pick = await waitPick(page, () => sends(log).length);
    assert.match(await pick.textContent(), /AI 가 글자를 읽을 그림이 1장입니다\. 아직 보내지 않았습니다/);
    await checkScreen(page, '글로 옮길 그림 고르기 360', 360);
    await shot(page, '10-text-pic-pick-360.png');
    await confirmPdf(page);
    const done = page.locator('[data-text-pics-done]');
    await done.waitFor({ timeout: 60_000 });
    assert.match(await done.textContent(), new RegExp(TEXT_PIC_READ.done(1, TEXT_PIC_WHERE.body).replace(/[[\]().]/g, '\\$&')));
    const s = sends(log);
    assert.equal(s.length, 1, `부르기 ${s.length}번`);
    assert.equal(s[0].body.source, 'image');
    assert.equal(s[0].body.kind_hint, 'general_notice');
    assert.equal(s[0].body.files.length, 1);
    assert.equal('file' in s[0].body, false);
    assert.doesNotMatch(JSON.stringify(s[0].body), /겨울 안내/, '파일 이름이 나감');
    assert.notEqual(sha(Buffer.from(s[0].body.files[0].data, 'base64')), sha(p.buffer), '원본 바이트가 그대로 나감');
    // 넣은 칸: 가짜 응답(ai-extract fake.ts imageResponse) 제목 · 첫 요점 · 날짜 표
    assert.equal(await page.getByLabel(/제목(?! 얹지)/).inputValue(), '가짜 응답 센터 일정 안내');
    assert.match(await page.locator('[data-write-step="info"] textarea[data-field="body"]').inputValue(), /새 학기 개강/);
    assert.equal(await page.locator('[data-text-pics]').count(), 0, '읽은 그림 상자가 남음');
    assert.equal(uploads(log).length, 0, '그림이 사진으로 올라감');
    await done.scrollIntoViewIfNeeded();
    await shot(page, '11-text-pic-done-360.png');
    await checkScreen(page, '그림 글자 읽기 넣음 360', 360);

    // 되돌리기: 넣기 전(빈 칸)으로
    await done.locator('[data-text-pics-undo]').click();
    await page.locator('[data-text-pics-done]').waitFor();
    assert.equal(await page.locator('[data-text-pics-done]').textContent().then((t) => t.includes(TEXT_PIC_READ.undone)), true);
    assert.equal(await page.getByLabel(/제목(?! 얹지)/).inputValue(), '');
    assert.equal(await page.locator('[data-write-step="info"] textarea[data-field="body"]').inputValue(), '');
    await page.close();
  });

  // 그림 읽기 조각은 쓸 때 받는다(2026-12-27 첫 스크립트 나누기): 늦으면 바로 "읽는 중", 못 받으면 알리고 다시 누르면 된다
  await scenario('360px 그림 읽기 조각이 늦음 · 못 받음: 누르자마자 읽는 중(다시 눌러도 한 번) · 못 받으면 알림 + 그림 그대로 → 다시 누르면 부르기 1번', async () => {
    const page = await newPage(360, { height: 740 });
    page.mobile = true;
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn() } });
    await fakeFaces(page);
    const held = [];
    let cut = true;
    const url = /\/_astro\/text-pic-call\.[\w-]+\.js$/;
    await page.route(url, (r) => (cut ? r.abort() : void held.push(r)));
    await open(page, base, 'general_notice');
    await asText(page, [await poster(1)]);
    const btn = page.locator('[data-text-pics-read]');
    await btn.click();
    const err = page.locator('[data-text-pics-error]');
    await err.waitFor({ timeout: 12_000 }).catch(() => {});
    assert.equal(await err.count(), 1, '조각을 못 받았는데 알리지 않음(또는 처음부터 받음)');
    assert.equal(await err.textContent(), PART_WAIT_TEXT.failed);
    assert.equal(await page.locator('[data-text-pics="1"]').count(), 1, '그림이 사라짐');
    await checkScreen(page, '그림 읽기 조각 못 받음 360', 360);
    await shot(page, '10-text-pic-part-failed-360.png');

    cut = false;
    await btn.click();
    await page.locator('[data-text-pics-read][aria-busy="true"]').waitFor({ timeout: 3000 });
    assert.equal(await err.count(), 0, '다시 눌렀는데 앞 오류가 남음');
    await btn.click({ force: true }).catch(() => {});
    for (let i = 0; i < 50 && !held.length; i++) await page.waitForTimeout(100);
    assert.equal(held.length, 1, '조각을 여러 번 받음');
    await page.unroute(url);
    await held[0].continue();
    await confirmPdf(page, { sent: () => sends(log).length });
    await page.locator('[data-text-pics-done]').waitFor({ timeout: 60_000 });
    assert.equal(sends(log).length, 1, `부르기 ${sends(log).length}번`);
    await page.close();
  });

  await scenario('1280px 센터 이모저모: 읽은 그림 글자는 [AI 에게 전할 말]로(제목 · 본문 그대로)', async () => {
    const page = await newPage(1280);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn() } });
    await fakeFaces(page);
    await open(page, base, 'center_misc');
    await asText(page, [await poster(2)]);
    assert.equal(await page.locator('[data-text-pics-help]').textContent(), TEXT_PIC_READ.help(TEXT_PIC_WHERE.memo));
    await page.locator('[data-text-pics-read]').click();
    await confirmPdf(page, { sent: () => sends(log).length });
    const done = page.locator('[data-text-pics-done]');
    await done.waitFor({ timeout: 60_000 });
    assert.match(await done.textContent(), /\[AI 에게 전할 말\]에 넣었습니다/);
    assert.equal(sends(log)[0].body.kind_hint, 'center_misc');
    await shot(page, '12-text-pic-misc-1280.png');
    await checkScreen(page, '그림 글자 읽기 이모저모 1280', 1280);
    await page.getByRole('button', { name: '다음', exact: true }).click();
    const memo = page.locator('textarea[data-field="memo"]');
    await memo.waitFor();
    assert.match(await memo.inputValue(), /가짜 응답 센터 일정 안내/);
    assert.equal(uploads(log).length, 0);
    await page.close();
  });

  await scenario('360px 옛 서버(파일 하나만): 포스터 2장 → 첫 장만 file 로 보내고 남은 1장은 알림', async () => {
    const page = await newPage(360, { height: 740 });
    page.mobile = true;
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn({ build: false }) } });
    await fakeFaces(page);
    await open(page, base, 'general_notice');
    await asText(page, [await poster(3), await poster(4)]);
    await page.locator('[data-text-pics-read]').click();
    await confirmPdf(page, { sent: () => sends(log).length });
    await page.locator('[data-text-pics-done]').waitFor({ timeout: 60_000 });
    const s = sends(log);
    assert.equal(s.length, 1);
    assert.equal('files' in s[0].body, false);
    assert.equal(typeof s[0].body.file.data, 'string');
    assert.match(await page.locator('[data-text-pics-done]').textContent(), new RegExp(TEXT_PIC_READ.oneOnly(1).replace(/[[\]().]/g, '\\$&')));
    await page.close();
  });

  await scenario('360px 얼굴 찾기를 쓸 수 없는 기기: 그렇다고 적고 고르게 한다 → 빼면 보내지 않음(부르기 0 · 알림 · 상자 그대로)', async () => {
    const page = await newPage(360, { height: 740 });
    page.mobile = true;
    await page.route('**/admin/vendor/mediapipe/**', (r) => r.fulfill({ status: 404, body: '' }));
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn() } });
    await open(page, base, 'general_notice');
    await asText(page, [await poster(5)]);
    await page.locator('[data-text-pics-read]').click();
    assert.match(await (await waitPick(page, () => sends(log).length)).textContent(), /이 기기에서 얼굴 찾기를 쓸 수 없어/);
    await confirmPdf(page, { drop: [1] });
    const err = page.locator('[data-text-pics-error]');
    await err.waitFor({ timeout: 60_000 });
    assert.equal(await err.textContent(), `${TEXT_PIC_READ.none} ${TEXT_PIC_READ.left(1)}`);
    assert.equal(sends(log).length, 0, '빼기로 고른 그림을 보냄');
    assert.equal(await page.locator('[data-text-pics="1"]').count(), 1);
    await shot(page, '13-text-pic-noface-360.png');
    await page.close();
  });

  for (const width of [360, 1280]) {
    await scenario(`${width}px 옛 AI 대표(ai- 없음)를 단 공지 임시저장 글 확인 요청: 다시 만들라는 문구 · 대표 칸으로 초점 · 저장 0`, async () => {
      const page = await newPage(width);
      const store = `${supabaseOrigin()}/storage/v1/object/public/media/`;
      const cover = `${store}songdo/posts/2026/00000000-0000-4000-8000-000000000005.webp`;
      const row = { id: 790, type: 'notice', center_id: 'songdo', category: '공지', title: '[가짜] 겨울 특강 안내', summary: '[가짜] 요약', status: 'draft', template: 'general_notice', template_data: { kind: '안내', start_date: '2026-12-26', target: '중1' }, images: [], body: '[가짜] 본문입니다.', cover_url: cover, attachments: [], pinned: false, consent_confirmed: false, published_at: null, updated_at: '2026-12-16T00:00:00Z', author_id: MANAGER.id, requested_by: null, event_id: null };
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [row], post_sources: [] } });
      const tiny = await sharp({ create: { width: 160, height: 120, channels: 3, background: '#7a8899' } }).webp().toBuffer();
      await page.route((u) => u.href.startsWith(store), (x) => x.fulfill({ status: 200, contentType: 'image/webp', body: tiny }));
      await page.goto(`${base}/admin/notices/#edit-790`);
      await page.locator('[data-cover-box]').waitFor();
      await page.getByRole('button', { name: '확인 요청', exact: true }).first().click();
      await page.getByText(PHOTO_GATE_TEXT.coverOld, { exact: false }).first().waitFor();
      assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-cover-box]'))), true, '대표 칸으로 초점');
      assert.equal(log.filter((l) => l.table === 'posts' && (l.method === 'PATCH' || l.method === 'POST')).length, 0, '막혔는데 저장됨');
      await shot(page, `15-old-ai-cover-${width}.png`);
      await page.close();
    });
  }

  // 소식지 AI(ai-write newsletter 틀) 가짜 응답 — 모양은 make-from.e2e.mjs nlWriteFn 과 같다(물음 없이 바로 글)
  const NL_INTRO = '[가짜] 송도센터 소식을 전해 드립니다.';
  const nlWrite = async () => ({
    ok: true, kind: 'draft', run_id: 901, intro: NL_INTRO, body: NL_INTRO, news: [{ card: null, title: '[가짜] 새 학기 준비', desc: '[가짜] 교재는 센터에서 나눠 드립니다.' }],
    evidence: [], allowed: [], checks: { passed: true, hits: [] }, name_suspects: [], dropped: { questions: 0, choices: 0 }, tries_left: null, masked: 0, mode: 'fake', suspects: [],
  });
  for (const width of [360, 1280]) {
    await scenario(`${width}px 소식지 [이 문장 쓰기]: 머리말 손글이 있으면 묻고(아니오 = 그대로) · 예 = 바꿈(사진 줄 남김) · [넣기 전으로 되돌리기] 한 번(고친 뒤면 다시 물음)`, async () => {
      const asked = [];
      let answer = false;
      const page = await newPage(width, {
        onDialog: (d) => {
          asked.push(d.message());
          return answer ? d.accept() : d.dismiss();
        },
      });
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-write': nlWrite } });
      await page.clock.setFixedTime(NOW);
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="newsletter"]').click();
      await page.locator('[data-nl-month]').selectOption('2027-01');
      const intro = page.locator('textarea[data-nl-intro]');
      await intro.waitFor();
      const hand = '[가짜] 손으로 쓴 머리말\n\n[이미지 1]';
      await intro.fill(hand);
      await page.locator('[data-nl-ai-memo]').fill('[가짜] 새 학기 준비를 알려 주세요');
      await page.locator('[data-nl-ai-make]').click();
      await page.locator('[data-nl-ai-result="passed"]').waitFor({ timeout: 15_000 }).catch(async (e) => {
        throw new Error(`${e.message}\n소식지 AI 칸: ${await page.locator('[data-nl-ai]').innerText().catch(() => '(없음)')}`);
      });
      // 아니오: 아무것도 바꾸지 않음
      await page.locator('[data-nl-ai-use]').click();
      assert.deepEqual(asked, [NL_AI_TEXT.replaceAsk]);
      assert.equal(await intro.inputValue(), hand, '묻지 않고 바꿈');
      assert.equal(await page.locator('[data-nl-ai-undo]').count(), 0);
      // 예: 글은 AI 머리말로, 사진 줄은 남김 → 되돌리기 단추
      answer = true;
      await page.locator('[data-nl-ai-use]').click();
      await page.locator('[data-nl-ai-undo]').waitFor();
      assert.equal(asked.length, 2);
      assert.equal(await intro.inputValue(), `${NL_INTRO}\n\n[이미지 1]`);
      await checkScreen(page, `소식지 되돌리기 ${width}`, width);
      await shot(page, `16-nl-undo-${width}.png`);
      // 넣은 뒤 고쳤으면 되돌리기 전에 다시 묻는다(아니오 = 그대로)
      await intro.fill(`${NL_INTRO} [가짜] 덧붙임\n\n[이미지 1]`);
      answer = false;
      await page.locator('[data-nl-ai-undo]').click();
      assert.equal(asked.at(-1), NL_AI_TEXT.undoAsk);
      assert.equal(await intro.inputValue(), `${NL_INTRO} [가짜] 덧붙임\n\n[이미지 1]`);
      answer = true;
      await page.locator('[data-nl-ai-undo]').click();
      await page.locator('[data-nl-ai-note]').filter({ hasText: NL_AI_TEXT.undone }).waitFor();
      assert.equal(await intro.inputValue(), hand, '넣기 전으로');
      assert.equal(await page.locator('[data-nl-ai-undo]').count(), 0, '되돌리기는 한 번');
      assert.equal(asked.length, 4);
      await page.close();
    });
  }

  // ── [문서 올리기(PDF)] ─────────────
  const pdfPic = async (bg, w, hgt) => ({ bytes: await sharp({ create: { width: w, height: hgt, channels: 3, background: bg } }).jpeg({ quality: 88 }).toBuffer(), width: w, height: hgt });
  const pdf = {
    name: '[가짜] 독서 행사 안내.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(pdfWithPics([{ line: '[FAKE] Reading event', jpg: await pdfPic('#2050c0', 1200, 900) }, { line: '[FAKE] Photos', jpg: await pdfPic('#c05020', 900, 1200) }])),
  };
  const openLook = async (page, tpl) => {
    await page.goto(`${base}/admin/write/?template=${tpl}`);
    await page.locator('[data-write-step="info"] [data-doc-read-box]').waitFor();
  };
  const next = async (page) => {
    await page.getByRole('button', { name: '다음', exact: true }).click();
    const memo = page.locator('textarea[data-field="memo"]');
    await memo.waitFor();
    return memo.inputValue();
  };
  await scenario('360px 수업 살펴보기 [문서 올리기(PDF)]: 부르기 1번(PDF 만 · 이름 없음 · kind_hint) → [AI 에게 전할 말] · PDF 속 그림 2장은 사진 후보 → 고른 장은 갈래 물음 · 가리기 거쳐 올림', async () => {
    const page = await newPage(360, { height: 740 });
    page.mobile = true;
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn() } });
    await fakeFaces(page);
    await openLook(page, 'class_look');
    assert.equal(await page.locator('[data-doc-read-help]').textContent(), TEXT_PIC_DOC.help(TEXT_PIC_WHERE.memo));
    assert.equal(await page.locator('[data-doc-read]').textContent(), TEXT_PIC_DOC.button);
    await checkScreen(page, '문서 올리기 수업 살펴보기 360', 360);
    await page.locator('[data-doc-read-input]').setInputFiles(pdf);
    await confirmPdf(page);
    const done = page.locator('[data-text-pics-done="doc"]');
    await done.waitFor({ timeout: 60_000 });
    assert.equal(await done.locator('p').first().textContent(), [TEXT_PIC_DOC.done(TEXT_PIC_WHERE.memo), TEXT_PIC_DOC.pics(2)].join(' '));
    const sent = sends(log);
    assert.equal(sent.length, 1, '부르기 1번');
    assert.equal(sent[0].body.source, 'pdf');
    assert.equal(sent[0].body.kind_hint, 'class_look');
    assert.equal(sent[0].body.files.length, 1);
    assert.equal(sent[0].body.files[0].mime, 'application/pdf');
    assert.equal(sha(Buffer.from(sent[0].body.files[0].data, 'base64')), sha(pdf.buffer), 'PDF 그대로(꺼낸 그림은 보내지 않음)');
    assert.ok(!JSON.stringify(sent[0].body).includes('독서 행사 안내'), '파일 이름을 보냄');
    await shot(page, '20-doc-read-done-360.png');
    await checkScreen(page, '문서 올리기 넣음 360', 360);
    // PDF 속 그림 → 사진 후보(가리기 전 올림 0)
    const box = page.locator('[data-doc-pics]');
    await box.waitFor();
    assert.equal(await box.getAttribute('data-doc-pics'), '2');
    assert.equal(uploads(log).length, 0);
    await box.locator('[data-doc-pic="0"]').check();
    await box.locator('[data-doc-pics-use]').click();
    await waitMask(page);
    assert.equal(await page.locator('[data-mask-kind]').count(), 1, '갈래 물음이 없음');
    assert.equal(uploads(log).length, 0, '가리기 전 올림');
    await page.locator('[data-mask-kind-photo]').click();
    await confirmMask(page);
    await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 1 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 60_000 });
    assert.ok(uploads(log).length >= 1);
    await page.locator('[data-fact="lesson"] [data-fact-input]').fill('[가짜] 독서 수업');
    assert.match(await next(page), /가짜 응답 설명회 안내/);
    await page.close();
  });

  await scenario('360px 수업 살펴보기 [문서 올리기(PDF)] 그림이 많은 PDF(15쪽): 후보 12장을 채우면 자료로 만들기처럼 "뒤 3쪽은 보지 않았습니다"를 알린다(채점 #320 −2)', async () => {
    const page = await newPage(360, { height: 740 });
    page.mobile = true;
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn() } });
    await fakeFaces(page);
    await openLook(page, 'class_look');
    const many = [];
    for (let i = 0; i < 15; i++) many.push({ line: `[FAKE] Page ${i + 1}`, jpg: await pdfPic(['#2050c0', '#c05020', '#208040'][i % 3], 640 + i * 8, 480) });
    await page.locator('[data-doc-read-input]').setInputFiles({ name: '[가짜] 행사 사진 모음.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdfWithPics(many)) });
    await confirmPdf(page);
    const done = page.locator('[data-text-pics-done="doc"]');
    await done.waitFor({ timeout: 60_000 });
    const text = await done.locator('p').first().textContent();
    assert.equal(text, [TEXT_PIC_DOC.done(TEXT_PIC_WHERE.memo), TEXT_PIC_DOC.pics(12, 3)].join(' '));
    assert.match(text, /그림 12장을 채워 뒤 3쪽은 보지 않았습니다\.$/);
    await checkScreen(page, '문서 올리기 뒤쪽 알림 360', 360);
  });

  await scenario('1280px 학습노트 [문서 올리기(PDF)] → [넣기 전으로 되돌리기]: [AI 에게 전할 말]이 넣기 전으로', async () => {
    const page = await newPage(1280);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn() } });
    await fakeFaces(page);
    await openLook(page, 'study_note');
    await page.locator('[data-doc-read-input]').setInputFiles(pdf);
    await confirmPdf(page);
    await page.locator('[data-text-pics-done="doc"]').waitFor({ timeout: 60_000 });
    await shot(page, '21-doc-read-done-1280.png');
    await checkScreen(page, '문서 올리기 학습노트 1280', 1280);
    await page.locator('[data-text-pics-undo]').click();
    await page.locator('[data-text-pics-done="doc"]').filter({ hasText: TEXT_PIC_DOC.undone }).waitFor();
    assert.equal(await page.locator('[data-text-pics-undo]').count(), 0);
    await page.locator('[data-fact="strength"] [data-fact-input]').fill('[가짜] 좋은 점');
    assert.equal(await next(page), '', '되돌리지 않음');
    await page.close();
  });

  await scenario('360px 센터 이모저모 [문서 올리기(PDF)]: PDF 아닌 파일은 안내 · 서버 읽기 닫힘이면 직접 적으라는 알림(그림 후보는 그대로)', async () => {
    const page = await newPage(360, { height: 740 });
    page.mobile = true;
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn({ closed: true }) } });
    await fakeFaces(page);
    await openLook(page, 'center_misc');
    await page.locator('[data-doc-read-input]').setInputFiles({ name: '[가짜] 안내.txt', mimeType: 'text/plain', buffer: Buffer.from('[가짜] 안내') });
    const err = page.locator('[data-doc-read-error]');
    await err.waitFor();
    assert.equal(await err.textContent(), TEXT_PIC_DOC.notPdf);
    assert.equal(sends(log).length, 0);
    await page.locator('[data-doc-read-input]').setInputFiles(pdf);
    await confirmPdf(page);
    await page.locator('[data-doc-pics]').waitFor({ timeout: 60_000 });
    await err.waitFor();
    assert.equal(await err.textContent(), [TEXT_PIC_DOC.closed(TEXT_PIC_WHERE.memo), TEXT_PIC_DOC.pics(2)].join(' '));
    assert.equal(await page.locator('[data-doc-read]').isDisabled(), true, '닫혔는데 다시 누를 수 있음');
    assert.equal(sends(log).length, 1);
    assert.equal(await page.locator('[data-doc-pics]').getAttribute('data-doc-pics'), '2');
    await shot(page, '22-doc-read-closed-360.png');
    assert.equal(await next(page), '');
    await page.close();
  });

  await scenario('360px 서버 파일 읽기 닫힘(files_closed): 지금 안내([자료로 만들기] 고리) 그대로', async () => {
    const page = await newPage(360, { height: 740 });
    page.mobile = true;
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn({ closed: true }) } });
    await fakeFaces(page);
    await open(page, base, 'general_notice');
    await asText(page, [await poster(6)]);
    await page.locator('[data-text-pics-read]').click();
    await confirmPdf(page, { sent: () => sends(log).length });
    const link = page.locator('[data-text-pics-link]');
    await link.waitFor({ timeout: 60_000 });
    assert.equal(await link.getAttribute('href'), '/admin/make-from/?from=notice&kind=general_notice');
    assert.equal(await page.locator('[data-text-pics] .adm-help').first().textContent(), TEXT_PIC_TEXT.ai);
    assert.equal(await page.locator('[data-text-pics-read]').count(), 0);
    assert.equal(sends(log).length, 1);
    await shot(page, '14-text-pic-closed-360.png');
    await page.close();
  });
}
