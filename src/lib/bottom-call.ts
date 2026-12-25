/** 통합 화면의 아래 고정 막대를 한 센터에 맞춘다(센터에서 들어온 입시정보 — hub/from-center.ts · 한 센터의 일정 — post-event-box.ts reserveAt). */

/**
 * 하단 바 [센터 전화](센터 목록 창)를 그 센터로 바로 거는 [전화]로 바꾼다(센터 페이지 하단 바와 같은 글자 · 동작).
 * 번호가 없으면 그대로(목록). 고정 바 안 같은 칸이라 바뀌어도 밀림이 없다.
 */
export function callCenterFromBar(tel: string | undefined): void {
  if (!tel || !/^tel:[0-9+]{3,20}$/.test(tel)) return;
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-bottom-bar] button[data-sheet-open="bottom-sheet-call"]')) {
    const a = document.createElement('a');
    for (const attr of button.attributes) if (!['type', 'data-sheet-open', 'onclick'].includes(attr.name)) a.setAttribute(attr.name, attr.value);
    a.setAttribute('href', tel);
    a.setAttribute('data-from-center-call', '');
    a.textContent = '전화';
    button.replaceWith(a);
  }
}
