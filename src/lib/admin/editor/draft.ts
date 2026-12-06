/**
 * 쓰는 중인 글을 이 기기(브라우저 localStorage)에 자동으로 보관한다 — docs/08 "임시저장".
 *
 * 정한 방법과 근거
 *   - 자동 보관은 기기 안에만 한다. 고칠 때마다(0.6초 쉬면) · 화면이 가려질 때(전화·앱 전환 visibilitychange) ·
 *     창을 닫을 때(pagehide) 저장한다. 인터넷이 끊겨도 되고, 서버에 빈 글이나 쓰다 만 글이 쌓이지 않는다.
 *   - 서버(posts 의 status = 'draft')에는 [임시저장] 버튼을 누를 때만 저장한다. 자동으로 서버에 쓰지 않는 이유:
 *     공개 중인 글을 고칠 때 자동 저장하면 쓰다 만 내용이 바로 방문자에게 보이고(글 하나 = 행 하나, 따로 고치는 사본이 없다),
 *     새 글은 열 때마다 빈 행이 생긴다.
 *   - 다시 열면 보관본이 서버 글과 다를 때만 [이어 쓰기]/[버리기]를 묻는다. 서버에 저장·삭제하면 보관본을 지운다.
 *   - 열쇠는 관리자 · 글 종류 · 글 번호(새 글은 new)마다 따로. 같은 기기를 다른 관리자가 써도 섞이지 않는다.
 *   - 사생활 보호 모드 등 저장소를 못 쓰면 조용히 건너뛴다(글쓰기는 그대로 된다).
 */
import type { PostFile, PostImage, PostType } from '../../posts';
import type { TemplateCode } from '../../post-template';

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
}

const PREFIX = 'weiz.admin.draft';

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

export function saveDraft(key: string, draft: Draft): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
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

export function clearDraft(key: string): void {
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
  if (!row) return Boolean(f.title.trim() || f.body.trim() || f.summary.trim() || draft.images.length || draft.files.length || draft.template);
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
