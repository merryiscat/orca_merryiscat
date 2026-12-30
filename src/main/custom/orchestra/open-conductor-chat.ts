import { join } from 'node:path'
import type { RpcContext } from '../../runtime/rpc/core'
import { launchAgentOnHost } from '../../runtime/rpc/methods/agent-launch/agent-launch'
import { requireStructuredHost } from '../../bots/hosts/bot-structured-host'
import { requireCustomRoot } from '../custom-root'
import { tellConductor } from './tell-conductor'

// Same guidance as custom/orchestra/src/run/open-conductor.ts; the request follows in the chat.
function conductorPrompt(root: string): string {
  return [
    `너는 이 채팅의 지휘자다. 먼저 ${join(root, 'skills', 'conductor', 'SKILL.md')} 를 읽고 그대로 따른다.`,
    `배정기 명령은 ${join(root, 'orchestra', 'bin', 'orchestra')} 이다.`,
    '요청은 다음 메시지로 온다. 지금은 준비됐다고 한 문장으로만 답한다.'
  ].join('\n\n')
}

export async function openConductorChat(
  target: { worktree: string; groupId?: string; title?: string },
  context: RpcContext
): Promise<{ sessionId: string }> {
  const root = await requireCustomRoot()
  const launched = await launchAgentOnHost(
    {
      agent: 'claude',
      target: { kind: 'existing', worktree: target.worktree },
      sessionOptions: { model: 'fable', effort: 'high' },
      surface: 'chat',
      presentation: 'focused',
      ...(target.groupId ? { placement: { groupId: target.groupId } } : {})
    },
    context
  )
  if (launched.outcome.kind !== 'structured') {
    throw new Error('custom_conductor_not_a_chat')
  }
  const { sessionId } = launched.outcome
  const host = await requireStructuredHost(context.runtime)
  if (target.title) {
    // Otherwise the tab is named after the guidance; the chat already runs, so a failure only keeps that name.
    await host
      .setUserConversationName(sessionId, target.title, 'rename')
      .catch((error: unknown) => console.warn('[custom] could not name the conductor chat', error))
  }
  // An Orca-authored turn stays out of the transcript, unlike a launch prompt.
  await tellConductor(host, sessionId, conductorPrompt(root), 'orca')
  return { sessionId }
}
