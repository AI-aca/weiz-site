/**
 * ApplicationForm 브라우저 동작(docs/06 B): 검증 → 스팸 1단계 → course_applications.insert() → 접수 완료 화면.
 */
import { getSupabase } from '../../../lib/supabase';
import {
  readLastSubmit,
  spamCheck,
  submitApplication,
  toApplicationRow,
  validateApplication,
  writeLastSubmit,
  type ApplicationInput,
} from '../../../lib/booking';
import { checked, clearOnEdit, setNotice, setSending, showErrors, showResult, storage, value } from './form-client';

const NOTICE = {
  tooFast: '입력 내용을 확인한 뒤 잠시 후 다시 눌러 주세요.',
  repeat: '방금 신청이 접수되었습니다. 다시 보내시려면 1분 뒤에 시도해 주세요.',
};

function init(root: HTMLElement): void {
  const form = root.querySelector<HTMLFormElement>('[data-application-form]');
  const result = root.querySelector<HTMLElement>('[data-application-result]');
  const submit = form?.querySelector<HTMLButtonElement>('[data-submit]');
  if (!form || !submit) return;

  const loadedAt = Date.now();
  const notice = form.querySelector<HTMLElement>('[data-form-notice]');
  const submitError = form.querySelector<HTMLElement>('[data-submit-error]');
  clearOnEdit(form);

  let sending = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;
    setNotice(notice, '');
    if (submitError) submitError.hidden = true;

    const input: ApplicationInput = {
      course_id: value(form, 'course_id'),
      student_name: value(form, 'student_name'),
      school: value(form, 'school'),
      grade: value(form, 'grade'),
      parent_phone: value(form, 'parent_phone'),
      memo: value(form, 'memo'),
      privacy_agreed: checked(form, 'privacy_agreed'),
    };
    if (showErrors(form, validateApplication(input))) return;

    const store = storage();
    const verdict = spamCheck({
      honeypot: value(form, 'website'),
      loadedAt,
      now: Date.now(),
      lastSubmitAt: readLastSubmit(store),
    });
    if (verdict === 'honeypot') {
      showResult(form, result);
      return;
    }
    if (verdict === 'too-fast' || verdict === 'repeat') {
      setNotice(notice, verdict === 'too-fast' ? NOTICE.tooFast : NOTICE.repeat);
      return;
    }

    sending = true;
    setSending(submit, true, '신청 중…');
    const outcome = await submitApplication(getSupabase(), toApplicationRow(input));
    sending = false;
    setSending(submit, false, '신청 중…');

    if (outcome.ok) {
      writeLastSubmit(store, Date.now());
      showResult(form, result);
    } else {
      console.warn('[ApplicationForm] 수강신청 전송 실패:', outcome.error);
      if (submitError) {
        submitError.hidden = false;
        submitError.scrollIntoView({ block: 'center' });
      }
    }
  });
}

export function initApplicationForms(): void {
  for (const root of document.querySelectorAll<HTMLElement>('[data-application-root]')) init(root);
}
