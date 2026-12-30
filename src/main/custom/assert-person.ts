import { isPersonRpcCaller } from '../runtime/rpc/callers/rpc-caller-identity'
import type { RpcContext } from '../runtime/rpc/core'

export function assertPerson(context: RpcContext): void {
  if (!isPersonRpcCaller(context)) {
    throw new Error('custom_person_required')
  }
}
