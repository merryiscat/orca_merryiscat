# custom/

오르카에 더한 자체 코드 모음이다. 일을 나눠 작업자에게 맡기는 오케스트라, 프로젝트 기록을 다루는 오마피, 원본을 매일 받는 명령이 들어 있다.

| 폴더             | 무엇                                                                                                | 쓰는 법                                               |
| ---------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `orchestra/`     | 지휘자가 부르는 배정기. 모델과 강도를 정하고 작업자를 띄우고 결과를 합친다                          | `orchestra/README.md`                                 |
| `omapi/`         | 프로젝트의 단계·WBS·보고를 읽고 쓰는 명령과 커밋 전 검사                                            | `omapi/README.md`                                     |
| `sync/`          | 원본을 받아 `merryiscat`에 병합하는 명령                                                            | `sync/README.md`                                      |
| `skills/`        | 지휘자, 담당 봇, PM 봇, 임시 작업자의 절차                                                          | 폴더마다 `SKILL.md`                                   |
| `windows-app/`   | 포크에서 Windows 앱을 빌드하는 명령과 그 시험                                                       | 아래 '앱과 서버 빌드'                                 |
| `server/`        | 서버를 빌드해 원본 옆에 띄우는 명령                                                                 | 아래 '앱과 서버 빌드'                                 |
| `publish/`       | 앱과 서버의 새 판을 내는 명령                                                                       | 아래 '앱과 서버 빌드'                                 |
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
- 서버도 원본과 나란히 돈다. `custom/server/bin/install-server`가 위의 것을 빌드해 `~/.local/share/orca-merry`에 놓고, 사용자 서비스 `orca-merry`(포트 6868, Tailscale 주소로만 열림, 데이터는 `~/.config/orca-merry`)로 띄운다. 이미 빌드했으면 `--built`를 붙인다. 다시 부르면 새 판으로 바꾸고 재시작한다.
- 앱이나 휴대폰을 붙일 때는 `~/.config/orca-merry/cli/bin/orca pair --address <Tailscale 주소>`로 링크를 만든다. 휴대폰은 `--mobile`을 붙인다.
- 저장소 밖에 설치한 서버에는 이 폴더의 경로를 `ORCA_CUSTOM_ROOT`로 알려 준다. 폴더를 찾지 못하면 오케스트라 아이콘과 오마피 단추가 보이지 않는다.
- 개발용은 `ORCA_USER_DATA`(서버 데이터), `ORCA_CUSTOM_HOME`(배정기 기록), `HOME`, 포트를 설치된 것과 다르게 두고 띄운다.
- Windows 앱은 원본 오르카와 나란히 설치되는 별도 앱 `orca-merry`다. 이름과 보이는 버전은 `src/shared/custom/merry-app.json`에서 바꾼다. 데이터 폴더(`%APPDATA%\orca-merry`), 아이콘, 제거 프로그램이 원본과 따로다. `orca://` 링크는 원본이 연다.
- 새 판은 `custom/publish/bin/release-merry` 하나로 낸다. 버전을 올리고, 포크의 GitHub Actions에서 Windows 앱을 만들어 포크의 릴리스에 올리고, 이 서버를 새 판으로 바꾼다. `merryiscat`에 새 커밋이 없으면 아무것도 하지 않는다. 기록은 `~/.local/share/orca-custom/release/releases.jsonl`에 남는다.
- 설치된 앱은 포크의 최신 릴리스를 보고 스스로 업데이트한다. 빌드가 이전 판을 새 판으로 업데이트해 보고, 안 되면 그 릴리스를 최신에서 내린다. 원본의 릴리스로는 업데이트하지 않는다.
- 매주 토요일 05:30에 오르카 예약이 원본을 받고, 07:00에 사용자 타이머 `orca-merry-weekly`가 `release-merry`를 부른다.
- 포크의 Actions가 켜져 있어야 한다. 원본에서 온 다른 자동 작업은 빌드할 때 꺼 둔다. Windows PC에서 직접 만들 때는 `pnpm build:win`을 부른다.

되돌릴 때는 원본 앱과 원본 서버를 그대로 쓰면 된다. 우리 서버만 끄려면 `systemctl --user disable --now orca-merry`를 부른다. 전에 설치한 판은 `~/.local/share/orca-merry/releases`에 남는다.

## 쓰기

- **오케스트라**: `+` 메뉴의 `오케스트라`로 채팅을 열고 할 일을 적는다. 멈출 때는 채팅의 멈추기를 누른다.
- **나에게 물을 일과 난이도별 모델**: 설정의 `오케스트레이션`에 있다. 처음에는 삭제, 배포, 결제, 비밀 정보를 모두 묻는다.
- **Jev가 답하지 않을 때**: 지휘자가 추정한 난이도로 배정하고 이어 간다. 다른 경로로 바꾸려면 `.env`의 `JEV_API_URL`과 `JEV_MODEL`을 `orchestra/.env.example`에 적힌 OpenRouter 값으로 고친다.
- **봇**: 대시보드에서 PM 봇을, 프로젝트 룸에서 담당 봇을 만든다. 없애는 것은 오르카의 봇 화면에서 한다.
- **정해진 업무**: 설정의 `omp`에서 업무마다 요일과 시각을 고른다. 처음에는 모두 꺼져 있고, `PM 봇`이 있어야 예약이 생긴다. 끄면 예약도 멈춘다.
- **커밋과 푸시 전 검사**: 봇과 작업자가 `eval "$(custom/omapi/bin/omapi hook-env)"`로 건 세션에서만 돈다.
- **원본 받기가 멈췄을 때**: `sync/README.md`의 '막혔을 때'를 따른다.

## ohmyPM으로 되돌리기

`omapi move`는 ohmyPM의 자료를 읽기만 하므로 원래 기록은 그대로 있다. 설정의 `omp`에서 정해진 업무를 모두 끄고, 껐던 ohmyPM 서비스를 다시 켠다. 옮긴 뒤 오마피에 새로 적은 기록은 ohmyPM으로 돌아가지 않는다.

## 안 되는 것

- SSH나 WSL로 연 워크스페이스에서는 지휘자와 작업자를 돌리지 않는다. 구조화 채팅이 거기서 되지 않는다.
- 브라우저로 연 화면에서는 오케스트라를 새로 열지 못한다. 앱에서 연다.
- 다른 서버의 폴더는 오마피의 프로젝트로 더할 수 없다.
- 휴대폰에는 오케스트라의 질문 카드, 보고 카드, 알림이 나온다. 오케스트라 채팅을 여는 메뉴와 오마피 화면은 없다. 스토어의 오르카 앱이 서버가 주는 화면을 그리므로 앱을 따로 빌드하지 않는다. 서버를 만들 때 모바일 화면(`pnpm build:mobile-web`)을 함께 빌드해야 한다.
- `settings.json`을 에이전트가 직접 고치는 것은 막지 못한다. 앱과 서버를 거치는 길만 사람으로 제한한다.
