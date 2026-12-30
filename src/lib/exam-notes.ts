/**
 * 글 화면 HTML 에서 문항 메모 자리만 교재 단계 이름을 빈칸으로 바꾼다(content-rules.ts blankCourseLevel, 총괄 결정 2026-12-29).
 * 공개 버튼(admin/publish-check.ts)과 빌드 결과 검사(scripts/check/rules.mjs)가 이 함수 하나를 함께 쓴다 — 둘의 판정이 갈리지 않게.
 * 자리: "눈여겨볼 문항" 소제목 아래 "번호 이름 · …" 소제목(또는 같은 글 문항표의 번호와 같은 소제목) 바로 뒤에 이어지는 문단, 접는 문항표(post-qtable)의 다섯째 칸. 글자 자리는 그대로다.
 */
import { blankCourseLevel, findBanned, NOTABLE_HEADING, NOTE_HEADING_RE, type BannedHit } from './content-rules.ts';
import { bodyToHtml } from './post-body.ts';

export function blankExamNotesHtml(html: string): string {
  // 숫자 없는 번호("서답형")만 있는 소제목은 보통 소제목과 모양이 같아, 문항표에 그 번호가 있을 때만 메모 자리로 본다
  const numbers = new Set([...html.matchAll(/<table class="post-qtable[" ][\s\S]*?<\/table>/g)].flatMap(([t]) => [...t.matchAll(/<th scope="row"[^>]*>([^<]*)<\/th>/g)].map((m) => m[1])));
  return html
    .split(/(?=<h2[\s>])/)
    .map((part) =>
      part.startsWith(`<h2>${NOTABLE_HEADING}</h2>`)
        ? part.replace(/<h3>([^<]*)<\/h3>((?:\s*<p>[\s\S]*?<\/p>)+)/g, (all: string, head: string, note: string) => (NOTE_HEADING_RE.test(head) || numbers.has(head) ? all.slice(0, all.length - note.length) + blankCourseLevel(note) : all))
        : part,
    )
    .join('')
    .replace(/<table class="post-qtable[" ][\s\S]*?<\/table>/g, (table) =>
      table.replace(/(<tr role="row"><th scope="row"[^>]*>[^<]*<\/th>(?:<td role="cell">[^<]*<\/td>){3}<td role="cell">)([^<]*)/g, (_all, before: string, note: string) => before + blankCourseLevel(note)),
    );
}

/** 예외 낱말이 있던 자리마다 빈칸이 됐는가(앞에서부터) */
function spots(before: string, after: string): boolean[] {
  const all: boolean[] = [];
  const blank = blankCourseLevel(before);
  for (let i = 0; i < before.length; i += 1) {
    if (before[i] === blank[i] || (i > 0 && before[i - 1] !== blank[i - 1])) continue;
    all.push(after[i] !== before[i]);
  }
  return all;
}

/**
 * 글 본문(마크다운)의 금지 문구. 본문을 글 화면 HTML 로 그려 보고, 메모 자리에 놓인 교재 단계 이름만 뺀다.
 * 본문과 HTML 에서 그 낱말의 수가 다르면(자리를 짝지을 수 없으면) 하나도 빼지 않는다.
 */
export function findBannedInBody(body: string): BannedHit[] {
  const hits = findBanned(body);
  if (hits.length === 0) return hits;
  const blank = blankCourseLevel(body);
  if (blank === body) return hits;
  const html = bodyToHtml(body).body;
  const inHtml = spots(html, blankExamNotesHtml(html));
  const inBody = spots(body, blank).length;
  if (inHtml.length !== inBody) return hits;
  let n = -1;
  return hits.filter((h) => {
    const course = blank[h.index] !== body[h.index];
    if (course) n += 1;
    return !course || !inHtml[n];
  });
}
