# orchestra

`custom/orchestra/bin/orchestra <명령>`으로 실행한다. Node 24 이상이 필요하다.

- 성공하면 표준 출력에 JSON 하나를 찍고 0으로 끝난다. 실패하면 표준 오류에 까닭을 글로 찍고, 표준 출력에는 아무것도 찍지 않는다.
- `open`, `plan`, `assign`은 파일을 안 주면 표준 입력을 읽는다.
- 명령이 없거나 모르는 명령이거나 인자가 남으면 쓰는 법을 표준 오류에 찍고 2로 끝난다.

| 끝난 번호 | 뜻                                                          |
| --------- | ----------------------------------------------------------- |
| 0         | 성공                                                        |
| 1         | 실행 실패. 오르카 명령이 실패했거나 그 밖의 오류            |
| 2         | 입력이 잘못됨                                               |
| 3         | 입력은 맞지만 지금은 할 수 없음                             |
| 4         | 기록을 쓰지 못함                                            |
| 5         | 규칙이 막음. 사용자의 허락이 없거나 원본 저장소로 나가려 함 |

## `orchestra open <워크스페이스> [요청 파일]` - 지휘자 채팅을 연다

- 넣는 것: 워크스페이스는 `path:<경로>`, `name:<이름>`, `active`처럼 `orca`의 `--worktree`에 주는 값이다. 요청은 일반 글이다.
- 나오는 것: `orca agent launch`의 결과 그대로. `outcome`(`kind`, `handle`), `worktreeId`, `receipt`, `prompt` 등이 들어 있다.
- 끝난 번호: 1 채팅을 열지 못함(그런 워크스페이스가 없을 때 포함). 2 워크스페이스를 적지 않았거나, 요청이 비었거나, 파일을 읽지 못함.

## `orchestra plan [계획 파일]` - 계획을 검사하고 저장한다

- 넣는 것: JSON `{ "goal", "criteria": [글], "tasks": [작업] }`. 셋 다 비울 수 없다. 오르카 워크스페이스 안에서 실행한다. 작업의 칸은 다음과 같고, 다른 칸이 있으면 거절한다.
  - 필수: `id`(소문자·숫자·`-`, `-`로 시작할 수 없고 31자까지), `title`, `goal`, `instructions`, `verify`, `scope`(저장소 안 경로 목록, `review`·`judge`만 비워도 됨), `after`(먼저 끝나야 할 작업의 `id` 목록), `guess`(`easy`·`normal`·`hard`)
  - 선택: `kind`(`work`가 기본, `integrate`·`review`·`judge`), `notes`, `seniorModel`(`fable`·`gpt-6.3-astra`, `work`에는 못 씀), `repo`, `workspace`
- 나오는 것: `orchestra`(오케스트라 번호), `run`(오르카 Run 번호), `tasks`. 작업마다 `start`(`start`에 넣을 값), `where`(`current`는 지휘자 워크스페이스, `new-child`는 새로 만들어 지휘자 워크스페이스에 합치는 것, `new-top-level`은 새로 만들어 합치지 않고 따로 PR을 여는 것, 또는 적은 `workspace`), `after`, `alongside`(동시에 돌 수 있는 작업)가 있다.
- 끝난 번호: 1 워크스페이스를 찾지 못했거나 Run을 만들지 못함. 2 읽지 못했거나, JSON이 아니거나, 계획에 문제가 있음(한 줄에 하나씩 나온다. 동시에 돌 수 있고 `repo`가 같은(둘 다 안 적은 것 포함) 작업끼리 `scope`가 겹치거나, 비밀 값이 든 것도 문제다). 4 계획을 저장하지 못함.

## `orchestra start <오케스트라>/<작업>` - 작업자 하나를 띄운다

- 넣는 것: `plan`이 알려 준 `start` 값. 모델과 강도는 `assign`과 같은 방법으로 정한 뒤, 사용 한도를 다 쓴 모델을 아래 차례로 바꾼다. 강도는 그대로다.
  - `gpt-6.3-astra`인데 Codex의 세션이나 주간 한도를 다 썼으면 `claude`의 `fable`로 바꾸고 `why`에 `astra_limit`을 붙인다.
  - `fable`(위에서 바뀐 것 포함)인데 Fable 주간 한도를 다 썼으면 `opus`로 바꾸고 `why`에 `fable_limit`을 붙인다.
  - 한도를 읽지 못했거나 초기화 시각이 지났으면 남은 것으로 본다. 바뀐 배정은 `log`의 `assign` 기록에 `rule`로 남는다.
- 새 워크스페이스는 `where`가 `new-child`든 `new-top-level`이든 사이드바에서 지휘자 워크스페이스 아래에 놓이고, 지휘자의 브랜치에서 갈라진다. `repo`를 적은 작업만 따로 놓인다.
- 나오는 것: `started` 기록. `v`, `kind`, `id`, `at`, `orchestra`, `task`, `of`(`assign` 기록의 `id`), `dispatch`, `used`(실제로 쓴 `agent`, `model`, `effort`, `workspace`, `providerModel`)가 들어 있다.
- 끝난 번호: 1 오르카나 git 명령이 실패했거나 기록을 읽지 못함(`log`의 마지막 `start_failed`에서 `nothingStarted`가 `true`면 다시 띄울 수 있다). 2 그런 오케스트라나 작업이 없음. 3 이미 시작했거나, 작업자가 떠 있을 수 있거나, `after`의 작업이 아직 `succeeded`가 아니거나, `repo`를 적지 않은 작업을 새 워크스페이스에 띄워야 하는데 `plan`을 실행한 워크스페이스에 커밋하지 않은 것이 있음. 4 기록을 쓰지 못함(작업자는 이미 떠 있을 수 있다).

## `orchestra result <오케스트라>/<작업> <succeeded|failed|rejected>` - 결과를 적는다

- 넣는 것: `start`와 같은 값, 그리고 결과 하나.
- 나오는 것: `result` 기록. `v`, `kind`, `id`, `at`, `orchestra`, `task`, `of`(`started`와 같은 `assign` 기록의 `id`), `result`, `seconds`(시작부터 걸린 초)가 들어 있다. 마지막과 같은 결과를 또 적으면 새로 쓰지 않고 앞의 기록을 돌려준다.
- 끝난 번호: 1 기록을 읽지 못함. 2 오케스트라나 작업이 없거나 결과 값이 틀림. 3 아직 시작하지 않은 작업. 4 기록을 쓰지 못함.

## `orchestra log <오케스트라> [찾을 말]` - 지금까지의 기록을 본다

- 넣는 것: `plan`이 알려 준 오케스트라 번호.
- 나오는 것: `plan`(저장한 계획. 찾을 말을 주면 빠진다), `run`, `records`. `records`에는 배정·시작·결과·질문·답·검토·토론·병합이 일어난 차례대로 있다. 찾을 말을 주면 그 말이 든 기록만 나온다.
- 끝난 번호: 1 기록을 읽지 못함. 2 그런 오케스트라가 없음.

## `orchestra assign [작업 파일]` - 배정만 보고 아무것도 띄우지 않는다

- 넣는 것: JSON `{ "kind", "summary": { "goal", "scope": [경로], "verify", "notes" }, "guess", "seniorModel" }`. `summary.goal`과 `guess`만 필수다. 쓸 수 있는 값은 `plan`의 작업과 같고, `seniorModel`은 `work`에서는 무시된다. `kind`가 `work`면 `summary`를 외부 판정 서비스 Jev에 보낸다. 비밀 값이 보이면 보내지 않는다.
- 나오는 것: `judge`(Jev의 판정, 실패하면 `ok: false`와 `reason`, `work`가 아니면 `null`), `guess`, `rule`(`agent`, `model`, `effort`, `tier`, `review`, `why`). Jev가 실패해도 `guess`로 배정하고 0으로 끝난다. `start`와 달리 사용 한도는 보지 않는다.
- 끝난 번호: 2 읽지 못했거나, JSON이 아니거나, 값이 틀리거나, `work`인데 `summary`에 모르는 칸이 있음.

## `orchestra done <오케스트라> [보고 파일]` - 끝났다고 적는다

- 넣는 것: JSON `{ "summary", "checked": [글], "left" }`. `left`는 통과하지 못한 작업이 있을 때 남은 일과 까닭을 적는다.
- 나오는 것: `report`(채팅에 그대로 붙이는 글. 앱이 결과·PR·대신 정한 것이 담긴 카드로 그린다), `tidied`(닫은 작업자, 지운 워크스페이스, 남긴 것과 까닭)와 `next`.
- 작업자의 에이전트를 닫고, 새로 만든 워크스페이스 가운데 커밋이 모두 병합됐고 커밋하지 않은 변경이 없는 것을 지운다(git이 무시하는 파일도 함께 지워진다). 치우지 못해도 `done`은 끝난다.
- 끝난 번호: 2 그런 오케스트라가 없거나 칸이 틀림. 3 통과하지 못한 작업이 있는데 `left`가 없음. 4 기록을 쓰지 못함.

## `orchestra block <오케스트라>/<작업> [막힌 답 파일]` - 막은 답을 적고 사용자에게 묻는다

- 오르카 서버가 부른다. 판정을 거치지 않았거나 맡긴 범위 밖인 답이 작업자에게 가려 할 때 쓴다. 직접 부르지 않는다.
- 넣는 것: JSON `{ "message", "dispatch", "question", "answer", "options": [글], "why" }`.
- 나오는 것: 사용자에게 연 질문의 기록. 같은 글에 이미 연 질문이 있으면 그것.

## 나머지 명령

파일을 안 주면 표준 입력을 읽는다. 지휘자가 언제 무엇을 부르는지는 `custom/skills/conductor/SKILL.md`에 있다.

| 명령                                             | 하는 일                                                       |
| ------------------------------------------------ | ------------------------------------------------------------- |
| `add <오케스트라>`                               | 이미 저장한 계획에 작업을 더한다                              |
| `drop <오케스트라>/<작업> <까닭>`                | 시작하지 못했거나 필요 없어진 작업을 뺀다                     |
| `judge-question <오케스트라> <글 번호> [design]` | 작업자의 질문을 지휘자가 답해도 되는지 판정한다               |
| `judge-stopped <오케스트라>/<작업> [question]`   | 보고 없이 멈춘 작업자가 질문을 한 것인지 판정한다             |
| `answer <판정>`                                  | 지휘자가 대신 정한 답을 작업자에게 보내고 까닭을 기록한다     |
| `ask <오케스트라>/<작업>`                        | 질문을 사용자에게 넘긴다                                      |
| `tell <질문>`                                    | 사용자의 답을 작업자에게 전한다                               |
| `change <답>`                                    | 대신 정한 답을 바꾼다                                         |
| `review <오케스트라>/<작업>`                     | 검토 판정을 적고, 고칠 것이 있으면 작업자에게 보낸다          |
| `pick <오케스트라>/<시도> <까닭>`                | 같은 일을 한 시도 가운데 하나를 고른다. 견주는 작업이 끝난 뒤 |
| `merge <오케스트라>`                             | 통과한 자식 브랜치를 차례로 합치고 검사를 돌린다              |
| `final <오케스트라>[/<독립 작업>]`               | 마지막 검토의 판정을 적는다. 지휘자와 검토 작업의 것이 필요함 |
| `pr <오케스트라>[/<독립 작업>]`                  | 내 포크에 올려 PR을 열고 자식 워크스페이스를 정리한다         |
| `debate`, `debate-next`, `debate-end`            | 두 모델의 첫 입장, 반박 2회, 결론                             |
| `tidy <오케스트라>`                              | `done` 때 남긴 것을 다시 치운다. 따로 낸 PR이 병합된 뒤에     |
| `stop`, `resume <오케스트라>`                    | 도는 작업자를 멈추고 새 시작을 막는다. 다시 푼다              |
| `handover <오케스트라> [opus 또는 fable]`        | 새 지휘자가 기록을 읽고 이어받는다                            |
| `audit <오케스트라>`                             | 계획에 없는 작업자를 찾는다                                   |

## 설정과 기록

- 설정: `~/.local/share/orca-custom/settings.json`. `ask`는 `delete`·`deploy`·`payment`·`secret` 가운데 물을 것, `models`는 등급별 모델이다.
- 기록: 같은 폴더의 `decisions/`, `answers/`, `asks/`, `reviews/`, `orchestras/`, `requests/`. `ORCA_CUSTOM_HOME`으로 자리를 바꾼다.
