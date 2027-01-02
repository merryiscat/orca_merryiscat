import type { Plan, PlanTask } from '../plan/plan.ts'
import { openAsks, readAnswers, readAsks, scopeOf } from '../records/answers.ts'
import { ofKind, readDecisions } from '../records/decisions.ts'
import { COMMAND } from '../run/worker-brief.ts'

/** Where the work to judge lies. Without a commit of its own it is what is not committed yet. */
export type Place = { path: string; base: string | null; commit: string | null }
type Earlier = { findings: readonly string[]; commit: string | null; at: string }
type Seen = { findings: readonly string[]; commit: string | null }

function bullets(items: readonly string[]): string {
  return items.map((item) => `- ${item.replaceAll('\n', '\n  ')}`).join('\n')
}

function section(title: string, body: string): string {
  return body ? `## ${title}\n${body}` : ''
}

function placeText({ path, base, commit }: Place): string {
  if (commit === null) {
    return `\`${path}\`의 커밋하지 않은 변경. 새 파일도 본다: \`git -C ${path} status\`, \`git -C ${path} diff HEAD\`. 이 폴더에는 다른 일의 변경도 있을 수 있으니 이 작업의 것만 본다.`
  }
  const changes = base
    ? `\`git -C ${path} diff ${base} ${commit}\``
    : `이 일이 시작된 뒤의 커밋을 \`git -C ${path} log\`에서 찾아 본다`
  return `폴더 \`${path}\`, 커밋 \`${commit}\`. 바뀐 것: ${changes}. 확인 방법도 이 폴더에서 돌린다.`
}

/** What the conductor or the person decided while the work went on: no reviewer saw it. */
export function decidedText(orchestra: string, tasks: readonly string[], since = ''): string {
  const answers = readAnswers(orchestra)
  const undone = new Set(
    answers.flatMap((one) =>
      one.kind === 'undelivered' ? one.of : one.kind === 'answer' && one.changes ? one.changes : []
    )
  )
  const asks = readAsks(orchestra)
  const open = new Set(openAsks(asks).map(({ id }) => id))
  const decided = [
    ...answers.flatMap((one) =>
      one.kind === 'answer' && !undone.has(one.id) && tasks.includes(one.task) ? one : []
    ),
    ...asks.flatMap((ask) => {
      const answer = asks.findLast((one) => one.kind === 'closed' && one.of === ask.id)
      return ask.kind === 'open' &&
        answer?.kind === 'closed' &&
        !open.has(ask.id) &&
        tasks.includes(ask.task)
        ? { at: answer.at, question: ask.question, answer: answer.answer }
        : []
    })
  ]
    .filter(({ at }) => at > since)
    .toSorted((a, b) => a.at.localeCompare(b.at))
  return bullets(decided.map(({ question, answer }) => `물음: ${question}\n답: ${answer}`))
}

const RULES = [
  '- 직접 읽고 돌려 본 것으로 판정한다. 작업자의 보고는 근거가 아니다.',
  '- `pass`는 맞음, `fix`는 고칠 것이 있음, `user`는 사용자만 정할 수 있는 것이 있음이다.',
  '- 지적마다 경중을 적는다. `must`는 맡은 일을 하지 않음, 동작이 깨짐, 자료 손실, 보안, 검사 실패, 완료 기준 미충족이다. `later`는 문체, 이름, 더 나은 구조 제안, 맡은 범위 밖의 것(이번에 바꾼 것 때문에 생기지 않은 결함 포함)이다.',
  '- `must`가 하나도 없으면 `fix`가 아니라 `pass`다. `later`는 `pass`에 함께 적는다. 사용자가 정할 것은 `must`로 적는다.',
  '- 지적에는 어디가 어떤 때 어떻게 잘못되는지를 적는다.',
  '- 확인하며 만든 파일은 치운다. 남아 있으면 통과를 적을 수 없다.'
]

function verdictText(command: 'review' | 'final', reference: string, ownRule = ''): string {
  return [
    ...RULES,
    ownRule,
    `- 판정은 네가 적는다. 임시 폴더의 파일에 JSON \`{ "verdict": "pass|fix|user", "findings": [{ "severity": "must|later", "text": "고칠 것이나 정할 것" }], "evidence": "본 것과 돌린 것" }\`을 적고 \`${COMMAND} ${command} ${reference} <파일>\`을 부른다.`,
    command === 'review'
      ? '- `pass`를 적으면 작업의 검사가 돌아 오래 걸릴 수 있다. 끝까지 기다린다. 검사가 실패하면 `fix`로 적히고, 답의 `verdict`가 기록된 판정이다.'
      : '',
    '- 적은 다음 답의 `next`대로 보고한다. `next`가 한 줄로 보내라고 하면 그 한 줄만 보낸다. 변경 내용과 지적은 보고에 옮겨 적지 않는다. 적힌 지적은 작업자에게 그대로 간다.'
  ]
    .filter(Boolean)
    .join('\n')
}

function join(...parts: string[]): string {
  return parts.filter(Boolean).join('\n\n')
}

function againText(what: string, place: Place, earlier: Earlier, decided: string): string {
  const { path, commit } = place
  const since =
    commit && earlier.commit && commit !== earlier.commit
      ? `네가 본 커밋 뒤에 바뀐 것: \`git -C ${path} diff ${earlier.commit} ${commit}\`. 확인 방법도 이 폴더에서 돌린다.`
      : placeText(place)
  return join(
    `# 다시 검토: ${what}`,
    '앞 지적이 고쳐졌는지와, 네가 본 뒤에 바뀐 것에서 새로 생긴 결함만 본다. 이미 본 곳을 처음부터 다시 보지 않고, 그 밖의 결함은 지적으로 적지 않는다.',
    section('볼 곳', since),
    section('앞 지적', bullets(earlier.findings)),
    section('그 뒤에 정해진 것', decided)
  )
}

/** What another reviewer found before this one took the work over. */
function seenText({ path, commit }: Place, seen: Seen | null): string {
  if (!seen) {
    return ''
  }
  const since =
    commit && seen.commit && commit !== seen.commit
      ? ` 그 뒤에 바뀐 것: \`git -C ${path} diff ${seen.commit} ${commit}\`.`
      : ''
  return `다른 검토자가 먼저 보고 아래를 지적했다.${since} 이 지적이 고쳐졌는지와 그 뒤에 바뀐 것에서 새로 생긴 결함만 본다. 그 밖의 결함은 지적으로 적지 않는다.\n${bullets(seen.findings)}`
}

/** What the reviewer of a task checks: what its worker did, and the broad checking left for it. */
export function reviewerChecks({ verify, reviewVerify }: PlanTask): string {
  return join(verify, reviewVerify ?? '')
}

export function taskReview(
  orchestra: { id: string; plan: Plan },
  task: PlanTask,
  place: Place,
  note: string | null,
  seen: Seen | null = null
): string {
  return join(
    `작업 \`${task.id}\`(${task.title})의 결과가 지시와 완료 기준에 맞는지 판정한다.`,
    section('볼 곳', placeText(place)),
    section('앞 검토', seenText(place, seen)),
    section('작업의 목적', task.goal),
    section('작업이 받은 지시', task.instructions),
    section(
      '작업이 고칠 수 있던 곳',
      bullets(scopeOf(orchestra.id, task).map((path) => path || '저장소 전체'))
    ),
    section('사용자가 직접 적은 것', task.approved ?? ''),
    section(
      '요청 전체의 완료 기준',
      `이 작업이 맡은 몫만 본다.\n${bullets(orchestra.plan.criteria)}`
    ),
    section('일하는 동안 정해진 것', join(decidedText(orchestra.id, [task.id]), note ?? '')),
    section('판정', verdictText('review', `${orchestra.id}/${task.id}`))
  )
}

export function taskReviewAgain(
  orchestra: { id: string },
  task: PlanTask,
  place: Place,
  earlier: Earlier,
  note: string | null
): string {
  return join(
    againText(
      task.title,
      place,
      earlier,
      join(decidedText(orchestra.id, [task.id], earlier.at), note ?? '')
    ),
    section('확인 방법', reviewerChecks(task)),
    section('판정', verdictText('review', `${orchestra.id}/${task.id}`))
  )
}

function namedText(tasks: readonly PlanTask[]): string {
  return tasks.length > 1
    ? '- 지적마다 맨 앞에 그것을 고칠 작업의 이름을 적는다: `<작업>: 고칠 것`.'
    : ''
}

function conflictText(orchestra: string, tasks: readonly string[]): string {
  const conflicts = ofKind(readDecisions(orchestra), 'conflict')
  return bullets(
    conflicts
      .filter(({ task }) => tasks.includes(task))
      .map(({ task, files }) => `\`${task}\`: ${files.join(', ')}`)
  )
}

function unitText(tasks: readonly PlanTask[]): string {
  return bullets(
    tasks.map(({ id, title, goal, verify }) => `\`${id}\` ${title}: ${goal}\n확인 방법: ${verify}`)
  )
}

export function finalReviewOf(
  orchestra: { id: string; plan: Plan },
  reference: string,
  tasks: readonly PlanTask[],
  place: Place,
  note: string | null
): string {
  const ids = tasks.map(({ id }) => id)
  return join(
    '작업마다 이미 검토를 통과했고 검사도 이 커밋에서 통과했다. 각 작업의 속을 다시 보지 말고, 작업들이 맞물리는 곳(서로의 함수·자료 모양을 쓰는 곳, 겹치거나 어긋나는 변경, 충돌을 푼 곳)과 계획의 완료 기준 전체가 충족됐는지만 본다.',
    section('볼 곳', placeText(place)),
    section('완료 기준', bullets(orchestra.plan.criteria)),
    section('들어간 작업', unitText(tasks)),
    section('충돌을 푼 곳', conflictText(orchestra.id, ids)),
    section('일하는 동안 정해진 것', join(decidedText(orchestra.id, ids), note ?? '')),
    section('판정', verdictText('final', reference, namedText(tasks)))
  )
}

export function finalReviewAgain(
  orchestra: { id: string; plan: Plan },
  reference: string,
  tasks: readonly PlanTask[],
  place: Place,
  earlier: Earlier,
  note: string | null
): string {
  const ids = tasks.map(({ id }) => id)
  return join(
    againText(
      '합친 전체',
      place,
      earlier,
      join(decidedText(orchestra.id, ids, earlier.at), note ?? '')
    ),
    section('완료 기준', bullets(orchestra.plan.criteria)),
    section('들어간 작업', unitText(tasks)),
    section('판정', verdictText('final', reference, namedText(tasks)))
  )
}
