/**
 * 글 속 날짜를 화면에 그릴 때만 한 덩어리로 묶는다(사이트 채점 2026-12-27 — "2027년 2월 26일 / (금)" · "1월 / 9일(토)"). 글자 · 빈칸은 하나도 바뀌지 않는다.
 * 기간은 앞 날짜에 "~" 를 붙여 그 뒤에서만 꺾인다. 붙여 쓴 "1월 4일(월)~2월 26일(금)" 은 "~" 뒤에 꺾일 자리(wbr)를 준다.
 * 묶는 모양: 본문 · 요점 상자는 .post-day(PostArticle.astro, 꺾이지 않는 글자 — 뒤에 붙은 "에" 도 떨어지지 않는다), 신청 상태 글은 .nb(global.css).
 */
export interface DatePart {
  v: string;
  /** 날짜 덩어리인지 */
  date: boolean;
  /** 이 덩어리 뒤에서 꺾일 수 있는지(붙여 쓴 기간의 "~" 뒤) */
  gap?: boolean;
}

const DATE = /(?:(?:\d{4}년\s?)?\d{1,2}월\s?\d{1,2}일(?:\u2060?\s?\([월화수목금토일](?:요일)?(?:\)|(?=,)))?|\d{1,2}일\u2060?\s?\([월화수목금토일](?:요일)?\))(?:\s?[~〜–](?=\s?\d))?/g;

/** 글 → 날짜 덩어리와 나머지. 날짜가 없으면 글 그대로 한 도막 */
export function dateParts(text: string): DatePart[] {
  const out: DatePart[] = [];
  let at = 0;
  for (const m of text.matchAll(DATE)) {
    if (m.index > at) out.push({ v: text.slice(at, m.index), date: false });
    at = m.index + m[0].length;
    out.push({ v: m[0], date: true, ...(/[~〜–]$/.test(m[0]) && /\d/.test(text[at] ?? '') ? { gap: true } : {}) });
  }
  if (at < text.length || !out.length) out.push({ v: text.slice(at), date: false });
  return out;
}

/** 브라우저: 날짜 덩어리만 span 으로 감싼 노드들(textContent 만) */
export function dateNodes(doc: Document, text: string, cls: string): Node[] {
  return dateParts(text).flatMap<Node>((p) => {
    if (!p.date) return [doc.createTextNode(p.v)];
    const span = doc.createElement('span');
    span.className = cls;
    span.textContent = p.v;
    return p.gap ? [span, doc.createElement('wbr')] : [span];
  });
}
