/**
 * 브라우저 시험이 연 창을 장면마다 닫는다(시험 도구만, 사이트 코드와 무관).
 *
 * 까닭: 창(context)을 닫지 않으면 창마다 크롬 프로세스가 하나씩 남아 브라우저를 끌 때까지 쌓인다. 글쓰기 시험(531장면)을
 * 한 번 돌리는 동안 chrome-headless-shell 이 약 525개까지 늘어 작업 PC 의 남은 메모리가 1.1GB 가 됐다(2026-12-26).
 * 시험 안에서 직접 닫으면 떨어진 때 · 시간 초과 때 그 줄까지 가지 못하므로, 연 곳에서 적어 두고 장면이 끝날 때 닫는다.
 *
 * 쓰는 법
 *   const pages = trackPages(browser);          // 이 브라우저로 여는 모든 창을 적어 둔다
 *   try { await fn(); } finally { await pages.closeAll(); }   // node:test 는 test.afterEach(() => pages.closeAll())
 *   pages.most                                   // 한 번에 가장 많이 열려 있던 창 수
 */
export function trackPages(browser) {
  const open = new Set();
  const tracker = {
    most: 0,
    /** 아직 열린 창을 모두 닫는다. 이미 닫힌 창 · 닫다 난 오류는 넘어간다(시험 결과를 바꾸지 않는다). */
    async closeAll() {
      const list = [...open];
      open.clear();
      await Promise.all(list.map((c) => c.close().catch(() => {})));
    },
  };
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => {
    const context = await newContext(...a);
    open.add(context);
    context.on('close', () => open.delete(context));
    tracker.most = Math.max(tracker.most, open.size);
    return context;
  };
  return tracker;
}
