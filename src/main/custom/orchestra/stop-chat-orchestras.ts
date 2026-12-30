import { z } from 'zod'
import type { OrchestraStopResult } from '../../../shared/custom/custom-rpc-results'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { workerDockSourceOfSession } from '../../runtime/orchestration/dock/worker-dock-source'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { conductorSession, orchestrasByChat } from './orchestra-chats'
import { isStopped, readDecisions } from './orchestra-records'
import { runDispatcher } from './run-dispatcher'

const Stopped = lazyZodSchema(() =>
  z.object({ stopped: z.array(z.string()), running: z.array(z.string()) })
)

/** Stops every worker of one conductor chat; what they made stays where it is. */
export async function stopChatOrchestras(
  runtime: OrcaRuntimeService,
  sessionId: string
): Promise<OrchestraStopResult> {
  const chats = await orchestrasByChat(runtime)
  const decisions = await readDecisions()
  const db = runtime.getOrchestrationDb()
  const results = await Promise.all(
    (chats.get(workerDockSourceOfSession(sessionId)) ?? []).map(async (orchestra) => {
      const records = decisions.filter((record) => record.orchestra === orchestra.id)
      const conductor = conductorSession(db, orchestra.run)
      const last = records.findLast(({ kind }) => kind !== 'pr')
      if (!conductor || isStopped(records) || last?.kind === 'done') {
        return { stopped: [], running: [] }
      }
      return Stopped.parse(await runDispatcher(conductor, ['stop', orchestra.id]))
    })
  )
  return {
    stopped: results.flatMap(({ stopped }) => stopped),
    running: results.flatMap(({ running }) => running)
  }
}
