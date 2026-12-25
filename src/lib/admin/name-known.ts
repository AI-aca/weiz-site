/**
 * 이름으로 정해진 글자열(물음에 "이름입니다"로 답했거나, 답하지 않아 가린 낱말)이 글에 남아 있는지 — 낱말 경계를 보지 않는 단순 포함 찾기
 * (PR 380 재채점: "이솔만" · "김별처럼" · "가짜중이하은"이 다른 자리에 남아 공개까지 갔다).
 *
 *   가리기(name-list.ts hideNames)와 확인 요청 · 공개 전 검사(name-check.ts)가 이 한 곳을 쓴다.
 *   이름 글자를 기기 · DB 에 새로 남기지 않는다: 새로 고침 · 임시저장 뒤에도 막으려고 두는 것은 맞춰 보기용 값(nameKey)뿐이다.
 *   이 값은 비밀이 아니다(짧은 이름은 하나씩 넣어 보면 알아낼 수 있다) — 글자 그대로 보이지 않게만 한다. 관리자만 읽는 표(post_sources)와 이 기기 보관본에만 둔다.
 *
 * 화면 · DOM 에 기대지 않는 순수 함수. 시험: __tests__/name-known.test.ts
 */
const MIN = 2;
const MAX = 5;
/** 빈칸 · 조합 차이를 없앤 글자 */
export const plainName = (w: string): string => w.normalize('NFC').replace(/\s+/gu, '');
/** 이름으로 다룰 수 있는 글자열(한글 2 ~ 5자) */
export const knowable = (w: string): boolean => new RegExp(`^[가-힣]{${MIN},${MAX}}$`, 'u').test(plainName(w));

/** 맞춰 보기용 값(53비트 — cyrb53) */
export function nameKey(word: string): string {
  const s = plainName(word);
  let a = 0xdeadbeef ^ s.length;
  let b = 0x41c6ce57 ^ s.length;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** 두 글자 이름을 띄어 쓴 꼴("이 솔")은 뒤가 조사 · 끝일 때만("학생이 솔직하게" · "이 솔직함"과 겹치지 않게) */
const AFTER_TWO = '(?=$|[^가-힣]|(?:이|가|은|는|을|를|의|와|과|도|만|에게|께|님|군|양|씨|학생|입니다|이다|이가|이는|이를|이의|이도|이에게)(?:$|[^가-힣]))';
/** 글자 사이를 띄운 꼴("이 하은" · "이 하 은") */
export const spacedPattern = (word: string): RegExp => new RegExp(`(?<![가-힣])${[...plainName(word)].join('\\s?')}${plainName(word).length > 2 ? '' : AFTER_TWO}`, 'gu');

/** 글에 든 정해진 이름(처음 나온 차례, 같은 이름은 한 번). keys = nameKey 로만 아는 이름 */
export function knownNamesIn(text: string, words: Iterable<string>, keys: Iterable<string> = []): string[] {
  const W = new Set([...words].map(plainName).filter(knowable));
  const K = new Set(keys);
  if (!W.size && !K.size) return [];
  const is = (w: string) => W.has(w) || (K.size > 0 && K.has(nameKey(w)));
  const found = new Set<string>();
  // 굵게 · 밑줄 표시를 사이에 끼워도("이**하**은") 화면에는 이어진 이름으로 보인다
  for (const t of new Set([text.normalize('NFC'), text.normalize('NFC').replace(/[*_~`]/g, '')])) {
    for (const [run] of t.matchAll(/[가-힣]+/gu)) for (let i = 0; i < run.length; i += 1) for (let n = MIN; n <= MAX && i + n <= run.length; n += 1) if (is(run.slice(i, i + n))) found.add(run.slice(i, i + n));
    // 띄어 쓴 꼴
    for (const m of t.matchAll(/(?<![가-힣])[가-힣](?=\s?[가-힣])/gu)) {
      const letters = /^(?:[가-힣]\s?){2,5}/u.exec(t.slice(m.index))?.[0].replace(/\s/gu, '') ?? '';
      for (let n = MIN; n <= letters.length; n += 1) {
        const w = letters.slice(0, n);
        if (is(w) && !found.has(w) && spacedPattern(w).test(t)) found.add(w);
      }
    }
  }
  return [...found];
}
