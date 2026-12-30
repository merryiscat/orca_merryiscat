# custom/

오르카에 더한 자체 코드 모음이다. 작업을 나눠 모델과 강도를 정해 작업자에게 맡기는 `orchestra` 명령, 프로젝트 기록을 다루는 `omapi` 명령, 그에 딸린 설정·스킬이 들어 있다.

- `custom/` — 위에 적은 자체 코드의 맨 위 폴더
- `custom/README.md` — 이 폴더의 파일 목록 (지금 이 문서)
- `custom/secret-patterns.json` — 비밀 값을 찾아내는 이름별 정규식 목록
- `custom/omapi/` — `omapi` 명령(프로젝트 기록) 패키지. Python 표준 라이브러리만 쓴다
- `custom/omapi/README.md` — `omapi` 명령의 쓰는 법
- `custom/omapi/bin/omapi` — `omapi/cli.py`의 `main`을 부르는 실행 파일
- `custom/omapi/hooks/` — 세션에만 거는 git 훅. 모두 `run-hook`으로 이어진 링크이고, 원래 훅을 이어 부른다
- `custom/omapi/omapi/cli.py` — 명령줄 인자를 읽어 각 명령을 처리하고 종료 코드를 정하는 진입점
- `custom/omapi/omapi/store.py` — 자료 폴더, DB 모양, 설정 파일 읽고 쓰기
- `custom/omapi/omapi/paths.py` — 프로젝트 밖으로 나가는 링크를 따라가지 않는 파일 읽고 쓰기
- `custom/omapi/omapi/gitutil.py` — git 실행
- `custom/omapi/omapi/rules/` — 단계, 산출물, WBS, 다음 할 일을 읽고 점검하는 규칙
- `custom/omapi/omapi/records/` — 잠금, 대기 파일, 기록 파일과 게시판 적기
- `custom/omapi/omapi/guard/` — 커밋·푸시의 비밀값과 푸시 목적지 검사
- `custom/omapi/omapi/search/` — 기록 색인과 찾기
- `custom/omapi/omapi/screens/` — 오마피 화면마다 보일 내용 읽기
- `custom/omapi/omapi/services.py` — 등록된 서비스 켜고 끄기
- `custom/omapi/omapi/drawings.py` — 아키텍처 그림 저장과 산출물로 내보내기
- `custom/omapi/omapi/usage.py` — 예약 업무가 남겨 둘 사용량
- `custom/omapi/omapi/migrate/move.py` — ohmyPM의 기록 옮기기
- `custom/omapi/canvas/` — 아키텍처 메이커가 틀로 띄우는 캔버스(excalidraw)
- `custom/omapi/tests/` — 기록 손실, 비밀값, 푸시 목적지, 옮기기 테스트
- `custom/orchestra/` — `orchestra` 명령(배정기) 패키지
- `custom/orchestra/README.md` — `orchestra` 명령 여섯 개의 쓰는 법
- `custom/orchestra/.env.example` — Jev 주소·모델·API 키를 적는 `.env`의 틀
- `custom/orchestra/package.json` — 패키지 이름, 테스트 스크립트, Node 버전(24 이상)
- `custom/orchestra/tsconfig.json` — TypeScript 타입 검사 설정
- `custom/orchestra/bin/` — 실행 파일 폴더
- `custom/orchestra/bin/orchestra` — `src/cli.ts`의 `main`을 부르는 실행 파일
- `custom/orchestra/src/` — 소스 코드 폴더
- `custom/orchestra/src/cli.ts` — 명령줄 인자를 읽어 각 명령을 처리하고 종료 코드를 정하는 진입점
- `custom/orchestra/src/assign-task.ts` — Jev 판단을 받아 배정을 정하고, 실패하면 지휘자의 추정을 쓰는 흐름
- `custom/orchestra/src/assign-task.test.ts` — 배정 흐름, 실패 시 대체, 키와 주소 짝짓기 테스트
- `custom/orchestra/src/judge/` — Jev에게 판단을 묻는 코드 폴더
- `custom/orchestra/src/judge/code-removal.ts` — 밖으로 보낼 글에서 코드를 빼는 필터
- `custom/orchestra/src/judge/jev-client.ts` — Jev에 HTTP 요청을 보내고 답을 읽는 클라이언트
- `custom/orchestra/src/judge/jev-settings.ts` — `.env`를 찾아 Jev 주소·키·모델 설정을 읽는 코드
- `custom/orchestra/src/judge/outgoing-state.ts` — 허용 안 된 항목이 있으면 요청 전체를 거절하고, 비밀 검사와 코드 제거를 거치는 코드
- `custom/orchestra/src/judge/outgoing-state.test.ts` — 코드·비밀 값·허용 안 된 항목이 나가지 않는지 테스트
- `custom/orchestra/src/judge/secret-scan.ts` — 글에 비밀 값이 있는지 찾아 종류만 알려 주는 검사기
- `custom/orchestra/src/judge/task-questions.ts` — Jev에게 묻는 고정 질문 다섯 개와 답 해석
- `custom/orchestra/src/plan/` — 계획 검사 코드 폴더
- `custom/orchestra/src/plan/plan.ts` — 계획 JSON 검사와 작업을 띄울 워크스페이스 결정
- `custom/orchestra/src/plan/plan.test.ts` — 계획 검사와 워크스페이스 배치 테스트
- `custom/orchestra/src/plan/scope-overlap.ts` — 작업의 고칠 곳 경로를 정리하고 겹침을 찾는 코드
- `custom/orchestra/src/records/` — 기록 저장 코드 폴더
- `custom/orchestra/src/records/record-store.ts` — 오케스트라와 배정·시작·결과 기록을 파일로 쓰고 읽는 저장소
- `custom/orchestra/src/rules/` — 배정 규칙 폴더
- `custom/orchestra/src/rules/assignment.ts` — 판단 값이나 추정으로 에이전트·모델·강도를 정하는 규칙
- `custom/orchestra/src/rules/assignment.test.ts` — 등급·문턱값·위험 신호별 배정 규칙과 사용 한도가 찬 모델의 대체 테스트
- `custom/orchestra/src/rules/model-limits.ts` — 계정의 사용 한도를 읽어 다 찬 모델의 작업을 다른 모델로 넘기는 규칙
- `custom/orchestra/src/run/` — 오르카 명령을 실행하는 코드 폴더
- `custom/orchestra/src/run/finish-orchestra.ts` — 끝난 오케스트라를 기록하고 화면이 보고 카드로 그릴 글을 돌려주는 코드
- `custom/orchestra/src/run/open-conductor.ts` — 지휘자 채팅을 여는 코드
- `custom/orchestra/src/run/orca-command.ts` — `orca` CLI를 실행하고 JSON 응답을 읽는 코드
- `custom/orchestra/src/run/start-task.ts` — 사용 한도를 반영해 작업자를 띄우고 배정·시작·결과를 기록하는 코드
- `custom/orchestra/src/run/start-task.test.ts` — 기록 순서, 선행 작업 대기, 재시작, 자식 워크스페이스 테스트
- `custom/orchestra/src/run/worker-brief.ts` — 작업자에게 넘길 지시문을 만드는 코드
- `custom/upstream-diff/` — 원본과 얼마나 달라졌는지 재는 폴더
- `custom/upstream-diff/check-upstream-lines.mjs` — 원본 파일마다 바뀐 줄이 20줄을 넘는지 검사 (문서·말 목록·생성 파일은 세지 않음)
- `custom/skills/` — 에이전트 스킬 폴더
- `custom/skills/conductor/` — 지휘자 스킬 폴더
- `custom/skills/conductor/SKILL.md` — 지휘자가 계획·배정·확인·보고하는 절차

앱과 서버에 더한 화면·요청은 `src/renderer/src/custom`, `src/main/custom`, `src/shared/custom`에 있고, 원본 파일에는 부르는 몇 줄만 있다.

## 앱과 서버 빌드

| 대상               | 명령                                                                      | 이 리눅스 서버에서 걸린 시간 |
| ------------------ | ------------------------------------------------------------------------- | ---------------------------- |
| 앱                 | `pnpm exec electron-vite build`                                           | 46초 (다시 빌드 약 15초)     |
| 서버의 모바일 화면 | `pnpm build:mobile-web` (먼저 `pnpm -C mobile install --frozen-lockfile`) | 35초                         |
| 서버               | `pnpm build:orcad` (Rust의 `cargo` 필요)                                  | 26초                         |

- 서버 결과물은 `out/orcad/`이고, `out/runtimes/`의 Node로 `orcad.js`를 실행한다.
- 저장소 밖에 설치한 서버에는 이 폴더의 경로를 `ORCA_CUSTOM_ROOT`로 알려 준다. 폴더를 찾지 못하면 오케스트라 아이콘과 오마피 단추가 보이지 않는다.
- 개발용은 `ORCA_USER_DATA`(서버 데이터), `ORCA_CUSTOM_HOME`(배정기 기록), `HOME`, 포트를 설치된 것과 다르게 두고 띄운다.
- Windows 설치 파일은 Windows에서만 만들 수 있다(`pnpm build:win`).
