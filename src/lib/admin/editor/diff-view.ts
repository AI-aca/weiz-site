/**
 * 칸 하나의 두 값을 나란히 보이는 부품(수정 요청의 "바뀐 곳" — screens/edit-requests.ts 에서 옮김).
 * 글쓰기 화면(screens/posts.ts · write.ts)의 "이 기기에 남은 글"이 서버 글과 다를 때도 같은 부품으로 보인다(E-1).
 */
import { formatDateTime, h } from '../dom';
import { lineMarks, type DiffRow } from '../edit-request';
import { toFiles, toImages } from '../../posts';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const KIND: Record<string, string> = { briefing: '설명회', meeting: '간담회', other: '그 밖의 행사' };

// ── 칸 하나의 전 · 후 ─────────────────────────────────

export interface DiffTags {
  /** 왼쪽 · 오른쪽 이름(수정 요청: 지금 · 바꾼 뒤) */
  sides: readonly [string, string];
  /** 틀 내용(표 · 목록)이 다를 때 보이는 말(수정 요청 쪽은 옮기기 전 문구 그대로 — PR #266 채점 권고 6) */
  templateNote: string;
}
export const REQUEST_TAGS: DiffTags = { sides: ['지금', '바꾼 뒤'], templateNote: '표 · 목록 내용이 바뀌었습니다. [바꾼 뒤 미리보기]로 확인하세요.' };

/** 칸 하나의 두 값을 나란히(수정 요청 확인 화면 — 글쓰기 화면의 "이 기기에 남은 글"도 같은 부품, E-1) */
export function diffBlock(d: DiffRow, tags: DiffTags = REQUEST_TAGS): HTMLElement {
  const side = (which: 'before' | 'after', label: string, content: HTMLElement) =>
    h('div', { class: 'adm-diff__side', 'data-side': which }, h('p', { class: 'adm-diff__tag' }, label), content);
  const [b, a] = d.kind === 'long' ? longPair(str(d.before), str(d.after)) : [valueView(d, d.before, tags), valueView(d, d.after, tags)];
  return h(
    'section',
    { class: 'adm-diff__row', 'data-diff': d.key },
    h('h3', { class: 'adm-diff__label' }, d.label),
    h('div', { class: 'adm-diff__pair' }, side('before', tags.sides[0], b), side('after', tags.sides[1], a)),
  );
}

const EMPTY = '(비어 있음)';

function valueView(d: DiffRow, v: unknown, tags: DiffTags): HTMLElement {
  switch (d.kind) {
    case 'bool':
      return h('p', {}, v === true ? '예' : '아니요');
    case 'datetime':
      return h('p', {}, typeof v === 'string' && v ? formatDateTime(v) : EMPTY);
    case 'list':
      return h('p', {}, Array.isArray(v) && v.length ? v.join(', ') : '제한 없음');
    case 'cover':
      return typeof v === 'string' && v ? h('img', { class: 'adm-diff__img', src: v, alt: '대표 이미지', width: 120, height: 90, loading: 'lazy' }) : h('p', {}, EMPTY);
    case 'images': {
      const imgs = toImages(v);
      if (!imgs.length) return h('p', {}, '사진 없음');
      return h(
        'div',
        {},
        h('p', { class: 'adm-help' }, `사진 ${imgs.length}장`),
        h('ul', { class: 'adm-diff__imgs' }, imgs.map((i) => h('li', {}, h('img', { class: 'adm-diff__img', src: i.thumb || i.url, alt: i.alt || '사진', width: 96, height: 72, loading: 'lazy' })))),
      );
    }
    case 'files': {
      const files = toFiles(v);
      return files.length ? h('ul', { class: 'adm-diff__files' }, files.map((f) => h('li', {}, f.name))) : h('p', {}, '첨부 없음');
    }
    case 'template': {
      const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
      const topics = o && Array.isArray(o.topics) ? o.topics.filter((x): x is string => typeof x === 'string') : null;
      if (topics) return topics.length ? h('ul', { class: 'adm-diff__files' }, topics.map((t) => h('li', {}, t))) : h('p', {}, EMPTY);
      return h('p', {}, o ? tags.templateNote : EMPTY);
    }
    default: {
      if (d.key === 'event.kind' && typeof v === 'string') return h('p', {}, KIND[v] ?? v);
      if (d.key === 'event.capacity') return h('p', {}, v === null || v === '' || v === undefined ? '정원 없음' : `${v}명`);
      const t = v === null || v === undefined ? '' : String(v);
      return h('p', { class: 'adm-diff__text' }, t || EMPTY);
    }
  }
}

/** 본문: 줄마다, 지금 쪽에서 빠진 줄 · 바꾼 뒤 쪽에 새로 든 줄을 표시(글자로도 "빠짐 · 새로" — 색만으로 알리지 않는다) */
function longPair(before: string, after: string): [HTMLElement, HTMLElement] {
  const m = lineMarks(before, after);
  const box = (lines: { text: string; mark: boolean }[], mark: string, cls: string) =>
    h(
      'div',
      { class: 'adm-diff__long' },
      lines.map((l) =>
        h('p', { class: `adm-diff__line${l.mark ? ` ${cls}` : ''}`, ...(l.mark ? { 'data-mark': mark } : {}) }, l.mark ? h('span', { class: 'sr-only' }, `${mark}: `) : null, l.text || ' '),
      ),
    );
  return [
    before ? box(m.before.map((l) => ({ text: l.text, mark: l.gone })), '빠짐', 'adm-diff__line--gone') : h('p', {}, EMPTY),
    after ? box(m.after.map((l) => ({ text: l.text, mark: l.added })), '새로', 'adm-diff__line--added') : h('p', {}, EMPTY),
  ];
}

/** 글쓰기 화면 "이 기기에 남은 글"이 서버 글과 다를 때(E-1) */
export const KEPT_TAGS = {
  sides: ['지금 서버', '내 글(이 기기)'],
  templateNote: '표 · 목록 내용이 다릅니다. [미리보기]로 확인하세요.',
  newer: '이 기기에 보관한 뒤 다른 사람(또는 다른 기기)이 서버의 글을 고쳤습니다. 아래에서 다른 곳을 보고 고르세요. 내 글로 이어 쓰고 저장하면 서버 내용을 덮어씁니다.',
  head: '서버 글과 다른 곳',
  same: '내용은 서버 글과 같습니다(고친 시각만 다릅니다).',
  useMine: '내 글로 이어 쓰기',
  useServer: '서버 글로 열기(내 글 버리기)',
} as const satisfies DiffTags & Record<string, unknown>;

/** 남은 글 · 서버 글의 다른 칸 목록(칸 이름 + 지금 서버 / 내 글) */
export function keptDiff(rows: readonly DiffRow[], extra: DiffRow | null = null): HTMLElement {
  const all = extra ? [extra, ...rows] : [...rows];
  return h(
    'div',
    { class: 'adm-diff', 'data-kept-diff': '' },
    h('h2', { class: 'adm-diff__head' }, `${KEPT_TAGS.head} ${all.length}곳`),
    all.length ? all.map((r) => diffBlock(r, KEPT_TAGS)) : h('p', { class: 'adm-help' }, KEPT_TAGS.same),
  );
}
