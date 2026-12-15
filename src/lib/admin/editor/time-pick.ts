/**
 * 학급개설안내 — 시작 · 끝 시각 단추 고르기(계획서 Rw7Kp3Nx9Bq2Lt5 1-3 A4).
 *
 * - 시작 시각: 자주 쓰는 시각(15:00 · 16:00 · 17:00 · 18:00 · 19:00) 단추 + [다른 시각](24시간 시 · 분 고르기).
 * - 끝 시각: 시작 시각 기준으로 자동 계산되는 단추(1시간 30분 뒤 · 2시간 뒤 · 3시간 뒤) + [다른 시각] + [비우기].
 * - <input type="time"> 을 쓰지 않아 360px 화면에서 영문 "05:00 PM" 깨짐 없이 24시간 HH:MM 으로 보인다.
 * - 기존 저장 글의 시각이 단추 목록에 없어도 [다른 시각]이 자동으로 열려 그대로 보이고 고칠 수 있다.
 *   형식이 틀린 값(예: "5:30")도 지우지 않고 글자 칸으로 보여 validateClassOpen 이 알린다.
 * data-time-pick="start|end" · data-time-preset · data-time-dur · data-time-custom-toggle · data-time-clear · data-time-hour/min 로 시험한다.
 */
import { h, uid } from '../dom.ts';

export const START_TIME_PRESETS = ['15:00', '16:00', '17:00', '18:00', '19:00'] as const;

export const END_DURATIONS = [
  { minutes: 90, label: '1시간 30분 뒤' },
  { minutes: 120, label: '2시간 뒤' },
  { minutes: 180, label: '3시간 뒤' },
] as const;

export const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export function isValidTime(value: string): boolean {
  return TIME_RE.test(value.trim());
}

export function parseTime(value: string): { hour: number; minute: number } | null {
  const m = TIME_RE.exec(value.trim());
  if (!m) return null;
  const [hour, minute] = value.trim().split(':').map(Number);
  return { hour, minute };
}

export function formatTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** 시작 시각 + minutes(분). 하루 끝(23:59)을 넘거나 시작 시각이 잘못되면 null. */
export function addMinutes(start: string, minutes: number): string | null {
  const parsed = parseTime(start);
  if (!parsed) return null;
  const total = parsed.hour * 60 + parsed.minute + minutes;
  if (total < 0 || total >= 24 * 60) return null;
  return formatTime(Math.floor(total / 60), total % 60);
}

export interface EndDurationOption {
  minutes: number;
  label: string;
  time: string | null;
}

export function endDurationOptions(start: string): EndDurationOption[] {
  return END_DURATIONS.map((d) => ({
    minutes: d.minutes,
    label: d.label,
    time: addMinutes(start, d.minutes),
  }));
}

export function hourOptions(): string[] {
  return Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
}

/** 5분 간격 목록. 저장된 분이 5분 단위가 아니면(예: 17분) 정렬된 자리에 함께 넣는다. */
export function minuteOptions(currentMinute?: number | null): string[] {
  const set = new Set<string>(Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0')));
  if (currentMinute !== null && currentMinute !== undefined && Number.isInteger(currentMinute) && currentMinute >= 0 && currentMinute <= 59) {
    set.add(String(currentMinute).padStart(2, '0'));
  }
  return [...set].sort();
}

function buildCustomTimeControls(opts: {
  kind: 'start' | 'end';
  fieldKey: 'start_time' | 'end_time';
  label: string;
  initial: string;
  onChange: (next: string) => void;
}) {
  const hourId = uid(`time-h-${opts.kind}`);
  const minId = uid(`time-m-${opts.kind}`);
  const rawId = uid(`time-raw-${opts.kind}`);

  const hourSel = h(
    'select',
    { id: hourId, class: 'adm-input adm-time-select', 'aria-label': `${opts.label} 시`, 'data-time-hour': opts.kind },
    h('option', { value: '' }, '시 선택'),
    hourOptions().map((hh) => h('option', { value: hh }, `${hh}시`)),
  );
  const minSel = h('select', { id: minId, class: 'adm-input adm-time-select', 'aria-label': `${opts.label} 분`, 'data-time-min': opts.kind });
  const selectWrap = h('div', { class: 'adm-time-selects', 'data-time-selects': opts.kind }, hourSel, minSel);

  const rawInput = h('input', {
    id: rawId,
    type: 'text',
    class: 'adm-input',
    value: opts.initial,
    placeholder: opts.kind === 'start' ? '16:00' : '17:30',
    autocomplete: 'off',
    maxlength: 5,
    'data-class-field': opts.fieldKey,
  });
  const rawWrap = h(
    'div',
    { class: 'adm-time-raw', 'data-time-raw': opts.kind },
    h('label', { class: 'sr-only', for: rawId }, `${opts.label} 직접 입력`),
    rawInput,
  );

  function fillMinutes(curMin: number | null) {
    minSel.replaceChildren(
      h('option', { value: '' }, '분 선택'),
      ...minuteOptions(curMin).map((mm) => h('option', { value: mm }, `${mm}분`)),
    );
  }

  function syncValue(val: string) {
    const trimmed = val.trim();
    const invalid = trimmed !== '' && !isValidTime(trimmed);
    rawWrap.hidden = !invalid;
    selectWrap.hidden = invalid;
    if (invalid) {
      if (rawInput.value !== val) rawInput.value = val;
      return;
    }
    const parsed = parseTime(trimmed);
    fillMinutes(parsed ? parsed.minute : null);
    hourSel.value = parsed ? String(parsed.hour).padStart(2, '0') : '';
    minSel.value = parsed ? String(parsed.minute).padStart(2, '0') : '';
  }

  hourSel.addEventListener('change', () => {
    if (!hourSel.value) {
      minSel.value = '';
      opts.onChange('');
      return;
    }
    if (!minSel.value) minSel.value = '00';
    opts.onChange(`${hourSel.value}:${minSel.value}`);
  });

  minSel.addEventListener('change', () => {
    if (!minSel.value) {
      if (!hourSel.value) opts.onChange('');
      else {
        minSel.value = '00';
        opts.onChange(`${hourSel.value}:00`);
      }
      return;
    }
    if (!hourSel.value) return;
    opts.onChange(`${hourSel.value}:${minSel.value}`);
  });

  rawInput.addEventListener('input', () => {
    opts.onChange(rawInput.value);
  });

  syncValue(opts.initial);

  const wrap = h('div', { class: 'adm-pick__custom', 'data-time-custom': opts.kind }, selectWrap, rawWrap);
  return {
    wrap,
    hourSel,
    rawInput,
    syncValue,
    focusPrimary: () => (!rawWrap.hidden ? rawInput : hourSel),
  };
}

export interface StartTimePicker {
  el: HTMLElement;
}

export function startTimePicker(opts: {
  value: string;
  label: string;
  required?: boolean;
  focusKey?: string;
  onChange: (next: string) => void;
}): StartTimePicker {
  let value = opts.value;
  const trimmedInit = value.trim();
  let customOpen = trimmedInit !== '' && !(START_TIME_PRESETS as readonly string[]).includes(trimmedInit);

  const valBadge = h('span', { class: 'adm-pick__val', 'data-time-value': 'start' });
  const chipsWrap = h('div', { class: 'adm-chips adm-pick__chips', role: 'group', 'aria-label': '자주 쓰는 시작 시각' });
  const customId = uid('start-time-custom');
  const customToggle = h(
    'button',
    {
      type: 'button',
      class: 'adm-chip adm-pick__toggle',
      'aria-controls': customId,
      'aria-expanded': String(customOpen),
      'data-time-custom-toggle': 'start',
    },
    '다른 시각',
  );

  const controls = buildCustomTimeControls({
    kind: 'start',
    fieldKey: 'start_time',
    label: opts.label,
    initial: value,
    onChange: (next) => {
      value = next;
      sync();
      opts.onChange(value);
    },
  });
  controls.wrap.id = customId;

  const presetBtns = START_TIME_PRESETS.map((t, idx) => {
    const b = h(
      'button',
      {
        type: 'button',
        class: 'adm-chip adm-pick__chip',
        'aria-pressed': 'false',
        'data-time-preset': t,
        'data-focus-key': idx === 0 ? opts.focusKey : undefined,
      },
      t,
    );
    b.addEventListener('click', () => {
      value = value.trim() === t ? '' : t;
      customOpen = false;
      controls.syncValue(value);
      sync();
      opts.onChange(value);
    });
    return b;
  });

  chipsWrap.append(...presetBtns, customToggle);

  customToggle.addEventListener('click', () => {
    customOpen = !customOpen;
    sync();
    if (customOpen) controls.focusPrimary().focus();
  });

  function sync(): void {
    const trimmed = value.trim();
    valBadge.textContent = trimmed;
    valBadge.hidden = !trimmed;

    for (const b of presetBtns) {
      b.setAttribute('aria-pressed', String(trimmed === b.dataset.timePreset));
    }

    customToggle.setAttribute('aria-expanded', String(customOpen));
    controls.wrap.hidden = !customOpen;
    controls.syncValue(value);

    if (opts.focusKey) {
      const firstPreset = presetBtns[0];
      const primary = controls.focusPrimary();
      controls.hourSel.removeAttribute('data-focus-key');
      controls.rawInput.removeAttribute('data-focus-key');
      firstPreset.removeAttribute('data-focus-key');
      if (customOpen) primary.dataset.focusKey = opts.focusKey;
      else firstPreset.dataset.focusKey = opts.focusKey;
    }
  }

  sync();

  const el = h(
    'fieldset',
    { class: 'adm-class-pick adm-class-time adm-class-time--start', 'data-time-pick': 'start' },
    h('legend', {}, opts.label, opts.required ? h('span', { class: 'adm-req' }, ' (필수)') : null, valBadge),
    chipsWrap,
    controls.wrap,
  );

  return { el };
}

export interface EndTimePicker {
  el: HTMLElement;
  syncStart: () => void;
}

export function endTimePicker(opts: {
  value: string;
  startTime: () => string;
  label: string;
  focusKey?: string;
  onChange: (next: string) => void;
}): EndTimePicker {
  let value = opts.value;
  const initOpts = endDurationOptions(opts.startTime());
  const trimmedInit = value.trim();
  const matchedInit = trimmedInit !== '' && initOpts.some((o) => o.time === trimmedInit);
  let customOpen = trimmedInit !== '' && !matchedInit;

  const valBadge = h('span', { class: 'adm-pick__val', 'data-time-value': 'end' });
  const chipsWrap = h('div', { class: 'adm-chips adm-pick__chips', role: 'group', 'aria-label': '수업 시간으로 끝 시각 고르기' });
  const customId = uid('end-time-custom');
  const customToggle = h(
    'button',
    {
      type: 'button',
      class: 'adm-chip adm-pick__toggle',
      'aria-controls': customId,
      'aria-expanded': String(customOpen),
      'data-time-custom-toggle': 'end',
    },
    '다른 시각',
  );
  const clearBtn = h(
    'button',
    {
      type: 'button',
      class: 'adm-chip adm-pick__toggle',
      'data-time-clear': 'end',
    },
    '비우기',
  );

  const controls = buildCustomTimeControls({
    kind: 'end',
    fieldKey: 'end_time',
    label: opts.label,
    initial: value,
    onChange: (next) => {
      value = next;
      sync();
      opts.onChange(value);
    },
  });
  controls.wrap.id = customId;

  const durBtns = END_DURATIONS.map((d) => {
    const b = h(
      'button',
      {
        type: 'button',
        class: 'adm-chip adm-pick__chip',
        'aria-pressed': 'false',
        'data-time-dur': String(d.minutes),
      },
      d.label,
    );
    b.addEventListener('click', () => {
      const target = addMinutes(opts.startTime(), d.minutes);
      if (!target) return;
      value = value.trim() === target ? '' : target;
      customOpen = false;
      controls.syncValue(value);
      sync();
      opts.onChange(value);
    });
    return b;
  });

  chipsWrap.append(...durBtns, customToggle, clearBtn);

  customToggle.addEventListener('click', () => {
    customOpen = !customOpen;
    sync();
    if (customOpen) controls.focusPrimary().focus();
  });

  clearBtn.addEventListener('click', () => {
    value = '';
    customOpen = false;
    controls.syncValue(value);
    sync();
    opts.onChange(value);
  });

  function sync(): void {
    const trimmed = value.trim();
    valBadge.textContent = trimmed;
    valBadge.hidden = !trimmed;

    const options = endDurationOptions(opts.startTime());
    options.forEach((opt, idx) => {
      const b = durBtns[idx];
      b.textContent = opt.time ? `${opt.label} (${opt.time})` : opt.label;
      b.disabled = opt.time === null;
      b.setAttribute('aria-pressed', String(opt.time !== null && trimmed === opt.time));
    });

    clearBtn.disabled = trimmed === '';
    customToggle.setAttribute('aria-expanded', String(customOpen));
    controls.wrap.hidden = !customOpen;
    controls.syncValue(value);

    if (opts.focusKey) {
      const primary = controls.focusPrimary();
      controls.hourSel.removeAttribute('data-focus-key');
      controls.rawInput.removeAttribute('data-focus-key');
      customToggle.removeAttribute('data-focus-key');
      if (customOpen) primary.dataset.focusKey = opts.focusKey;
      else customToggle.dataset.focusKey = opts.focusKey;
    }
  }

  sync();

  const el = h(
    'fieldset',
    { class: 'adm-class-pick adm-class-time adm-class-time--end', 'data-time-pick': 'end' },
    // 끝 시간은 비워도 된다(post-template.ts CLASS_FIELDS end_time required: false) — 총괄 결정 D3
    h('legend', {}, opts.label, h('span', { class: 'adm-req' }, ' (선택)'), valBadge),
    chipsWrap,
    controls.wrap,
  );

  return { el, syncStart: sync };
}
