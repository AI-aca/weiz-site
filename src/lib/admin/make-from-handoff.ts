/**
 * 자료로 만들기 → 센터 이야기 글쓰기(센터 이모저모) 넘기기(PR D, 총괄 승인 msg_a4eb8495af67).
 *
 *   넘기는 것: ③ 이 만든 제목 · 본문 글자만(요약 칸은 넘기지 않고 첫 요점은 본문 첫 줄로). 분류는 '센터 이모저모'.
 *     사진 · 파일 · 자료 원문 · 가린 원문 · 사실 조각은 넘기지 않는다. 이름 물음에 답하지 않았거나 "이름입니다"로 답한 문장은
 *     화면(make-from-check.ts placeNames)이 이미 글에서 빼 두므로 넘어가지 않는다.
 *   두는 곳: 이 탭의 sessionStorage 한 칸(관리자 id 별 열쇠). 서버 · 주소(URL) · localStorage 에는 두지 않는다.
 *   지우는 때: 글쓰기 화면(/admin/stories/#new)이 열리면서 한 번 읽고 바로(takeHandoff), 10분이 지난 값은 읽지 않고,
 *     로그아웃할 때 모든 관리자 몫(forgetHandoffs — 관리자 id 열쇠와 두 겹), 탭을 닫으면 브라우저가.
 *     글 칸에 들어간 뒤로는 글쓰기 자동 보관 규칙(editor/draft.ts)을 따른다.
 */
import type { Draft } from './editor/draft';
import { composeText, type MfExtracted } from './make-from-read.ts';

const PREFIX = 'weiz.admin.mf-handoff';
/** 넘긴 값을 읽을 수 있는 시간(ms) */
export const HANDOFF_MS = 10 * 60 * 1000;
/** 센터 이야기 분류(posts.ts STORY_CATEGORIES) — AI 가 센터 이모저모로 보았을 때 */
export const HANDOFF_CATEGORY = '센터 이모저모';
/**
 * 제목 · 본문 글자를 센터 이야기 글쓰기로 넘길 수 있는 분류(틀 없는 분류 가운데 파일에서 시작하기 자연스러운 것). ② [다른 종류]에서 고른다.
 * 내신 우수자는 학생 이름 · 동의가 걸린 분류라 넘기지 않는다(그 화면에서 직접 씀).
 */
export const HANDOFF_CATEGORIES = [HANDOFF_CATEGORY, '내신분석'] as const;
export type HandoffCategory = (typeof HANDOFF_CATEGORIES)[number];
const isHandoffCategory = (v: unknown): v is HandoffCategory => (HANDOFF_CATEGORIES as readonly unknown[]).includes(v);

export const HANDOFF_TEXT = {
  /** ② · ③ 이모저모 관문 상자(① 종류 칸 관문은 넘기지 않으므로 MF_TEXT.gateNoText 그대로) */
  pass: '제목 · 본문 글자만 넘어갑니다. 사진은 넘어가지 않습니다. 그 화면에서 사진을 넣어 주세요.',
  /** ② [다른 종류] 아래 센터 이야기로 넘기기 묶음 */
  passTitle: '센터 이야기로 넘기기',
  passGo: (c: string) => `${c} — 센터 이야기 글쓰기로`,
  /** 넘겨받은 글쓰기 화면 맨 위 한 줄 */
  note: '자료로 만들기에서 가져온 제목 · 본문입니다. 사진은 이 화면에서 넣어 주세요.',
  close: '안내 닫기',
} as const;

export interface MfHandoff {
  title: string;
  body: string;
  /** 분류(없거나 모르는 값이면 센터 이모저모 — 이 칸이 생기기 전 값) */
  category?: HandoffCategory;
  center_id: string | null;
  /** 넣은 시각(ms) */
  at: number;
}

export const handoffKey = (adminId: string): string => `${PREFIX}:${adminId}`;

/** 넘길 글자: 제목 · 본문(첫 요점은 요약 칸 대신 본문 첫 줄). 일정 표는 넣지 않는다(composeText dates:false) */
export function handoffText(x: MfExtracted, passed: boolean): { title: string; body: string } {
  const t = composeText(x, passed, { dates: false });
  const head = t.summary ? `- ${t.summary}` : '';
  const body = !head ? t.body : t.body.startsWith('- ') ? `${head}\n${t.body}` : [head, t.body].filter(Boolean).join('\n\n');
  return { title: t.title, body };
}

/** 넣기(넣지 못하면 false — 사생활 보호 모드 등. 그때 화면은 글자 없이 그 화면으로 간다) */
export function putHandoff(adminId: string, v: Omit<MfHandoff, 'at'>, now = Date.now()): boolean {
  try {
    window.sessionStorage.setItem(handoffKey(adminId), JSON.stringify({ ...v, at: now }));
    return true;
  } catch {
    return false;
  }
}

/** 한 번 꺼내기: 읽든 못 읽든 바로 지운다. 10분이 지났거나 모양이 틀리면 null */
export function takeHandoff(adminId: string, now = Date.now()): MfHandoff | null {
  try {
    const key = handoffKey(adminId);
    const raw = window.sessionStorage.getItem(key);
    window.sessionStorage.removeItem(key);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<MfHandoff>;
    if (typeof o.title !== 'string' || typeof o.body !== 'string' || typeof o.at !== 'number') return null;
    if (now - o.at > HANDOFF_MS || now < o.at) return null;
    return { title: o.title, body: o.body, category: isHandoffCategory(o.category) ? o.category : HANDOFF_CATEGORY, center_id: typeof o.center_id === 'string' ? o.center_id : null, at: o.at };
  } catch {
    return null;
  }
}

/** 로그아웃: 이 탭에 남은 넘기기 값을 관리자와 관계없이 모두 지운다 */
export function forgetHandoffs(): void {
  try {
    const s = window.sessionStorage;
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(`${PREFIX}:`)) keys.push(k);
    }
    for (const k of keys) s.removeItem(k);
  } catch {
    // 저장소를 못 쓰면 넣지도 못했다.
  }
}

/** 글쓰기 화면(screens/posts.ts openEditor)의 시작값 — 기기 보관본(이어 쓰기)과 같은 모양 */
export function handoffDraft(v: MfHandoff, now = Date.now()): Draft {
  return {
    v: 1,
    savedAt: now,
    baseUpdatedAt: null,
    fields: { center_id: v.center_id, title: v.title, category: v.category ?? HANDOFF_CATEGORY, summary: '', body: v.body, pinned: false, consent: false },
    template: null,
    templateData: null,
    cover: null,
    images: [],
    files: [],
    fresh: [],
  };
}
