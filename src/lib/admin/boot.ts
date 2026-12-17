/**
 * 관리자 화면 공통 시작 절차(docs/08 로그인).
 * 1) Supabase 설정 확인 → 2) 세션 확인 → 3) admins 에서 역할·센터 조회 → 4) 센터 목록 → 5) 화면 그리기
 * 화면 권한은 편의일 뿐이고, 실제 보안은 DB 의 RLS(can_manage)가 맡는다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase } from '../supabase';
import { OWNER_LABEL, roleLabel } from './accounts';
import { clear, h } from './dom';
import { accountDraftCount, forgetAccount, notePurged, purgeExpired, purgedText, takePurged, watchOtherTabLogout } from './editor/draft';
import { FLUSH_EVENT } from './editor/post-form';
import { forgetHandoffs } from './make-from-handoff';
import { removeMedia } from './media';
import { sweepOrphans } from './editor/orphans';
import { refreshNavCount } from './review-queue';

export type Role = 'owner' | 'manager';

export interface AdminRow {
  id: string;
  name: string;
  role: Role;
  center_id: string | null;
}

export interface CenterLite {
  id: string;
  name: string;
  is_visible: boolean;
  sort_order: number;
}

export interface AdminContext {
  supabase: SupabaseClient;
  admin: AdminRow;
  email: string;
  isOwner: boolean;
  centers: CenterLite[];
  /** 지금 보고 있는 센터. null = 통합(5개 센터 전체 + 통합 콘텐츠). 통합 관리자만 null 이 될 수 있다. */
  scope: string | null;
  centerName(id: string | null | undefined): string;
}

export type Mount = (body: HTMLElement, ctx: AdminContext) => void | Promise<void>;

/** 화면을 다시 그리기 전(머리글 센터 선택을 바꿀 때) · 다른 탭 로그아웃 때 부를 정리 함수 — 화면이 기기 보관 · 창 닫기 감시를 끈다(N3 · N4) */
const unmounts: (() => void)[] = [];
export function onUnmount(fn: () => void): void {
  unmounts.push(fn);
}
const runUnmounts = () => {
  for (const fn of unmounts.splice(0)) fn();
};

/** 글 하나를 고치는 화면: 머리글 센터 선택을 숨긴다(그 글의 센터가 화면에 따로 보인다 — 확인 대기 화면처럼, N3 · N9) */
export function hideScope(): void {
  const box = document.querySelector<HTMLElement>('[data-admin-scope]');
  if (box) box.hidden = true;
}

/** hideScope 의 짝: 목록으로 돌아오면 머리글 센터 선택을 다시 보인다(원장님만 부른다 — 센터 관리자에게는 처음부터 숨김) */
export function showScope(): void {
  const box = document.querySelector<HTMLElement>('[data-admin-scope]');
  if (box) box.hidden = false;
}

/**
 * 메뉴에 없는 화면(글 만들기 · 자료로 만들기)이 들어온 목록 메뉴를 지금 위치로 표시한다(aria-current="page").
 * 휴대폰 가로 메뉴에서는 그 메뉴가 보이게 옮긴다 — 처음 그릴 때 옮긴 뒤 표시가 바뀌면 화면 밖에 남던 것(관리자 점검 F5 · F6).
 */
export function markNavHref(href: string): void {
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.adm-nav__link')) {
    if (a.getAttribute('href') === href) a.setAttribute('aria-current', 'page');
    else if (a.getAttribute('aria-current') === 'page') a.removeAttribute('aria-current');
  }
  scrollActiveNav();
}

/** 휴대폰의 가로 메뉴에서 지금 화면 메뉴가 끝 여백(20px)까지 보이도록 옮긴다(세로 위치는 그대로). 1024px 이상 세로 메뉴는 넘치지 않아 그대로. */
function scrollActiveNav(): void {
  const nav = document.querySelector<HTMLElement>('[data-admin-nav]');
  if (!nav || nav.hidden || nav.scrollWidth <= nav.clientWidth) return;
  const cur = nav.querySelector<HTMLElement>('[aria-current="page"]');
  if (!cur) return;
  cur.scrollIntoView({ block: 'nearest', inline: 'center' });
  const navRect = nav.getBoundingClientRect();
  const curRect = cur.getBoundingClientRect();
  if (curRect.right + 20 > navRect.right) nav.scrollLeft += curRect.right + 20 - navRect.right;
}

export interface BootOptions {
  /** 총괄 관리자만 쓰는 화면(관리자 계정) */
  ownerOnly?: boolean;
}

const SCOPE_KEY = 'weiz.admin.scope';
export const COMMON_LABEL = '통합';

function q<T extends HTMLElement>(selector: string): T | null {
  return document.querySelector<T>(selector);
}

function readStoredScope(): string | null {
  try {
    return window.localStorage.getItem(SCOPE_KEY);
  } catch {
    return null;
  }
}

function storeScope(value: string | null): void {
  try {
    if (value) window.localStorage.setItem(SCOPE_KEY, value);
    else window.localStorage.removeItem(SCOPE_KEY);
  } catch {
    // 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)는 기억만 못 할 뿐 동작에는 지장이 없다.
  }
}

export function loginHref(): string {
  const next = `${location.pathname}${location.search}`;
  return `/admin/login/?next=${encodeURIComponent(next)}`;
}

/** 상태 안내(불러오는 중·로그인 필요·권한 없음 등)를 보여 주고 본문을 숨긴다. */
function showState(title: string, text: string, actions: Node[] = []): void {
  const state = q<HTMLElement>('[data-admin-state]');
  const body = q<HTMLElement>('[data-admin-body]');
  if (body) body.hidden = true;
  if (!state) return;
  clear(state);
  state.append(h('p', { class: 'adm-state__title' }, title), h('p', { class: 'adm-state__text' }, text));
  if (actions.length) state.append(h('div', { class: 'adm-state__actions' }, actions));
  state.hidden = false;
}

function loginLink(): HTMLElement {
  return h('a', { class: 'adm-btn adm-btn--primary', href: loginHref() }, '로그인 화면으로');
}

/**
 * 로그아웃(머리글 · "권한이 없습니다" 화면 같은 길): 이 계정이 이 기기에 남긴 글 보관본(editor/draft.ts)을 지운 뒤 로그아웃한다.
 * 공용 PC 에서 다음 사람이 브라우저 저장소로 쓰던 글을 읽지 못하게. 남은 글이 있으면 건수를 알리고 묻는다.
 */
export async function logout(supabase: SupabaseClient, adminId: string | null): Promise<void> {
  if (adminId) {
    // 화면이 쓰던 내용(자동 보관 0.6초 전)도 먼저 보관해 건수에 넣는다
    window.dispatchEvent(new Event(FLUSH_EVENT));
    const n = accountDraftCount(adminId);
    if (n && !window.confirm(`서버에 저장하지 않은 글 ${n}건이 이 기기에 남아 있습니다. 로그아웃하면 이 기기에서 지워집니다. 로그아웃할까요?`)) return;
    // 보관본에만 있던 새 사진 · 파일은 보관함에서도 지운다(로그인한 채로 — 실패해도 로그아웃은 한다)
    for (const url of forgetAccount(adminId)) await removeMedia(supabase, url).catch(() => false);
  }
  // 자료로 만들기가 이 탭에 잠깐 둔 넘기기 글도(관리자와 관계없이 — 다음 사람이 같은 탭에서 읽지 못하게)
  forgetHandoffs();
  await supabase.auth.signOut();
  location.assign('/admin/login/');
}

function logoutButton(supabase: SupabaseClient, adminId: string): HTMLElement {
  return h('button', { type: 'button', class: 'adm-btn', onclick: () => void logout(supabase, adminId) }, '로그아웃');
}

function isAuthError(error: { message?: string; code?: string; status?: number } | null): boolean {
  if (!error) return false;
  return error.status === 401 || error.code === 'PGRST301' || /JWT|token/i.test(error.message ?? '');
}

export async function boot(mount: Mount, options: BootOptions = {}): Promise<void> {
  // 로그아웃 없이 남은 기기 보관본 가운데 기한(editor/draft.ts KEEP_DAYS)이 지난 것을 지운다(공용 PC).
  // 지운 건수는 화면을 그린 뒤 알린다(로그인 화면에서 지운 것 포함, N5). 화면까지 못 가면 다음 화면이 알리게 남는다.
  notePurged(purgeExpired());
  const supabase = getSupabase();
  if (!supabase) {
    showState(
      '관리자 화면을 쓸 수 없습니다',
      'Supabase 접속 정보(PUBLIC_SUPABASE_URL·ANON_KEY) 없이 빌드된 사이트입니다. 사이트 관리 담당자에게 문의하세요.',
    );
    return;
  }

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  const session = sessionData.session;
  if (sessionError || !session) {
    showState('로그인이 필요합니다', '관리자 계정으로 로그인한 뒤 이용하세요.', [loginLink()]);
    return;
  }

  const { data: adminRow, error: adminError } = await supabase
    .from('admins')
    .select('id,name,role,center_id')
    .eq('id', session.user.id)
    .maybeSingle();

  if (adminError) {
    if (isAuthError(adminError)) {
      showState('로그인이 만료되었습니다', '다시 로그인하세요.', [loginLink()]);
    } else {
      showState('관리자 정보를 불러오지 못했습니다', '잠시 후 다시 시도하세요.', [
        h('button', { type: 'button', class: 'adm-btn', onclick: () => location.reload() }, '다시 시도'),
      ]);
    }
    return;
  }
  if (!adminRow) {
    showState('권한이 없습니다', '이 Google 계정은 아직 관리자로 승인되지 않았습니다. 로그아웃한 뒤 로그인 화면에서 권한을 요청하거나 총괄 관리자에게 문의하세요.', [
      logoutButton(supabase, session.user.id),
    ]);
    return;
  }
  const admin = adminRow as AdminRow;
  const isOwner = admin.role === 'owner';

  const { data: centerRows, error: centerError } = await supabase
    .from('centers')
    .select('id,name,is_visible,sort_order')
    .order('sort_order');
  if (centerError) {
    showState('센터 목록을 불러오지 못했습니다', '잠시 후 다시 시도하세요.', [
      h('button', { type: 'button', class: 'adm-btn', onclick: () => location.reload() }, '다시 시도'),
    ]);
    return;
  }
  const centers = (centerRows ?? []) as CenterLite[];
  const names = new Map(centers.map((c) => [c.id, c.name]));

  let scope: string | null;
  if (isOwner) {
    const stored = readStoredScope();
    scope = stored && names.has(stored) ? stored : null;
  } else {
    scope = admin.center_id;
  }

  const ctx: AdminContext = {
    supabase,
    admin,
    email: session.user.email ?? '',
    isOwner,
    centers,
    scope,
    centerName: (id) => (id ? (names.get(id) ?? id) : COMMON_LABEL),
  };

  setupChrome(ctx);
  // 알림은 "관리자 화면에 들어오면 건수로 보임"까지(이메일 알림 없음): 원장님 메뉴의 확인 대기 건수.
  // 건수 배지가 뒤늦게 나타나면 뒤 메뉴가 그만큼 밀리므로 지금 화면 메뉴를 다시 맞춘다(360px 끝 메뉴 잘림)
  if (isOwner) void refreshNavCount(supabase).then(scrollActiveNav);

  if (options.ownerOnly && !isOwner) {
    showState(`${OWNER_LABEL}만 쓸 수 있는 화면입니다`, '센터 관리자 계정으로는 열 수 없습니다.', [
      h('a', { class: 'adm-btn', href: '/admin/' }, '대시보드로'),
    ]);
    return;
  }

  const body = q<HTMLElement>('[data-admin-body]');
  const state = q<HTMLElement>('[data-admin-state]');
  if (!body || !state) return;

  const render = async () => {
    runUnmounts();
    clear(body);
    state.hidden = true;
    body.hidden = false;
    await mount(body, ctx);
  };

  const scopeSelect = q<HTMLSelectElement>('[data-admin-scope-select]');
  scopeSelect?.addEventListener('change', () => {
    ctx.scope = scopeSelect.value || null;
    storeScope(ctx.scope);
    void render();
  });

  // 다른 탭에서 로그아웃: 이 탭도 기기 보관을 멈추고(창을 닫을 때 다시 남기지 않게) 그렇게 알린다(N4)
  let otherTabLogout = false;
  const signedOut = () =>
    otherTabLogout
      ? showState('다른 탭에서 로그아웃했습니다', '이 탭에서 쓰던 글도 이 기기에 남기지 않습니다. 다시 로그인하세요.', [loginLink()])
      : showState('로그인이 만료되었습니다', '다시 로그인하세요.', [loginLink()]);
  watchOtherTabLogout(() => {
    otherTabLogout = true;
    forgetHandoffs();
    runUnmounts();
    signedOut();
  });
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') signedOut();
  });

  await render();
  // 기한이 지나 버린 보관본에만 있던 새 파일: 서버 글을 확인해 어느 글에도 붙지 않은 것만 보관함에서 조용히 지운다(editor/orphans.ts)
  void sweepOrphans(supabase, admin).catch(() => 0);
  const purged = takePurged();
  if (purged) body.before(h('p', { class: 'adm-notice adm-notice--empty', role: 'status', 'data-draft-purged': String(purged) }, purgedText(purged)));
}

/** 머리글(이름·로그아웃·센터 선택)과 메뉴를 로그인 상태에 맞게 켠다. */
function setupChrome(ctx: AdminContext): void {
  const user = q<HTMLElement>('[data-admin-user]');
  if (user) {
    const where = roleLabel(ctx.admin.role, ctx.centerName(ctx.admin.center_id));
    // 휴대폰에서는 이름·역할을 두 줄로 쌓고 말줄임한다(AdminLayout 의 .adm-top__name). 전체 글은 title 로도 남긴다.
    user.replaceChildren(
      h('span', { class: 'adm-top__who' }, ctx.admin.name),
      h('span', { class: 'adm-top__sep' }, ' · '),
      h('span', { class: 'adm-top__role' }, where),
    );
    user.title = `${ctx.admin.name} · ${where}`;
    user.hidden = false;
  }

  const logoutBtn = q<HTMLButtonElement>('[data-admin-logout]');
  if (logoutBtn) {
    logoutBtn.hidden = false;
    logoutBtn.addEventListener('click', () => void logout(ctx.supabase, ctx.admin.id));
  }

  const nav = q<HTMLElement>('[data-admin-nav]');
  if (nav) {
    nav.hidden = false;
    if (!ctx.isOwner) {
      nav.querySelectorAll<HTMLElement>('[data-owner-only]').forEach((el) => el.remove());
    }
    scrollActiveNav();
  }

  const scopeBox = q<HTMLElement>('[data-admin-scope]');
  const scopeSelect = q<HTMLSelectElement>('[data-admin-scope-select]');
  if (ctx.isOwner && scopeBox && scopeSelect) {
    clear(scopeSelect);
    scopeSelect.append(h('option', { value: '' }, `${COMMON_LABEL} (5개 센터 전체)`));
    for (const c of ctx.centers) {
      scopeSelect.append(h('option', { value: c.id }, c.is_visible ? c.name : `${c.name} (숨김)`));
    }
    scopeSelect.value = ctx.scope ?? '';
    scopeBox.hidden = false;
  }
}
