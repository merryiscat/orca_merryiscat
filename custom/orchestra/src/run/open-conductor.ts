import { resolve } from 'node:path'
import { orca, type OrcaResult } from './orca-command.ts'

const ROOT = resolve(import.meta.dirname, '../../..')

export async function openConductor(workspace: string, request: string): Promise<OrcaResult> {
  const prompt = [
    `너는 이 요청의 지휘자다. 먼저 ${resolve(ROOT, 'skills/conductor/SKILL.md')} 를 읽고 그대로 따른다.`,
    `배정기 명령은 ${resolve(ROOT, 'orchestra/bin/orchestra')} 이다.`,
    `# 요청\n\n${request}`
  ].join('\n\n')
  return orca([
    'agent',
    'launch',
    '--agent',
    'claude',
    '--model',
    'fable',
    '--effort',
    'high',
    '--surface',
    'chat',
    '--worktree',
    workspace,
    '--prompt',
    prompt
  ])
}
