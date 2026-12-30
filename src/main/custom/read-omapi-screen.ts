import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import type { OmapiReadResult } from '../../shared/custom/custom-rpc-results'
import { fileExists, requireCustomRoot } from './custom-root'

const READ_TIMEOUT_MS = 10_000

export async function readOmapiScreen(request: {
  screen: string
  project?: string
  page?: number
}): Promise<OmapiReadResult> {
  const program = join(await requireCustomRoot(), 'omapi', 'bin', 'omapi')
  // The command is a POSIX script; a Windows host has no records to read.
  if (process.platform === 'win32' || !(await fileExists(program))) {
    return { content: null, readAt: Date.now() }
  }
  const { code, stdout, stderr, timedOut, outputTruncated } = await runProcess({
    program,
    args: [
      'read',
      request.screen,
      ...(request.project ? ['--project', request.project] : []),
      ...(request.page ? ['--page', String(request.page)] : []),
      '--json'
    ],
    timeoutMs: READ_TIMEOUT_MS
  })
  if (code !== 0 || timedOut || outputTruncated) {
    throw new Error(`custom_omapi_read_failed: ${stderr.trim() || `exit ${code}`}`)
  }
  const content: unknown = JSON.parse(stdout)
  return { content, readAt: Date.now() }
}
