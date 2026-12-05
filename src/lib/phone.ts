/**
 * 센터 전화 글자 → 전화 걸기 주소.
 * 센터 전화는 "032-831-1552 / 1553"처럼 대표 번호 뒤에 끝자리만 다른 번호를 붙여 적을 수 있다.
 * 화면에는 적힌 그대로 보여 주고, 전화 걸기(tel:)와 구조화 데이터는 첫 번호만 쓴다.
 */

/** 첫 번호 글자. "032-831-1552 / 1553" → "032-831-1552". 빈 값이면 null. */
export function firstPhone(phone: string | null | undefined): string | null {
  const first = (phone ?? '').split(/[/,]/)[0]?.trim() ?? '';
  return first === '' ? null : first;
}

/** 첫 번호의 숫자·+ 만. "032-831-1552 / 1553" → "0328311552". 숫자가 없으면 null. */
export function phoneDigits(phone: string | null | undefined): string | null {
  const d = (firstPhone(phone) ?? '').replace(/[^0-9+]/g, '');
  return /\d/.test(d) ? d : null;
}

/** 전화 걸기 주소. "032-831-1552 / 1553" → "tel:0328311552". 숫자가 없으면 null. */
export function phoneTelHref(phone: string | null | undefined): string | null {
  const d = phoneDigits(phone);
  return d ? `tel:${d}` : null;
}
