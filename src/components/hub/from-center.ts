/**
 * 센터에서 들어온 입시정보 화면(원장님 결정 2026-12-18 "1번으로 하고 돌아가기를 넣죠 뭐").
 * 센터 페이지 칩 띠의 입시정보(src/lib/site.ts CENTER_CHIPS)는 통합 화면 /admission/ 으로 간다. 그 센터에서 들어왔으면
 * 본문 맨 위에 "← {센터}로 돌아가기" 줄을 두고, 이 화면의 예약 단추를 그 센터로 잇는다 — 머리 · 하단 바 [예약하기]는 그 센터 화면의
 * 예약 칸(/{센터}/#reserve), 글 안 · 창 안 [진단 테스트 예약]은 같은 창에서 그 센터 예약(구조 점검 2026-12-24 3 · 14번).
 *
 * 센터를 고르는 규칙(FromCenterBack.astro 의 첫 그리기 전 스크립트 — 늦게 나타나 아래를 밀지 않게 동기로 돈다):
 * - 바로 앞 화면(document.referrer)이 같은 사이트의 공개 센터 화면(/songdo/ · /songdo/stories/… 등)이면 그 센터.
 * - 바로 앞 화면이 입시정보 화면(/admission/…: 분류 바꾸기 · 목록 ↔ 글 · 대체 주소)이면 이 탭에 기억한 센터(sessionStorage)를 잇는다.
 * - 바로 앞 화면이 한 센터의 일정 하나(/events/{id}/ — 센터 머리)이면 방금 누른 기록의 센터.
 * - 그 밖(주소 직접 입력 · 검색 · 통합 홈페이지 · 다른 통합 화면)은 줄 없음, 기억도 지운다.
 * 새로 고침 · 뒤로 · 앞으로 가기는 그 화면의 처음 referrer 가 그대로라 같은 결과다. 주소에 센터 값을 붙이지 않으므로
 * canonical · sitemap · 공유 주소 · 바로 보기 창 주소(modal-path.ts 는 ? 붙은 글 주소를 창으로 열지 않는다)가 그대로다.
 */
import type { Center } from '../../lib/centers.ts';
import { euroRo } from '../../lib/josa.ts';
import { phoneTelHref } from '../../lib/phone.ts';

/** 이 탭에 기억하는 열쇠(sessionStorage) */
export const FROM_CENTER_KEY = 'weiz-from-center';

/**
 * 누름 기록 열쇠(sessionStorage, 값 { id, until, at? }). 카카오톡 · 네이버 앱 안 브라우저처럼 앞 화면 주소(referrer)를 보내지 않는 곳에서
 * 센터 칩 · 입시정보 안 링크를 누를 때 적고, 다음 입시정보 화면이 한 번 읽고 지운다(만료 FROM_CENTER_HINT_MS).
 * 센터 칩 쪽 글쓴이는 src/components/common/CenterHeader.astro(같은 열쇠 글자 — 영역끼리 import 하지 않음).
 */
export const FROM_CENTER_HINT_KEY = 'weiz-from-center-hint';
export const FROM_CENTER_HINT_MS = 30_000;

/** 돌아갈 자리(센터 화면 주소 + 보던 구역)를 이 탭에 기억하는 열쇠. 누름 기록의 at 을 옮겨 적는다(목록 ↔ 글을 오가도 이어지게) */
export const FROM_CENTER_AT_KEY = 'weiz-from-center-at';

/** 센터 id 꼴(modal-path.ts 예약 주소 검사와 같음) */
const CENTER_ID = /^[a-z]{1,20}$/;

/** 공개 센터의 '돌아가기' 앞 글자: { songdo: '송도센터로' }. 감춘 센터 · 이상한 id 는 뺀다. */
export function centerBackLabels(centers: readonly Pick<Center, 'id' | 'name' | 'is_visible'>[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of centers) {
    if (!c.is_visible || !CENTER_ID.test(c.id)) continue;
    out[c.id] = `${c.name}${euroRo(c.name)}`;
  }
  return out;
}

/** 공개 센터의 전화 걸기 주소: { songdo: 'tel:0328311552' }. 번호가 없는 센터는 뺀다(하단 바는 센터 목록 그대로). */
export function centerTelHrefs(centers: readonly Pick<Center, 'id' | 'phone' | 'is_visible'>[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of centers) {
    const tel = c.is_visible && CENTER_ID.test(c.id) ? phoneTelHref(c.phone) : null;
    if (tel) out[c.id] = tel;
  }
  return out;
}

/**
 * 예약 주소에 센터를 붙인다(/reserve/?type=test → /reserve/?type=test&center=songdo). 예약 화면이 아니거나 다른 사이트이거나
 * 이미 센터가 있으면 null(그대로 둔다).
 */
export function reserveWithCenter(href: string, center: string, origin: string): string | null {
  if (!CENTER_ID.test(center)) return null;
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin || url.pathname !== '/reserve/' || url.searchParams.has('center')) return null;
  url.searchParams.set('center', center);
  return `${url.pathname}${url.search}${url.hash}`;
}

/** 센터에서 온 사람의 예약 주소: 종류가 정해진 예약(창)은 센터를 붙이고, 그냥 [예약하기](/reserve/)는 그 센터 화면의 예약 칸으로 */
export function reserveFromCenter(href: string, center: string, origin: string): string | null {
  const next = reserveWithCenter(href, center, origin);
  return next && !new URL(next, origin).searchParams.has('type') ? `/${center}/#reserve` : next;
}

/** 화면의 예약 링크(지금 있는 것 + 나중에 그린 것 · 바로 보기 창 안의 것)를 그 센터 예약으로 잇는다. */
export function linkReserveToCenter(center: string): void {
  const fix = (a: HTMLAnchorElement) => {
    const next = reserveFromCenter(a.getAttribute('href') ?? '', center, location.origin);
    if (next) a.setAttribute('href', next);
  };
  const fixIn = (root: ParentNode) => {
    for (const a of root.querySelectorAll<HTMLAnchorElement>('a[href^="/reserve/"]')) fix(a);
  };
  fixIn(document);
  // 나중에 그린 링크(최신 조회로 다시 그린 카드 · 대체 주소 글 · 바로 보기 창 안): 붙는 대로 고친다(새 탭으로 열기 · 주소 미리보기도 맞게).
  // 이미 센터가 붙은 주소는 그대로 두므로(reserveWithCenter null) 고친 것이 다시 바뀜을 부르지 않는다.
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes' && r.target instanceof HTMLAnchorElement) fix(r.target);
      for (const n of r.addedNodes) {
        if (n instanceof HTMLAnchorElement) fix(n);
        else if (n instanceof Element) fixIn(n);
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
  // 그래도 남은 것(누르는 순간 주소를 읽는 창 — modal.ts): 잡기 단계라 창이 주소를 읽기 전에 바뀐다.
  const onPress = (e: MouseEvent) => {
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (a instanceof HTMLAnchorElement) fix(a);
  };
  document.addEventListener('click', onPress, true);
  document.addEventListener('auxclick', onPress, true);
}

/** 입시정보 안의 다른 입시정보 화면으로 가는 링크를 누르면 누름 기록을 적는다(앞 화면 주소가 비는 브라우저에서 줄을 잇게). */
export function hintAdmissionLinks(center: string): void {
  // window 에 단다: 문서(document)에 단 바로 보기 창(PostModal) · 글 화면 듣는 쪽보다 늦게 돌아, 창으로 열려 이동하지 않은
  // 누름(defaultPrevented)은 적지 않는다(PR #247 증분 재채점 — 창을 열었다 닫고 통합 홈을 거쳐 오면 앞 센터가 되살아났다).
  window.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== '_self')) return;
    const url = new URL(a.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/admission/')) return;
    try {
      sessionStorage.setItem(FROM_CENTER_HINT_KEY, JSON.stringify({ id: center, until: Date.now() + FROM_CENTER_HINT_MS }));
    } catch {
      // 기억하지 못하면 잇지 않는다
    }
  });
}

/**
 * 하단 바 [센터 전화](센터 목록 창)를 그 센터로 바로 거는 [전화]로 바꾼다(센터 페이지 하단 바와 같은 글자 · 동작).
 * 번호가 없으면 그대로(목록). 고정 바 안 같은 칸이라 바뀌어도 밀림이 없다.
 */
export function callCenterFromBar(tel: string | undefined): void {
  if (!tel || !/^tel:[0-9+]{3,20}$/.test(tel)) return;
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-bottom-bar] button[data-sheet-open="bottom-sheet-call"]')) {
    const a = document.createElement('a');
    for (const attr of button.attributes) if (!['type', 'data-sheet-open'].includes(attr.name)) a.setAttribute(attr.name, attr.value);
    a.setAttribute('href', tel);
    a.setAttribute('data-from-center-call', '');
    a.textContent = '전화';
    button.replaceWith(a);
  }
}
