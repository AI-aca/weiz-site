/**
 * 내신 우수자 "직접 쓰기"의 명단 넣는 칸(관리자 점검 1219 X1). 센터 이야기 글쓰기 화면(screens/posts.ts)에서 분류가 내신 우수자일 때 보인다.
 *
 * - 줄마다 이름 · 학교 · 학년 · 과목 · 점수, [줄 더하기] · 줄마다 [빼기], 엑셀에서 복사한 줄(탭으로 나뉜 칸)을 붙여넣으면 줄로 들어간다.
 * - 이름은 넣는 순간(칸을 떠날 때 · 붙여넣을 때) 가린 꼴(김O현)로 바꿔 보인다 — 실명은 칸 · 본문 · 이 기기 보관 어디에도 남기지 않는다.
 *   가림 규칙은 W-HUB 에서 받는 명단과 같다(maskRosterName — roster-rules.ts 머리말의 W-HUB maskName, 판정은 isMaskedName).
 * - 90점 미만 · 0~100 숫자가 아닌 점수 · 빈 이름 줄은 본문에 넣지 않고 그 줄 아래에 까닭을 보인다.
 * - 본문에는 지금 명단 문법 그대로 쓴다(post-body.ts "::: 명단: 제목" + 4칸 표 이름 · 학교 · 학년 · 점수 + ":::") — 방문자 화면 · 카드가 그대로 그린다.
 *   명단 블록은 4칸까지라 과목은 칸이 아니라 묶음 제목으로 둔다(정한 값: 과목마다 "::: 명단: 수학 · 3명", 과목이 비면 "명단 · n명").
 *   묶음 안 줄은 W-HUB 와 같이 학교 가나다순(같은 학교는 넣은 순서), 모두 40명 이하이면 펼친 명단(W-HUB HONORS_LIST_OPEN_MAX 와 같은 값).
 * - 칸을 고칠 때마다 본문의 명단 블록을 모두 새로 쓴다(블록 밖 글은 그대로). 열 때는 본문의 명단 블록을 줄로 읽어 온다.
 * data-roster-panel · data-roster-row · data-roster-field · data-roster-add · data-roster-drop · data-roster-error · data-roster-status 로 시험한다.
 */
import { inlineText, parseBody } from '../../post-body.ts';
import { ROSTER_SCORE_MIN, isMaskedName, scoreBelowMin, scoreNotNumber } from '../../roster-rules.ts';
import { h, uid } from '../dom.ts';

export interface RosterRow {
  name: string;
  school: string;
  grade: string;
  subject: string;
  score: string;
}

export const ROSTER_KEYS = ['name', 'school', 'grade', 'subject', 'score'] as const;
export const ROSTER_LABEL: Record<keyof RosterRow, string> = { name: '이름', school: '학교', grade: '학년', subject: '과목', score: '점수' };
/** 펼친 명단으로 둘 사람 수 위 끝(W-HUB whub-ingest config.ts HONORS_LIST_OPEN_MAX 와 같은 값) */
export const ROSTER_OPEN_MAX = 40;
/** 과목이 빈 줄의 묶음 제목 */
export const ROSTER_NO_SUBJECT = '명단';

export const ROSTER_TEXT = {
  legend: '명단',
  help: `줄마다 이름 · 학교 · 학년 · 과목 · 점수를 넣습니다. 이름은 넣는 순간 가린 꼴(예: 김O현)로 바뀌고 실명은 저장하지 않습니다. ${ROSTER_SCORE_MIN}점 이상만 넣을 수 있습니다. [줄 더하기]를 누르면 학교 · 학년 · 과목은 위 줄 값으로 채웁니다(다르면 고치세요).`,
  paste: '엑셀에서 이름 · 학교 · 학년 · 과목 · 점수 순서로 복사한 줄을 아무 칸에나 붙여넣으면 줄로 들어갑니다(첫 줄이 머리 줄이면 칸 이름을 보고 맞춥니다).',
  add: '줄 더하기',
  drop: '빼기',
  below: `${ROSTER_SCORE_MIN}점 미만 줄은 넣을 수 없습니다. 이 줄은 본문에 들어가지 않습니다.`,
  badScore: '점수 칸에는 0~100 숫자만 적습니다(예: 95.5). 이 줄은 본문에 들어가지 않습니다.',
  noName: '이름을 넣어 주세요. 이 줄은 본문에 들어가지 않습니다.',
  status: (n: number, skipped: number) => `본문에 명단 ${n}명을 넣었습니다.${skipped ? ` 넣지 못한 줄 ${skipped}개는 그 줄 아래 까닭을 보세요.` : ''}`,
  pasted: (n: number) => `붙여넣은 ${n}줄을 넣었습니다. 이름은 가린 꼴로 바꿨습니다.`,
  old: (n: number) => `본문에 점수 칸이 없는 옛 명단 ${n}개가 있습니다. 이 칸으로 옮기지 않고 본문에 그대로 둡니다(여기서 고쳐도 빠지지 않습니다). 고치려면 본문에서 고치세요.`,
} as const;

export const emptyRosterRow = (): RosterRow => ({ name: '', school: '', grade: '', subject: '', score: '' });

/**
 * 이름 가리기(W-HUB maskName 과 같은 규칙 — roster-rules.ts 머리말): 번호 꼬리 · 빈칸을 지운 뒤 글자 수로,
 * 한글만이면 1 · 2자 → 첫 글자 + O, 3자 이상 → 첫 글자 + O × (글자 수 − 2) + 끝 글자, 한글만이 아니면 첫 글자 + O × (글자 수 − 1).
 * 이미 가린 꼴이면 그대로.
 */
export function maskRosterName(raw: string): string {
  const n = raw.normalize('NFC').replace(/\d+$/, '').replace(/\s+/g, '');
  if (!n) return '';
  if (isMaskedName(n)) return n;
  const c = [...n];
  if (/^[가-힣]+$/.test(n)) return c.length <= 2 ? `${c[0]}O` : `${c[0]}${'O'.repeat(c.length - 2)}${c[c.length - 1]}`;
  return `${c[0]}${'O'.repeat(Math.max(1, c.length - 1))}`;
}

/** 줄 하나의 까닭(넣을 수 있으면 null) */
export function rosterRowError(r: RosterRow): string | null {
  if (!r.name.trim()) return ROSTER_TEXT.noName;
  if (scoreNotNumber(r.score)) return ROSTER_TEXT.badScore;
  if (scoreBelowMin(r.score) !== null) return ROSTER_TEXT.below;
  return null;
}

/**
 * 아직 넣지 않은 줄(이름 · 점수가 모두 빈 줄 — 까닭을 보이지 않고 본문에도 넣지 않는다). [줄 더하기]가 학교 · 학년 · 과목을 위 줄 값으로
 * 채운 줄도 이름 · 점수를 넣기 전에는 이 줄이다(관리자 고침 3차 2).
 */
export const blankRosterRow = (r: RosterRow): boolean => !r.name.trim() && !r.score.trim();

/** [줄 더하기]로 더하는 줄: 학교 · 학년 · 과목은 마지막으로 값이 있는 줄과 같게, 이름 · 점수는 빈 칸(관리자 고침 3차 2 — 권고 4) */
export function nextRosterRow(rows: readonly RosterRow[]): RosterRow {
  const prev = [...rows].reverse().find((r) => r.school.trim() || r.grade.trim() || r.subject.trim());
  return prev ? { ...emptyRosterRow(), school: prev.school, grade: prev.grade, subject: prev.subject } : emptyRosterRow();
}

const cell = (s: string) => s.trim().replace(/\|/g, '\\|').replace(/\s+/g, ' ');
const SCHOOL_ORDER = new Intl.Collator('ko');

/** 넣을 수 있는 줄 → 명단 블록 글(과목마다 한 묶음, 과목은 처음 나온 순서). 넣을 줄이 없으면 빈 글 */
export function rosterMarkdown(rows: readonly RosterRow[]): string {
  const ok = rows.filter((r) => !blankRosterRow(r) && rosterRowError(r) === null);
  if (!ok.length) return '';
  const open = ok.length <= ROSTER_OPEN_MAX;
  const groups = new Map<string, RosterRow[]>();
  for (const r of ok) {
    const key = r.subject.trim() || ROSTER_NO_SUBJECT;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.entries()]
    .map(([title, list]) => {
      const sorted = [...list].sort((a, b) => SCHOOL_ORDER.compare(a.school.trim(), b.school.trim()));
      const lines = ['| 이름 | 학교 | 학년 | 점수 |', '| --- | --- | --- | --- |', ...sorted.map((r) => `| ${cell(maskRosterName(r.name))} | ${cell(r.school)} | ${cell(r.grade)} | ${cell(r.score)} |`)];
      return [`::: 명단${open ? ' 펼침' : ''}: ${cell(title)} · ${list.length}명`, ...lines, ':::'].join('\n');
    })
    .join('\n\n');
}

const OPEN_LINE = /^:::\s*명단(\s+펼침)?\s*:/;
const CLOSE_LINE = /^:::$/;

/**
 * 명단 칸이 맡는 명단인가: 머리 칸에 "점수"가 있거나 4칸(이름 · 학교 · 학년 · 점수). 점수 칸이 없는 옛 3칸 명단은 맡지 않고
 * 본문에 그대로 둔다(칸으로 옮기면 점수가 빈 줄이 되어 고칠 때 빠진다 — PR #266 채점 권고 2).
 */
const managedHead = (head: readonly string[]): boolean => head.length === 4 || head.includes('점수');
const headCells = (line: string): string[] => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

/** 본문에서 명단 칸이 맡지 않는 옛 명단(점수 칸 없음) 묶음 수 */
export function oldRosterCount(body: string): number {
  return parseBody(body).blocks.filter((b) => b.t === 'roster' && !managedHead(b.table.head.map((x) => inlineText(x).trim()))).length;
}

/** 본문에서 명단 칸이 맡는 명단 블록(여는 줄 ~ 닫는 줄)을 빼고, 명단 글(md)을 맨 끝에 붙인다. 블록 밖 글 · 옛 3칸 명단은 그대로 */
export function replaceRosters(body: string, md: string): string {
  const lines = body.split('\n');
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (OPEN_LINE.test(lines[i].trim())) {
      let j = i + 1;
      while (j < lines.length && !CLOSE_LINE.test(lines[j].trim())) j += 1;
      const headLine = lines.slice(i + 1, j).find((l) => l.trim().startsWith('|'));
      if (j < lines.length && headLine && managedHead(headCells(headLine))) {
        i = j;
        continue;
      }
    }
    kept.push(lines[i]);
  }
  const rest = kept.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
  if (!md) return rest;
  return rest ? `${rest}\n\n${md}` : md;
}

/** 본문의 명단 블록 → 줄(묶음 제목의 " · n명"을 뗀 글이 과목. "명단"이면 빈 과목). 칸 자리는 머리 칸 이름으로 */
export function rostersFromBody(body: string): RosterRow[] {
  const out: RosterRow[] = [];
  for (const b of parseBody(body).blocks) {
    if (b.t !== 'roster') continue;
    if (!managedHead(b.table.head.map((x) => inlineText(x).trim()))) continue;
    const title = inlineText(b.title).replace(/\s*·\s*\d+\s*명\s*$/, '').trim();
    const head = b.table.head.map((x) => inlineText(x).trim());
    const at = (row: string[], name: string, fallback: number) => {
      const i = head.indexOf(name);
      return (i >= 0 ? row[i] : head.length === 4 ? row[fallback] : '') ?? '';
    };
    for (const r of b.table.rows) {
      const row = r.map((x) => inlineText(x).trim());
      out.push({ name: maskRosterName(at(row, '이름', 0)), school: at(row, '학교', 1), grade: at(row, '학년', 2), subject: title === ROSTER_NO_SUBJECT ? '' : title, score: at(row, '점수', 3) });
    }
  }
  return out;
}

const HEAD_KEY: Record<string, keyof RosterRow> = { 이름: 'name', 성명: 'name', 학생: 'name', 학교: 'school', 학년: 'grade', 과목: 'subject', 점수: 'score', 성적: 'score' };

/**
 * 엑셀에서 복사한 글(줄마다 탭으로 나뉜 칸) → 줄. 첫 줄이 머리 줄(칸 이름이 이름 · 학교 …)이면 그 차례로, 아니면 이름 · 학교 · 학년 · 과목 · 점수 차례.
 * 이름은 바로 가린다. 빈 줄은 뺀다. 탭이 없는 한 줄은 줄로 보지 않는다(null — 보통 붙여넣기).
 */
export function parseRosterPaste(text: string): RosterRow[] | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
  if (!lines.length || !lines.some((l) => l.includes('\t'))) return null;
  let order: (keyof RosterRow | null)[] = [...ROSTER_KEYS];
  const first = lines[0].split('\t').map((x) => x.trim());
  if (first.some((x) => HEAD_KEY[x])) {
    order = first.map((x) => HEAD_KEY[x] ?? null);
    lines.shift();
  }
  return lines.map((l) => {
    const r = emptyRosterRow();
    l.split('\t').forEach((v, i) => {
      const k = order[i];
      if (k) r[k] = v.trim();
    });
    r.name = maskRosterName(r.name);
    r.score = r.score.replace(/점$/, '').trim();
    return r;
  });
}

export interface RosterPanel {
  el: HTMLElement;
  /** 본문을 다시 읽어 줄을 그린다(분류를 내신 우수자로 바꿨을 때 등) */
  reload(): void;
}

/**
 * 명단 넣는 칸. getBody · setBody 로 본문 칸과 잇는다(setBody 뒤 부르는 쪽이 changed() — 자동 보관 · 명단 요약 줄).
 */
export function rosterPanel(opts: { getBody: () => string; setBody: (v: string) => void }): RosterPanel {
  let rows: RosterRow[] = [];
  const list = h('ol', { class: 'adm-classes adm-roster', 'data-roster-list': '' });
  const statusEl = h('p', { class: 'adm-help', role: 'status', 'aria-live': 'polite', 'data-roster-status': '' });
  const oldNote = h('p', { class: 'adm-help', 'data-roster-old': '', hidden: true });
  const addBtn = h('button', { type: 'button', class: 'adm-btn', 'data-roster-add': '' }, ROSTER_TEXT.add);
  const el = h(
    'fieldset',
    { class: 'adm-fieldset adm-roster-panel', 'data-roster-panel': '' },
    h('legend', {}, ROSTER_TEXT.legend),
    h('p', { class: 'adm-help' }, ROSTER_TEXT.help),
    h('p', { class: 'adm-help', 'data-roster-paste-help': '' }, ROSTER_TEXT.paste),
    oldNote,
    list,
    addBtn,
    statusEl,
  );

  /** 줄 → 본문(명단 블록만 새로 씀). 이름은 가린 꼴만 들어간다 */
  function write(): void {
    const md = rosterMarkdown(rows);
    const next = replaceRosters(opts.getBody(), md);
    if (next !== opts.getBody()) opts.setBody(next);
    const used = rows.filter((r) => !blankRosterRow(r) && rosterRowError(r) === null).length;
    const skipped = rows.filter((r) => !blankRosterRow(r) && rosterRowError(r) !== null).length;
    statusEl.textContent = used || skipped ? ROSTER_TEXT.status(used, skipped) : '';
  }

  function rowEl(row: RosterRow, i: number): HTMLElement {
    const err = h('p', { class: 'adm-field-error', role: 'alert', 'data-roster-error': '', hidden: true });
    const showErr = () => {
      const why = blankRosterRow(row) ? null : rosterRowError(row);
      err.hidden = !why;
      err.textContent = why ?? '';
    };
    const fields = ROSTER_KEYS.map((k) => {
      const id = uid(`roster-${k}`);
      const inp = h('input', {
        id,
        class: 'adm-input',
        type: 'text',
        value: row[k],
        autocomplete: 'off',
        maxlength: k === 'score' ? 6 : k === 'name' ? 20 : 40,
        ...(k === 'score' ? { inputmode: 'decimal' } : {}),
        'data-roster-field': k,
      });
      // 이름은 칸을 떠날 때 가린다(치는 동안 바꾸면 한글 조합이 끊긴다). 다른 칸은 칠 때마다 본문에 반영
      inp.addEventListener(k === 'name' ? 'change' : 'input', () => {
        row[k] = k === 'name' ? maskRosterName(inp.value) : inp.value;
        if (k === 'name') inp.value = row.name;
        showErr();
        write();
      });
      return [k, h('div', { class: `adm-field adm-roster__field adm-roster__field--${k}` }, h('label', { for: id }, ROSTER_LABEL[k]), inp)] as const;
    });
    const field = (k: keyof RosterRow) => fields.find(([key]) => key === k)?.[1] ?? null;
    const drop = h(
      'button',
      {
        type: 'button',
        class: 'adm-btn adm-btn--small adm-roster__drop',
        'data-roster-drop': '',
        onclick: () => {
          rows = rows.filter((r) => r !== row);
          draw();
          write();
        },
      },
      ROSTER_TEXT.drop,
    );
    showErr();
    return h(
      'li',
      { 'data-roster-row': String(i) },
      // 한 줄을 낮게(권고 4): 360 은 이름 · 점수 · [빼기] 한 줄 + 학교 · 학년 · 과목 한 줄, 768 이상은 여섯 칸 한 줄(자리는 CSS grid-template-areas).
      // 칸 차례(Tab)는 보이는 차례와 같게 이름 · 점수 · 빼기 · 학교 · 학년 · 과목
      h(
        'fieldset',
        { class: 'adm-class__set adm-roster__set' },
        h('legend', {}, `줄 ${i + 1}`),
        h('div', { class: 'adm-roster__grid' }, field('name'), field('score'), drop, field('school'), field('grade'), field('subject')),
        err,
      ),
    );
  }

  function draw(): void {
    if (!rows.length) rows = [emptyRosterRow()];
    list.replaceChildren(...rows.map((r, i) => rowEl(r, i)));
  }

  addBtn.addEventListener('click', () => {
    rows.push(nextRosterRow(rows));
    draw();
    list.querySelector<HTMLInputElement>(`[data-roster-row="${rows.length - 1}"] [data-roster-field="name"]`)?.focus();
  });

  // 엑셀 붙여넣기: 탭으로 나뉜 칸이 있으면 줄로 넣는다(붙여넣은 칸의 빈 줄부터 채우고 나머지는 뒤에 더함)
  list.addEventListener('paste', (e) => {
    const parsed = parseRosterPaste(e.clipboardData?.getData('text/plain') ?? '');
    if (!parsed) return;
    e.preventDefault();
    const at = Number((e.target as HTMLElement).closest('[data-roster-row]')?.getAttribute('data-roster-row') ?? rows.length);
    const before = rows.slice(0, at);
    const after = rows.slice(at).filter((r) => !blankRosterRow(r));
    rows = [...before, ...parsed, ...after];
    draw();
    write();
    statusEl.textContent = `${ROSTER_TEXT.pasted(parsed.length)} ${statusEl.textContent ?? ''}`.trim();
  });

  function reload(): void {
    rows = rostersFromBody(opts.getBody());
    const old = oldRosterCount(opts.getBody());
    oldNote.hidden = old === 0;
    oldNote.textContent = old ? ROSTER_TEXT.old(old) : '';
    draw();
  }
  reload();
  return { el, reload };
}
