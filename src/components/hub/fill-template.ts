/** 틀 채우기. 조회 코드(hub-data.ts)와 떼어 첫 화면 JS 에 이것만 든다(docs/09). */

/** <template> 을 복제해 [data-f="이름"] 칸에 글자를 넣는다. 값이 null 이면 그 칸을 지운다. */
export function fillTemplate(
  template: HTMLTemplateElement,
  fields: Record<string, string | null>,
): DocumentFragment {
  const frag = template.content.cloneNode(true) as DocumentFragment;
  for (const [name, value] of Object.entries(fields)) {
    for (const el of frag.querySelectorAll<HTMLElement>(`[data-f="${name}"]`)) {
      if (value === null) el.remove();
      else el.textContent = value;
    }
  }
  return frag;
}
