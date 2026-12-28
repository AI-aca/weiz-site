/**
 * 기기 보관본(editor/draft.ts)의 저장소 쪽 — 열쇠 · 읽기 · 지우기 · 기한 · 로그아웃. 보관하는 규칙과 설명은 editor/draft.ts 머리말.
 * 따로 둔 까닭(2026-12-27): 모든 관리자 화면의 시작 절차(../boot.ts)와 로그인 화면은 이것만 쓴다. 보관하기(keepSafe — 이름 가리기)가 글 점검 ·
 * 글 틀 파일까지 끌어와 첫 화면 스크립트가 무거웠다. 이 파일은 그런 파일을 불러오지 않는다(__tests__/admin-start.test.mjs 가 본다).
 */
import type { PostFile, PostImage, PostType } from '../../posts';
import type { TemplateCode } from '../../post-template';
import { adoptSent, clearSent, tabId } from '../landed.ts';

export interface DraftFields {
  center_id: string | null;
  title: string;
  category: string;
  summary: string;
  body: string;
  pinned: boolean;
  consent: boolean;
}

export interface Draft {
  v: 1;
  /** 보관한 시각(ms) */
  savedAt: number;
  /** 보관을 시작할 때 서버 글의 updated_at(새 글은 null) */
  baseUpdatedAt: string | null;
  fields: DraftFields;
  /** 글 틀 · 틀 자료(학급개설안내 반 목록). 이 칸이 생기기 전 보관본에는 없다(없으면 틀 없음). */
  template?: TemplateCode | null;
  templateData?: unknown;
  cover: string | null;
  images: PostImage[];
  files: PostFile[];
  /** 이번에 새로 올렸고 아직 서버 글에 들어가지 않은 파일(보관본을 버리면 지운다) */
  fresh: string[];
  /** 글 만들기 화면(screens/write.ts)의 걸음(info · preview · request). 글쓰기 화면 보관본에는 없다. */
  step?: string;
  /**
   * 글 만들기 화면이 칸에 넣은 AI 문장(7단계 W4): 기록 번호 · 초안(제목 · 요약 · 본문) · 통과 여부 · 걸린 곳만(post_sources.ai_output 모양).
   * 새로 고침 뒤에도 걸린 문장 남음 검사와 원본 기록이 되게 둔다. 운영실 메모 · AI 에 보낸 자료는 넣지 않는다.
   */
  ai?: unknown;
  /**
   * 글 만들기 화면의 메모 채우기(W-C)에서 아직 확인하지 않은 노란 칸(짐작 값): 칸 이름 · 값 · 짐작 종류만(./memo-fill.ts PendingGuess).
   * 새로 고침 뒤에도 [맞음]을 누르기 전에는 다음 걸음으로 가지 않게 둔다. 메모 글자 · 원문 조각은 넣지 않는다.
   */
  fill?: unknown;
  /**
   * 내신 우수자 글 본문에서 가린 꼴로 바꿔 보관한 이름 자리(관리자 고침 4차 가): 곳 수 · 줄 번호(1부터). 이어 쓸 때 무엇을 가렸는지 알린다(keepRestoreNote).
   * 이름 글자는 넣지 않는다.
   */
  masked?: { count: number; lines: number[] };
  /**
   * 글 만들기 화면: 총괄 관리자의 새 공지 센터 칸을 골랐나(원장 결정 2026-12-21 센터 고르기 — 기본값 없음).
   * 통합은 center_id 없음(null)으로만 남아 "고르지 않음"과 같아 보이므로 따로 둔다. 이 칸이 생기기 전 보관본 · 그 밖의 글에는 없다.
   */
  centerPicked?: boolean;
  /**
   * 글 만들기 화면의 센터 이모저모(원장님 요구 2026-12-16 — 틀 없는 분류 글을 AI 로 만드는 길): template 은 null 이고 이 표시로 그 길에 돌아간다.
   * 이 칸이 생기기 전 보관본 · 그 밖의 글에는 없다.
   */
  misc?: boolean;
  /**
   * 보관할 때 골랐지만 아직 올라가지 않은 사진 수(원본은 이 기기에 두지 않으므로 화면을 닫으면 사라진다). 다시 열 때 몇 장을 다시 골라야 하는지 알린다(photosLeftNote).
   */
  photosLeft?: number;
  /** 이름으로 정해져 가린 낱말의 맞춰 보기용 값(../name-known.ts nameKey — 이름 글자가 아님). 새로 고침 뒤에도 그 이름을 다시 적으면 막게 둔다 */
  nameKeys?: string[];
  /** 설명회 · 간담회 · 행사: 종류 칸을 사람이 골랐거나 메모에서 채웠나(없으면 옛 보관본 — 처음 값 "설명회"가 아니면 고른 것으로 본다) */
  kindSet?: boolean;
  /** 이 글을 쓴 탭의 이름(뜻 없는 글자 — ../landed.ts). 다른 탭에서 이어 쓸 때 그 탭이 보낸 표시를 찾는 데만 쓴다(resumeDraft). 이 칸이 생기기 전 보관본에는 없다 */
  tab?: string;
}

const PREFIX = 'weiz.admin.draft';

/** 사진을 고른 채 화면이 닫혔을 때(하루 따라가기 2026-12-25 — 5장을 골라 3장만 올라간 채 말없이 이어졌다). 없으면 '' */
export function photosLeftNote(d: Pick<Draft, 'photosLeft'> | null): string {
  const n = d?.photosLeft;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? `고른 사진 가운데 ${n}장은 올라가기 전에 화면이 닫혀 빠졌습니다. 사진 칸에서 다시 골라 주세요.` : '';
}

/** 로그아웃 없이 남은 보관본을 두는 날 수(마지막으로 내용을 고쳐 보관한 때부터). 지나면 관리자 화면 · 로그인 화면을 열 때 지운다. */
export const KEEP_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 자동 보관 줄에 붙이는 기한 규칙(N5, 2026-12-07 재채점) */
export const KEEP_NOTE = `${KEEP_DAYS}일 동안 고치지 않으면 지움`;

/** 기한이 지나 지운 건수 알림(N5). 지운 내용은 되살릴 수 없다. */
export function purgedText(n: number): string {
  return `이 기기에 남아 있던 글 보관본 ${n}건을 지웠습니다. 마지막으로 고친 뒤 ${KEEP_DAYS}일이 지난 보관본입니다.`;
}

/** 로그인 화면에서 지운 건수를 로그인 뒤 첫 관리자 화면이 알리도록 넘기는 곳(이 탭에만) */
const PURGED_KEY = 'weiz.admin.purged';

/**
 * 기한이 지나 버린 보관본에만 있던 새 파일 주소(관리자마다 · 주소만 — 글 내용은 남기지 않는다).
 * 그 관리자가 로그인한 관리자 화면이 서버 글을 확인한 뒤 어느 글에도 붙지 않은 것만 보관함에서 지운다(./orphans.ts sweepOrphans).
 */
const ORPHAN_PREFIX = 'weiz.admin.orphans';
export const orphanKey = (adminId: string): string => `${ORPHAN_PREFIX}:${adminId}`;

export function readOrphans(adminId: string): string[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(orphanKey(adminId)) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function writeOrphans(adminId: string, urls: readonly string[]): void {
  try {
    if (urls.length) window.localStorage.setItem(orphanKey(adminId), JSON.stringify([...new Set(urls)]));
    else window.localStorage.removeItem(orphanKey(adminId));
  } catch {
    // 저장소를 못 쓰면 적어 둘 수 없다(파일은 보관함에 남는다).
  }
}

/** 다른 탭에서 로그아웃했다는 신호(내용은 관리자 id 뿐 — 글 내용을 싣지 않는다) */
const LOGOUT_KEY = 'weiz.admin.logout';

/** 로그아웃을 시작하면 더 보관하지 않는다(로그아웃 중 창이 닫히며 pagehide 가 다시 보관하지 않게). 다른 탭의 로그아웃도 같다(N4). */
let stopped = false;

/** 로그아웃을 시작했나(창 닫기 경고를 띄우지 않는다) */
export function draftsStopped(): boolean {
  return stopped;
}

/** 로그아웃 직전에 화면이 쓰던 내용을 보관하게 하는 신호(../boot.ts logout 이 보낸다 — 건수를 세기 전에. 받는 쪽은 ./post-form.ts autoStore) */
export const FLUSH_EVENT = 'weiz:draft-flush';

export function draftKey(adminId: string, type: PostType, id: number | null): string {
  return `${PREFIX}:${adminId}:${type}:${id ?? 'new'}`;
}

/**
 * 글 만들기 화면에서 아직 서버에 저장하지 않은 새 글의 열쇠(영역은 고른 틀이 정하므로 영역과 무관하게 하나).
 * 서버에 한 번 저장한 뒤에는 글쓰기 화면과 같은 draftKey(관리자 · 영역 · 글 번호)를 쓴다.
 */
export function writeKey(adminId: string): string {
  return `${PREFIX}:${adminId}:write:new`;
}

/**
 * 새 글 보관본은 한 기기에 한 건뿐이라 [새 ○○ 쓰기]를 눌러도 쓰다 둔 다른 종류의 글이 열릴 수 있다(관리자 점검 1220 가-1).
 * 누른 글 종류(clicked)와 이어 쓰는 글 종류(kept)가 다르면 그 사실과 갈 길을 알리는 한 줄. 같거나 어느 한쪽을 모르면 null.
 */
export function resumeKindNote(clicked: string | null, kept: string | null): string | null {
  if (!clicked || !kept || clicked === kept) return null;
  return `이 기기에 남은 글은 ${kept} 글입니다. ${clicked} 글을 쓰려면 이 글을 [서버에 두고 새 글 쓰기]로 임시저장하거나 [버리고 처음부터]를 누르세요.`;
}

/** 줄 번호 목록 글자("본문 3째 · 5째 줄") */
const lineList = (lines: readonly number[]): string => (lines.length ? `(본문 ${lines.map((n) => `${n}째`).join(' · ')} 줄)` : '');
/** 자동 보관 줄에 덧붙이는 말(가린 꼴로 바꿔 보관한 이름이 있을 때만) */
export const keepMaskNote = (masked: number, lines: readonly number[] = []): string => (masked ? ` · 이름 ${masked}곳은 이 기기에 가린 꼴로 보관${lineList(lines)}` : '');
/** 이어 쓰기 안내에 덧붙이는 말(보관본에 가린 자리가 있을 때만, 관리자 고침 4차 가) */
export function keepRestoreNote(d: Draft | null | undefined): string {
  const m = d?.masked;
  if (!m || !(m.count > 0)) return '';
  return `이 기기에는 이름 ${m.count}곳을 가려 남겼습니다${lineList(Array.isArray(m.lines) ? m.lines.filter((n) => Number.isInteger(n)) : [])}. 이어 쓰면 그 자리는 가린 꼴(김O수)로 들어갑니다.`;
}

export function loadDraft(key: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Draft;
    return d && d.v === 1 && d.fields ? d : null;
  } catch {
    return null;
  }
}

/** 새 글 보관본을 이 탭에서 이어 쓴다: 그 글을 쓰던 탭이 보낸 표시를 넘겨받고(../landed.ts adoptSent), 이제 이 탭의 글로 적는다(보관 시각은 그대로) */
export function resumeDraft(key: string, d: Draft): void {
  adoptSent(key, d.tab);
  try {
    if (loadDraft(key)) window.localStorage.setItem(key, JSON.stringify({ ...d, tab: tabId() }));
  } catch {
    // 저장소를 못 쓰면 넘겨받을 것도 없다.
  }
}

/** 보관본을 지운다. 새 글을 보냈다는 표시(../landed.ts)도 함께 — 버리고 새로 쓴 글이 앞서 보낸 글에 붙지 않게 */
export function clearDraft(key: string): void {
  clearSent(key);
  try {
    window.localStorage.removeItem(key);
  } catch {
    // 저장소를 못 쓰면 지울 것도 없다.
  }
}

/** 이 관리자·종류의 보관본 번호들(new 는 null). 목록 화면 표시용. */
export function draftIds(adminId: string, type: PostType): (number | null)[] {
  const head = `${PREFIX}:${adminId}:${type}:`;
  const out: (number | null)[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key?.startsWith(head)) continue;
      const rest = key.slice(head.length);
      out.push(rest === 'new' ? null : Number(rest));
    }
  } catch {
    return [];
  }
  return out.filter((n) => n === null || Number.isInteger(n));
}

/** 저장소의 보관본 열쇠 전부(관리자를 주면 그 관리자 것만) */
function keysOf(adminId?: string): string[] {
  const head = adminId ? `${PREFIX}:${adminId}:` : `${PREFIX}:`;
  const out: string[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(head)) out.push(key);
    }
  } catch {
    return [];
  }
  return out;
}

/** 이 관리자의 살아 있는 보관본들이 쓰는 새 파일 주소(기한 지난 파일 정리에서 지우지 않게 — ./orphans.ts) */
export function liveFresh(adminId: string): string[] {
  return keysOf(adminId).flatMap((k) => {
    const f = loadDraft(k)?.fresh;
    return Array.isArray(f) ? f.filter((u): u is string => typeof u === 'string') : [];
  });
}

/** 이 관리자가 이 기기에 남긴 보관본 수(로그아웃 확인 문구) */
export function accountDraftCount(adminId: string): number {
  return keysOf(adminId).filter((k) => loadDraft(k) !== null).length;
}

/**
 * 로그아웃: 이 관리자의 보관본을 모두 지우고 더 보관하지 않는다. 보관본에만 있던 새 파일 주소를 돌려준다(보관함에서 지울 것).
 */
export function forgetAccount(adminId: string): string[] {
  stopped = true;
  const fresh: string[] = [];
  for (const key of keysOf(adminId)) {
    fresh.push(...(loadDraft(key)?.fresh ?? []));
    clearDraft(key);
  }
  // 같은 브라우저의 다른 탭에 알린다(그 탭도 보관을 멈추고 창을 닫을 때 다시 남기지 않게 — N4). 넣었다 바로 지워 저장소에 남기지 않는다.
  try {
    window.localStorage.setItem(LOGOUT_KEY, `${adminId}:${Date.now()}`);
    window.localStorage.removeItem(LOGOUT_KEY);
  } catch {
    // 저장소를 못 쓰면 다른 탭도 보관하지 못한다.
  }
  return fresh;
}

/**
 * 다른 탭에서 로그아웃하면(forgetAccount 의 신호) 이 탭도 보관을 멈추고 그 관리자의 보관본을 다시 지운다(그 사이 이 탭이 남긴 것까지).
 * onStop 은 이 탭 화면을 바꾸는 데 쓴다. 해제 함수를 돌려준다.
 */
export function watchOtherTabLogout(onStop: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== LOGOUT_KEY || !e.newValue) return;
    const adminId = e.newValue.slice(0, e.newValue.lastIndexOf(':'));
    stopped = true;
    if (adminId) for (const key of keysOf(adminId)) clearDraft(key);
    onStop();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

/**
 * 마지막 자동 보관에서 KEEP_DAYS 일이 지난 보관본(모든 관리자) · 읽을 수 없는 보관본을 지운다. 지운 수를 돌려준다.
 * 지우는 보관본에만 있던 새 파일 주소(fresh)는 보관본 주인 몫으로 적어 둔다(로그인 전일 수 있어 여기서는 지우지 않는다 — ./orphans.ts).
 */
export function purgeExpired(now = Date.now()): number {
  let n = 0;
  for (const key of keysOf()) {
    const d = loadDraft(key);
    if (d && typeof d.savedAt === 'number' && now - d.savedAt < KEEP_DAYS * DAY_MS) continue;
    const owner = key.slice(PREFIX.length + 1).split(':')[0];
    const fresh = Array.isArray(d?.fresh) ? d.fresh.filter((u): u is string => typeof u === 'string') : [];
    if (owner && fresh.length) writeOrphans(owner, [...readOrphans(owner), ...fresh]);
    clearDraft(key);
    n += 1;
  }
  return n;
}

/** 로그인 화면에서 지운 건수를 이 탭에 적어 둔다(로그인 뒤 첫 관리자 화면이 알린다) */
export function notePurged(n: number): void {
  if (!n) return;
  try {
    window.sessionStorage.setItem(PURGED_KEY, String(n + takePurged()));
  } catch {
    // 알리지 못할 뿐이다.
  }
}

/** 적어 둔 지운 건수를 꺼낸다(꺼내면 지운다) */
export function takePurged(): number {
  try {
    const n = Number(window.sessionStorage.getItem(PURGED_KEY) ?? 0);
    window.sessionStorage.removeItem(PURGED_KEY);
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

type ServerRow = Record<string, unknown>;

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** 칸 순서와 무관한 JSON(DB jsonb 는 칸 순서를 바꿔 돌려준다) */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

/** 보관본을 다시 쓸지 물어볼 만한가: 새 글이면 뭔가 적혀 있을 때, 서버 글이면 내용이 다를 때. */
export function shouldOffer(draft: Draft, row: ServerRow | null): boolean {
  const f = draft.fields;
  if (!row) return Boolean(f.title.trim() || f.body.trim() || f.summary.trim() || draft.images.length || draft.files.length || draft.template || draft.misc);
  return !(
    f.title === s(row.title) &&
    f.body.replace(/\s+$/, '') === s(row.body).replace(/\s+$/, '') &&
    f.summary.trim() === s(row.summary).trim() &&
    f.category === s(row.category) &&
    (f.center_id ?? null) === ((row.center_id as string | null) ?? null) &&
    f.pinned === (row.pinned === true) &&
    f.consent === (row.consent_confirmed === true) &&
    (draft.cover ?? null) === ((row.cover_url as string | null) ?? null) &&
    sameJson(draft.images.map((i) => [i.url, i.alt]), ((row.images as PostImage[]) ?? []).map((i) => [i.url, i.alt])) &&
    sameJson(draft.files.map((x) => [x.url, x.name]), ((row.attachments as PostFile[]) ?? []).map((x) => [x.url, x.name])) &&
    stableJson(draft.templateData ?? null) === stableJson(row.template_data ?? null)
  );
}
