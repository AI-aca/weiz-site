/**
 * 자료 원문 나란히 보기(자료로 만들기 W-H, 계획서 Rw7Kp3Nx9Bq2Lt5 1-5 "원장님 확인 화면: 왼쪽 자료 원문, 오른쪽 만든 글. 글의 사실 조각을 누르면 원문의 그 자리로").
 *
 * - 원문 = post_sources.input.extract.text(가린 뒤 뽑은 글자 — 파일 자체가 아님). PDF · 사진은 글자가 없어 사실 조각 목록만 보인다.
 * - 한글 파일은 서버에 워드와 같은 글자 길(source 'docx')로 보내고 기록에 file('hwp' · 'hwpx')을 남긴다 — 이름표는 "한글(.hwp)에서 뽑은 글자".
 * - 사실 조각마다 자료 글자(quote)를 원문에서 찾는다: NFC 로 맞추고 빈칸 덩어리(줄바꿈 포함)는 아무 빈칸으로 본다(서버 맞대기와 같은 느슨함).
 *   찾은 자리는 <mark>, 조각 단추를 누르면 원문 상자 안에서 그 자리로 옮기고 강조 · 초점. 못 찾은 조각은 "원문에서 찾지 못함".
 * - 글자는 모두 textContent 로 넣는다(innerHTML 없음).
 * 글 만들기 화면 ③ 확인(screens/make-from.ts)과 원장님 확인 화면(review-ui.ts sourceCompare)이 함께 쓴다.
 */
import { h, uid } from '../dom.ts';
import type { DocFormat, ExtractFact, ExtractRecord, HangulFormat, SourceKind } from '../make-from-read.ts';

export const SOURCE_TEXT = {
  title: '자료 원문(가린 뒤)',
  box: '자료 원문 글자 — 위아래로 넘겨 보기',
  // "사실 조각"은 직원에게 낯선 말이라 쉬운 말로(최종 걸어 보기 1222 G9)
  factsTitle: '자료에서 가져온 내용 — 누르면 원문의 그 자리로',
  /** 원문 글자가 없는 PDF · 사진: 누를 자리가 없다 */
  factsTitleNoText: '자료에서 가져온 내용',
  noText: 'PDF · 사진에서 읽은 자료라 원문 글자가 없습니다. 자료에서 가져온 내용의 자료 글자를 원본 파일과 견주어 보세요.',
  notFound: '원문에서 찾지 못함',
  none: '자료에서 가져온 내용 없음',
  /** 조각이 FACTS_FOLD 개를 넘으면 처음에 접어 둔 목록의 열기 줄 */
  factsMore: (n: number) => `자료에서 가져온 내용 ${n}개 보기`,
  lost: '자료 원문 기록 없음 — 저장하기 전에 화면을 새로 고쳐 자료 원문이 사라졌습니다(자료 원문은 기기에 보관하지 않습니다).',
  kind: {
    memo: '메모',
    docx: '워드(.docx)에서 뽑은 글자',
    pdf: 'PDF',
    image: '사진 · 캡처',
  } as Readonly<Record<SourceKind, string>>,
  /** 한글 파일에서 뽑은 글자 */
  hangul: {
    hwp: '한글(.hwp)에서 뽑은 글자',
    hwpx: '한글(.hwpx)에서 뽑은 글자',
  } as Readonly<Record<HangulFormat, string>>,
  /** 워드 · 한글이 아닌 글자 자료(최종 걸어 보기 1222 G3) */
  doc: {
    txt: '텍스트(.txt)에서 뽑은 글자',
    sheet: '엑셀에서 뽑은 글자',
    mixed: '여러 문서 · 메모에서 뽑은 글자',
    memo: '메모',
  } as Readonly<Record<Exclude<DocFormat, HangulFormat>, string>>,
  chars: (n: number) => `${n.toLocaleString('en-US')}자`,
} as const;

/** 사실 조각이 이보다 많으면 목록을 처음에 접는다(반 40개면 조각이 수백 줄 — 쪽의 절반 가까이, #184 채점) */
export const FACTS_FOLD = 8;
/** 사실 조각 목록을 처음에 접는가 */
export const factsFolded = (n: number): boolean => n > FACTS_FOLD;

const KINDS: readonly SourceKind[] = ['memo', 'docx', 'pdf', 'image'];
const HANGUL: readonly HangulFormat[] = ['hwp', 'hwpx'];
const FORMATS: readonly DocFormat[] = [...HANGUL, 'txt', 'sheet', 'mixed', 'memo'];

/** 기록의 자료 이름표(한글 파일이면 한글, 텍스트 · 여러 문서 · 긴 메모면 그 이름, 아니면 종류대로) */
export function sourceLabel(r: Pick<ExtractRecord, 'source' | 'file'>): string {
  if (!r.file) return SOURCE_TEXT.kind[r.source];
  return r.file === 'hwp' || r.file === 'hwpx' ? SOURCE_TEXT.hangul[r.file] : SOURCE_TEXT.doc[r.file];
}
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** post_sources.input 에서 자료 기록 읽기(없거나 모양이 다르면 null). lost = 새로 고침으로 원문을 잃은 기록 */
export function readExtractRecord(input: unknown): (ExtractRecord & { lost?: boolean }) | null {
  const e = rec(rec(input).extract);
  if (e.lost === true)
    return {
      v: 1,
      source: 'memo',
      text: '',
      run_id: null,
      facts: [],
      omitted: [],
      lost: true,
    };
  if (e.v !== 1 || !KINDS.includes(e.source as SourceKind)) return null;
  const facts = (Array.isArray(e.facts) ? e.facts : [])
    .map((f) => ({
      label: str(rec(f).label),
      value: str(rec(f).value),
      quote: str(rec(f).quote),
    }))
    .filter((f) => f.quote.trim());
  return {
    v: 1,
    source: e.source as SourceKind,
    // 한글 · 텍스트 · 여러 문서 · 긴 메모 표시는 글자 길(docx)일 때만 믿는다
    ...(e.source === 'docx' && FORMATS.includes(e.file as DocFormat) ? { file: e.file as DocFormat } : {}),
    text: str(e.text),
    run_id: typeof e.run_id === 'number' ? e.run_id : null,
    facts,
    omitted: (Array.isArray(e.omitted) ? e.omitted : []).filter((x): x is string => typeof x === 'string'),
  };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 원문에서 자료 글자 자리(빈칸 덩어리는 아무 빈칸 1개 이상). 없으면 null */
export function findQuote(text: string, quote: string, from = 0): { start: number; end: number } | null {
  const words = quote.normalize('NFC').trim().split(/\s+/u).filter(Boolean);
  if (!words.length || !text) return null;
  const re = new RegExp(words.map(esc).join('\\s+'), 'gu');
  re.lastIndex = from;
  const m = re.exec(text.normalize('NFC'));
  return m ? { start: m.index, end: m.index + m[0].length } : null;
}

export interface Span {
  start: number;
  end: number;
  /** 이 자리를 가리키는 사실 조각 번호들 */
  facts: number[];
}

/** 사실 조각마다 자리를 찾아 겹치지 않는 조각들로(앞에서부터). found[i] = i 번째 조각이 든 span 번호(없으면 -1) */
export function quoteSpans(text: string, facts: readonly Pick<ExtractFact, 'quote'>[]): { spans: Span[]; found: number[] } {
  const raw = facts.map((f, i) => ({ i, at: findQuote(text, f.quote) }));
  const spans: Span[] = [];
  const found = facts.map(() => -1);
  for (const r of raw.filter((x) => x.at).sort((a, b) => a.at!.start - b.at!.start || b.at!.end - a.at!.end)) {
    const at = r.at!;
    const last = spans[spans.length - 1];
    if (last && at.start < last.end) {
      // 겹치면 앞 자리에 넣고 넓힌다
      last.end = Math.max(last.end, at.end);
      last.facts.push(r.i);
      found[r.i] = spans.length - 1;
      continue;
    }
    spans.push({ start: at.start, end: at.end, facts: [r.i] });
    found[r.i] = spans.length - 1;
  }
  return { spans, found };
}

export interface SourceViewOptions {
  /** 원문 상자 높이를 줄인다(③ 확인 화면 — 접기 안) */
  compact?: boolean;
  /** 화면 안 제목 단계 */
  headingLevel?: 'h2' | 'h3';
}

export interface SourceView {
  el: HTMLElement;
  /** i 번째 사실 조각 자리로(찾지 못하면 false) */
  jump(i: number): boolean;
  /** 자료 글자(quote)로 그 자리로 — ③ 확인 화면의 "자료의 어디서" */
  jumpQuote(quote: string): boolean;
}

/** 원문 + 사실 조각 목록 */
export function sourceView(r: ExtractRecord & { lost?: boolean }, o: SourceViewOptions = {}): SourceView {
  const titleId = uid('src');
  const el = h('section', {
    class: `adm-srcview${o.compact ? ' adm-srcview--compact' : ''}`,
    'aria-labelledby': titleId,
    'data-source-view': r.source,
  });
  el.append(h(o.headingLevel ?? 'h2', { class: 'adm-h2', id: titleId }, SOURCE_TEXT.title));
  if (r.lost) {
    el.append(h('p', { class: 'adm-help', 'data-source-lost': '' }, SOURCE_TEXT.lost));
    return { el, jump: () => false, jumpQuote: () => false };
  }
  // 원문 글자는 NFC 로 맞춘다 — 자리 찾기(findQuote, NFC)와 잘라 보이기가 같은 글자 위치를 쓰게(NFD 입력 대비)
  const text = r.text.normalize('NFC');
  el.append(h('p', { class: 'adm-help', 'data-source-kind': r.file ?? r.source }, `${sourceLabel(r)}${text ? ` · ${SOURCE_TEXT.chars([...text].length)}` : ''}`));

  const { spans, found } = quoteSpans(text, r.facts);
  const marks: HTMLElement[] = [];
  let box: HTMLElement | null = null;
  if (text) {
    const nodes: (Node | string)[] = [];
    let at = 0;
    spans.forEach((s, n) => {
      if (s.start > at) nodes.push(text.slice(at, s.start));
      const m = h(
        'mark',
        {
          class: 'adm-srcview__mark',
          tabindex: -1,
          'data-source-mark': String(n),
        },
        text.slice(s.start, s.end),
      );
      marks.push(m);
      nodes.push(m);
      at = s.end;
    });
    if (at < text.length) nodes.push(text.slice(at));
    box = h('div', {
      class: 'adm-srcview__text',
      tabindex: 0,
      role: 'region',
      'aria-label': SOURCE_TEXT.box,
      'data-source-text': '',
    });
    box.append(...nodes);
  } else {
    el.append(h('p', { class: 'adm-help', 'data-source-notext': '' }, SOURCE_TEXT.noText));
  }

  const show = (n: number): boolean => {
    const m = marks[n];
    if (!m || !box) return false;
    for (const x of marks) x.removeAttribute('data-active');
    m.setAttribute('data-active', '');
    // 원문 상자 안에서 옮긴다(상자는 position: relative — mark.offsetTop 이 상자 기준). 상자가 화면 밖이면 상자를 보이게
    box.scrollTop = Math.max(0, m.offsetTop - box.clientHeight / 3);
    const r = box.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) box.scrollIntoView({ block: 'nearest' });
    m.focus({ preventScroll: true });
    return true;
  };
  const jump = (i: number) => show(found[i] ?? -1);
  const jumpQuote = (quote: string): boolean => {
    const i = r.facts.findIndex((f) => f.quote === quote);
    if (i >= 0) return jump(i);
    const at = findQuote(text, quote);
    if (!at) return false;
    const n = spans.findIndex((s) => s.start <= at.start && s.end >= at.end);
    return show(n);
  };

  const list = h('ul', {
    class: 'adm-srcview__facts',
    'data-source-facts': String(r.facts.length),
  });
  r.facts.forEach((f, i) => {
    const ok = found[i] >= 0;
    list.append(
      h(
        'li',
        {},
        ok
          ? h(
              'button',
              {
                type: 'button',
                class: 'adm-srcview__fact',
                'data-source-fact': String(i),
                onclick: () => void jump(i),
              },
              h('span', { class: 'adm-srcview__label' }, f.label),
              ` ${f.value}`,
            )
          : h(
              'p',
              {
                class: 'adm-srcview__fact adm-srcview__fact--off',
                'data-source-fact-missing': String(i),
              },
              h('span', { class: 'adm-srcview__label' }, f.label),
              ` ${f.value}`,
              h('span', { class: 'adm-srcview__q' }, text ? ` — ${SOURCE_TEXT.notFound}` : ` — 자료: "${f.quote}"`),
            ),
      ),
    );
  });
  const factsTitle = h('p', { class: 'adm-progress__t' }, r.facts.length ? (text ? SOURCE_TEXT.factsTitle : SOURCE_TEXT.factsTitleNoText) : SOURCE_TEXT.none);
  // 조각이 많으면 접어 둔다(원문 상자 · 원문 자리 옮기기는 그대로 — 원장님 확인 화면도 같은 조각)
  if (factsFolded(r.facts.length)) {
    el.append(
      h(
        'details',
        { class: 'adm-fold', 'data-source-facts-fold': String(r.facts.length) },
        h('summary', {}, SOURCE_TEXT.factsMore(r.facts.length)),
        h('div', { class: 'adm-fold__body' }, factsTitle, list),
      ),
    );
  } else el.append(factsTitle, list);
  if (box) el.append(box);
  return { el, jump, jumpQuote };
}
