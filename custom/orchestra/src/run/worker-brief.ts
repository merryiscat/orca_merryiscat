import type { Plan, PlanTask } from '../plan/plan.ts'

export type BriefContext = {
  ownWorkspace: boolean
  /** Where the results to read are, for work that only reads. */
  sources: { id: string; path: string }[]
  earlier: string | null
}

export function workerBrief(
  plan: Plan,
  task: PlanTask,
  { ownWorkspace, sources, earlier }: BriefContext
): string {
  const edits = task.kind === 'work' || task.kind === 'integrate'
  return [
    `# ${task.title}`,
    `전체 목적: ${plan.goal}`,
    `이 작업의 목적: ${task.goal}`,
    `## 할 일\n${task.instructions}`,
    edits
      ? `## 고칠 수 있는 곳\n${task.scope.map((path) => `- ${path || '저장소 전체'}`).join('\n')}\n이 밖을 고쳐야 하면 고치지 말고 질문한다.`
      : '## 고칠 수 있는 곳\n없음. 읽기만 한다.',
    `## 확인 방법\n${task.verify}`,
    sources.length > 0
      ? `## 볼 결과\n${sources.map(({ id, path }) => `- ${id}: ${path}`).join('\n')}`
      : '',
    earlier ? `## 앞 시도\n${earlier}` : '',
    task.notes ? `## 알아 둘 것\n${task.notes}` : '',
    [
      '## 지킬 것',
      '- 정해지지 않은 것이 있으면 `ask`로 묻고 차례를 끝낸다. 답이 오면 이어서 한다.',
      '- 삭제(강제 푸시 포함), 배포, 결제, 비밀 정보가 필요한 일은 하기 전에 반드시 묻는다. git으로 되돌릴 수 있는 고칠 곳 안의 파일 삭제는 묻지 않아도 된다.',
      '- 푸시하지 않고 PR을 열지 않는다.',
      edits && ownWorkspace
        ? '- 끝나면 이 브랜치에 커밋한다. 지휘자가 가져간다.'
        : '- 커밋하지 않는다. 지휘자가 확인한 뒤 커밋한다.'
    ].join('\n'),
    '## 보고\n바꾼 파일, 돌린 확인 명령과 그 결과, 스스로 정한 것, 남은 일을 적는다. 확인하지 못한 것은 못 했다고 적는다.'
  ]
    .filter(Boolean)
    .join('\n\n')
}
