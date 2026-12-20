/**
 * 관리자 점검 ai-side-1221(다섯 흐름 나란히 보기) 고침 시험의 같이 쓰는 도구.
 * ai-write.e2e.mjs(개강반 · 설명회) · admission-write.e2e.mjs(입시정보) · look-write.e2e.mjs(수업 살펴보기 · 학습노트)가 쓴다.
 *
 * - firstView: 만들기 걸음 첫 화면에서 [AI 로 글 만들기]가 아래 고정 줄에 가리지 않고 보이는지(K1), 아래 [다음]이 진한 단추인지,
 *   상태 줄과 "AI 로 글 만들기" 제목 사이 빈 곳(G11), [AI 글 없이 직접 쓰기] 줄이 [AI 로 글 만들기] 아래에 있는지(K2 · G3).
 * - cap: 화면 캡처(POLISH_SHOT_DIR 가 있으면 그곳 — 고치기 전 · 뒤를 다른 곳에 남길 때). full 이면 전체 길이(고정 줄은 맨 아래 제자리).
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from './mock.mjs';

/** 바라는 문구(화면 모듈 값을 가져오지 않고 시험이 따로 적는다 — 고치기 전 코드로 돌려도 이 파일은 읽힌다) */
export const WANT = {
  memoLabel: 'AI 에게 전할 말',
  direct: 'AI 글 없이 직접 쓰기',
  fix: 'AI 글을 고쳐 쓰기',
  passed: '자동 검사를 통과했습니다.',
  ownerFail: '자세한 오류 정보 (총괄 관리자에게만 보임)',
  undo: 'AI 글 넣기 전으로 되돌리기',
  conceptWait: '[참고]를 읽고 "읽었고 맞습니다"를 눌러야 다음 걸음으로 갑니다. [다음]을 누르면 확인 칸으로 갑니다.',
  draftNeedsTitle: '입시정보는 제목이 생긴 뒤에 임시저장할 수 있습니다. [AI 로 글 만들기]로 만들거나 미리보기 걸음에서 제목을 넣으세요. 쓰던 내용은 이 기기에 자동 보관됩니다.',
  askOpen: (nos) => (nos.length ? `아직 답하지 않은 물음: ${nos.map((n) => `${n}번`).join(' · ')} — 고르거나 [모름 · 건너뛰기]를 누르세요.` : '모두 답했습니다. [이 답으로 글 만들기]를 누르세요.'),
};

export const POLISH_OUT = process.env.POLISH_SHOT_DIR ? path.resolve(process.env.POLISH_SHOT_DIR) : path.join(ROOT, 'reports', 'make-polish');

export async function cap(page, name, full = false) {
  await mkdir(POLISH_OUT, { recursive: true });
  if (full) {
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
    });
  }
  await page.screenshot({ path: path.join(POLISH_OUT, name), fullPage: full });
  if (full) await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

/** 만들기 걸음을 연 직후(스크롤하지 않은 첫 화면) 값 */
export function firstView(page) {
  return page.evaluate(() => {
    const scope = document.querySelector('[data-write-step="make"]');
    const make = scope?.querySelector('[data-action="ai-make"]');
    const bar = scope?.querySelector('[data-post-actions]');
    const next = bar?.querySelector('[data-action="next"]');
    const status = scope?.querySelector('[data-status-line]');
    const title = scope?.querySelector('#write-ai');
    const direct = scope?.querySelector('[data-ai-direct-row] [data-action="ai-direct"]');
    const barTop = bar ? Math.min(bar.getBoundingClientRect().top, window.innerHeight) : window.innerHeight;
    const r = make?.getBoundingClientRect();
    return {
      makeTop: r ? Math.round(r.top) : null,
      barTop: Math.round(barTop),
      inView: Boolean(r && r.top >= 0 && r.bottom <= barTop),
      nextPrimary: Boolean(next?.classList.contains('adm-btn--primary')),
      gap: status && title ? Math.round(title.getBoundingClientRect().top - status.getBoundingClientRect().bottom) : null,
      directBelow: Boolean(make && direct && make.compareDocumentPosition(direct) & Node.DOCUMENT_POSITION_FOLLOWING),
      directName: direct?.textContent?.trim() ?? null,
      directCount: scope ? scope.querySelectorAll('[data-action="ai-direct"]').length : 0,
    };
  });
}

/** firstView 결과를 K1 · K2 · G3 · G11 기준으로 본다 */
export function assertFirstView(assert, v, label) {
  assert.equal(v.inView, true, `${label}: [AI 로 글 만들기]가 첫 화면에서 가림(위치 ${v.makeTop} · 고정 줄 ${v.barTop})`);
  assert.equal(v.nextPrimary, false, `${label}: AI 를 쓰기 전 아래 [다음]이 진한 단추`);
  assert.ok(v.gap !== null && v.gap <= 24, `${label}: 상태 줄과 제목 사이 ${v.gap}px`);
  assert.equal(v.directName, WANT.direct, `${label}: [AI 글 없이 직접 쓰기] 줄이 없음`);
  assert.equal(v.directBelow, true, `${label}: [AI 글 없이 직접 쓰기]가 [AI 로 글 만들기] 아래가 아님`);
  assert.equal(v.directCount, 1, `${label}: 직접 쓰기 단추 ${v.directCount}개`);
}

/** AI 없이 쓰는 길 뒤: 주요 정보 걸음 · 오류 문구 없음 · 초점 칸 */
export async function directLanding(page) {
  await page.locator('[data-write-step="info"]').waitFor();
  return {
    errors: await page.locator('[data-post-error]:not([hidden]), [data-field-error]').count(),
    focus: await page.evaluate(() => document.activeElement?.getAttribute('data-field') ?? null),
    focusInView: await page.evaluate(() => {
      const r = document.activeElement?.getBoundingClientRect();
      return Boolean(r && r.bottom > 0 && r.top < window.innerHeight);
    }),
  };
}
