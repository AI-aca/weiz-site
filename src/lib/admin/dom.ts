/**
 * 관리자 화면 DOM 도우미.
 * 관리자·방문자가 입력한 글은 모두 textContent 로만 넣는다(innerHTML 금지, docs/07 보안 체크 XSS).
 */

// .ts 확장자: 단위 시험(node 형 지우기)이 dom.ts 를 바로 읽는다(ai-image.ts 와 같음)
import { iGa } from '../josa.ts';

type Child =Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | EventListener>;

/** 요소를 만든다. on으로 시작하는 함수 속성은 이벤트로, 나머지는 속성으로 붙인다. 자식 문자열은 텍스트 노드가 된다. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) {
      el.setAttribute(key, '');
    } else {
      el.setAttribute(key, String(value));
    }
  }
  append(el, children);
  return el;
}

function append(el: Element, children: (Child | Child[])[]): void {
  for (const child of children) {
    if (Array.isArray(child)) append(el, child);
    else if (child === null || child === undefined || child === false) continue;
    else el.append(child instanceof Node ? child : String(child));
  }
}

export function clear(el: Element): void {
  el.replaceChildren();
}

const KST = 'Asia/Seoul';

/** 2026. 11. 29. 14:05 형식(한국 시간) */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ko-KR', {
    timeZone: KST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  // date 칸(YYYY-MM-DD)은 시간대 변환 없이 그대로 보여 준다.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value.replaceAll('-', '. ') + '.';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('ko-KR', { timeZone: KST, year: 'numeric', month: '2-digit', day: '2-digit' });
}

/** timestamptz → datetime-local 입력값(한국 시간 기준 YYYY-MM-DDTHH:mm) */
export function toKstInput(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: KST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`;
}

/** datetime-local 입력값을 한국 시간으로 보고 ISO 문자열로 바꾼다. 브라우저 시간대와 무관하다. */
export function fromKstInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(`${value}:00+09:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function digits(value: string | null | undefined): string {
  return (value ?? '').replace(/\D/g, '');
}

/** 010-1234-5678 형식으로 보여 준다. 숫자 자릿수가 맞지 않으면 원문 그대로. */
export function formatPhone(value: string | null | undefined): string {
  const d = digits(value);
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) {
    return d.startsWith('02')
      ? `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6)}`
      : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  }
  return value?.trim() || '—';
}

/** 목록용 일부 가림: 010-****-1234 (docs/08 개인정보 화면 원칙) */
export function maskPhone(value: string | null | undefined): string {
  const d = digits(value);
  if (d.length < 7) return d ? '*'.repeat(d.length) : '—';
  const head = d.startsWith('02') ? d.slice(0, 2) : d.slice(0, 3);
  const tail = d.slice(-4);
  return `${head}-****-${tail}`;
}

/** tel: 링크 값. 숫자만 남긴다. */
export function telHref(value: string | null | undefined): string | null {
  const d = digits(value);
  return d.length >= 7 ? `tel:${d}` : null;
}

let toastTimer: number | undefined;

/** 화면 아래에 짧은 결과 문구를 띄운다. 스크린리더는 role=status 로 읽는다. */
export function toast(message: string, tone: 'ok' | 'error' = 'ok'): void {
  let box = document.querySelector<HTMLElement>('[data-admin-toast]');
  if (!box) {
    box = h('div', { class: 'adm-toast', role: 'status', 'aria-live': 'polite', 'data-admin-toast': '' });
    document.body.append(box);
  }
  box.textContent = message;
  box.dataset.tone = tone;
  box.hidden = false;
  window.clearTimeout(toastTimer);
  // 사용자가 읽을 시간을 준 뒤 닫는다(표시 시간이며 동작 순서를 맞추는 용도가 아니다).
  toastTimer = window.setTimeout(() => {
    if (box) box.hidden = true;
  }, 4000);
}

/** 서버가 준 글을 알 수 없을 때(영어 원문 등) 화면 글. 원문은 콘솔에만 남긴다(PR #149 후속, 총괄 결정 2026-12-15) */
export const UNKNOWN_SAVE_TEXT = '저장하지 못했습니다. 잠시 뒤 다시 해 보세요.';

/**
 * 서버가 준 글에서 영어 원문을 뺀다. 한국어 글은 그대로 두되 뒤에 붙은 ": 영어 원문"은 떼고(예: "초대 메일을 보내지 못했습니다: Email rate limit exceeded"
 * → "초대 메일을 보내지 못했습니다."), 한국어가 없으면 fallback. 뺀 원문은 콘솔에만.
 * 끝에 붙은 괄호 안이 영어뿐이면 괄호째 뗀다("저장할 수 없습니다 (deadlock detected)" → "저장할 수 없습니다."). 괄호 안에 한글이 있으면 그대로(PR #150 채점 감점 B).
 */
export function plainServerText(message: string | null | undefined, fallback: string = UNKNOWN_SAVE_TEXT): string {
  const msg = (message ?? '').trim();
  if (!/[가-힣]/.test(msg)) {
    if (msg) console.warn('[관리자] 서버 원문:', msg);
    return fallback;
  }
  const paren = /^(.*[가-힣].*?)\s*\(([^()가-힣]*[A-Za-z]{2,}[^()가-힣]*)\)\s*[.!?]?$/.exec(msg);
  if (paren) {
    console.warn('[관리자] 서버 원문:', msg);
    return plainServerText(/[.!?]$/.test(paren[1]) ? paren[1] : `${paren[1]}.`, fallback);
  }
  const tail = /^(.*[가-힣][^:]*?)\s*:\s*([^가-힣]*[A-Za-z]{2,}[^가-힣]*)$/.exec(msg);
  if (tail) {
    console.warn('[관리자] 서버 원문:', msg);
    return /[.!?]$/.test(tail[1]) ? tail[1] : `${tail[1]}.`;
  }
  return msg;
}

/** 조회(읽기) 실패에서 서버 글을 알 수 없을 때. 앞에 "○○을 불러오지 못했습니다."가 붙으므로 "저장하지 못했습니다"를 쓰지 않는다(관리자 점검 B1) */
export const UNKNOWN_LOAD_TEXT = '잠시 뒤 다시 해 보세요.';

/**
 * Supabase 오류를 관리자가 이해할 문구로 바꾼다. kind 'save'(기본)는 저장 · 바꾸기 실패, 'load' 는 조회 실패 —
 * 알 수 없는 영어 원문 · 권한 거절 문구만 다르다(조회 실패에 "저장하지 못했습니다"가 붙지 않게).
 */
export function errorText(error: { message?: string; code?: string } | null | undefined, kind: 'save' | 'load' = 'save'): string {
  if (!error) return '알 수 없는 오류가 났습니다.';
  const fallback = kind === 'load' ? UNKNOWN_LOAD_TEXT : UNKNOWN_SAVE_TEXT;
  const msg = error.message ?? '';
  // DB 트리거(supabase/review-flow.sql)가 거절할 때 쓰는 한국어 문구는 그대로 보여 준다.
  if (/[가-힣]/.test(msg)) return plainServerText(msg, fallback);
  if (error.code === '42501' || /row-level security|permission denied/i.test(msg)) {
    return kind === 'load' ? '권한이 없습니다. 자기 센터 자료만 볼 수 있습니다.' : '권한이 없습니다. 자기 센터 자료만 고칠 수 있습니다.';
  }
  if (/JWT|token/i.test(msg)) return '로그인이 만료되었습니다. 다시 로그인하세요.';
  if (/Failed to fetch|NetworkError|aborted|timeout/i.test(msg)) {
    return '서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.';
  }
  // 그 밖의 영어 원문은 보이지 않는다(콘솔에만)
  return plainServerText(msg, fallback);
}

/** 조회 실패 문구(errorText 의 'load'). "○○을 불러오지 못했습니다. ${loadErrorText(error)}" 꼴로 쓴다 */
export function loadErrorText(error: { message?: string; code?: string } | null | undefined): string {
  return errorText(error, 'load');
}

/** 빈 목록·오류 안내 문단 */
export function notice(text: string, tone: 'empty' | 'error' = 'empty'): HTMLElement {
  return h('p', { class: `adm-notice adm-notice--${tone}`, role: tone === 'error' ? 'alert' : null }, text);
}

/**
 * 목록 불러오기 오류 줄: 오류 안내 옆에 같은 조건으로 바로 다시 읽는 [다시 시도](PR #244 채점 참고 3). 목록(ul)의 한 줄(li)로 넣는다.
 * 좁은 화면에서는 단추가 안내 아래 줄로 내려간다(AdminLayout .adm-retryrow).
 */
export function errorRow(text: string, retry: () => void): HTMLElement {
  return h(
    'li',
    { class: 'adm-retryrow' },
    notice(text, 'error'),
    h('button', { type: 'button', class: 'adm-btn', 'data-list-retry': '', onclick: retry }, '다시 시도'),
  );
}

/**
 * 빈 목록 문구는 두 가지뿐(총괄 결정 D8): 아무것도 없으면 "아직 ○○이(가) 없습니다.",
 * 거르기(칩 · 고르기)에 맞는 것이 없으면 "조건에 맞는 ○○이(가) 없습니다." 조사는 낱말 받침에 맞춘다.
 * "아직" 기준(관리자 점검 N5): 쌓여 가는 목록(글 · 예약 · 실적 · 로그 · 관리자)에만 붙인다. 처리하면 비는 대기열(확인 대기 · 승인 대기 요청)과
 * 기간 목록(이번 주 설명회)은 이 함수를 쓰지 않고 "○○이 없습니다."로 쓴다(scripts/admin-audit/same-rules.mjs INTENDED.emptyText).
 */
export function emptyText(noun: string, filtered: boolean): string {
  return `${filtered ? '조건에 맞는' : '아직'} ${noun}${iGa(noun)} 없습니다.`;
}

/** 고유 id(라벨 연결용) */
let seq = 0;
export function uid(prefix = 'f'): string {
  seq += 1;
  return `adm-${prefix}-${seq}`;
}
