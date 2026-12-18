/**
 * 예약함 찾기 · 기간 · 설명회 거르기(운영 점검 1차 Item 166 가-6 · 가-7). ../submissions.ts 의 find 설정으로 붙는다. 순수 함수 · 글은 ../inquiry-find.ts.
 *
 * - 찾기 칸: 학생 이름 · 연락처(뒤 4자리도) · 학교. [찾기](또는 Enter)를 눌러야 찾는다. 찾는 글은 화면 주소 · DB 요청 · 기기 보관함에 남기지 않는다
 *   (자동 완성도 끔). 서버 조건(상태 · 종류 · 기간 · 설명회 · 센터 범위 · 숨김)에 맞는 줄을 상한까지 읽어 브라우저에서 거른다.
 * - 설명회·간담회·행사: 지금 센터 범위의 일정(통합 일정 포함, 최근 일시순 100건)에서 고른다. 설명회 화면 [신청자 보기]는 ?event=<id> 로 연다
 *   (일정 id 는 개인정보가 아니다). 목록에 없는 일정이면 그 한 건을 더 읽고, 못 읽으면 고른 채 두고 안내 한 줄.
 * - 접수 기간(created_at) · 희망 날짜(preferred_date, 설명회 참석은 그 일정 일시): 한국 날짜 하루 단위. [오늘 방문 예정]은 희망 날짜 = 오늘 한 번에.
 * - 센터 관리자 범위 · 숨긴 예약 규칙은 ../submissions.ts 그대로(이 설정은 조건을 더하기만 한다).
 */
import type { AdminContext } from '../boot';
import { mineOrCommon, mineWhenAll } from '../my-centers';
import { formatDateTime, h, uid } from '../dom';
import {
  FIND_LIMIT,
  FIND_TEXT,
  RECEIVED_OPTIONS,
  VISIT_OPTIONS,
  dayRangeToTimes,
  eventOptionLabel,
  findConditions,
  matchesFind,
  receivedDays,
  tidyFind,
  visitDays,
  visitOrFilter,
  type PeriodOption,
} from '../inquiry-find';
import type { FindApplied, FindQuery, Submission, SubmissionFind } from '../submissions';

/** 설명회 고르기에 싣는 일정 수(최근 일시순) */
const EVENT_OPTIONS = 100;
/** 희망 날짜 기간 안 일정 id 를 읽는 최대 수 */
const EVENT_IDS = 300;

interface EventRow {
  id: string;
  title: string | null;
  event_at: string | null;
  center_id: string | null;
}

const ID_RE = /^[0-9A-Za-z-]{1,64}$/;

/** 주소의 ?event= 를 고른 일정으로(빈 값이면 지움). 방문 기록은 늘리지 않는다. 일정 id 는 개인정보가 아니다 */
function syncEventParam(id: string): void {
  const url = new URL(location.href);
  if (id) url.searchParams.set('event', id);
  else url.searchParams.delete('event');
  history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

interface Period {
  value: string;
  from: string;
  to: string;
}

export function inquiryFind(): SubmissionFind {
  const fromUrl = new URLSearchParams(location.search).get('event') ?? '';
  let text = '';
  let eventId = ID_RE.test(fromUrl) ? fromUrl : '';
  const received: Period = { value: '', from: '', to: '' };
  const visit: Period = { value: '', from: '', to: '' };
  const resets: (() => void)[] = [];
  /** 찾기 칸(같은 연락처 예약 보기가 글을 넣는다 — 관리자 점검 1219 A-1) */
  let textInput: HTMLInputElement | null = null;

  function periodField(label: string, short: string, key: string, options: readonly PeriodOption[], state: Period, changed: () => void, after?: () => void) {
    const id = uid('find');
    const select = h(
      'select',
      { id, class: 'adm-input', [`data-find-${key}`]: '' },
      h('option', { value: '' }, '전체'),
      options.map((o) => h('option', { value: o.value }, o.label)),
    );
    const date = (which: 'from' | 'to') => {
      const did = uid('find');
      const input = h('input', { id: did, type: 'date', class: 'adm-input', [`data-find-${key}-${which}`]: '' });
      input.addEventListener('change', () => {
        state[which] = input.value;
        changed();
      });
      return { input, box: h('div', { class: 'adm-filter adm-find-date', hidden: true }, h('label', { for: did }, `${short} ${which === 'from' ? FIND_TEXT.from : FIND_TEXT.to}`), input) };
    };
    const from = date('from');
    const to = date('to');
    const sync = () => {
      select.value = state.value;
      from.input.value = state.from;
      to.input.value = state.to;
      from.box.hidden = state.value !== 'custom';
      to.box.hidden = state.value !== 'custom';
      after?.();
    };
    select.addEventListener('change', () => {
      state.value = select.value;
      if (state.value !== 'custom') {
        state.from = '';
        state.to = '';
      }
      sync();
      changed();
    });
    resets.push(() => {
      Object.assign(state, { value: '', from: '', to: '' });
      sync();
    });
    return { sync, boxes: [h('div', { class: 'adm-filter' }, h('label', { for: id }, label), select), from.box, to.box] };
  }

  function eventField(ctx: AdminContext, changed: () => void): HTMLElement {
    const id = uid('find');
    const select = h('select', { id, class: 'adm-input', 'data-find-event': '' }, h('option', { value: '' }, FIND_TEXT.eventAll));
    const note = h('p', { class: 'adm-help', 'data-find-event-note': '', hidden: true });
    select.addEventListener('change', () => {
      eventId = select.value;
      note.hidden = true;
      // 주소의 ?event= 를 지금 고른 일정과 맞춘다(새로고침 · 센터를 바꿔 다시 그릴 때 지운 조건이 되살아나지 않게 — PR #253 채점 권고 #2)
      syncEventParam(eventId);
      changed();
    });
    resets.push(() => {
      eventId = '';
      select.value = '';
      note.hidden = true;
    });
    const label = (e: EventRow) => eventOptionLabel(e, e.event_at ? formatDateTime(e.event_at) : '', ctx.scope ? null : ctx.centerName(e.center_id));
    void (async () => {
      let q = ctx.supabase.from('events').select('id,title,event_at,center_id');
      if (ctx.scope) q = q.or(`center_id.eq.${ctx.scope},center_id.is.null`);
      else if (mineWhenAll(ctx)) q = q.or(mineOrCommon(mineWhenAll(ctx) as string[]));
      const { data, error } = await q.order('event_at', { ascending: false }).limit(EVENT_OPTIONS);
      const rows = (data ?? []) as EventRow[];
      // 설명회 화면에서 고르고 온 일정이 목록 밖(오래된 일정)이면 그 한 건만 더 읽는다 — 목록과 같은 센터 범위(자기 센터 · 통합 일정)로만(PR #253 채점 권고 #1)
      let oneError = false;
      if (eventId && !rows.some((r) => r.id === eventId)) {
        let oq = ctx.supabase.from('events').select('id,title,event_at,center_id').eq('id', eventId);
        if (ctx.scope) oq = oq.or(`center_id.eq.${ctx.scope},center_id.is.null`);
        else if (mineWhenAll(ctx)) oq = oq.or(mineOrCommon(mineWhenAll(ctx) as string[]));
        const one = await oq.limit(1);
        oneError = !!one.error;
        const found = ((one.data ?? []) as EventRow[])[0];
        if (found) rows.unshift(found);
      }
      select.append(...rows.map((r) => h('option', { value: r.id }, label(r))));
      if (eventId) {
        if (!rows.some((r) => r.id === eventId)) {
          // 못 찾은 일정도 고른 채 둔다(목록은 그 일정으로 걸러 비어 보인다) — 무엇을 골랐는지 안내
          select.append(h('option', { value: eventId }, FIND_TEXT.eventMissingOption));
          // 읽기 실패면 "찾지 못함" 대신 불러오기 실패 글
          note.textContent = oneError ? FIND_TEXT.eventLoadError : FIND_TEXT.eventMissing;
          note.hidden = false;
        }
        select.value = eventId;
      }
      if (error) {
        note.textContent = FIND_TEXT.eventLoadError;
        note.hidden = false;
      }
    })();
    return h('div', { class: 'adm-filter adm-find-event' }, h('label', { for: id }, FIND_TEXT.event), select, note);
  }

  return {
    limit: FIND_LIMIT,
    cappedText: FIND_TEXT.capped,
    searchingText: FIND_TEXT.searching,
    resetText: FIND_TEXT.reset,
    text: () => text,
    match: (row: Submission, q: string) => matchesFind(row, q),
    active: () => Boolean(text || eventId || received.value || visit.value),
    // 내려받기 기록 조건(찾는 글은 넣지 않음 — ../inquiry-find.ts findConditions)
    conditions: () => findConditions({ eventId, text, received, visit }, Date.now()),
    reset: () => {
      text = '';
      for (const r of resets) r();
    },
    eventId: () => eventId,
    setText: (next: string) => {
      text = tidyFind(next);
      if (textInput) textInput.value = text;
    },
    tailActive: () => Boolean(eventId || received.value || visit.value),

    mount(ctx, changed) {
      // 찾기 칸: 찾는 글은 이 칸 · 이 변수에만(주소 · 보관함 · 요청에 싣지 않음)
      const id = uid('find');
      const helpId = uid('find');
      const input = h('input', {
        id,
        type: 'search',
        class: 'adm-input',
        autocomplete: 'off',
        spellcheck: 'false',
        enterkeyhint: 'search',
        placeholder: FIND_TEXT.placeholder,
        'aria-describedby': helpId,
        'data-find-text': '',
      });
      textInput = input;
      const form = h(
        'form',
        { class: 'adm-filter adm-find', role: 'search', 'data-find-form': '' },
        h('label', { for: id }, FIND_TEXT.label),
        h('div', { class: 'adm-find__row' }, input, h('button', { type: 'submit', class: 'adm-btn', 'data-find-submit': '' }, FIND_TEXT.submit)),
        h('p', { class: 'adm-help', id: helpId }, FIND_TEXT.help),
      );
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const next = tidyFind(input.value);
        input.value = next;
        if (next === text && !next) return;
        text = next;
        changed();
      });
      // 찾기 칸의 지우기(×)로 비우면 바로 전체로
      input.addEventListener('search', () => {
        if (!input.value && text) {
          text = '';
          changed();
        }
      });
      resets.push(() => {
        input.value = '';
      });

      // [오늘 방문 예정]: 희망 날짜 = 오늘(한 번 더 누르면 풂). 희망 날짜 고르기와 같은 상태
      const today = h('button', { type: 'button', class: 'adm-chip', 'aria-pressed': 'false', 'data-find-today': '' }, FIND_TEXT.today);
      const visitField = periodField(FIND_TEXT.visit, '희망', 'visit', VISIT_OPTIONS, visit, changed, () => today.setAttribute('aria-pressed', String(visit.value === 'today')));
      today.addEventListener('click', () => {
        Object.assign(visit, { value: visit.value === 'today' ? '' : 'today', from: '', to: '' });
        visitField.sync();
        changed();
      });
      const receivedField = periodField(FIND_TEXT.received, '접수', 'received', RECEIVED_OPTIONS, received, changed);

      return {
        // [오늘 방문 예정]은 찾기 칸 바로 아래(휴대폰에서 한 번에 — 고르기 칸들보다 위)
        head: [form, h('div', { class: 'adm-filter adm-find-today' }, today)],
        tail: [eventField(ctx, changed), ...receivedField.boxes, ...visitField.boxes],
      };
    },

    async apply<Q extends FindQuery<Q>>(q: Q, ctx: AdminContext): Promise<FindApplied<Q>> {
      const now = Date.now();
      if (eventId) q = q.eq('event_id', eventId);
      const r = receivedDays(received.value, now, received.from, received.to);
      if ('error' in r) return { invalid: `${FIND_TEXT.received}: ${r.error}` };
      const rt = dayRangeToTimes(r);
      if (rt.gte) q = q.gte('created_at', rt.gte);
      if (rt.lt) q = q.lt('created_at', rt.lt);
      const v = visitDays(visit.value, now, visit.from, visit.to);
      if ('error' in v) return { invalid: `${FIND_TEXT.visit}: ${v.error}` };
      if (v.from || v.to) {
        // 설명회 참석은 희망 날짜가 비어 있다 — 그 기간에 열리는 일정의 신청도 함께(지금 센터 범위 · 통합 일정)
        const vt = dayRangeToTimes(v);
        let eq = ctx.supabase.from('events').select('id');
        if (vt.gte) eq = eq.gte('event_at', vt.gte);
        if (vt.lt) eq = eq.lt('event_at', vt.lt);
        if (ctx.scope) eq = eq.or(`center_id.eq.${ctx.scope},center_id.is.null`);
        else if (mineWhenAll(ctx)) eq = eq.or(mineOrCommon(mineWhenAll(ctx) as string[]));
        const { data, error } = await eq.limit(EVENT_IDS);
        if (error) return { error };
        const or = visitOrFilter(v, ((data ?? []) as { id: string }[]).map((e) => String(e.id)));
        if (or) q = q.or(or);
        else {
          if (v.from) q = q.gte('preferred_date', v.from);
          if (v.to) q = q.lte('preferred_date', v.to);
        }
      }
      return { q };
    },
  };
}
