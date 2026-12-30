# custom/

오르카에 더한 자체 코드 모음이다. 일을 나눠 작업자에게 맡기는 오케스트라, 프로젝트 기록을 다루는 오마피, 원본을 매일 받는 명령이 들어 있다.

| 폴더             | 무엇                                                                                                | 쓰는 법                                               |
| ---------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `orchestra/`     | 지휘자가 부르는 배정기. 모델과 강도를 정하고 작업자를 띄우고 결과를 합친다                          | `orchestra/README.md`                                 |
| `omapi/`         | 프로젝트의 단계·WBS·보고를 읽고 쓰는 명령과 커밋 전 검사                                            | `omapi/README.md`                                     |
| `sync/`          | 원본을 받아 `merryiscat`에 병합하는 명령                                                            | `sync/README.md`                                      |
| `skills/`        | 지휘자, 담당 봇, PM 봇의 절차                                                                       | 폴더마다 `SKILL.md`                                   |
| `upstream-diff/` | 원본 파일마다 바뀐 줄이 20줄을 넘는지, 우리가 쓰는 `orca` 명령과 질문에 답하는 길이 그대로인지 검사 | `check-upstream-lines.mjs`, `check-orca-contract.mjs` |

`secret-patterns.json`은 오케스트라와 오마피가 함께 쓰는, 비밀 값을 찾는 규칙이다. 앱과 서버에 더한 화면·요청은 `src/renderer/src/custom`, `src/main/runtime/custom`, `src/shared/custom`에 있고, 원본 파일에는 부르는 몇 줄만 있다.

## 처음 준비

1. Node 24, Python 3.13, `git`, `gh`, `orca`가 있어야 한다. `gh`는 내 계정으로 로그인해 둔다.
2. `orchestra/.env.example`을 저장소 맨 위의 `.env`로 옮겨 Jev 키를 채운다. `.env`는 git에 올라가지 않는다.
3. `origin`은 내 포크, `upstream`은 원본 오르카여야 한다. 원본으로는 푸시하지 않는다.
4. 앱의 설정에서 왼쪽 아이콘 줄(`experimentalAppRail`)을 켜면 오마피 단추가 보인다.

설정과 기록은 모두 `~/.local/share/orca-custom`에 있다. 다른 컴퓨터로 옮기거나 되돌릴 때 이 폴더를 복사한다.

## 앱과 서버 빌드

| 대상               | 명령                                                                      | 이 리눅스 서버에서 걸린 시간 |
| ------------------ | ------------------------------------------------------------------------- | ---------------------------- |
| 앱                 | `pnpm exec electron-vite build`                                           | 46초 (다시 빌드 약 15초)     |
| 서버의 모바일 화면 | `pnpm build:mobile-web` (먼저 `pnpm -C mobile install --frozen-lockfile`) | 35초                         |
| 서버               | `pnpm build:orcad` (Rust의 `cargo` 필요)                                  | 26초                         |

- 서버 결과물은 `out/orcad/`이고, `out/runtimes/`의 Node로 `orcad.js`를 실행한다.
- 저장소 밖에 설치한 서버에는 이 폴더의 경로를 `ORCA_CUSTOM_ROOT`로 알려 준다. 폴더를 찾지 못하면 오케스트라 아이콘과 오마피 단추가 보이지 않는다.
- 개발용은 `ORCA_USER_DATA`(서버 데이터), `ORCA_CUSTOM_HOME`(배정기 기록), `HOME`, 포트를 설치된 것과 다르게 두고 띄운다.
- Windows 설치 파일은 Windows에서만 만들 수 있다. 포크의 GitHub Actions에서 `Custom Windows App`을 돌리거나, Windows PC에서 `pnpm build:win`을 부른다. 버전에 `-custom.`이 든 앱은 원본 판으로 스스로 업데이트하지 않는다.
