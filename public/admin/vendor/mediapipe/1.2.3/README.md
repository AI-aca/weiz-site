# 같이 둔 파일 — MediaPipe Tasks Vision 1.2.3 + BlazeFace 전거리 모델

관리자 화면의 사진 가리기 도구가 얼굴 자동 찾기(`src/lib/admin/editor/mask/detect.ts`)에 쓴다.
가리기 화면에서 처음 찾을 때만 받는다. 방문자 화면 · 관리자 첫 화면은 이 폴더를 받지 않는다. 그림은 브라우저 밖으로 나가지 않는다.
바꾸는 방법은 `docs/08-admin.md` "사진 가리기 — 자동 찾기" 절.

받은 날짜: 2026-12-10

## 출처

| 파일 | 출처 | 받은 곳 |
|---|---|---|
| `vision_bundle.mjs` | npm `@mediapipe/tasks-vision@1.2.3` 묶음 안 `package/vision_bundle.mjs` | `https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-1.2.3.tgz` |
| `vision_wasm_internal.js` | 같은 묶음 `package/wasm/vision_wasm_internal.js` | 위와 같음 |
| `vision_wasm_internal.wasm` | 같은 묶음 `package/wasm/vision_wasm_internal.wasm` | 위와 같음 |
| `LICENSE` | MediaPipe 저장소 태그 `v1.2.3` 의 `LICENSE`(Apache License 2.0). npm 묶음 안에는 LICENSE 파일이 없다(package.json `license: Apache-2.0`) | `https://raw.githubusercontent.com/google-ai-edge/mediapipe/v1.2.3/LICENSE` |
| `NOTICE` | 이 저장소가 쓴 고지(원 저장소 태그 `v1.2.3` 에는 NOTICE 파일이 없음 — 받은 날 확인) | — |
| `blaze_face_full_range.tflite` | BlazeFace (full-range) 192×192 float16, Apache-2.0. Google AI Edge 공식 문서 Face detector "Models" 표의 "Latest" 링크와 같은 파일 | `https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_full_range/float16/latest/blaze_face_full_range.tflite` |

- 판 1.2.3: npm 등록처 `time["1.2.3"]` = 2026-11-11T22:49:09Z(받은 날 기준 29일 지남). 그때 `latest` 는 1.3.0(2026-12-03, 7일)이라 쓰지 않았다.
- 묶음 무결성: 등록처 `versions["1.2.3"].dist.integrity` =
  `sha512-sxJyfhbN+EamexhaaCmUlw7v8vWWMum7VDsORe6d4c8Dk/xlI4qiIgoSw9cE9hpvYhVRRVLIA8y605FbqWkNeQ==`
  받은 tgz 의 `openssl dgst -sha512 -binary | base64` 가 같음을 확인한 뒤 풀었다(shasum `269f616515f3e244c9812e7738aa71551cbd9822` 도 같음).
- 모델: 공식 문서(`https://ai.google.dev/edge/mediapipe/solutions/vision/face_detector`, 마지막 갱신 2026-12-03)의 "BlazeFace (full-range)" 링크
  (`https://huggingface.co/litert-community/MediaPipe-FaceDetector-BlazeFace-Full-Range/resolve/main/blaze_face_full_range.tflite`)와
  위 storage.googleapis.com 파일을 둘 다 받아 sha256 이 같음을 확인했다. 서버가 알려 주는 md5(`x-goog-hash: md5=XeN2/MhVJzxccgdm02UjoA==`)와도 같다.
- 쓰지 않아 두지 않은 것: `vision_bundle.cjs` · `.js` · `.map`, `vision_wasm_module_internal.*`(ES 모듈판 WASM), `vision.d.ts`.

## 파일별 크기 · sha256

| 파일 | 바이트 | sha256 |
|---|---:|---|
| `vision_bundle.mjs` | 155,990 | `fb0c02c296f44ce0cc324ba16bd646d8773eb4a7847db4019cc4d0430db7a9b5` |
| `vision_wasm_internal.js` | 336,624 | `2aa5fd3fdd3d8208cd7587df0bb19fb6925c4ea16a76dd025aedc1f64d6a6309` |
| `vision_wasm_internal.wasm` | 14,665,716 | `225bc06c0f51a9cf31fea0e9e0b0243e9e01fb5ef332cc1a7fa6656dbdfdaabf` |
| `blaze_face_full_range.tflite` | 1,083,786 | `3698b18f063835bc609069ef052228fbe86d9c9a6dc8dcb7c7c2d69aed2b181b` |
| `LICENSE` | 12,331 | `8707eef0533987efc5b155d64761eeb6e20793f50b9bd1a68dad1cf4719d0ed8` |

세 실행 파일과 모델 합계 16,242,116바이트(LICENSE 포함 16,254,447바이트). 파일을 고치지 않았다 — 위 값이 받은 그대로의 값이다.
확인: 저장소 루트에서 `sha256sum public/admin/vendor/mediapipe/1.2.3/*`(Windows Git Bash 도 같음).

## 라이브러리의 사용 기록 전송을 막음

- 무엇을: `vision_bundle.mjs` 는 찾기 도구를 닫을 때와 열려 있는 동안 60초마다 사용 기록을 보내려 한다 — 작업 이름(FaceDetector) · 실행 방식(IMAGE) · 운영체제 종류 · 라이브러리 판 · 걸린 시간 같은 숫자, protobuf 약 140바이트(2026-12-10 시험에서 138 · 140바이트). 그림 · 좌표는 들어 있지 않다.
- 어디로: `POST https://odml.pa.googleapis.com/v1/log`(머리글 `x-goog-api-key`, WASM 안에 든 값).
- 어디서 막나: `src/lib/admin/editor/mask/detect.ts` 의 `blockLibraryTelemetry()` — 찾기 도구를 처음 불러올 때 `window.fetch` 를 한 번 감싸(표시를 붙여 두 번 감싸지 않음) 호스트가 정확히 `odml.pa.googleapis.com` 인 요청만 보내지 않고 거절한다. 그 밖의 요청(우리 사이트 · Supabase 등)은 받은 인자와 this 를 그대로 원래 fetch 에 넘긴다. 라이브러리는 거절을 받으면 기록 보내기를 스스로 멈춘다.
- 이 폴더의 파일은 고치지 않았다(위 sha256 그대로).
- 시험: `src/lib/admin/__tests__/mask-detect.e2e.mjs` 가 찾기 도구를 65초 열어 둔 뒤 · 닫은 뒤 바깥 요청 0건을 보고, 어느 바깥 호스트든 요청이 하나라도 나오면 실패한다(판을 올려 새 전송이 생기면 잡힌다).

## 라이브러리가 붙이는 로더 태그를 뗌

- 무엇을: `vision_bundle.mjs` 는 찾기 도구를 만들 때마다 `vision_wasm_internal.js` 를 `<script>` 로 body 에 붙이고 떼지 않는다. 쉬는 동안 도구를 풀었다가(`RELEASE_IDLE_MS`) 다시 열면 태그가 하나씩 는다.
- 어디서: `detect.ts` 의 `removeLoaderScripts()` — 도구 만들기가 끝나면(성공 · 실패 모두) 이 폴더 로더 주소의 `<script>` 만 뗀다. 로더는 붙는 순간 실행을 마치므로 떼어도 도구는 그대로 돈다.
- 이 폴더의 파일은 고치지 않았다. 시험: e2e "쉬었다 다시 열어도 `<script>` 태그가 늘지 않음"(열기 · 찾기 · 닫기 · 풀기 10번).
