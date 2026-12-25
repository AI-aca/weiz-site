/**
 * 센터 정보(docs/08): 주소·전화·운영시간·지도 링크·좌표·법인 정보·개인정보 보호책임자.
 * 카카오톡 채널(kakao_url)은 쓰지 않아 입력 칸이 없다(원장 결정 2026-12-12). DB 칸은 남아 있고 저장 때 건드리지 않는다.
 * 센터 관리자는 자기 센터만(RLS centers_update). 노출·순서는 통합 관리자만.
 * 정기 휴무 요일(관리자 점검 1219 D-3 — 묶음 CD centers.closed_weekdays): 월~토 고르기 칸(일요일은 늘 막힘). 방문자 예약 · 관리자 예약 고치기 · 서버 트리거가 이 값을 쓴다.
 *   칸이 없는 DB(묶음 CD 미적용)에서는 고르기 칸 대신 안내 한 줄 — 예약은 지금처럼 운영시간 글을 읽어 막는다. 아직 고르지 않은 센터(null)는 운영시간 글에서 읽은 요일을 처음 값으로 보인다.
 * 센터 정보는 빌드 시 정적으로 만들어지므로 저장 후 사이트를 다시 빌드해야 방문자 화면에 반영된다(docs/02).
 */
import { ACCESS_TEXT, accessLostText } from '../access';
import { onScopeLeave, onUnmount, type AdminContext } from '../boot';
import { centerChanges, centerMerge, tidyPhone } from '../center-save';
import { closeToast, errorText, h, loadErrorText, notice, toast, uid } from '../dom';
import { clearFieldErrors, revealBox, showFieldErrors } from '../field-error';
import { SUBJECT } from '../labels';
import { coordCheck, type CoordName } from '../center-coord';
import { closedWeekdays, closedWeekdaysColumn } from '../../booking-more';
import { SITE_TEXT } from '../review-ui';
import { guardLeave } from '../leave-guard';

export const CLOSED_TEXT = {
  legend: '정기 휴무 요일',
  help: '고른 요일에는 방문자 예약 · 관리자 예약 고치기에서 날짜를 고를 수 없습니다. 일요일은 늘 예약을 받지 않습니다. 명절 · 공휴일은 따로 막지 않습니다.',
  fromHours: '아직 고르지 않아 운영시간 글에서 읽은 요일을 먼저 골라 두었습니다. 저장하면 이 요일로 정해집니다.',
  missing: '정기 휴무 요일을 저장하는 자리가 서버에 아직 없습니다(준비 중). 지금은 운영시간 글의 "(… 정기휴무)"를 읽어 예약을 막습니다.',
  /** 방문자 예약 양식은 빌드 때 값이 들어간다(채점 #269 권고 R2) */
  rebuild: '방문자 예약 양식은 저장 뒤 사이트를 다시 반영해야 바뀐 요일로 막습니다. 그 전에 들어온 그 요일 예약은 서버가 정기 휴무로 거절합니다.',
  /** 운영시간 글과 고른 요일이 다를 때(채점 #269 권고 R5) */
  mismatch: (text: string, picked: string) => `운영시간 글에는 ${text ? `${text} 휴무로` : '정기 휴무가 없는 것으로'} 읽히는데, 고른 정기 휴무는 ${picked || '없음'}입니다. 예약은 고른 요일로 막습니다 — 방문자에게 보이는 운영시간 글도 맞춰 고쳐 주세요.`,
} as const;
const WEEKDAYS: [number, string][] = [[1, '월'], [2, '화'], [3, '수'], [4, '목'], [5, '금'], [6, '토']];
/** [1, 3] → "월 · 수요일", [] → "" */
export const dayNames = (days: readonly number[]): string => {
  const names = WEEKDAYS.filter(([d]) => days.includes(d)).map(([, n]) => n);
  return names.length ? `${names.join(' · ')}요일` : '';
};
/** 운영시간 글에서 읽은 휴무(일요일 빼고)와 고른 요일이 다르면 그 안내 글(글을 못 읽으면 null — 견줄 수 없음) */
export function closedMismatch(hours: string, picked: readonly number[]): string | null {
  const read = closedWeekdays(hours);
  if (read === null) return null;
  const fromText = read.filter((d) => d !== 0);
  const same = fromText.length === picked.length && fromText.every((d) => picked.includes(d));
  return same ? null : CLOSED_TEXT.mismatch(dayNames(fromText), dayNames(picked));
}

export const CENTER_SAVE_TEXT = {
  noChange: '바꾼 것이 없습니다.',
  /** 내가 고친 칸을 그 사이 다른 관리자가 바꿨을 때: 덮어쓰지 않고 먼저 알린다 */
  clash: (what: string) => `그 사이 다른 관리자가 바꾼 칸이 있어 아직 저장하지 않았습니다. 지금 저장된 값 — ${what}. 적은 값으로 바꾸려면 [센터 정보 저장]을 한 번 더 누르세요.`,
  /** 내가 건드리지 않은 칸은 다른 관리자가 바꾼 값을 그대로 둔다 */
  theirs: (what: string) => `그 사이 다른 관리자가 바꾼 칸(${what})은 그대로 두고 화면에도 새 값을 넣었습니다.`,
  leave: '저장하지 않은 센터 정보가 있습니다. 버리고 다른 센터를 볼까요?',
} as const;

interface TextField {
  name: string;
  label: string;
  type?: 'text' | 'url' | 'tel' | 'coord';
  placeholder?: string;
  help?: string;
}

const GROUPS: { title: string; fields: TextField[] }[] = [
  {
    title: '연락처·위치',
    fields: [
      { name: 'address', label: '주소' },
      { name: 'phone', label: '전화', type: 'tel', placeholder: '예: 032-000-0000' },
      { name: 'hours', label: '운영시간', placeholder: '예: 운영 요일과 정기 휴무 요일을 한 줄로' },
      { name: 'map_url', label: '지도 링크(네이버·카카오맵)', type: 'url' },
      { name: 'lat', label: '위도', type: 'coord', help: '통합 메인의 [내 위치에서 가까운 센터] 거리 계산과 검색 사이트에 알리는 센터 위치에 씁니다. 지도에서 센터 자리의 좌표 두 숫자 가운데 앞 숫자입니다(예: 37.3xxxxx). 모르면 비워 두어도 저장됩니다 — 그러면 이 센터는 가까운 순 정렬에서 맨 뒤에 놓이고 검색 사이트에 위치를 알리지 않습니다.' },
      { name: 'lng', label: '경도', type: 'coord', help: '좌표 두 숫자 가운데 뒤 숫자입니다(예: 126.6xxxxx). 위도와 함께 넣어야 쓰입니다.' },
    ],
  },
  {
    title: '사업자(법인) 정보',
    fields: [
      { name: 'corp_name', label: '상호(법인명)' },
      { name: 'ceo_name', label: '대표자' },
      { name: 'biz_no', label: '사업자등록번호' },
      { name: 'academy_reg_no', label: '학원 등록번호', help: '관할 교육지원청 등록번호' },
    ],
  },
  {
    title: '개인정보 보호책임자',
    fields: [
      { name: 'privacy_officer', label: '보호책임자' },
      { name: 'privacy_contact', label: '보호책임자 연락처' },
    ],
  },
];

export async function centerScreen(body: HTMLElement, ctx: AdminContext): Promise<void> {
  const centerId = ctx.scope;
  if (!centerId) {
    body.append(notice('위의 "센터 선택"에서 정보를 고칠 센터를 고르세요.'));
    return;
  }

  const { data, error } = await ctx.supabase.from('centers').select('*').eq('id', centerId).maybeSingle();
  if (error || !data) {
    body.append(notice(`센터 정보를 불러오지 못했습니다. ${error ? loadErrorText(error) : ''}`, 'error'));
    return;
  }
  const row = data as Record<string, unknown>;
  /** 화면이 알고 있는 저장된 값(저장하거나 다시 읽으면 바뀐다) */
  let base: Record<string, unknown> = row;

  const form = h('form', { class: 'adm-form adm-form--page', novalidate: true });
  const inputs = new Map<string, HTMLInputElement>();
  form.append(
    h('p', { class: 'adm-intro' }, `${ctx.centerName(centerId)} 정보입니다. 비워 둔 칸은 방문자 화면에 [자리표시]로 나옵니다.`),
    h('p', { class: 'adm-intro' }, '저장한 내용은 정기 반영 또는 수동 반영 후 방문자 화면에 반영됩니다.'),
  );

  for (const group of GROUPS) {
    const fieldset = h('fieldset', { class: 'adm-fieldset' }, h('legend', {}, group.title));
    for (const f of group.fields) {
      const id = uid(f.name);
      const value = row[f.name];
      const input = h('input', {
        id,
        class: 'adm-input',
        type: f.type === 'coord' ? 'number' : (f.type ?? 'text'),
        step: f.type === 'coord' ? 'any' : null,
        inputmode: f.type === 'coord' ? 'decimal' : f.type === 'tel' ? 'tel' : null,
        value: value === null || value === undefined ? '' : String(value),
        placeholder: f.placeholder,
        'aria-describedby': f.help ? `${id}-help` : null,
      });
      inputs.set(f.name, input);
      fieldset.append(
        h(
          'div',
          { class: 'adm-field' },
          // 글 칸은 모두 비워도 저장된다(빈 값 → null, 아래 submit) — (선택). 표시 모양은 총괄 결정 D3
          h('label', { for: id }, f.label, h('span', { class: 'adm-req' }, ' (선택)')),
          input,
          f.help ? h('p', { class: 'adm-help', id: `${id}-help` }, f.help) : null,
        ),
      );
    }
    form.append(fieldset);
  }

  const subjects = Array.isArray(row.subjects) ? (row.subjects as string[]) : [];
  const subjectBoxes = SUBJECT.map((s) => {
    const id = uid('subj');
    const box = h('input', { id, type: 'checkbox', class: 'adm-check__box', value: s.value, checked: subjects.includes(s.value) });
    return { box, el: h('label', { class: 'adm-check', for: id }, box, s.label) };
  });
  const settings = h('fieldset', { class: 'adm-fieldset' }, h('legend', {}, '개설 과목', h('span', { class: 'adm-req' }, ' (필수)')), subjectBoxes.map((s) => s.el));
  form.append(settings);

  // 정기 휴무 요일(D-3): 칸이 있는 DB 에서만 고르기 칸(select * 에 칸 이름이 있으면 있는 것)
  const hasClosed = 'closed_weekdays' in row;
  const picked = closedWeekdaysColumn(row.closed_weekdays);
  const initial = picked ?? (closedWeekdays(typeof row.hours === 'string' ? row.hours : null) ?? []).filter((d) => d !== 0);
  const closedBoxes = WEEKDAYS.map(([d, label]) => {
    const id = uid('closed');
    const box = h('input', { id, type: 'checkbox', class: 'adm-check__box', value: String(d), checked: initial.includes(d), 'data-closed-day': String(d) }) as HTMLInputElement;
    return { box, el: h('label', { class: 'adm-check', for: id }, box, `${label}요일`) };
  });
  // 운영시간 글과 고른 요일이 다르면 바로 알린다(글 · 체크를 바꿀 때마다)
  const mismatchNote = h('p', { class: 'adm-lock-note', role: 'status', hidden: true, 'data-closed-mismatch': '' });
  const syncMismatch = () => {
    const text = closedMismatch(inputs.get('hours')?.value ?? '', closedBoxes.filter((b) => b.box.checked).map((b) => Number(b.box.value)));
    mismatchNote.textContent = text ?? '';
    mismatchNote.hidden = !text;
  };
  for (const b of closedBoxes) b.box.addEventListener('change', syncMismatch);
  inputs.get('hours')?.addEventListener('input', syncMismatch);
  syncMismatch();
  form.append(
    hasClosed
      ? h(
          'fieldset',
          { class: 'adm-fieldset', 'data-closed-days': picked ? 'set' : 'from-hours' },
          h('legend', {}, CLOSED_TEXT.legend, h('span', { class: 'adm-req' }, ' (선택)')),
          h('p', { class: 'adm-help' }, CLOSED_TEXT.help),
          picked ? null : h('p', { class: 'adm-help', 'data-closed-from-hours': '' }, CLOSED_TEXT.fromHours),
          closedBoxes.map((b) => b.el),
          mismatchNote,
          h('p', { class: 'adm-help', 'data-closed-rebuild': '' }, CLOSED_TEXT.rebuild),
        )
      : h('p', { class: 'adm-help', 'data-closed-days': 'missing' }, CLOSED_TEXT.missing),
  );

  let visibleBox: HTMLInputElement | null = null;
  let sortInput: HTMLInputElement | null = null;
  if (ctx.isOwner) {
    const vId = uid('vis');
    const sId = uid('sort');
    visibleBox = h('input', { id: vId, type: 'checkbox', class: 'adm-check__box', checked: row.is_visible !== false });
    sortInput = h('input', { id: sId, type: 'number', inputmode: 'numeric', class: 'adm-input', value: String(row.sort_order ?? 0) });
    form.append(
      h(
        'fieldset',
        { class: 'adm-fieldset' },
        h('legend', {}, '노출 (총괄 관리자)'),
        h('label', { class: 'adm-check', for: vId }, visibleBox, '사이트에 이 센터 보이기'),
        h('div', { class: 'adm-field' }, h('label', { for: sId }, '표시 순서', h('span', { class: 'adm-req' }, ' (선택)')), sortInput),
      ),
    );
  }

  const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });
  // 무엇을 저장하는지 단추 글자에(다른 화면의 "고친 내용 저장" · "메모 저장"과 같은 꼴 — 화면 통일 점검 1219 E-2)
  const save = h('button', { type: 'submit', class: 'adm-btn adm-btn--primary' }, '센터 정보 저장');
  form.append(errorBox, h('div', { class: 'adm-form__actions' }, save));
  body.append(form);

  const LABEL: Record<string, string> = {
    ...Object.fromEntries(GROUPS.flatMap((g) => g.fields.map((f) => [f.name, f.label]))),
    subjects: '개설 과목',
    closed_weekdays: CLOSED_TEXT.legend,
    is_visible: '사이트에 보이기',
    sort_order: '표시 순서',
  };
  const say = (k: string, v: unknown): string => {
    if (k === 'subjects') return SUBJECT.filter((s) => Array.isArray(v) && v.includes(s.value)).map((s) => s.label).join(' · ') || '없음';
    if (k === 'closed_weekdays') return dayNames((closedWeekdaysColumn(v) ?? []).filter((d) => d !== 0)) || '없음';
    if (k === 'is_visible') return v === false ? '감춤' : '보임';
    return v === null || v === undefined || v === '' ? '(비어 있음)' : `"${String(v)}"`;
  };
  /** 다른 관리자가 바꾼 값을 칸에 넣는다(내가 건드리지 않은 칸만) */
  const setField = (k: string, v: unknown): void => {
    const input = inputs.get(k);
    if (input) input.value = v === null || v === undefined ? '' : String(v);
    else if (k === 'subjects') for (const s of subjectBoxes) s.box.checked = Array.isArray(v) && v.includes(s.box.value);
    else if (k === 'closed_weekdays') for (const b of closedBoxes) b.box.checked = (closedWeekdaysColumn(v) ?? []).includes(Number(b.box.value));
    else if (k === 'is_visible' && visibleBox) visibleBox.checked = v !== false;
    else if (k === 'sort_order' && sortInput) sortInput.value = String(v ?? 0);
  };

  // 저장하지 않고 센터 선택을 바꾸거나 다른 메뉴로 가면 적던 것이 말없이 사라졌다 — 한 번 묻는다
  const snapshot = (): string => JSON.stringify([...form.querySelectorAll('input')].map((i) => (i.type === 'checkbox' ? i.checked : i.value)));
  let saved = snapshot();
  const dirty = (): boolean => snapshot() !== saved;
  onUnmount(guardLeave(dirty));
  onScopeLeave(() => !dirty() || window.confirm(CENTER_SAVE_TEXT.leave));
  const savedNote = h('p', { class: 'adm-help', role: 'status', hidden: true, 'data-center-note': '' });
  save.closest('.adm-form__actions')?.after(savedNote);
  const failWith = (text: string): void => {
    closeToast();
    save.disabled = false;
    errorBox.textContent = text;
    errorBox.hidden = false;
    revealBox(errorBox);
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    savedNote.hidden = true;
    clearFieldErrors(form);
    for (const w of form.querySelectorAll('[data-coord-warn]')) w.remove();
    // 칸 오류는 한 번에 모두 — 칸(과목은 체크 묶음) 바로 아래 글, 첫 칸으로 초점(../field-error.ts). 묶음 상자(저장 단추 위)에도 같은 글
    const bad: [HTMLElement | HTMLElement[], string][] = [];
    const payload: Record<string, unknown> = {};
    // 위도 · 경도 범위(../center-coord.ts): 지구 밖 값은 막고, 우리나라 밖은 저장한 뒤 칸 아래 경고 한 줄
    const warns: [HTMLInputElement, string][] = [];
    for (const [name, input] of inputs) {
      const raw = input.value.trim();
      if (input.type === 'number') {
        if (raw === '') payload[name] = null;
        else {
          const n = Number(raw);
          const range = Number.isFinite(n) ? coordCheck(name as CoordName, n) : null;
          if (!Number.isFinite(n)) bad.push([input, '위도·경도는 숫자로 적으세요.']);
          else if (range?.kind === 'error') bad.push([input, range.text]);
          else if (range) warns.push([input, range.text]);
          payload[name] = n;
        }
      } else {
        payload[name] = (input.type === 'tel' || name === 'privacy_contact' ? tidyPhone(raw) : raw) || null;
      }
    }
    const chosen = subjectBoxes.filter((s) => s.box.checked).map((s) => s.box.value);
    if (chosen.length === 0) bad.push([subjectBoxes.map((s) => s.box), '개설 과목을 하나 이상 고르세요.']);
    if (bad.length) {
      errorBox.textContent = [...new Set(bad.map(([, m]) => m))].join(' ');
      errorBox.hidden = false;
      showFieldErrors(bad, { box: errorBox });
      return;
    }
    payload.subjects = chosen;
    if (hasClosed) payload.closed_weekdays = closedBoxes.filter((b) => b.box.checked).map((b) => Number(b.box.value));
    if (visibleBox && sortInput) {
      payload.is_visible = visibleBox.checked;
      payload.sort_order = Number.parseInt(sortInput.value, 10) || 0;
    }

    const changes = centerChanges(base, payload);
    if (!Object.keys(changes).length) {
      savedNote.textContent = CENTER_SAVE_TEXT.noChange;
      savedNote.hidden = false;
      return;
    }
    save.disabled = true;
    // 저장 직전에 다시 읽어 그 사이 바뀐 칸을 본다: 고친 칸이 겹치면 먼저 알리고, 겹치지 않으면 고친 칸만 보낸다
    const again = await ctx.supabase.from('centers').select('*').eq('id', centerId).maybeSingle();
    if (again.error) return failWith(errorText(again.error));
    const now = (again.data as Record<string, unknown> | null) ?? base;
    const { clash, theirs } = centerMerge(base, now, payload, changes);
    if (clash.length) {
      base = { ...base, ...Object.fromEntries(clash.map((k) => [k, now[k]])) };
      return failWith(CENTER_SAVE_TEXT.clash(clash.map((k) => `${LABEL[k] ?? k}: ${say(k, now[k])}`).join(', ')));
    }
    const res = await ctx.supabase.from('centers').update(changes).eq('id', centerId).select('id');
    if (res.error) return failWith(errorText(res.error));
    // 고칠 권한이 없으면 DB 는 오류 없이 0줄 — 저장된 것으로 말하지 않는다
    if (Array.isArray(res.data) && res.data.length === 0) return failWith((await accessLostText(ctx.supabase, centerId)) ?? ACCESS_TEXT.noRow);
    save.disabled = false;
    base = { ...now, ...changes };
    for (const k of theirs) setField(k, now[k]);
    for (const k of ['phone', 'privacy_contact']) if (k in changes) setField(k, changes[k]);
    syncMismatch();
    saved = snapshot();
    if (theirs.length) {
      savedNote.textContent = CENTER_SAVE_TEXT.theirs(theirs.map((k) => LABEL[k] ?? k).join(' · '));
      savedNote.hidden = false;
    }
    for (const [input, text] of warns.slice(0, 1)) input.closest('.adm-field')?.append(h('p', { class: 'adm-help', role: 'status', 'data-coord-warn': '' }, text));
    toast(`센터 정보를 저장했습니다. ${SITE_TEXT.later}`);
  });
}
