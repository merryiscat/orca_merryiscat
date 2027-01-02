import { resolve } from 'node:path'
import { readSpentLimits } from '../rules/model-limits.ts'
import { saveRequest } from '../records/orchestras.ts'
import { loadSettings } from '../settings/orchestra-settings.ts'
import { orca, type OrcaResult } from './orca-command.ts'

const ROOT = resolve(import.meta.dirname, '../../..')

async function openModel(): Promise<'fable' | 'opus'> {
  const accounts = await orca(['account', 'list']).catch(() => null)
  return readSpentLimits(accounts, Date.now(), loadSettings().pace).fable ? 'opus' : 'fable'
}

export async function openConductor(
  workspace: string,
  request: string,
  model?: 'fable' | 'opus'
): Promise<OrcaResult> {
  const chosen = model ?? (await openModel())
  const id = saveRequest(workspace, request, chosen)
  const prompt = [
    `너는 이 요청의 지휘자다. 먼저 ${resolve(ROOT, 'skills/conductor/SKILL.md')} 를 읽고 그대로 따른다.`,
    `배정기 명령은 ${resolve(ROOT, 'orchestra/bin/orchestra')} 이다.`,
    `# 요청 (${id})\n\n${request}`
  ].join('\n\n')
  return orca([
    'agent',
    'launch',
    '--agent',
    'claude',
    '--model',
    chosen,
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
