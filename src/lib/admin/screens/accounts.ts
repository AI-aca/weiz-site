/**
 * 관리자 계정(총괄 관리자만, docs/08) — Google 계정 권한 승인(Item 149, 원장님 결정 2026-12-17).
 *   ① 승인 대기 요청: 로그인 화면에서 권한을 요청한 Google 계정. 역할 · 센터를 골라 [승인] 또는 [거절].
 *   ② Google 계정 사전 등록: 이메일 · 이름 · 역할 · 센터를 미리 적어 두면 그 계정이 처음 로그인할 때 바로 관리자가 된다.
 *      첫 로그인 전 목록에서 [취소].
 *   ③ 관리자 목록: 역할 · 센터 변경 [권한 저장], [비활성화] / [다시 활성화]. 나 자신과 마스터 계정은 단추를 숨긴다
 *      (함수 · DB 도 막는다 — supabase/functions/invite-admin/handler.ts, supabase/google-auth.sql).
 * 여러 센터(Item 166, 원장님 결정 2026-12-18): DB 에 묶음 MC(supabase/multi-center.sql)가 있으면(list 의 multi_center)
 *   센터 칸이 체크 상자 묶음이 되어 센터 관리자에게 센터를 여러 곳 준다. 묶음이 없는 DB 는 지금처럼 센터 1곳만 고르는 칸.
 * DB 값은 owner / manager 그대로, 화면 표기만 "총괄 관리자" / "센터 관리자"(../accounts.ts roleLabel).
 */
import { centerLabel } from '../my-centers';
import {
  type AccountList,
  type AccountRow,
  type ApprovalRow,
  MANAGER_LABEL,
  OWNER_LABEL,
  accountBadges,
  callAccounts,
  centersOf,
  grantTarget,
  grantTargetMulti,
  isProtected,
  preApproveProblems,
  sameCenters,
} from '../accounts';
import { type AdminContext, hideScope } from '../boot';
import { eulReul } from '../../josa';
import { clear, emptyBox, emptyNotice, formatDateTime, h, notice, toast, uid } from '../dom';
import { clearFieldErrors, revealBox, showFieldErrors } from '../field-error';

const REQ = () => h('span', { class: 'adm-req' }, ' (필수)');
const OWNER_WARN = '총괄 관리자는 5개 센터 자료 전부와 관리자 계정을 바꿀 수 있습니다.';
/** 승인 대기 요청이 비었을 때 — 처리하면 비는 대기열이라 "아직"을 붙이지 않는다(확인 대기와 같은 기준 — dom.ts emptyText, 관리자 점검 N5) */
export const QUEUE_EMPTY_TEXT = '승인 대기 요청이 없습니다.';

/** 맡은 센터 이름(센터 차례, " · "로 잇기). 고른 센터가 없으면 "센터 없음" */
function centerNames(ctx: AdminContext, ids: readonly string[]): string {
  const names = ctx.centers.filter((c) => ids.includes(c.id)).map((c) => c.name);
  return names.length ? names.join(' · ') : ctx.centerName(ids[0] ?? null);
}

/** 여러 센터 체크 상자(묶음 MC 가 있는 DB). 칸 오류 글은 마지막 상자 아래(../field-error.ts 체크 묶음) */
function centerBoxes(ctx: AdminContext, init: readonly string[], prefix: string) {
  const legendId = uid(`${prefix}-centers`);
  const helpId = uid(`${prefix}-centers-help`);
  const boxes = ctx.centers.map((c) => h('input', { type: 'checkbox', class: 'adm-check__box', value: c.id, checked: init.includes(c.id) }));
  const box = h(
    'fieldset',
    { class: 'adm-fieldset', 'aria-labelledby': legendId, 'aria-describedby': helpId, 'data-acc-centers': '' },
    // 제목은 테두리 위에 놓인다 — 360 에서 두 줄로 접히지 않게 짧게, 나머지는 아래 도움말로
    h('legend', { id: legendId }, '맡을 센터', REQ()),
    h('p', { class: 'adm-help', id: helpId }, '센터 관리자만 · 여러 곳을 고를 수 있습니다.'),
    ctx.centers.map((c, i) => h('label', { class: 'adm-check' }, boxes[i], centerLabel(c))),
  );
  let before: boolean[] = [];
  return {
    box,
    boxes,
    value: () => boxes.filter((b) => b.checked && !b.disabled).map((b) => b.value),
    /** 총괄로 바꾸면 끄고 비운다. 다시 센터 관리자로 바꾸면 끄기 전에 고른 센터를 되살린다 */
    setDisabled: (off: boolean) => {
      if (off && !box.disabled) before = boxes.map((b) => b.checked);
      if (!off && box.disabled) boxes.forEach((b, i) => (b.checked = before[i] ?? false));
      box.disabled = off;
      for (const b of boxes) {
        b.disabled = off;
        if (off) b.checked = false;
      }
    },
    reset: () => {
      for (const b of boxes) b.checked = false;
    },
  };
}

/** 저장하기 전에 고르던 권한 · 센터 */
interface Picked {
  role: 'owner' | 'manager';
  ids: string[];
}

/**
 * 역할 고르기 + 소속 센터 고르기 한 쌍. 총괄 관리자를 고르면 센터 칸을 끈다(총괄은 센터 없음).
 * multi(묶음 MC 가 있는 DB)면 센터 칸이 체크 상자 묶음 — target() 이 center_ids 까지 만든다. 아니면 지금처럼 센터 1곳.
 * kept: 목록을 다시 읽기 전에 고르던 것(대표 센터는 저장된 init 것을 그대로 본다).
 */
function roleCenterPair(ctx: AdminContext, init: { role: 'owner' | 'manager'; center_id: string | null; center_ids?: string[] }, prefix: string, multi = false, kept?: Picked) {
  if (multi) return roleCentersMulti(ctx, init, prefix, kept);
  return roleCenterSingle(ctx, init, prefix, kept);
}

function roleCentersMulti(ctx: AdminContext, init: { role: 'owner' | 'manager'; center_id: string | null; center_ids?: string[] }, prefix: string, kept?: Picked) {
  const roleId = uid(`${prefix}-role`);
  const role = h('select', { id: roleId, class: 'adm-input' }, h('option', { value: 'manager' }, MANAGER_LABEL), h('option', { value: 'owner' }, OWNER_LABEL));
  role.value = kept?.role ?? init.role;
  const centers = centerBoxes(ctx, kept?.ids ?? centersOf({ role: init.role, center_id: init.center_id, center_ids: init.center_ids }), prefix);
  const sync = () => centers.setDisabled(role.value === 'owner');
  role.addEventListener('change', sync);
  sync();
  return {
    role,
    center: centers.boxes as HTMLElement | HTMLElement[],
    target: () => grantTargetMulti(role.value, centers.value(), init.center_id),
    centerValue: () => centers.value()[0] ?? '',
    need: '맡을 센터를 1곳 이상 고르세요.',
    reset: () => centers.reset(),
    fields: [h('div', { class: 'adm-field' }, h('label', { for: roleId }, '권한', REQ()), role), centers.box],
  };
}

function roleCenterSingle(ctx: AdminContext, init: { role: 'owner' | 'manager'; center_id: string | null }, prefix: string, kept?: Picked) {
  const roleId = uid(`${prefix}-role`);
  const centerId = uid(`${prefix}-center`);
  const role = h(
    'select',
    { id: roleId, class: 'adm-input' },
    h('option', { value: 'manager' }, MANAGER_LABEL),
    h('option', { value: 'owner' }, OWNER_LABEL),
  );
  role.value = kept?.role ?? init.role;
  const center = h(
    'select',
    { id: centerId, class: 'adm-input' },
    h('option', { value: '' }, '센터를 고르세요'),
    ctx.centers.map((c) => h('option', { value: c.id }, centerLabel(c))),
  );
  center.value = (kept ? kept.ids[0] : init.center_id) ?? '';
  const sync = () => {
    center.disabled = role.value === 'owner';
    if (center.disabled) center.value = '';
  };
  role.addEventListener('change', sync);
  sync();
  return {
    role,
    center: center as HTMLElement | HTMLElement[],
    target: (): ReturnType<typeof grantTargetMulti> => grantTarget(role.value, center.value),
    centerValue: () => center.value,
    need: '소속 센터를 고르세요.',
    reset: () => undefined,
    fields: [
      h('div', { class: 'adm-field' }, h('label', { for: roleId }, '권한', REQ()), role),
      h('div', { class: 'adm-field' }, h('label', { for: centerId }, '소속 센터(센터 관리자만)', REQ()), center),
    ],
  };
}

/** 카드 안 서버 거절 글: 눌렀던 단추 줄 바로 아래(총괄 결정 2026-12-15) */
function cardErrorBox() {
  const box = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-card-error': '' });
  return {
    box,
    hide: () => {
      box.hidden = true;
    },
    show: (err: unknown) => {
      box.textContent = err instanceof Error ? err.message : String(err);
      box.hidden = false;
      revealBox(box);
    },
  };
}

export async function accountsScreen(body: HTMLElement, ctx: AdminContext): Promise<void> {
  // 관리자 목록은 센터와 상관없이 전부, 칸마다 [소속 센터]가 따로 있다 — 머리글 센터 선택은 겹치므로 숨긴다
  hideScope();
  const section = (id: string, title: string, attr: string) => {
    const list = h('ul', { class: 'adm-list' });
    const status = h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…');
    const box = h('section', { class: 'adm-section', 'aria-labelledby': id, [attr]: '' }, h('h2', { id, class: 'adm-h2' }, title), status, list);
    return { box, list, status };
  };
  const pending = section('adm-acc-pending', '승인 대기 요청', 'data-acc-pending');
  const pre = section('adm-acc-pre', '사전 등록(첫 로그인 전)', 'data-acc-pre');
  const admins = section('adm-acc-list', '관리자 목록', 'data-acc-admins');

  // 사전 등록 칸은 목록을 읽어 여러 센터 묶음(MC)이 있는지 안 뒤 체크 상자로 바꾼다(처음은 센터 1곳 칸)
  let multi = false;
  let form = preApproveForm(ctx, () => void load(), false);
  body.append(pending.box, form, pre.box, admins.box);

  /** 저장하기 전에 고르던 권한 · 센터(승인 대기는 이메일 · 관리자 목록은 계정 번호별): 다른 카드를 처리해 목록을 다시 읽어도 남긴다 */
  const picks = new Map<string, Picked>();
  /** 사전 등록 [고치기]에서 고치던 이름 · 펼침 */
  const preEdits = new Map<string, { name: string; open: boolean }>();
  /** 카드에서 고른 것을 바꿀 때마다 적어 둔다 */
  const keepPicks = (card: HTMLElement, key: string, pair: ReturnType<typeof roleCenterPair>) =>
    card.addEventListener('change', () => {
      const boxes = (Array.isArray(pair.center) ? pair.center : [pair.center]) as (HTMLInputElement | HTMLSelectElement)[];
      const ids = boxes.filter((b) => (b instanceof HTMLInputElement ? b.checked : b.value)).map((b) => b.value);
      picks.set(key, { role: pair.role.value === 'owner' ? 'owner' : 'manager', ids });
    });

  /** 목록을 다시 읽는다. back: 처리한 카드가 사라지거나 새로 그려진 뒤 초점을 둘 곳 */
  async function load(back?: () => HTMLElement | null): Promise<void> {
    for (const s of [pending, pre, admins]) {
      s.status.textContent = '불러오는 중…';
      clear(s.list);
    }
    try {
      const data = await callAccounts<Partial<AccountList>>(ctx.supabase, { action: 'list' });
      const waiting = data.pending ?? [];
      const preList = data.pre_approved ?? [];
      const rows = data.admins ?? [];
      if (data.multi_center === true && !multi) {
        multi = true;
        const next = preApproveForm(ctx, () => void load(), true);
        form.replaceWith(next);
        form = next;
      }
      // 승인 대기가 있으면 맨 위 칸을 강조(1건 이상)
      pending.box.classList.toggle('adm-section--alert', waiting.length > 0);
      pending.status.textContent = waiting.length ? `${waiting.length}건 — 권한과 센터를 골라 승인하세요` : '0건';
      if (!waiting.length) pending.list.append(h('li', {}, emptyBox('승인 대기 없음', QUEUE_EMPTY_TEXT)));
      for (const r of waiting) pending.list.append(pendingCard(r));
      pre.status.textContent = `${preList.length}건`;
      if (!preList.length) pre.list.append(h('li', {}, emptyNotice('사전 등록', false)));
      for (const r of preList) pre.list.append(preCard(r));
      admins.status.textContent = `${rows.length}명`;
      if (!rows.length) admins.list.append(h('li', {}, emptyNotice('관리자', false)));
      for (const a of rows) admins.list.append(accountCard(a));
      // 새로 그리면 누른 단추가 사라진다 — 그 사이 다른 칸으로 옮겨 가지 않았을 때만 초점을 돌려준다
      if (back && (document.activeElement === document.body || !document.activeElement)) back()?.focus({ preventScroll: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      for (const s of [pending, pre, admins]) s.status.textContent = '';
      admins.list.append(h('li', {}, notice(msg, 'error')));
    }
  }

  /** 승인 · 거절로 카드가 사라진 뒤: 남은 건수 줄 */
  const toPending = () => {
    pending.status.tabIndex = -1;
    return pending.status;
  };
  /** 권한 저장 · 비활성화 뒤: 새로 그린 그 사람 카드의 단추 */
  const toCard = (a: AccountRow, attr: string) => () => admins.list.querySelector<HTMLElement>(`[data-admin-card="${CSS.escape(a.email ?? a.id)}"] [${attr}]`);

  function pendingCard(r: ApprovalRow): HTMLElement {
    const pair = roleCenterPair(ctx, { role: 'manager', center_id: null, center_ids: r.center_ids }, 'pend', multi, picks.get(r.email));
    const err = cardErrorBox();
    const approve = h('button', { type: 'button', class: 'adm-btn adm-btn--primary' }, '승인');
    const reject = h('button', { type: 'button', class: 'adm-btn adm-btn--danger' }, '거절');
    const busy = (on: boolean) => {
      approve.disabled = on;
      reject.disabled = on;
    };
    approve.addEventListener('click', async () => {
      err.hide();
      clearFieldErrors(card);
      const target = pair.target();
      if (!target) {
        showFieldErrors([[pair.center, pair.need]]);
        return;
      }
      if (target.role === 'owner' && !window.confirm(`${r.name}(${r.email})에게 총괄 관리자 권한을 줄까요? ${OWNER_WARN}`)) return;
      busy(true);
      try {
        await callAccounts(ctx.supabase, { action: 'approve_request', email: r.email, ...target });
        toast(`${r.name} 계정을 승인했습니다. 본인에게 알림이 가지 않으니 다시 로그인하라고 알려 주세요.`);
        picks.delete(r.email);
        await load(toPending);
      } catch (e) {
        err.show(e);
        busy(false);
      }
    });
    reject.addEventListener('click', async () => {
      if (!window.confirm(`${r.name}(${r.email})의 권한 요청을 거절할까요? 거절한 계정은 다시 요청할 수 없습니다(나중에 사전 등록으로 다시 줄 수 있음).`)) return;
      err.hide();
      busy(true);
      try {
        await callAccounts(ctx.supabase, { action: 'reject_request', email: r.email });
        toast('권한 요청을 거절했습니다.');
        picks.delete(r.email);
        await load(toPending);
      } catch (e) {
        err.show(e);
        busy(false);
      }
    });
    const card = h(
      'li',
      { class: 'adm-card', 'data-pending-card': r.email },
      h('p', { class: 'adm-badges' }, h('span', { class: 'adm-badge adm-badge--wait' }, '승인 대기')),
      h('p', { class: 'adm-card__title' }, r.name),
      h('p', { class: 'adm-card__meta' }, r.email),
      h('p', { class: 'adm-card__meta' }, `요청 ${formatDateTime(r.created_at)}`),
      h('div', { class: 'adm-card__fields' }, pair.fields),
      h('div', { class: 'adm-card__actions' }, approve, reject),
      err.box,
    );
    keepPicks(card, r.email, pair);
    return card;
  }

  function preCard(r: ApprovalRow): HTMLElement {
    const err = cardErrorBox();
    const cancel = h('button', { type: 'button', class: 'adm-btn' }, '취소');
    cancel.addEventListener('click', async () => {
      if (!window.confirm(`${r.email} 사전 등록을 취소할까요?`)) return;
      err.hide();
      cancel.disabled = true;
      try {
        await callAccounts(ctx.supabase, { action: 'cancel_pre_approve', email: r.email });
        toast('사전 등록을 취소했습니다.');
        forgetEdit();
        await load();
      } catch (e) {
        err.show(e);
        cancel.disabled = false;
      }
    });
    const label = r.role ? (r.role === 'owner' ? OWNER_LABEL : `${centerNames(ctx, centersOf(r))} 관리자`) : '—';
    // 고치기(관리자 점검 1219 D-4): 이름 · 역할 · 맡길 센터를 바꿔 같은 이메일로 다시 사전 등록(함수 pre_approve 가 그 줄을 고친다 — 취소 · 다시 등록 없이)
    const preKey = `pre:${r.email}`;
    const forgetEdit = () => {
      picks.delete(preKey);
      preEdits.delete(r.email);
    };
    const nameId = uid('pre-edit-name');
    const nameInput = h('input', { id: nameId, type: 'text', class: 'adm-input', maxlength: 50, value: preEdits.get(r.email)?.name ?? r.name }) as HTMLInputElement;
    const pair = roleCenterPair(ctx, { role: r.role ?? 'manager', center_id: r.center_id, center_ids: r.center_ids }, 'pre-edit', multi, picks.get(preKey));
    const saveEdit = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-pre-save': '' }, '고친 내용 저장');
    const card: HTMLElement = h('li', { class: 'adm-card', 'data-pre-card': r.email });
    saveEdit.addEventListener('click', async () => {
      err.hide();
      clearFieldErrors(card);
      const name = nameInput.value.trim();
      if (!name) {
        showFieldErrors([[nameInput, '이름을 적으세요.']]);
        return;
      }
      const target = pair.target();
      if (!target) {
        showFieldErrors([[pair.center, pair.need]]);
        return;
      }
      if (target.role === 'owner' && r.role !== 'owner' && !window.confirm(`${r.email} 계정을 총괄 관리자로 등록할까요? ${OWNER_WARN}`)) return;
      saveEdit.disabled = true;
      try {
        await callAccounts(ctx.supabase, { action: 'pre_approve', email: r.email, name, ...target });
        toast('사전 등록을 고쳤습니다.');
        forgetEdit();
        await load();
      } catch (e) {
        err.show(e);
        saveEdit.disabled = false;
      }
    });
    const edit = h(
      'details',
      { class: 'adm-pre-edit', 'data-pre-edit': '', open: preEdits.get(r.email)?.open === true },
      h('summary', { class: 'adm-find-more__summary' }, '고치기(이름 · 권한 · 센터)'),
      h('div', { class: 'adm-field' }, h('label', { for: nameId }, '이름(화면 표시용)', REQ()), nameInput),
      pair.fields,
      h('div', { class: 'adm-card__actions' }, saveEdit),
    );
    card.append(
      h('p', { class: 'adm-badges' }, h('span', { class: 'adm-badge' }, label), h('span', { class: 'adm-badge' }, '첫 로그인 전')),
      h('p', { class: 'adm-card__title' }, r.name),
      h('p', { class: 'adm-card__meta' }, r.email),
      h('p', { class: 'adm-card__meta' }, `등록 ${formatDateTime(r.updated_at ?? r.created_at)}`),
      edit,
      h('div', { class: 'adm-card__actions' }, cancel),
      err.box,
    );
    keepPicks(card, preKey, pair);
    const keepEdit = () => preEdits.set(r.email, { name: nameInput.value, open: edit.open });
    nameInput.addEventListener('input', keepEdit);
    edit.addEventListener('toggle', () => {
      if (edit.isConnected) keepEdit();
    });
    return card;
  }

  function accountCard(a: AccountRow): HTMLElement {
    const self = a.id === ctx.admin.id;
    const badges = accountBadges(a, centerNames(ctx, centersOf(a)), self);
    const err = cardErrorBox();
    const parts: (HTMLElement | null)[] = [];
    let accPair: ReturnType<typeof roleCenterPair> | null = null;

    if (!isProtected(a, ctx.admin.id)) {
      const pair = roleCenterPair(ctx, { role: a.role, center_id: a.center_id, center_ids: a.center_ids }, 'acc', multi, picks.get(a.id));
      accPair = pair;
      const save = h('button', { type: 'button', class: 'adm-btn', 'data-acc-save': '' }, '권한 저장');
      save.addEventListener('click', async () => {
        err.hide();
        clearFieldErrors(card);
        const target = pair.target();
        if (!target) {
          showFieldErrors([[pair.center, pair.need]]);
          return;
        }
        // 여러 센터 칸이면 맡은 센터 묶음을 견준다(차례 무시). 센터 1곳 칸은 지금과 같이 대표 센터만
        const same = target.center_ids ? target.role === a.role && sameCenters(target.center_ids, centersOf(a)) : target.role === a.role && target.center_id === a.center_id;
        if (same) {
          err.show(new Error('바뀐 권한이 없습니다.'));
          return;
        }
        if (target.role === 'owner' && a.role !== 'owner' && !window.confirm(`${a.name}에게 총괄 관리자 권한을 줄까요? ${OWNER_WARN}`)) return;
        if (target.role === 'manager' && a.role === 'owner' && !window.confirm(`${a.name}${eulReul(a.name)} 센터 관리자로 바꿀까요? 관리자 계정 화면을 더 쓸 수 없습니다.`)) return;
        save.disabled = true;
        try {
          await callAccounts(ctx.supabase, { action: 'update', user_id: a.id, ...target });
          toast('권한을 바꿨습니다.');
          picks.delete(a.id);
          await load(toCard(a, 'data-acc-save'));
        } catch (e) {
          err.show(e);
          save.disabled = false;
        }
      });
      const toggle = h('button', { type: 'button', class: `adm-btn${a.disabled ? '' : ' adm-btn--danger'}`, 'data-acc-toggle': '' }, a.disabled ? '다시 활성화' : '비활성화');
      toggle.addEventListener('click', async () => {
        const question = a.disabled
          ? `${a.name} 계정을 다시 쓸 수 있게 할까요?`
          : `${a.name} 계정을 비활성화할까요? 이 계정은 바로 관리자 자료를 볼 수 없고 더 이상 로그인할 수 없습니다.`;
        if (!window.confirm(question)) return;
        err.hide();
        toggle.disabled = true;
        try {
          await callAccounts(ctx.supabase, { action: a.disabled ? 'enable' : 'disable', user_id: a.id });
          toast(a.disabled ? '다시 활성화했습니다.' : '비활성화했습니다.');
          await load(toCard(a, 'data-acc-toggle'));
        } catch (e) {
          err.show(e);
          toggle.disabled = false;
        }
      });
      parts.push(h('div', { class: 'adm-card__fields' }, pair.fields), h('div', { class: 'adm-card__actions' }, save, toggle), err.box);
    } else {
      parts.push(h('p', { class: 'adm-help' }, a.is_master ? '마스터 계정은 권한을 바꾸거나 비활성화할 수 없습니다.' : '내 계정의 권한은 다른 총괄 관리자가 바꿉니다.'));
    }

    const card = h(
      'li',
      { class: `adm-card${a.disabled ? ' adm-card--muted' : ''}`, 'data-admin-card': a.email ?? a.id },
      // 꼬리표 줄을 제목 위에(총괄 결정 D1)
      h('p', { class: 'adm-badges' }, badges.map((b) => h('span', { class: 'adm-badge' }, b))),
      h('p', { class: 'adm-card__title' }, a.name),
      h('p', { class: 'adm-card__meta' }, a.email ?? '—'),
      h('p', { class: 'adm-card__meta' }, `최근 로그인 ${formatDateTime(a.last_sign_in_at)}`),
      ...parts,
    );
    if (accPair) keepPicks(card, a.id, accPair);
    return card;
  }

  await load();
}

/** Google 계정 사전 등록(예전 초대 메일 칸을 바꿈) */
function preApproveForm(ctx: AdminContext, onDone: () => void, multi: boolean): HTMLElement {
  const emailId = uid('pre-email');
  const nameId = uid('pre-name');
  const email = h('input', { id: emailId, type: 'email', class: 'adm-input', autocomplete: 'off', required: true, placeholder: '예: name@gmail.com' });
  const name = h('input', { id: nameId, type: 'text', class: 'adm-input', required: true, maxlength: 50, placeholder: '예: 홍길동' });
  const pair = roleCenterPair(ctx, { role: 'manager', center_id: ctx.scope, center_ids: ctx.scope ? [ctx.scope] : [] }, 'pre', multi);
  const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });
  const submit = h('button', { type: 'submit', class: 'adm-btn adm-btn--primary' }, '사전 등록');

  const form = h(
    'form',
    { class: 'adm-form adm-section', novalidate: true, 'aria-labelledby': 'adm-pre-approve', 'data-pre-form': '' },
    h('h2', { id: 'adm-pre-approve', class: 'adm-h2' }, 'Google 계정 사전 등록'),
    h('p', { class: 'adm-intro' }, '등록한 Google 계정으로 처음 로그인하면 바로 아래 권한으로 들어옵니다. 센터 관리자는 고른 센터 자료만 볼 수 있습니다.'),
    h('div', { class: 'adm-field' }, h('label', { for: emailId }, 'Google 계정 이메일', REQ()), email),
    h('div', { class: 'adm-field' }, h('label', { for: nameId }, '이름(화면 표시용)', REQ()), name),
    pair.fields,
    errorBox,
    h('div', { class: 'adm-form__actions' }, submit),
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    clearFieldErrors(form);
    /** 묶음 상자(등록 단추 위)에 글. 걸린 칸은 칸 바로 아래에도 · 첫 칸으로 초점, 칸이 없으면(서버 거절) 상자를 화면 안으로(../field-error.ts) */
    const fail = (msg: string, fields: [HTMLElement | HTMLElement[], string][] = []) => {
      errorBox.textContent = msg;
      errorBox.hidden = false;
      if (!showFieldErrors(fields, { box: errorBox })) revealBox(errorBox);
    };
    const values = { email: email.value, name: name.value, role: pair.role.value, center_id: pair.centerValue() };
    const controls = { email, name, center: pair.center };
    // 칸 오류는 한 번에 모두
    const bad = preApproveProblems(values).map(([k, m]): [HTMLElement | HTMLElement[], string] => [controls[k], k === 'center' ? pair.need : m]);
    if (bad.length) return fail(bad.map(([, m]) => m).join(' '), bad);
    const target = pair.target();
    if (!target) return fail('권한을 확인하세요.');
    if (target.role === 'owner' && !window.confirm(`${email.value.trim()} 계정을 총괄 관리자로 등록할까요? ${OWNER_WARN}`)) return;
    submit.disabled = true;
    try {
      const res = await callAccounts<{ status?: string }>(ctx.supabase, {
        action: 'pre_approve',
        email: email.value.trim(),
        name: name.value.trim(),
        ...target,
      });
      // 같은 이메일이 이미 권한을 요청해 두었으면 함수가 바로 승인한다
      toast(res?.status === 'approved' ? '이미 요청한 계정이라 바로 승인했습니다.' : '사전 등록했습니다. 그 계정으로 처음 로그인하면 바로 들어옵니다.');
      form.reset();
      pair.reset();
      pair.role.value = 'manager';
      pair.role.dispatchEvent(new Event('change'));
      onDone();
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
    } finally {
      submit.disabled = false;
    }
  });
  return form;
}
