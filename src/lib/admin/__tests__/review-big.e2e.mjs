/**
 * 원장님 확인 대기 화면 — 미리보기 [크게 보기](flow-fix-d (나)). editor.e2e.mjs 가 부른다(가짜 응답 · 가짜 사진).
 * - 칸(360 에서 높이 560)은 그대로, 칸 위 줄 [크게 보기] → 글쓰기 [미리보기]와 같은 창(제목 "미리보기" · [닫기]) · 360 에서 화면 가득
 * - 닫는 길: [닫기] · Esc · 뒤로 가기(주소는 그대로 #post-n — 확인 화면에 남음). 닫으면 [크게 보기]로 초점
 * - 창 안 글은 칸과 같다(글자 · 사진 주소 · [참고] 상자 수). 공개 · 돌려보내기 단추는 창에 없고 아래 고정 줄 그대로
 * 시험 글자에는 "[가짜]"를 붙인다. 캡처: reports/review-big/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';

const OUT = path.join(ROOT, 'reports', 'review-big');
const STORE = 'https://fake.supabase.co/storage/v1/object/public/media/songdo/posts/2026/';
const u = (i, small = false) => `${STORE}${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}${small ? '.w800' : ''}.webp`;
const img = (i) => ({ url: u(i), alt: '', width: 1600, height: 1200, thumb: u(i, true) });
const check = (i) => ({ url: u(i), faces: 1, boxes: 0, auto: 1, none: false });

const base = (id, over) => ({
  id, center_id: 'songdo', category: null, summary: '[가짜] 요약입니다.', cover_url: null, attachments: [], pinned: false, consent_confirmed: false,
  status: 'pending', published_at: null, requested_at: '2026-12-15T01:00:00Z', requested_by: MANAGER.id, reviewed_at: null, return_reason: null,
  author_id: MANAGER.id, created_at: '2026-12-15T00:00:00Z', updated_at: '2026-12-15T01:00:00Z', ...over,
});
const LONG = Array.from({ length: 6 }, (_, i) => `[가짜] ${i + 1}번째 문단입니다. 12월 일정과 수업 안내를 차례로 적었습니다. 학부모님께서 끝까지 읽어 주세요.`).join('\n\n');
/** 공지 · 사진 1장(사진은 글 끝 — 칸 안을 내려야 보이던 것) */
const NOTICE = () => base(91, { type: 'notice', title: '[가짜] 12월 휴강 안내', body: `${LONG}\n\n[이미지 1]`, images: [img(1)], template: null, template_data: { photo_checks: [check(1)] } });
/** 수업 살펴보기 긴 글 · 확인 전 AI [참고] */
const CONCEPT = {
  title: '[가짜] 상태 변화란?',
  card: { kind: 'compare', left: { label: '[가짜] 얼음', line: '[가짜] 모양이 그대로' }, right: { label: '[가짜] 물', line: '[가짜] 그릇 모양을 따름' }, band: '[가짜] 열이 모습을 바꿉니다' },
  definition: '[가짜] 물질이 고체 · 액체 · 기체로 모습을 바꾸는 것을 상태 변화라고 합니다.',
  principle: '[가짜] 열을 받으면 알갱이 사이가 멀어집니다.',
  examples: ['[가짜] 젖은 빨래가 마릅니다.'],
  ai: true,
};
const LOOK = () =>
  base(92, {
    type: 'story', category: '수업 살펴보기', title: '[가짜] 얼음이 녹는 모습을 본 수업',
    body: `${LONG}\n\n[이미지 1 2 3]\n\n[가짜] 얼음이 녹아 물이 되었습니다.\n\n[이미지 4]\n\n[가짜] 마지막 문단입니다.`,
    images: [1, 2, 3, 4].map(img), template: 'class_look',
    template_data: { lesson: '[가짜] 물의 상태 변화', subject: '과학', grade: '', activities: ['[가짜] 얼음 녹이기'], photo_checks: [1, 2, 3, 4].map(check), concept: CONCEPT },
  });

async function fakeImages(page) {
  const { default: sharp } = await import('sharp');
  const tiny = await sharp({ create: { width: 160, height: 120, channels: 3, background: '#7a8899' } }).webp().toBuffer();
  await page.route((url) => url.href.startsWith('https://fake.supabase.co/'), (r) => r.fulfill({ status: 200, contentType: 'image/webp', body: tiny }));
}
const ready = (page, sel) => page.locator(`${sel} iframe[data-preview-frame][data-preview-state="ready"]`).waitFor({ timeout: 15000 });
/** iframe 안 방문자 글: 글자 · 사진 주소 · [참고] 상자 수 */
const frameView = (page, sel) =>
  page.locator(`${sel} iframe[data-preview-frame]`).evaluate((f) => {
    const a = f.contentDocument?.querySelector('[data-post-article]');
    return {
      text: (a?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      imgs: [...(a?.querySelectorAll('img') ?? [])].map((i) => i.getAttribute('src')),
      concepts: a?.querySelectorAll('.post-concept').length ?? -1,
    };
  });

export async function reviewBigScenarios({ scenario, newPage, ref, base: BASE }) {
  await mkdir(OUT, { recursive: true });
  const shot = (page, name) => page.screenshot({ path: path.join(OUT, name), fullPage: false });
  for (const [name, row] of [['공지 사진 1장', NOTICE], ['수업 살펴보기 긴 글 · 확인 전 [참고]', LOOK]]) {
    for (const width of [360, 1280]) {
      await scenario(`확인 대기 [크게 보기] ${width}px ${name}: 같은 글 · 화면 가득 · [닫기] · Esc · 뒤로 가기 · 초점 복귀 · 공개 단추 그대로`, async () => {
        const page = await newPage(width);
        await fakeImages(page);
        const r = row();
        await mock(page, ref, { admin: OWNER, tables: { posts: [r], post_sources: [] }, counts: { posts: 1 } });
        await page.goto(`${BASE}/admin/review/#post-${r.id}`);
        await ready(page, '[data-preview-pane]');
        const url = page.url();
        const actions = await page.locator('[data-post-actions] .adm-btn').allTextContents();
        assert.ok(actions.includes('공개'), actions.join(','));
        // 칸은 그대로(360 에서 높이 560)
        if (width < 768) assert.equal(await page.locator('[data-preview-pane] .adm-preview-wrap').evaluate((e) => Math.round(e.getBoundingClientRect().height)), 560);
        await page.locator('[data-preview-pane]').scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        await shot(page, `${r.id}-pane-${width}.png`);
        const open = page.locator('[data-preview-pane] [data-preview-big]');
        assert.equal(await open.textContent(), '크게 보기');
        const pane = await frameView(page, '[data-preview-pane]');

        // 1) 열기 → 같은 글 · 화면 가득(360) · 공개 단추 없음
        await open.click();
        const dlg = page.locator('dialog[data-preview-dialog][open]');
        await dlg.waitFor();
        await ready(page, 'dialog[data-preview-dialog]');
        assert.equal(await dlg.locator('.adm-dialog__title').textContent(), '미리보기', '글쓰기 [미리보기] 창과 같은 제목');
        assert.equal(await dlg.locator('[data-preview-close]').textContent(), '닫기');
        if (width < 768) {
          const box = await dlg.boundingBox();
          assert.ok(box && box.width === width && box.height >= 700, `화면 가득이 아님: ${JSON.stringify(box)}`);
        }
        const big = await frameView(page, 'dialog[data-preview-dialog]');
        assert.deepEqual(big, pane, '크게 보기 글이 칸과 다름');
        assert.ok(big.imgs.length >= 1, '사진 없음');
        if (r.template === 'class_look') assert.equal(big.concepts, pane.concepts, '[참고] 상자 수가 다름');
        assert.equal(await dlg.getByRole('button', { name: '공개', exact: true }).count(), 0, '크게 보기 안에 공개 단추');
        assert.equal(await dlg.getByRole('button', { name: '돌려보내기' }).count(), 0);
        // 끝까지 내려 사진이 보이는지(창 안 글 끝)
        await dlg.locator('iframe[data-preview-frame]').evaluate((f) => f.contentWindow?.scrollTo(0, f.contentDocument?.documentElement.scrollHeight ?? 0));
        await page.waitForTimeout(300);
        await shot(page, `${r.id}-big-${width}.png`);
        await checkScreen(page, `크게 보기 ${r.id} ${width}`, width);

        // 2) Esc → 닫힘 · 초점 복귀 · 주소 그대로
        await page.keyboard.press('Escape');
        await dlg.waitFor({ state: 'detached' });
        assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-preview-big')), true, 'Esc 뒤 초점');
        await page.waitForFunction((u0) => location.href === u0, url);
        // 3) [닫기]
        await open.click();
        await dlg.waitFor();
        await dlg.locator('[data-preview-close]').click();
        await dlg.waitFor({ state: 'detached' });
        assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-preview-big')), true, '[닫기] 뒤 초점');
        // 4) 뒤로 가기 → 창만 닫히고 확인 화면에 남음
        await open.click();
        await dlg.waitFor();
        await page.goBack();
        await dlg.waitFor({ state: 'detached' });
        assert.equal(page.url(), url, '뒤로 가기가 확인 화면을 떠남');
        assert.equal(await page.locator('[data-preview-pane]').count(), 1);
        assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-preview-big')), true, '뒤로 가기 뒤 초점');
        // 닫은 뒤에도 칸은 같은 글 · 공개 단추 그대로
        assert.deepEqual(await page.locator('[data-post-actions] .adm-btn').allTextContents(), actions);
        assert.equal(await page.evaluate(() => window.__weizPostPreview?.id), r.id, '칸이 읽는 글 값이 사라짐');
      });
    }
  }
}
