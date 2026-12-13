/**
 * "AI 가 쓴 이름 · 값 확인" 상자(입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-F) — 글 만들기의 만들기 걸음(AI 결과 아래) · 미리보기 걸음(옆 칸) · 공개 걸음([공개] 직전)이 같은 상자를 쓴다.
 *
 * - 자료: 화면 재검사 결과의 allowed(../ai-write.ts readResponse — 서버와 같은 allowTerms · 일반어 규칙). 입력과 맞대어 허용한 낱말을 출처(입력 칸)별로 묶어 보인다.
 * - 참고 자료에서만 찾은 낱말(fromReference)은 노란 표시(!)와 "참고 자료에만 있음" 안내. 노란 표시가 있으면 [공개] 전에 확인 칸을 눌러야 한다(화면 확인 — 저장하지 않음).
 * - [문장에서 찾기]: 미리보기 iframe(같은 사이트의 방문자 글 화면) 안 제목 · 요약 · 본문에서 그 낱말에 밑줄을 친다. 표시만 — 글 · 저장 값에 닿지 않는다(다시 그리면 사라짐).
 * - 날짜 · 시간은 AI 가 쓰지 않는다는 고정 한 줄(일정 표가 보여 준다).
 * 이 모듈은 검사 모듈(../ai-guard.ts)을 import 하지 않는다(모양은 ./ai-sources.ts AllowedItem).
 * data-ai-allowed="make|preview|request" · data-allowed-row · data-allowed-yellow · data-allowed-find · data-allowed-confirm 로 시험한다(__tests__/admission-write.e2e.mjs).
 */
import type { AllowedItem } from './ai-sources.ts';
import { h, uid } from './dom.ts';

export const ALLOWED_TEXT = {
  title: 'AI 가 쓴 이름 · 값 확인',
  help: 'AI 가 넣은 칸 · 메모 · 참고 자료에서 가져다 쓴 이름입니다. 문장의 내용이 맞는지는 직접 읽어 확인해 주세요.',
  none: 'AI 가 넣은 칸에서 가져다 쓴 학교 · 전형 이름이 없습니다.',
  from: (source: string) => `입력: ${source}`,
  generic: '일반 낱말(학교 종류 이름 — 입력 없이 씀)',
  refOnly: '참고 자료에만 있음 — 표 · 칸에 없는 값입니다. 맞는지 확인해 주세요.',
  yellowSr: '확인 필요: ',
  okSr: '입력에 있음: ',
  dates: '날짜 · 시간은 AI 가 쓰지 않고 일정 표가 보여 줍니다.',
  find: '문장에서 찾기',
  found: (n: number) => (n ? `미리보기 문장에서 ${n}곳에 밑줄을 쳤습니다.` : '미리보기 문장에서 찾지 못했습니다. 문장을 고쳤으면 그 낱말이 빠졌을 수 있습니다.'),
  notReady: '미리보기를 그리는 중입니다. 잠시 뒤 다시 눌러 주세요.',
  confirm: '노란 표시 값이 맞는지 확인했습니다',
  confirmHelp: '노란 표시가 있으면 이 칸을 눌러야 공개됩니다. 화면에서만 확인하고 저장하지 않습니다.',
  confirmFirst: '노란 표시(참고 자료에만 있는 값)가 맞는지 확인한 뒤 "노란 표시 값이 맞는지 확인했습니다" 칸을 눌러 주세요.',
} as const;

/** 일반어 목록 출처 이름(../ai-guard.ts 의 일반어 허용 source) */
export const GENERIC_SOURCE = '일반어';

export interface AllowedGroup {
  /** 출처 이름("대상 학교 1번째" · "참고 자료" · "일반어") */
  source: string;
  /** 그 출처에서 허용한 낱말(조사 뗀 꼴, 겹침 없이 나온 차례) */
  tokens: string[];
  /** 참고 자료에서만 찾음(노란 표시) */
  yellow: boolean;
  generic: boolean;
}

/** 출처별 묶음: 입력 칸 출처(나온 차례) → 참고 자료에서만 찾은 것(노란 표시) → 일반어. 같은 출처 · 같은 낱말은 한 번만 */
export function allowedGroups(list: readonly AllowedItem[]): AllowedGroup[] {
  const map = new Map<string, AllowedGroup>();
  for (const a of list) {
    const generic = a.source === GENERIC_SOURCE;
    const key = `${a.fromReference ? 'ref' : generic ? 'gen' : 'in'}\n${a.source}`;
    const g = map.get(key) ?? { source: a.source, tokens: [], yellow: a.fromReference, generic };
    if (!g.tokens.includes(a.token)) g.tokens.push(a.token);
    map.set(key, g);
  }
  const all = [...map.values()];
  return [...all.filter((g) => !g.yellow && !g.generic), ...all.filter((g) => g.yellow), ...all.filter((g) => g.generic && !g.yellow)];
}

/** 노란 표시(참고 자료에서만 찾은 낱말)가 있나 — [공개] 전 확인 칸이 필요한가 */
export const needsRefConfirm = (list: readonly AllowedItem[] | null | undefined): boolean => Boolean(list?.some((a) => a.fromReference));

// ── [문장에서 찾기] ──────────────────────────────────────

const MARK_ATTR = 'data-adm-find';

/** 앞서 친 밑줄을 걷는다(글자는 그대로 둔다) */
export function clearMarks(doc: Document): void {
  for (const m of [...doc.querySelectorAll(`mark[${MARK_ATTR}]`)]) {
    const parent = m.parentNode;
    if (!parent) continue;
    parent.replaceChild(doc.createTextNode(m.textContent ?? ''), m);
    parent.normalize();
  }
}

/**
 * 방문자 글 화면(미리보기 iframe 문서)의 제목 · 요약 · 본문에서 낱말에 밑줄. 긴 낱말부터 찾아 겹치지 않게. 노란 표시 낱말은 옅은 금색 바탕.
 * 글자 노드만 나눠 mark 로 감싼다(innerHTML 을 쓰지 않음). 친 곳 수를 돌려준다.
 */
export function markInDoc(doc: Document, tokens: readonly { token: string; yellow: boolean }[]): number {
  clearMarks(doc);
  const list = [...new Map(tokens.filter((t) => t.token.trim() !== '').map((t) => [t.token, t])).values()].sort((a, b) => b.token.length - a.token.length);
  if (!list.length) return 0;
  const roots = [...doc.querySelectorAll<HTMLElement>('[data-f="title"], [data-f="summary"], [data-f="body"]')];
  let count = 0;
  for (const root of roots) {
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
    for (const node of nodes) {
      let rest: Text = node;
      for (;;) {
        const text = rest.data;
        let best: { at: number; t: (typeof list)[number] } | null = null;
        for (const t of list) {
          const at = text.indexOf(t.token);
          if (at >= 0 && (!best || at < best.at)) best = { at, t };
        }
        if (!best) break;
        const hit = rest.splitText(best.at);
        rest = hit.splitText(best.t.token.length);
        const mark = doc.createElement('mark');
        mark.setAttribute(MARK_ATTR, best.t.yellow ? 'yellow' : 'ok');
        // 방문자 화면 토큰 색(tokens.css)만 — 표시용, 저장하지 않음
        mark.style.cssText = `background:${best.t.yellow ? 'var(--c-gold-pale)' : 'transparent'};color:inherit;text-decoration:underline;text-decoration-thickness:3px;text-underline-offset:3px;text-decoration-color:var(--c-accent)`;
        hit.parentNode?.replaceChild(mark, hit);
        mark.append(hit);
        count += 1;
      }
    }
  }
  doc.querySelector(`mark[${MARK_ATTR}]`)?.scrollIntoView({ block: 'center' });
  return count;
}

// ── 상자 ────────────────────────────────────────────────

export function aiAllowedBox(o: {
  allowed: readonly AllowedItem[];
  where: 'make' | 'preview' | 'request';
  /** 제목 단계(결과 칸 안이면 3) */
  level?: 2 | 3;
  /** 미리보기 iframe(있으면 [문장에서 찾기]) */
  frame?: () => HTMLIFrameElement | null;
  /** [공개] 전 확인 칸(노란 표시가 있을 때만 그린다) */
  confirm?: { checked: boolean; onChange: (checked: boolean) => void };
}): HTMLElement {
  const titleId = uid('allowed');
  const groups = allowedGroups(o.allowed);
  const yellow = needsRefConfirm(o.allowed);
  const box = h('section', { class: 'adm-section adm-allowed', 'aria-labelledby': titleId, 'data-ai-allowed': o.where, 'data-allowed-yellow-count': String(groups.filter((g) => g.yellow).length) });
  box.append(h(o.level === 3 ? 'h3' : 'h2', { class: 'adm-h2', id: titleId }, ALLOWED_TEXT.title));
  box.append(h('p', { class: 'adm-help' }, groups.length ? ALLOWED_TEXT.help : ALLOWED_TEXT.none));
  if (groups.length) {
    box.append(
      h(
        'ul',
        { class: 'adm-allowed__list' },
        groups.map((g) =>
          h(
            'li',
            { class: `adm-allowed__row${g.yellow ? ' adm-allowed__row--yellow' : ''}`, 'data-allowed-row': g.source, ...(g.yellow ? { 'data-allowed-yellow': '' } : {}) },
            h('span', { class: 'adm-allowed__ic', 'aria-hidden': 'true' }, g.yellow ? '!' : '✓'),
            h(
              'div',
              {},
              h('p', { class: 'adm-allowed__t' }, h('span', { class: 'sr-only' }, g.yellow ? ALLOWED_TEXT.yellowSr : ALLOWED_TEXT.okSr), g.tokens.join(' · ')),
              h('p', { class: 'adm-help' }, g.yellow ? ALLOWED_TEXT.refOnly : g.generic ? ALLOWED_TEXT.generic : ALLOWED_TEXT.from(g.source)),
            ),
          ),
        ),
      ),
    );
  }
  box.append(h('p', { class: 'adm-help', 'data-allowed-dates': '' }, ALLOWED_TEXT.dates));
  if (o.frame && groups.length) {
    const say = h('p', { class: 'adm-help', 'aria-live': 'polite', 'data-allowed-say': '' });
    const tokens = groups.flatMap((g) => g.tokens.map((token) => ({ token, yellow: g.yellow })));
    box.append(
      h(
        'button',
        {
          type: 'button',
          class: 'adm-btn adm-btn--small',
          'data-allowed-find': '',
          onclick: () => {
            const frame = o.frame?.() ?? null;
            let doc: Document | null = null;
            try {
              doc = frame?.dataset.previewState === 'ready' ? (frame.contentDocument ?? null) : null;
            } catch {
              doc = null;
            }
            if (!doc) {
              say.textContent = ALLOWED_TEXT.notReady;
              return;
            }
            const n = markInDoc(doc, tokens);
            say.textContent = ALLOWED_TEXT.found(n);
            say.dataset.allowedFound = String(n);
          },
        },
        ALLOWED_TEXT.find,
      ),
      say,
    );
  }
  if (o.confirm && yellow) {
    const id = uid('allowed-ok');
    const check = h('input', { id, type: 'checkbox', class: 'adm-check__box', checked: o.confirm.checked, 'data-allowed-confirm': '', 'aria-describedby': `${id}-help` });
    const set = o.confirm.onChange;
    check.addEventListener('change', () => set(check.checked));
    box.append(
      h(
        'div',
        { class: 'adm-field adm-field--consent', 'data-allowed-confirm-box': '' },
        h('label', { class: 'adm-check', for: id }, check, ALLOWED_TEXT.confirm),
        h('p', { class: 'adm-help', id: `${id}-help` }, ALLOWED_TEXT.confirmHelp),
      ),
    );
  }
  return box;
}
