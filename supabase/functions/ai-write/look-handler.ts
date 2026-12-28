/**
 * 수업 살펴보기(class_look) · 학습노트 및 우수일기(study_note) · 센터 이모저모(center_misc — 같은 길, 지시 · 한도 · 검사 일부만 다름) 흐름 — handler.ts 가 부른 사람 · 동작 방식 · 연 틀 · 자기 센터 · 글 확인을 마친 뒤 여기로 보낸다.
 * 요청 · 응답 약속 표는 handler.ts 머리말 "수업 살펴보기" 절.
 *
 *   사진 관문(주소 · 저장된 가림 기록) → 가리기 → (이름 의심이면 확인 필요) → 기록 크기 → [호출 1 만] 사진 읽기
 *   → 기록 시작(ai_run_begin — 글 1건 횟수 · 하루 상한) → 제미나이 1회(+같은 모델 1회) → 응답 해석 → 자료표 · 물음 가리기
 *   → 물음이면 물음 응답 / 글이면 검사(checkLook + 말투) · 본문 잇기 → 기록 마침 → 응답
 * 사진은 기록 시작 전에 읽는다(읽기 실패가 횟수를 쓰지 않게). 사진 주소 · 바이트는 기록(ai_runs)에 남기지 않는다(가림 기록 숫자만).
 */
import type { AiGuardContext } from '../_shared/ai-guard.ts';
import { CENTER_MISC_PROMPT_VERSION, CLASS_LOOK_PROMPT_VERSION, GEMINI_ENDPOINT, MODEL, STUDY_NOTE_PROMPT_VERSION, type AiConfig } from './config.ts';
import { beginFailure, FAIL_MESSAGE, finishFailureCode, POST_LIMIT_MESSAGE, type DbError } from './errors.ts';
import { fakeFetch } from './fake.ts';
import { fallbackTarget, skipPrimary, withFallback, withTrial } from '../_shared/model-fallback.ts';
import { callGemini, type GeminiResult, type Usage } from './gemini.ts';
import { fail, forLog, INPUT_LOG_MAX_BYTES, jsonBytes, toneGuard, type AdminRow, type Deps, type FinishArgs, type HandlerResult } from './handler.ts';
import { checkLook, conceptData, listSuspects, lookBody, maskOutputLists, parseLookOutput, SHORT_MESSAGE, textParagraphs, type LookDraft, type LookHit } from './look-check.ts';
import { photoGate, readPhotos, type PhotoPart } from './look-photos.ts';
import { lookRequestBody } from './look-prompt.ts';
import { miscRequestBody } from './misc-prompt.ts';
import { noteRequestBody } from './note-prompt.ts';
import { lookAllowTerms, maskLook, type LookData } from './look-request.ts';
import { INPUT_MESSAGE, type AiRequest } from './request.ts';

export interface LookArgs {
  req: AiRequest & { data: LookData };
  deps: Deps;
  admin: AdminRow;
  userId: string;
  config: AiConfig;
  centerName: string;
  /** 저장된 글의 가림 기록(posts.template_data.photo_checks) */
  savedChecks: unknown;
}

/** 글에 이름일 수 있는 낱말만 걸렸을 때 문구 */
export const NAME_CONFIRM_DRAFT = 'AI 가 쓴 글에 사람 이름일 수 있는 낱말이 있습니다. 낱말마다 이름인지 알려 주세요.';

const para = (ss: readonly { text: string }[]) =>
  ss
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join(' ');

/** 화면에 돌려줄 글 조각(문단 글 · 단계 사진 번호) */
const partsOf = (d: LookDraft) => ({
  intro: para(d.intro),
  steps: d.steps.map((s) => ({ photos: s.photos, text: para(s.sentences) })),
  closing: para(d.closing),
});

export async function handleLook(a: LookArgs): Promise<HandlerResult> {
  const { req, deps, admin, userId, config, centerName } = a;
  const data = req.data;

  // 1) 사진 관문: 이 프로젝트 저장소 · 이 센터 폴더 · 저장된 가림 기록이 있는 사진만(하나라도 아니면 전체 거절)
  const gate = photoGate(data.photos, deps.mediaBase ?? null, req.center_id ?? '', a.savedChecks);
  if (!gate.ok) {
    deps.log(gate.code);
    return fail('input', gate.code, { message: INPUT_MESSAGE[gate.code] });
  }

  // 2) 가리기 · 이름 의심(답 없는 의심이 남으면 AI 를 부르지 않는다 — 기록 · 횟수 없음)
  const m = maskLook(data, req.memo, req.again_reason, req.name_answers, req.screen_masked, centerName);
  if (m.suspects.length) {
    deps.log('name_confirm');
    const r = fail('confirm', 'name_confirm', { masked: m.masked });
    return { ...r, body: { ...r.body, suspects: m.suspects } };
  }
  const logNames = { names: m.names, asked: m.asked };
  let schools: string[] = [];
  try {
    schools = await deps.schoolNames();
  } catch {
    deps.log('db_read_schools');
  }

  // 3) 기록 크기(사진은 가림 기록 숫자만, 주소 없이)
  const photosLog = gate.checks.map((c, i) => ({ n: i + 1, faces: c.faces, boxes: c.boxes, auto: c.auto, none: c.none }));
  const inputMasked: Record<string, unknown> = { ...m.data, photos: photosLog };
  if (m.asked.length || m.notNames.length) inputMasked.name_answers = { names: m.asked.length, not_names: m.notNames.length };
  if (jsonBytes(inputMasked) > INPUT_LOG_MAX_BYTES) {
    deps.log('input_too_long');
    return fail('input', 'input_too_long', { masked: m.masked, message: INPUT_MESSAGE.input_too_long });
  }

  // 4) 사진 읽기(호출 1 만, 기록 시작 전)
  let photos: PhotoPart[] = [];
  if (data.step === 'first') {
    if (!deps.photo) {
      deps.log('look_no_reader');
      return fail('error', 'look_no_reader', { masked: m.masked, message: INPUT_MESSAGE.look_no_reader });
    }
    const read = await readPhotos(gate.paths, deps.photo);
    if (!read.ok) {
      deps.log(read.code);
      return fail(read.code === 'look_photo_read' ? 'error' : 'input', read.code, { masked: m.masked, message: INPUT_MESSAGE[read.code] });
    }
    photos = read.parts;
  }

  // 4-2) 앞서 물음을 낸 글인가(알림만 — asked_before). 실제 AI 1판(F5-2) 뒤 바꿈: 물음을 보여 줬다는 것만으로 답 없이 글을 쓰지 않는다.
  //      선생님이 창을 닫았다 다시 누른 처음 걸음도 물을 수 있고, 글은 답함 · 건너뜀(answers 걸음)이나 AI 가 자료가 충분하다고 볼 때만 나온다.
  //      한 번 답을 받은 뒤 다시 묻지 않는 것은 answers · again 걸음의 응답 모양(물음 칸 없음)이 지킨다. 기록을 읽지 못하면 false(물음 여부와 무관)
  let asked = false;
  if (data.step === 'first' && deps.askedBefore && typeof req.post_id === 'number') {
    try {
      asked = await deps.askedBefore(req.post_id);
    } catch {
      deps.log('db_read_asked');
    }
  }

  // 5) 기록 시작
  const { data: begun, error: beginError } = await deps
    .begin({
      p_user_id: userId,
      p_user_role: admin.role,
      p_center_id: req.center_id,
      p_post_id: req.post_id,
      p_template: data.template,
      p_model: MODEL,
      p_thinking_level: config.thinkingLevel,
      p_prompt_version: data.template === 'study_note' ? STUDY_NOTE_PROMPT_VERSION : data.template === 'center_misc' ? CENTER_MISC_PROMPT_VERSION : CLASS_LOOK_PROMPT_VERSION,
      p_mode: config.mode,
      p_input_masked: inputMasked,
      p_memo_masked: m.memo,
      p_again_reason: m.again,
      p_masked_count: m.masked,
    })
    .catch(() => ({ data: null, error: { code: 'network', message: '' } as DbError }));
  if (beginError || !begun || typeof begun.run_id !== 'number') {
    const f = beginError ? beginFailure(beginError) : { reason: 'error' as const, code: 'db_begin' };
    deps.log(`begin_${f.code}`);
    const message = f.code === 'ai_limit_post' ? POST_LIMIT_MESSAGE : f.reason === 'input' ? (INPUT_MESSAGE[f.code] ?? FAIL_MESSAGE.input) : undefined;
    return fail(f.reason, f.code, { masked: m.masked, message, tries_left: f.code === 'ai_limit_post' ? 0 : null });
  }
  const runId = begun.run_id;
  const triesLeft = typeof begun.tries_left === 'number' ? begun.tries_left : null;
  const started = deps.now();
  const finish = async (args: Omit<FinishArgs, 'p_run_id' | 'p_latency_ms'>) => {
    const { error } = await deps
      .finish({ ...args, p_run_id: runId, p_latency_ms: Math.max(0, Math.round(deps.now() - started)) })
      .catch(() => ({ error: { code: 'network', message: '' } as DbError }));
    if (error) deps.log(`finish_${finishFailureCode(error)}`);
  };

  // 6) 제미나이(가짜 또는 실제). 사진 조각은 호출 1 에만
  let result: GeminiResult;
  try {
    result = await callGemini({
      fetch: config.mode === 'fake' ? fakeFetch : deps.fetch,
      url: GEMINI_ENDPOINT(MODEL),
      fallback: fallbackTarget(MODEL, GEMINI_ENDPOINT),
      skipPrimary: skipPrimary(deps.env),
      apiKey: config.mode === 'fake' ? '' : (deps.env.GEMINI_API_KEY ?? '').trim(),
      body:
        data.template === 'study_note'
          ? noteRequestBody(m, config.thinkingLevel, photos)
          : data.template === 'center_misc'
            ? miscRequestBody(m, config.thinkingLevel, photos)
            : lookRequestBody(m, config.thinkingLevel, photos),
      now: deps.now,
      sleep: deps.sleep,
      deadlineMs: deps.deadlineMs,
      shape: 'raw',
    });
  } catch {
    result = { ok: false as const, failure: { reason: 'error' as const, code: 'internal' }, status: null, usage: null, attempts: 0 };
  }
  // 2순위를 불렀으면 기록 checks 에 남기고(ai_runs.model 은 시작할 때 적은 1순위 그대로), 응답 model 은 답한 모델
  const used = result.fallback;
  const logged = (checks: unknown) => withFallback(checks, { fallback: used });
  // 시험 스위치로 넘어갔을 때만 응답에도 같은 표시를 더한다(평소에는 응답 그대로)
  const reply = (r: HandlerResult) => withTrial(r, { fallback: used });
  const model = used?.model ?? MODEL;
  const usage: Usage = result.usage ?? { prompt: null, output: null, thought: null };
  const tokens = { p_tokens_prompt: usage.prompt, p_tokens_output: usage.output, p_tokens_thought: usage.thought };
  if (!result.ok) {
    await finish({ p_outcome: 'failed', p_output_masked: null, p_checks: logged(null), p_error_code: result.failure.code, p_http_status: result.status, ...tokens });
    deps.log(`ai_${result.failure.code}`);
    return reply(fail(result.failure.reason, result.failure.code, { run_id: runId, tries_left: triesLeft, masked: m.masked }));
  }

  // 7) 응답 해석
  const out = parseLookOutput(result.draft.raw, data.step, data.photos.length, m.data.facts, true, data.template);
  if (!out) {
    await finish({ p_outcome: 'failed', p_output_masked: null, p_checks: logged(null), p_error_code: 'bad_output_shape', p_http_status: result.status, ...tokens });
    deps.log('ai_bad_output_shape');
    return reply(fail('error', 'bad_output_shape', { run_id: runId, tries_left: triesLeft, masked: m.masked }));
  }
  // 자료표 · 물음은 화면에만 간다 — 이름 · 연락처 · 다른 기관 이름은 가려서 돌려준다(호출 1 은 AI 가 사진에서 읽은 글)
  const lists = maskOutputLists(out, [...m.names, ...m.asked], m.asked, centerName);
  const masked = m.masked + lists.masked;
  // 자료표 · 물음의 이름일 수 있는 낱말(가리지 못한 호칭 없는 꼴) — 화면이 "이름인가요?"를 묻는다. 다음 걸음에 돌려보내면 maskLook 이 답을 받기 전까지 멈춘다
  const listNames = listSuspects(lists.facts, lists.questions, [...m.names, ...m.asked], m.notNames);
  const common = { facts: lists.facts, groups: out.groups, dropped: out.dropped, tries_left: triesLeft, masked, mode: config.mode, model, asked_before: asked, suspects: [] };

  // 8) 물음(호출 1 만): 글 없이 물음을 돌려준다
  if (!out.draft) {
    await finish({
      p_outcome: 'passed',
      p_output_masked: { kind: 'questions', questions: lists.questions.map((q) => ({ text: forLog(q.text, 120, logNames), choices: q.choices.length })), facts: lists.facts.length, groups: out.groups.length },
      p_checks: logged({ passed: true, hits: [], hit_count: 0 }),
      p_error_code: null,
      p_http_status: result.status,
      ...tokens,
    });
    return reply({ status: 200, body: { ok: true, kind: 'questions', run_id: runId, questions: lists.questions, name_suspects: listNames, ...common } });
  }

  // 9) 글 검사
  const d = out.draft;
  const guard: AiGuardContext = {
    knownNames: [...m.names, ...m.asked],
    notNames: m.notNames,
    schoolNames: schools,
    allowTerms: lookAllowTerms(m.data, lists.facts),
  };
  const checks = checkLook(d, { data: m.data, facts: lists.facts, guard, centerName });
  const body = textParagraphs(d)
    .map((p) => p.text)
    .join('\n\n');
  // 사진 세 틀은 센터 이야기 갈래(해요체) — 합니다체만 이어지면 story_formal 경고가 AI 화면에 보인다(막는 판정은 checkLook)
  const tone = toneGuard({ title: d.title, summary: d.summary, body }, 'story');
  const toneOut = tone.warns.length ? { tone_warns: tone.warns } : {};
  const draftOut = { title: d.title, summary: d.summary, body: lookBody(d), concept: conceptData(d.concept), parts: partsOf(d), cover_index: d.cover_index };
  const shortOut = { short: checks.short, ...(checks.short ? { short_message: SHORT_MESSAGE } : {}) };
  const logHit = (h: LookHit) =>
    h.level === 'warn'
      ? { rule: h.rule, field: h.field, where: h.where, level: h.level }
      : { rule: h.rule, field: h.field, where: h.where, sentence: forLog(h.sentence, 120, logNames), match: forLog(h.match, 40, logNames) };
  await finish({
    p_outcome: checks.passed ? 'passed' : 'rejected',
    p_output_masked: {
      kind: 'draft',
      title: forLog(d.title, 200, logNames),
      summary: forLog(d.summary, 400, logNames),
      parts: {
        intro: forLog(draftOut.parts.intro, 400, logNames),
        steps: draftOut.parts.steps.slice(0, 6).map((s) => ({ photos: s.photos.slice(0, 6), text: forLog(s.text, 400, logNames) })),
        closing: forLog(draftOut.parts.closing, 400, logNames),
      },
      concept: d.concept ? forLog(JSON.stringify(draftOut.concept), 1500, logNames) : null,
      cover_index: d.cover_index,
      facts: lists.facts.length,
    },
    p_checks: logged({ passed: checks.passed, hits: checks.hits.slice(0, 40).map(logHit), hit_count: checks.hits.length, short: checks.short, allowed_count: checks.allowed.length }),
    p_error_code: null,
    p_http_status: result.status,
    ...tokens,
  });

  const evidence = { evidence: checks.evidence, allowed: checks.allowed, name_suspects: [...checks.nameSuspects, ...listNames] };
  if (checks.passed) {
    return reply({
      status: 200,
      body: { ok: true, kind: 'draft', run_id: runId, ...draftOut, checks: { passed: true, hits: checks.hits }, ...evidence, ...shortOut, ...toneOut, ...common },
    });
  }
  // 걸린 것이 이름 물음(name_suspect)뿐이면 확인 필요: 글을 함께 돌려주고, 화면이 낱말마다 "이름인가요?"를 묻는다(재작업 B-4).
  // 모두 "이름 아님"이면 화면은 이 글을 쓸 수 있다(나머지 검사는 통과 — 다시 부르지 않아 횟수를 쓰지 않음). 하나라도 이름이면 고쳐 쓰거나 again 에 name_answers 로 다시 만든다
  const blocks = checks.hits.filter((h) => h.level === 'block');
  if (blocks.every((h) => h.rule === 'name_suspect')) {
    return reply({
      status: 200,
      body: {
        ok: false,
        reason: 'confirm',
        code: 'name_confirm',
        message: NAME_CONFIRM_DRAFT,
        kind: 'draft',
        run_id: runId,
        draft: draftOut,
        hits: blocks,
        warns: checks.hits.filter((h) => h.level === 'warn'),
        ...evidence,
        ...shortOut,
        ...toneOut,
        ...common,
      },
    });
  }
  return reply({
    status: 200,
    body: {
      ok: false,
      reason: 'rejected',
      kind: 'draft',
      run_id: runId,
      draft: draftOut,
      hits: checks.hits.filter((h) => h.level === 'block'),
      warns: checks.hits.filter((h) => h.level === 'warn'),
      ...evidence,
      ...shortOut,
      ...toneOut,
      ...common,
    },
  });
}
