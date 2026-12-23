/**
 * 첫 화면 뒤 미리 받기(load 때 받던 조각)를 첫 그리기(FCP) 뒤로 — PR 324 채점 D3 원인.
 *
 * 무엇이 있었나: 센터 메인은 load 때 조각 두 개(scroll-lock · section-jump-follow, 우선순위 High)를 받는다. 대표 이미지가 Supabase
 * 다른 출처일 때는 그 그림들이 load 를 늦춰 이 받기가 첫 그리기 뒤에 일어났다. 작은 판(/_covers/, 같은 출처 · 작음)이 되자 load 가
 * 첫 그리기보다 먼저 와(로컬 HTTP/2 실측 load 약 0.6초, 첫 그리기 약 0.86초) 받기가 첫 그리기 앞에 끼었고, Lighthouse 는 그 받기와
 * 실행을 첫 그리기에 필요한 일로 셈해 모바일 FCP · LCP 가 약 0.4초 늘었다(같은 데이터 · 같은 서버에서 ee9d6ce 1.83 → 2.21초).
 * 무엇을: load 와 첫 그리기(paint 'first-contentful-paint') 둘 다 지난 뒤 fn 을 한 번 부른다. 첫 그리기 기록을 못 받는 경우(숨은 탭 ·
 * 기록 없는 브라우저)를 위해 maxWait 뒤에는 load 만 보고 부른다.
 */
export function afterLoadAndPaint(fn: () => void, maxWait = 3000): void {
  let loaded = document.readyState === 'complete';
  let painted = false;
  let done = false;
  const go = () => {
    if (done || !loaded || !painted) return;
    done = true;
    fn();
  };
  if (!loaded)
    addEventListener(
      'load',
      () => {
        loaded = true;
        go();
      },
      { once: true },
    );
  try {
    if (performance.getEntriesByName('first-contentful-paint').length) painted = true;
    else {
      const po = new PerformanceObserver((list) => {
        if (!list.getEntriesByName('first-contentful-paint').length) return;
        po.disconnect();
        painted = true;
        go();
      });
      po.observe({ type: 'paint', buffered: true });
    }
  } catch {
    painted = true;
  }
  setTimeout(() => {
    painted = true;
    go();
  }, maxWait);
  go();
}
