/**
 * 글 목록 찾기(운영 점검 1차 Item 166 가-9) — PostList.astro 가 찾는 말(?q=)이 있거나 [찾기]를 누를 때만 동적으로 받는다(첫 화면 JS 밖).
 *
 * - 자료: 빌드 때 만든 찾기 파일(/post-find/<목록>.json, src/lib/post-find.ts)을 처음 찾을 때 한 번 받는다(DB 요청 없음).
 *   빌드 뒤 새로 읽은 글(목록이 최신으로 다시 읽은 줄)도 함께 찾는다. 분류 · 공지 종류 칩을 골랐으면 그 안에서만.
 * - 파일을 못 받으면 지금 화면에 있는 카드에서만 찾고, 그 사실을 한 줄로 알린다. 파일 요청은 FIND_TIMEOUT_MS 가 지나면 끊는다
 *   (회선이 답 없이 매달려도 "찾는 중…"에 머물지 않게 — PR #255 채점 권고 1). 다음에 찾을 때 다시 받는다.
 * - 결과는 같은 카드(fillCard)로 20개씩 그리고 [더 보기]는 화면에서 20개씩. 건수는 건수 줄(role=status)이 읽어 준다. 0건이면 빈 상자에 안내.
 */
import type { PostEvent } from '../../lib/post-event';
import type { PostSummary } from '../../lib/posts';
import type { Scope } from '../../lib/posts-data';
import { FIND_TEXT, findIndexPath, findText, inFilter, matchesQuery, readFindEntries, type FindEntry } from '../../lib/post-find';
import { fillCard } from './client';
import { PAGE_SIZE } from './page-size';

/** 찾기 파일 요청 시간 제한(밀리초). 넘으면 화면 카드에서만 찾고 부분 알림 */
export const FIND_TIMEOUT_MS = 8_000;

export interface FindHost {
  root: HTMLElement;
  list: HTMLElement;
  status: HTMLElement;
  more: HTMLButtonElement;
  found: HTMLElement;
  foundText: HTMLElement;
  note: HTMLElement;
  scope: Scope;
  built: ReadonlySet<number>;
  category: string | null;
  kind: string | null;
  /** 찾기 전 화면에 있던 카드(분류 · 종류로 거른 뒤) — 파일을 못 받았을 때 찾는 곳 */
  shown: () => readonly HTMLElement[];
  /** 목록이 최신으로 다시 읽은 줄(빌드 뒤 새 글 포함) */
  fresh: () => ReadonlyMap<number, { post: PostSummary; event: PostEvent | null }>;
}

interface Item {
  text: string;
  make: () => HTMLElement;
}

export interface Finder {
  run(q: string): Promise<void>;
  more(): void;
  clear(): void;
}

export function mountFind(host: FindHost): Finder {
  const { root, list, status, more, found, foundText, note, scope, built } = host;
  const markHub = Boolean(scope.withHub);
  let index: Promise<FindEntry[] | null> | null = null;
  let seq = 0;
  let matches: Item[] = [];
  let shownCount = PAGE_SIZE;

  const loadIndex = () => {
    if (index) return index;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), FIND_TIMEOUT_MS);
    return (index = fetch(findIndexPath(scope), { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((raw: unknown) => readFindEntries(raw, scope.type))
      .catch(() => {
        // 다음에 다시 시도할 수 있게(회선이 잠깐 끊긴 경우 · 시간 초과)
        index = null;
        return null;
      })
      .finally(() => clearTimeout(timer)));
  };

  function draw(): void {
    list.replaceChildren(...matches.slice(0, shownCount).map((m) => m.make()));
    more.hidden = matches.length <= shownCount;
  }

  return {
    async run(q: string): Promise<void> {
      const my = ++seq;
      found.hidden = false;
      foundText.textContent = FIND_TEXT.searching;
      list.setAttribute('aria-busy', 'true');
      const entries = await loadIndex();
      if (my !== seq) return;
      list.removeAttribute('aria-busy');
      const fresh = host.fresh();
      const pool: Item[] = [];
      if (entries) {
        const ids = new Set(entries.map((e) => e.id));
        // 빌드 뒤 새로 발행된 글(찾기 파일에 없음)을 앞에, 나머지는 파일 차례(상단 고정 먼저 · 최신순)
        for (const { post, event } of fresh.values()) {
          if (ids.has(post.id)) continue;
          pool.push({ text: findText({ ...post, template: post.template ?? null, ev: event }), make: () => fillCard(root, post, built, false, markHub, event) });
        }
        for (const e of entries) {
          const f = fresh.get(e.id);
          if (f) {
            pool.push({ text: findText({ ...f.post, template: f.post.template ?? null, face: e.face, table: e.table, ev: f.event }), make: () => fillCard(root, f.post, built, false, markHub, f.event) });
            continue;
          }
          if (!inFilter(e, host.category, host.kind)) continue;
          pool.push({ text: findText(e), make: () => fillCard(root, e, built, false, markHub, e.ev ?? null) });
        }
      } else {
        // 파일을 못 받음: 지금 화면에 있던 카드에서만
        for (const el of host.shown()) pool.push({ text: el.textContent ?? '', make: () => el });
      }
      matches = pool.filter((m) => matchesQuery(m.text, q));
      shownCount = PAGE_SIZE;
      draw();
      note.hidden = entries !== null;
      foundText.textContent = FIND_TEXT.found(q, matches.length);
      status.textContent = matches.length ? '' : FIND_TEXT.none(q);
      status.hidden = matches.length > 0;
    },
    more(): void {
      shownCount += PAGE_SIZE;
      draw();
    },
    clear(): void {
      seq += 1;
      matches = [];
      found.hidden = true;
      foundText.textContent = '';
      note.hidden = true;
      list.removeAttribute('aria-busy');
    },
  };
}
