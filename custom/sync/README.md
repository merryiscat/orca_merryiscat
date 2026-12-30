# sync-upstream

원본 오르카의 `main`을 포크 `main`에 올리고, 따로 둔 worktree에서 `merryiscat`에 병합해 검사를 통과했을 때만 올린다. `custom/sync/bin/sync-upstream`으로 실행하고 Node 24와 git 2.38 이상이 필요하다.

강제 푸시와 원본으로의 푸시는 하지 않는다. 사용자의 작업 폴더도 건드리지 않으므로, 올라간 `merryiscat`은 그 폴더에서 `git pull`로 받는다. `origin`의 받는 주소나 올리는 주소가 `upstream`과 같은 저장소거나, 두 주소가 서로 다른 저장소면 아무것도 하지 않고 멈춘다. 같은 저장소를 `https`로 받고 `ssh`로 올리는 것은 괜찮다.

`--worktree`에는 없거나 빈 폴더, 또는 이 명령이 전에 만든 worktree만 줄 수 있다. 다른 일로 만든 worktree, 어떤 git 작업 트리 안의 자리, sparse checkout이 켜진 worktree는 거절한다. 저장소에 sparse checkout이 켜져 있으면 새로 만든 worktree도 물려받으니, 그 worktree에서 `git sparse-checkout disable`로 끈다.

| 옵션                | 뜻                                                                                       | 기본값                                       |
| ------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------- |
| `--repo <폴더>`     | `origin`과 `upstream`이 있는 저장소                                                      | 이 명령이 든 저장소                          |
| `--worktree <폴더>` | 병합과 검사를 하는 폴더                                                                  | `$ORCA_CUSTOM_HOME/sync/worktree`            |
| `--check <명령>`    | 검사 명령. 여러 번 적을 수 있다                                                          | `pnpm tc:node`, `pnpm tc:cli`, `pnpm tc:web` |
| `--install <명령>`  | `package.json`들, `pnpm-lock.yaml`, `pnpm-workspace.yaml`이 바뀌었을 때 돌리는 설치 명령 | `pnpm install --frozen-lockfile`             |

`ORCA_CUSTOM_HOME`이 없으면 `~/.local/share/orca-custom`을 쓴다.

## 끝난 번호

오르카 예약 실행의 `--precheck`에 맞춘 번호다. 0이면 에이전트가 깨어나고, 아니면 건너뛴다. `--precheck-timeout`은 기본 60초로는 모자라니 600(최댓값)을 준다.

| 끝난 번호 | `status`                | 뜻                                                                                                                                                                                                         |
| --------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0         | `conflict`              | 병합 충돌. `merryiscat`은 올리지 않음                                                                                                                                                                      |
| 0         | `checks_failed`         | 설치나 검사 실패, 또는 검사가 파일을 고침. `merryiscat`은 올리지 않음                                                                                                                                      |
| 0         | `main_diverged`         | 포크나 로컬 `main`에 원본에 없는 커밋이 있음. 아무것도 올리지 않음                                                                                                                                         |
| 0         | `worktree_busy`         | worktree에 커밋 안 된 변경이나 끝나지 않은 작업이 있음, 병합이 추적 안 된 파일(무시된 파일 포함)을 덮어쓰게 되거나 확인할 수 없는 이름(UTF-8이 아님)의 파일을 더함, 검사 도중 HEAD가 바뀜                  |
| 0         | `orchestration_changed` | 다 올렸고(올릴 것이 없었을 수도 있다), 원본이 오케스트레이션 쪽을 고침                                                                                                                                     |
| 10        | `synced`                | 올림                                                                                                                                                                                                       |
| 10        | `up_to_date`            | 받을 것이 없음                                                                                                                                                                                             |
| 1         | `failed`                | 스스로 도는 데 실패(네트워크, 권한, 푸시 거절, 다른 실행이 도는 중, `origin` 주소가 잘못됨, `origin`의 fetch 매핑이 `refs/remotes/` 밖을 가리킴, 쓸 수 없는 `--worktree`, 검사·설치 명령을 실행할 수 없음) |

## 기록

실행마다 `$ORCA_CUSTOM_HOME/sync/YYYY-MM.jsonl`(UTC 기준)에 JSON 한 줄을 더하고, 같은 JSON을 표준 출력에 낸다. 오르카는 표준 출력의 끝 4000자만 남기니 전체는 기록에서 본다. 거기까지 가지 못한 칸은 `null`이다. 깨어난 에이전트의 지시문에는 출력이 들어가지 않으므로, 예약의 지시문에 이 파일의 마지막 줄을 읽으라고 적는다.

- `orchestration`: `merryiscat`에 없던 원본 커밋과 이번에 받은 원본 커밋 중 오케스트레이션 쪽을 고친 것. 없으면 `{"changed":false,"commits":[]}`
- `merge.conflicts`: 충돌한 파일
- `checks`: 돌린 설치·검사와 실패한 출력의 끝부분(`tail`)
- `main`, `merryiscat`: 앞뒤 해시와 올렸는지. `main.local`은 로컬 `main`을 옮겼는지이고, 어딘가에 체크아웃돼 있으면 `checked_out`으로 두고 옮기지 않는다
- `worktree`, `reason`, `status`, `exitCode`

## 막혔을 때

기록의 `worktree` 폴더에서 이어 푼다. 브랜치를 만들지 말고 분리된 HEAD 그대로 커밋한다.

- `conflict`: 충돌을 풀고 `git add`, `git commit`
- `checks_failed`: 고쳐서 커밋
- `worktree_busy`: `reason`을 보고 남은 변경을 커밋하거나, 덮어쓰게 될 파일을 옮긴다. 이름을 확인할 수 없는 파일이면 덮어쓸 것이 없는지 보고 직접 병합해 커밋한다. HEAD가 바뀐 것이면 그대로 다시 부른다

그다음 `sync-upstream`을 다시 부르면 검사부터 이어 가고, 통과하면 올린다.

풀 때 볼 것:

- 우리가 더한 줄은 원본의 새 모양에 맞춰 옮긴다. 원본이 이름을 바꾼 것은 타입 검사(`pnpm tc:node`, `tc:web`, `tc:cli`)에서 드러난다.
- 번역 파일은 키 단위로 합친다. `*.generated.ts`는 손으로 풀지 않고 `pnpm generate:rpc-params-catalog`로 다시 만든다.
- 작업자의 질문에 답하는 길이 `orchestration.reply`나 `orchestration.send`에 새로 생겼으면 거기에도 `requireJudgedReply`나 `requireJudgedSend`를 건다. 빠지면 지휘자가 판정 없이 답할 수 있다.
- 올리기 전에 `node custom/upstream-diff/check-upstream-lines.mjs`, `ORCA_BACKGROUND_LAUNCH=1 pnpm check:changed`, `custom/orchestra`와 `custom/sync`의 `npm test`, `custom/omapi/tests`의 `python3 -m unittest`를 통과시킨다. 검사 기준은 올리지 않고 코드를 고친다.

`orchestration_changed`는 이미 올라간 것이다. 기록의 `orchestration.commits`에서 `custom/orchestra`가 쓰는 `orca` 명령(`custom/orchestra/src/run/orca-command.ts`를 부르는 곳)의 인자나 답, 질문에 답하는 길이 바뀌었는지 보고, 바뀐 것만 고친다.
