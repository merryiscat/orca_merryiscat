import { CustomOrchestraOpen } from '../../shared/rpc-contract/custom-params'
import { defineMethod } from '../runtime/rpc/core'
import { defineLayoutWriteMethod } from '../runtime/rpc/layout-write-method'
import { assertPerson } from './assert-person'
import { findCustomRoot } from './custom-root'
import { OMAPI_METHODS } from './omapi-rpc-methods'
import { openConductorChat } from './open-conductor-chat'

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
  ...OMAPI_METHODS
]
