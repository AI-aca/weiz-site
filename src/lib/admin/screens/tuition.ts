/**
 * 교습비 안내(docs/08): 센터별 교습비 표 보기 · 고치기 · 바로 앞 값으로 되돌리기.
 * 고치기는 총괄 관리자만(DB 정책 center_tuition_owner_*). 센터 관리자는 자기 센터 표를 보기만 한다.
 * 표가 없는 DB(묶음 TU 적용 전)는 저장소의 값(지금 방문자 화면)을 보이고 보기만 된다.
 * 저장은 미리보기 창 안에서만 한다(방문자 화면 모양을 보고 누르게).
 */
import { repoTuition } from '../../tuition';
import { hideScope, onUnmount, showScope, type AdminContext } from '../boot';
import { clear, emptyBox, errorRow, formatDate, formatDateTime, h, loadErrorText, notice, toast, uid } from '../dom';
import { clearFieldErrors, revealBox, showFieldErrors } from '../field-error';
import { EDITED_LABEL } from '../review-ui';
import { MAX_ROWS, TUITION_TEXT as T, changeText, loadTuition, rowProblems, sameValue, saveTuition, tidyCourse, tidyFee, type FeeRow, type TuitionSaved, type TuitionValue } from '../tuition-edit';
import { feeTable, openTuitionPreview } from '../tuition-preview';

export async function tuitionScreen(body: HTMLElement, ctx: AdminContext): Promise<void> {
  const centerId = ctx.scope;
  if (!centerId) {
    body.append(notice(T.pickCenter));
    return;
  }
  const loaded = await loadTuition(ctx.supabase, centerId);
  clear(body);
  if (loaded.kind === 'error') {
    body.append(errorRow(`교습비를 불러오지 못했습니다. ${loadErrorText(loaded.error)}`, () => void tuitionScreen(body, ctx)));
    return;
  }
  const saved: TuitionSaved | null = loaded.kind === 'ok' ? loaded.row : null;
  const repo = repoTuition(centerId);
  const now: TuitionValue = saved
    ? { asOf: saved.as_of, rows: saved.rows }
    : { asOf: repo?.asOf ?? null, rows: (repo?.rows ?? []).map(([course, fee]): FeeRow => [course, fee]) };
  const canEdit = ctx.isOwner && loaded.kind === 'ok';
  const center = ctx.centerName(centerId);

  /** 저장 · 되돌리기 뒤: 다시 읽어 그리고 첫 단추로 초점 */
  const reload = async (message: string) => {
    await tuitionScreen(body, ctx);
    body.querySelector<HTMLElement>('[data-tuition-edit]')?.focus();
    toast(message);
  };

  function view(): void {
    clear(body);
    if (ctx.isOwner || ctx.multi) showScope();
    const edit = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-tuition-edit': '', onclick: form }, now.rows.length ? T.edit : T.create);
    const prev: TuitionValue | null = saved?.prev_rows ? { asOf: saved.prev_as_of, rows: saved.prev_rows } : null;
    const revert = prev
      ? h('button', { type: 'button', class: 'adm-btn', 'data-tuition-revert': '' }, T.revert)
      : null;
    if (prev && revert) {
      revert.addEventListener('click', () =>
        openTuitionPreview({
          centerId: centerId as string,
          value: prev,
          title: T.revertTitle,
          changes: changeText(now, prev),
          action: T.revertDo,
          opener: revert,
          run: () => saveTuition(ctx.supabase, centerId as string, saved, prev),
          failed: (problem) => toast(problem, 'error'),
          done: () => void reload(T.reverted),
        }),
      );
    }
    body.append(
      h('p', { class: 'adm-intro' }, T.intro(center)),
      ...(loaded.kind === 'missing' ? [h('p', { class: 'adm-lock-note', 'data-tuition-not-ready': '' }, T.notReady)] : []),
      ...(ctx.isOwner ? [] : [h('p', { class: 'adm-lock-note', 'data-tuition-view-only': '' }, T.viewOnly)]),
      ...(canEdit ? [h('p', { class: 'adm-intro' }, T.later), h('div', { class: 'adm-fee-tools' }, edit, revert)] : []),
    );
    if (!now.rows.length) {
      body.append(emptyBox(T.empty, canEdit ? `[${T.create}]를 누르세요.` : ''));
      return;
    }
    const edited = saved?.prev_rows ? ` · ${EDITED_LABEL} ${formatDateTime(saved.updated_at)}` : '';
    body.append(
      h('p', { class: 'adm-count', 'data-tuition-count': '' }, `${now.rows.length}건 · ${now.asOf ? `${T.asOf} ${formatDate(now.asOf)}` : T.noDate}${edited}`),
      feeTable(now.rows, `${center} 교습비`),
    );
  }

  function form(): void {
    clear(body);
    // 고치는 동안에는 센터를 바꾸지 못하게(적은 것이 말없이 사라지지 않게)
    hideScope();
    let rows: FeeRow[] = now.rows.length ? now.rows.map(([c, f]): FeeRow => [c, f]) : [['', '']];
    let dropped: { at: number; row: FeeRow } | null = null;
    const dateId = uid('asof');
    const listId = uid('fees');
    const date = h('input', { id: dateId, type: 'date', class: 'adm-input', value: now.asOf ?? '', 'aria-describedby': `${dateId}-help`, 'data-tuition-asof': '' });
    const list = h('ol', { class: 'adm-fact-rows', 'data-fee-rows': '' });
    const add = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-fee-add': '' }, T.add);
    const status = h('p', { class: 'adm-help adm-fact-undo', 'aria-live': 'polite', 'data-fee-status': '' });
    const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });

    const tidy = (): TuitionValue => ({ asOf: date.value || null, rows: rows.map(([c, f]): FeeRow => [tidyCourse(c), tidyFee(f)]) });
    const dirty = () => !sameValue(tidy(), now) && !(rows.length === 1 && !rows[0][0] && !rows[0][1] && !date.value && !now.rows.length);
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty()) e.preventDefault();
    };
    window.addEventListener('beforeunload', onLeave);
    const stop = () => window.removeEventListener('beforeunload', onLeave);
    onUnmount(stop);
    const close = () => {
      stop();
      view();
      body.querySelector<HTMLElement>('[data-tuition-edit]')?.focus();
    };

    const move = (i: number, by: -1 | 1) => {
      const next = [...rows];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      rows = next;
      draw(`${i + by}-${by < 0 ? 'up' : 'down'}`);
    };

    function drawStatus(): void {
      status.replaceChildren();
      if (!dropped) return;
      const back = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-fee-undrop': '', disabled: rows.length >= MAX_ROWS }, T.undrop);
      back.addEventListener('click', () => {
        if (!dropped) return;
        const at = Math.min(dropped.at, rows.length);
        rows = [...rows.slice(0, at), dropped.row, ...rows.slice(at)];
        dropped = null;
        draw(`${at}-course`);
      });
      status.append(`${T.dropped(dropped.at + 1)} `, back);
    }

    function draw(focusKey?: string): void {
      list.replaceChildren(
        ...rows.map((row, i) => {
          const field = (k: 0 | 1, label: string, name: 'course' | 'fee', attrs: Record<string, string | number>) => {
            const id = uid(`fee-${name}`);
            const input = h('input', { id, type: 'text', class: 'adm-input', autocomplete: 'off', value: row[k], 'data-focus-key': `${i}-${name}`, ...attrs });
            input.addEventListener('input', () => (row[k] = input.value));
            // 칸을 나갈 때 쉼표 · 대문자를 맞춰 보인다
            input.addEventListener('blur', () => {
              row[k] = k ? tidyFee(input.value) : tidyCourse(input.value);
              if (input.value !== row[k]) input.value = row[k];
            });
            // 한글 조합 중이 아닌 Enter 는 다음 칸으로(표를 다 적기 전에 미리보기가 열리지 않게)
            input.addEventListener('keydown', (e) => {
              if (e.key !== 'Enter' || e.isComposing) return;
              e.preventDefault();
              const all = [...list.querySelectorAll<HTMLElement>('input')];
              (all[all.indexOf(input) + 1] ?? add).focus();
            });
            return h('div', { class: 'adm-fee-cell' }, h('label', { class: 'sr-only', for: id }, `${i + 1}번째 줄 ${label}`), input);
          };
          const tool = (label: string, name: 'up' | 'down' | 'drop', off: boolean, onclick: () => void) =>
            h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-focus-key': `${i}-${name}`, [`data-fee-${name}`]: '', disabled: off, 'aria-label': `${i + 1}번째 줄 ${label}`, onclick }, label);
          return h(
            'li',
            { class: 'adm-fee-row', 'data-fee-row': String(i + 1) },
            field(0, '과정 이름', 'course', { 'data-fee-course': '' }),
            field(1, '금액', 'fee', { 'data-fee-amount': '' }),
            h(
              'div',
              { class: 'adm-fact-row__tools', role: 'group', 'aria-label': `${i + 1}번째 줄 순서 · 빼기` },
              tool('위로', 'up', i === 0, () => move(i, -1)),
              tool('아래로', 'down', i === rows.length - 1, () => move(i, 1)),
              tool('빼기', 'drop', false, () => {
                dropped = row[0].trim() || row[1].trim() ? { at: i, row } : null;
                rows = rows.filter((r) => r !== row);
                draw(dropped ? 'undrop' : rows.length ? `${Math.min(i, rows.length - 1)}-course` : 'add');
              }),
            ),
          );
        }),
      );
      add.disabled = rows.length >= MAX_ROWS;
      drawStatus();
      if (add.disabled) status.append(` ${T.full}`);
      if (!focusKey) return;
      if (focusKey === 'add') add.focus();
      else if (focusKey === 'undrop') status.querySelector<HTMLElement>('[data-fee-undrop]')?.focus();
      else {
        const target = list.querySelector<HTMLButtonElement | HTMLInputElement>(`[data-focus-key="${focusKey}"]`);
        (target && !target.disabled ? target : list.querySelector<HTMLElement>(`[data-focus-key="${focusKey.split('-')[0]}-course"]`))?.focus();
      }
    }

    add.addEventListener('click', () => {
      rows = [...rows, ['', '']];
      dropped = null;
      draw(`${rows.length - 1}-course`);
    });
    const next = h('button', { type: 'submit', class: 'adm-btn adm-btn--primary', 'data-tuition-preview': '' }, T.preview);
    const cancel = h('button', { type: 'button', class: 'adm-btn', 'data-tuition-cancel': '' }, T.cancel);
    cancel.addEventListener('click', () => {
      if (!dirty() || window.confirm(T.leave)) close();
    });
    const el = h(
      'form',
      { class: 'adm-form adm-form--page', novalidate: true, 'data-tuition-form': '' },
      h('p', { class: 'adm-intro' }, `${center} 교습비를 고칩니다. ${T.later}`),
      h('div', { class: 'adm-field' }, h('label', { for: dateId }, T.asOf, h('span', { class: 'adm-req' }, ' (선택)')), date, h('p', { class: 'adm-help', id: `${dateId}-help` }, T.asOfHelp)),
      h(
        'fieldset',
        { class: 'adm-field adm-fact-list', 'aria-describedby': `${listId}-help` },
        h('legend', {}, T.list, h('span', { class: 'adm-req' }, ' (필수)')),
        h('p', { class: 'adm-help', id: `${listId}-help` }, T.listHelp),
        h('div', { class: 'adm-fee-head', 'aria-hidden': 'true' }, h('span', {}, '과정 이름'), h('span', {}, '금액(원)')),
        list,
        h('div', { class: 'adm-fact-list__foot' }, add, status),
      ),
      errorBox,
      h('div', { class: 'adm-form__actions' }, next, cancel),
    );
    const fail = (text: string) => {
      errorBox.textContent = text;
      errorBox.hidden = false;
      revealBox(errorBox);
    };
    el.addEventListener('submit', (e) => {
      e.preventDefault();
      errorBox.hidden = true;
      clearFieldErrors(el);
      // 과정 이름 · 금액이 모두 빈 줄은 넣지 않은 줄로 본다
      const kept = tidy();
      rows = kept.rows.filter(([c, f]) => c || f);
      kept.rows = rows;
      draw();
      if (!rows.length) return fail(T.noRows);
      const problems = rowProblems(rows);
      if (problems.length) {
        showFieldErrors(problems.map((p) => [list.querySelector<HTMLElement>(`[data-focus-key="${p.at}-${p.field}"]`), p.text]));
        return;
      }
      if (sameValue(kept, now)) return fail(T.noChange);
      openTuitionPreview({
        centerId: centerId as string,
        value: { asOf: kept.asOf, rows: rows.map(([c, f]): FeeRow => [c, f]) },
        title: T.previewTitle,
        changes: changeText(now, kept),
        action: T.save,
        opener: next,
        run: () => saveTuition(ctx.supabase, centerId as string, saved, kept),
        failed: (problem) => (el.isConnected ? fail(problem) : toast(problem, 'error')),
        done: () => {
          stop();
          void reload(T.saved);
        },
      });
    });
    draw();
    body.append(el);
    date.focus();
  }

  view();
}
