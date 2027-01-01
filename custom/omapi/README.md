# omapi

`custom/omapi/bin/omapi <명령>`으로 실행한다. Python 3.13 표준 라이브러리만 쓰고, 모델이나 네트워크를 부르지 않는다. `git`과 `orca`(담당 봇, 사용률, 예약)만 실행한다.

- 어느 명령에나 `--json`을 붙일 수 있다. 실패하면 `error`에 까닭이 들어간다.
- 프로젝트는 폴더 경로나 이름으로 적는다. 워크트리를 적으면 본 폴더의 기록을 쓴다.
- 글 자리에 `-`를 적으면 표준 입력에서 읽는다. 적는 글의 비밀값은 가려서 적는다.

| 끝난 번호 | 뜻                                              |
| --------- | ----------------------------------------------- |
| 0         | 됨                                              |
| 1         | 어긋난 곳, 비밀값, 옮긴 개수의 차이가 있음      |
| 2         | 입력이 잘못됨                                   |
| 3         | 입력은 맞지만 지금은 할 수 없음                 |
| 4         | 기록하지 못함                                   |
| 5         | 막음(맡기지 않은 푸시 목적지, 끝내지 못한 검사) |

## 읽기와 점검

- `stage <프로젝트>` 단계, 진행도, 목표
- `docs <프로젝트> [--ahead]` 산출물의 유무와 모양
- `wbs [프로젝트]` 작업 목록, 모양이 어긋난 곳, 예정 날짜
- `next [프로젝트]` 다음 할 일 후보와 담당 봇
- `missing weekly|board [--date]` 그날 몫이 빠진 프로젝트. `missing audit`은 단계가 앞으로 넘어가 감리할 프로젝트와 종류
- `schedule [--apply]` 예약 업무의 요일과 시각. `--apply`면 `PM 봇`의 오르카 예약을 설정에 맞춘다. 처음에는 모두 꺼져 있고, 시험용 `ORCA_CUSTOM_HOME`을 쓰면 아무것도 바꾸지 않는다
- `may-run <업무>` 예약 업무를 돌려도 되는지. 남겨 둘 사용량에 들었으면 1과 까닭. 사용률은 `orca account list`에서 읽고, 읽지 못하면 돌린다. 남겨 둘 만큼은 `settings.json`의 `reserve`(`session` 30, `weekly` 10)
- `read <화면> [--project] [--item] [--page] [--kind]` 오마피 화면의 내용. `--item`은 달, 날짜, 번호, 문서처럼 화면 안에서 고른 것이다. `ports`는 열린 포트 목록을 표준 입력에서 읽는다
- `search <말> [--kind lab|weekly|docs|state|board|design] [--project] [--limit]` 기록 찾기. 문서와 절, 경로가 함께 나온다

## 적기

- `stage <프로젝트> --to|--note|--status|--goal|--next-goal`
- `wbs <프로젝트> --task <번호> --state <상태>`
- `done <프로젝트> <한 일> --by <이름> [--wbs <번호>]` 사람이 확인할 줄이 있는 작업은 `확인 대기`까지만 적는다
- `state <프로젝트> <글> [--section now|blocked|next] [--replace]`
- `weekly <프로젝트> <글> [--date]`, `weekly <프로젝트> --missed <적지 못한 까닭>`. 전체는 몫에서 저절로 모인다
- `audit <프로젝트> <요약> --kind <종류> [--findings <JSON>]`
- `lab <글> --by <연구원> --title <제목> [--project] [--source] [--weekly]`
- `board <프로젝트> [글] --by <이름> --title <제목>` 또는 `--post <번호>`(댓글), `--react like|dislike|view`
- `talk start|read|end` 게시판 토론. 정한 시간이 지나면 글과 댓글이 거절되고, `end`가 점수를 적는다
- `learn <프로젝트> <배운 것>` 토론에서 배운 것
- `service <번호> start`, `service <번호> stop --pid <프로세스>` `services.json`에 등록된 서비스 켜고 끄기. 그 프로젝트 폴더에서 도는 프로세스만 끈다
- `drawing new|save|export|delete [번호]` 아키텍처 그림. `save`는 읽었을 때의 `--version`이 지금과 다르면 3으로 끝나고 덮지 않는다. 지운 그림은 `omapi/arch-deleted`로 옮긴다
- `order <프로젝트> [<프로젝트> ...]` `read projects`와 `read dashboard`에 나오는 프로젝트의 차례. 적은 것이 그 차례로 앞에 오고, 적지 않은 것은 그 뒤에 지금 차례대로 남는다. 관리하지 않는 프로젝트를 적으면 2로 끝나고 아무것도 바꾸지 않는다. 한 번 목록에 나온 프로젝트의 차례는 이 명령으로만 바뀐다. 새로 관리하게 된 프로젝트는 목록에 처음 나올 때 맨 뒤 자리를 받고, 한꺼번에 여럿이면 그들끼리는 이름 차례다. 관리에서 뺀 프로젝트의 자리는 비워 두고 나머지 자리끼리만 차례를 바꾸므로, 다시 넣으면 그사이 차례를 바꿨어도 빼기 전과 같은 번째 자리로 돌아온다

프로젝트 기록은 `<프로젝트>/ohmypm/.omapi.lock`을 잡고 적는다. 쓸 내용을 `pending/`에 먼저 남기므로, 도중에 꺼지거나 잠금을 기다리다 넘겨도 다음 쓰기가 이어 적는다. 기다리는 시간은 `OMAPI_LOCK_WAIT`(초, 기본 60)이다.

## 커밋과 푸시 검사

`eval "$(omapi hook-env)"`를 한 세션에서만 git 훅이 걸린다. 프로젝트의 git 설정은 바꾸지 않고, 원래 있던 훅도 이어 부른다. `--no-verify`나 `-c core.hooksPath=`로 건너뛰는 것은 막지 못한다.

푸시는 `settings.json`에 사용자가 적은 곳으로만 나간다. `main`과 `master`는 이름을 그대로 적어야 열린다. 강제 푸시, 원격 브랜치 지우기, 태그는 늘 막는다.

```json
{
  "push": {
    "/프로젝트/경로": { "url": "https://github.com/me/app", "branches": ["feat/*"], "waived": [] }
  }
}
```

`waived`에는 비밀값이 아니라고 확인한 지적의 번호를 적는다.

## 옮기기

`omapi move`는 세기만 한다. `omapi move --run`이 ohmyPM의 기록을 옮기고 앞뒤 개수와 내용을 맞춰 본다. 원래 자료는 읽기만 한다. 두 번 돌려도 늘지 않으며, 그사이 새로 적은 기록과 고친 문서, 설정은 남는다. 옮겨 온 줄을 고쳤다면 원래 것으로 돌아간다.

`omapi cards <프로젝트>`는 ohmyPM에 열려 있는 카드와 결정을 보인다. 담당 봇이 자기 항목으로 옮긴 뒤 `--close card:<번호> --item <항목>`으로, 이미 끝났거나 필요 없어진 것은 `--why <까닭>`으로 적는다.

## 자료 자리

`$ORCA_CUSTOM_HOME`(기본 `~/.local/share/orca-custom`) 아래 `omapi/omapi.db`(기록), `omapi/search.db`(지워도 다시 만드는 색인), `omapi/lab`, `omapi/design_refs`, `omapi/arch`, `omapi/pending`과 `settings.json`, `services.json`.

## 시험

`cd custom/omapi/tests && python3 -m unittest`
