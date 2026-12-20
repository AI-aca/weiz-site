/**
 * 예약 안내 글 속 센터 전화번호를 한 덩어리로 그린다(방문자 점검 1220 가-1).
 * 360 실패 안내에서 "032-" / "851-1234" 처럼 하이픈에서 줄이 나뉘어 받아 적기 어려웠다 — 번호를 span.bf-phone(forms form.css
 * white-space: nowrap)으로 감싸 줄 끝에 안 들어가면 번호 통째로 다음 줄로 넘어간다. 양식에 미리 그린 번호 자리([data-center-phone-text])도 같은 class.
 * 글자(textContent)는 그대로라 화면 읽기 · 복사는 같다. 번호가 비었거나 글에 없으면 글 그대로.
 */
export function phoneParts(text: string, phone?: string | null): (string | Node)[] {
  const at = phone ? text.indexOf(phone) : -1;
  if (!phone || at < 0) return [text];
  const span = document.createElement('span');
  span.className = 'bf-phone';
  span.textContent = phone;
  return [text.slice(0, at), span, text.slice(at + phone.length)].filter((p) => p !== '');
}
