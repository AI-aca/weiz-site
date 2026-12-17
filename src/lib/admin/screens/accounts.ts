/**
 * 관리자 계정(owner 만, docs/08): 센터 관리자 초대(이메일), 센터 지정, 비활성화.
 * 초대 메일의 링크는 /admin/reset/ 으로 와서 비밀번호를 정한다.
 */
import { type AccountRow, callAccounts } from '../accounts';
import { type AdminContext, hideScope } from '../boot';
import { clear, emptyText, formatDateTime, h, notice, toast, uid } from '../dom';
import { clearFieldErrors, revealBox, showFieldErrors } from '../field-error';

export async function accountsScreen(body: HTMLElement, ctx: AdminContext): Promise<void> {
  // 관리자 목록은 센터와 상관없이 전부, 초대 칸에는 [소속 센터]가 따로 있다 — 머리글 센터 선택은 겹치므로 숨긴다
  hideScope();
  const listBox = h('section', { class: 'adm-section', 'aria-labelledby': 'adm-acc-list' }, h('h2', { id: 'adm-acc-list', class: 'adm-h2' }, '관리자 목록'));
  const list = h('ul', { class: 'adm-list' });
  const status = h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…');
  listBox.append(status, list);

  body.append(inviteForm(ctx, () => void load()), listBox);

  async function load(): Promise<void> {
    status.textContent = '불러오는 중…';
    clear(list);
    try {
      const { admins } = await callAccounts<{ admins: AccountRow[] }>(ctx.supabase, { action: 'list' });
      status.textContent = `${admins.length}명`;
      if (admins.length === 0) list.append(h('li', {}, notice(emptyText('관리자', false))));
      for (const a of admins) list.append(accountCard(a));
    } catch (err) {
      status.textContent = '';
      list.append(h('li', {}, notice(err instanceof Error ? err.message : String(err), 'error')));
    }
  }

  function accountCard(a: AccountRow): HTMLElement {
    const self = a.id === ctx.admin.id;
    const badges = [a.role === 'owner' ? '통합 관리자' : `${ctx.centerName(a.center_id)} 관리자`];
    if (a.disabled) badges.push('비활성');
    else if (!a.confirmed) badges.push('초대 수락 전');
    if (self) badges.push('나');

    const controls: HTMLElement[] = [];
    // 서버가 거절한 글: 이 카드의 단추 줄 바로 아래(눌렀던 단추 가까이 — 총괄 결정 2026-12-15, 4초 뒤 사라지는 알림 띠 대신)
    const cardError = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-card-error': '' });
    const failCard = (err: unknown) => {
      cardError.textContent = err instanceof Error ? err.message : String(err);
      cardError.hidden = false;
      revealBox(cardError);
    };
    if (a.role === 'manager') {
      const id = uid('acc-center');
      const select = h(
        'select',
        { id, class: 'adm-input' },
        ctx.centers.map((c) => h('option', { value: c.id }, c.name)),
      );
      select.value = a.center_id ?? '';
      const save = h('button', { type: 'button', class: 'adm-btn' }, '센터 변경');
      save.addEventListener('click', async () => {
        if (select.value === a.center_id) return;
        cardError.hidden = true;
        save.disabled = true;
        try {
          await callAccounts(ctx.supabase, { action: 'update', user_id: a.id, center_id: select.value });
          toast('소속 센터를 바꿨습니다.');
          await load();
        } catch (err) {
          failCard(err);
          save.disabled = false;
        }
      });
      // 이름표는 입력 칸 이름표 모양(총괄 결정 D7 — adm-filter--field)
      controls.push(h('div', { class: 'adm-filter adm-filter--field' }, h('label', { for: id }, '소속 센터'), select), save);
    }
    if (!self) {
      const toggle = h('button', { type: 'button', class: `adm-btn${a.disabled ? '' : ' adm-btn--danger'}` }, a.disabled ? '다시 활성화' : '비활성화');
      toggle.addEventListener('click', async () => {
        const question = a.disabled
          ? `${a.name} 계정을 다시 쓸 수 있게 할까요?`
          : `${a.name} 계정을 비활성화할까요? 이 계정은 더 이상 로그인할 수 없습니다(이미 열린 화면은 최대 1시간 안에 끊깁니다).`;
        if (!window.confirm(question)) return;
        cardError.hidden = true;
        toggle.disabled = true;
        try {
          await callAccounts(ctx.supabase, { action: a.disabled ? 'enable' : 'disable', user_id: a.id });
          toast(a.disabled ? '다시 활성화했습니다.' : '비활성화했습니다.');
          await load();
        } catch (err) {
          failCard(err);
          toggle.disabled = false;
        }
      });
      controls.push(toggle);
    }

    return h(
      'li',
      { class: `adm-card${a.disabled ? ' adm-card--muted' : ''}` },
      // 꼬리표 줄을 제목 위에(총괄 결정 D1)
      h('p', { class: 'adm-badges' }, badges.map((b) => h('span', { class: 'adm-badge' }, b))),
      h('p', { class: 'adm-card__title' }, a.name),
      h('p', { class: 'adm-card__meta' }, a.email ?? '—'),
      h('p', { class: 'adm-card__meta' }, `최근 로그인 ${formatDateTime(a.last_sign_in_at)}`),
      controls.length ? h('div', { class: 'adm-card__actions' }, controls) : null,
      controls.length ? cardError : null,
    );
  }

  await load();
}

const REQ = () => h('span', { class: 'adm-req' }, ' (필수)');

function inviteForm(ctx: AdminContext, onDone: () => void): HTMLElement {
  const emailId = uid('inv-email');
  const nameId = uid('inv-name');
  const centerId = uid('inv-center');
  const email = h('input', { id: emailId, type: 'email', class: 'adm-input', autocomplete: 'off', required: true });
  const name = h('input', { id: nameId, type: 'text', class: 'adm-input', required: true, placeholder: '예: 송도 실장' });
  const center = h(
    'select',
    { id: centerId, class: 'adm-input', required: true },
    h('option', { value: '' }, '센터를 고르세요'),
    ctx.centers.map((c) => h('option', { value: c.id }, c.name)),
  );
  if (ctx.scope) center.value = ctx.scope;
  const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });
  const submit = h('button', { type: 'submit', class: 'adm-btn adm-btn--primary' }, '초대 메일 보내기');

  const form = h(
    'form',
    { class: 'adm-form adm-section', novalidate: true, 'aria-labelledby': 'adm-invite' },
    h('h2', { id: 'adm-invite', class: 'adm-h2' }, '센터 관리자 초대'),
    h('p', { class: 'adm-intro' }, '초대 메일의 링크를 누르면 비밀번호(10자 이상)를 정하고 로그인합니다. 초대한 관리자는 고른 센터 자료만 볼 수 있습니다.'),
    // 세 칸 모두 아래 submit 검사가 막는다 — (필수)(총괄 결정 D3)
    h('div', { class: 'adm-field' }, h('label', { for: emailId }, '이메일', REQ()), email),
    h('div', { class: 'adm-field' }, h('label', { for: nameId }, '이름(화면 표시용)', REQ()), name),
    h('div', { class: 'adm-field' }, h('label', { for: centerId }, '소속 센터', REQ()), center),
    errorBox,
    h('div', { class: 'adm-form__actions' }, submit),
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    clearFieldErrors(form);
    /** 묶음 상자(초대 단추 위)에 글. 걸린 칸은 칸 바로 아래에도 · 첫 칸으로 초점, 칸이 없으면(서버 거절) 상자를 화면 안으로(../field-error.ts) */
    const fail = (msg: string, fields: [HTMLElement, string][] = []) => {
      errorBox.textContent = msg;
      errorBox.hidden = false;
      if (!showFieldErrors(fields, { box: errorBox })) revealBox(errorBox);
    };
    // 칸 오류는 한 번에 모두
    const bad: [HTMLElement, string][] = [];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) bad.push([email, '이메일 주소를 확인하세요.']);
    if (!name.value.trim()) bad.push([name, '이름을 입력하세요.']);
    if (!center.value) bad.push([center, '소속 센터를 고르세요.']);
    if (bad.length) return fail(bad.map(([, m]) => m).join(' '), bad);
    submit.disabled = true;
    try {
      await callAccounts(ctx.supabase, {
        action: 'invite',
        email: email.value.trim(),
        name: name.value.trim(),
        center_id: center.value,
        redirect_to: `${location.origin}/admin/reset/`,
      });
      toast('초대 메일을 보냈습니다.');
      form.reset();
      onDone();
    } catch (err) {
      fail(err instanceof Error ? err.message : String(err));
    } finally {
      submit.disabled = false;
    }
  });
  return form;
}
