import { isPersonRpcCaller } from '../rpc/callers/rpc-caller-identity'
import type { RpcContext } from '../rpc/core'

export function assertPerson(context: RpcContext): void {
  if (!isPersonRpcCaller(context)) {
    throw new Error('custom_person_required')
  }
}
