import type { OrchestraChatsFrame } from '#shared/custom/orchestra-chats'
import {
  CustomAsksAnswer,
  CustomOrchestraOpen,
  CustomOrchestraStop,
  CustomSettingsWrite
} from '#shared/rpc-contract/custom-params'
import { defineMethod, defineStreamingMethod } from '../rpc/core'
import { defineLayoutWriteMethod } from '../rpc/layout-write-method'
import { assertPerson } from './assert-person'
import { findCustomRoot } from './custom-root'
import { OMAPI_METHODS } from './omapi-rpc-methods'
import { answerAsk } from './orchestra/answer-ask'
import { openConductorChat } from './orchestra/open-conductor-chat'
import { readOrchestraSettings, writeOrchestraSettings } from './orchestra/orchestra-settings'
import { stopChatOrchestras } from './orchestra/stop-chat-orchestras'
import { watchOrchestraChats } from './orchestra/watch-orchestra-chats'

let subscriptions = 0

export const CUSTOM_METHODS = [
  defineMethod({
    name: 'custom.status.read',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: null,
    handler: async () => {
      const available = (await findCustomRoot()) !== null
      return { orchestra: available, omapi: available }
    }
  }),
  defineLayoutWriteMethod({
    name: 'custom.orchestra.open',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: CustomOrchestraOpen,
    handler: async (params, context) => {
      assertPerson(context)
      return openConductorChat(params, context)
    }
  }),
  defineStreamingMethod({
    name: 'custom.orchestra.subscribe',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'execution-host', teammate: 'refused' },
    params: null,
    handler: (_params, { runtime, signal, connectionId, requestId }, emit) =>
      new Promise<void>((resolve) => {
        const send = (frame: OrchestraChatsFrame): void => emit(frame)
        if (signal?.aborted) {
          resolve()
          return
        }
        const key = `custom-orchestra:${connectionId ?? 'local'}:${++subscriptions}`
        const close = (): void => runtime.parts.events.subscriptions.cleanup(key)
        const stop = watchOrchestraChats(runtime, (chats) => send({ type: 'chats', chats }))
        runtime.parts.events.subscriptions.register(
          key,
          () => {
            stop()
            signal?.removeEventListener('abort', close)
            send({ type: 'end' })
            resolve()
          },
          connectionId,
          requestId
        )
        signal?.addEventListener('abort', close, { once: true })
      })
  }),
  defineMethod({
    name: 'custom.orchestra.stop',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: CustomOrchestraStop,
    handler: async ({ sessionId }, context) => {
      assertPerson(context)
      return stopChatOrchestras(context.runtime, sessionId)
    }
  }),
  defineMethod({
    name: 'custom.asks.answer',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'execution-host', teammate: 'refused' },
    params: CustomAsksAnswer,
    handler: async (params, context) => {
      assertPerson(context)
      return answerAsk(context.runtime, params)
    }
  }),
  defineMethod({
    name: 'custom.settings.read',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: null,
    handler: () => readOrchestraSettings()
  }),
  defineMethod({
    name: 'custom.settings.write',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: CustomSettingsWrite,
    handler: async (params, context) => {
      assertPerson(context)
      return writeOrchestraSettings(params)
    }
  }),
  ...OMAPI_METHODS
]
