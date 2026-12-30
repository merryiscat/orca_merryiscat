import { CustomOmapiRead, CustomOrchestraOpen } from '../../shared/rpc-contract/custom-params'
import { isPersonRpcCaller } from '../runtime/rpc/callers/rpc-caller-identity'
import { defineMethod, type RpcContext } from '../runtime/rpc/core'
import { defineLayoutWriteMethod } from '../runtime/rpc/layout-write-method'
import { findCustomRoot } from './custom-root'
import { openConductorChat } from './open-conductor-chat'
import { readOmapiScreen } from './read-omapi-screen'

function assertPerson(context: RpcContext): void {
  if (!isPersonRpcCaller(context)) {
    throw new Error('custom_person_required')
  }
}

export const CUSTOM_METHODS = [
  defineMethod({
    name: 'custom.status.read',
    permission: 'workspace',
    share: 'not-shared',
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
    params: CustomOrchestraOpen,
    handler: async (params, context) => {
      assertPerson(context)
      return openConductorChat(params, context)
    }
  }),
  defineMethod({
    name: 'custom.omapi.read',
    permission: 'workspace',
    share: 'not-shared',
    params: CustomOmapiRead,
    handler: async (params, context) => {
      assertPerson(context)
      return readOmapiScreen(params)
    }
  })
]
