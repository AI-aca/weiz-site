/** 글쓰기 · 글 만들기 화면의 체크 하나: 사진 위에 제목 얹지 않기(../../cover-plain.ts). 공지사항 · 입시정보 글에만 붙인다(센터 이야기 카드는 처음부터 얹지 않는다) */
import { h, uid } from '../dom';

export const COVER_PLAIN_LABEL = '사진 위에 제목 얹지 않기';
export const COVER_PLAIN_HELP = '포스터처럼 사진에 이미 글자가 많을 때 켭니다. 목록 카드에서 사진만 보이고, 제목은 사진 아래에 그대로 나옵니다.';

export function coverPlainField(checked: boolean, onChange: (on: boolean) => void): { el: HTMLElement; box: HTMLInputElement } {
  const id = uid('cover-plain');
  const box = h('input', { id, type: 'checkbox', class: 'adm-check__box', checked, 'data-field': 'cover_plain', 'aria-describedby': `${id}-help` });
  box.addEventListener('change', () => onChange(box.checked));
  const el = h('div', { class: 'adm-field', 'data-cover-plain': '' }, h('label', { class: 'adm-check', for: id }, box, COVER_PLAIN_LABEL), h('p', { class: 'adm-help', id: `${id}-help` }, COVER_PLAIN_HELP));
  return { el, box };
}
