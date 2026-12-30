import type { OmapiReadResult } from '../../shared/custom/custom-rpc-results'
import type { OmapiReadQuery } from '../../shared/custom/omapi-screens'
import type { WorkspacePortScanResult } from '../../shared/workspace/ports/workspace-ports'
import { runOmapi } from './run-omapi'

type ScanPorts = () => Promise<WorkspacePortScanResult>

async function openPorts(scan: ScanPorts): Promise<object[]> {
  const { ports, unavailableReason } = await scan()
  if (unavailableReason) {
    throw new Error(`custom_omapi: ${unavailableReason}`)
  }
  return ports.map((port) => ({
    port: port.port,
    pid: port.pid,
    process: port.processName,
    url: `${port.protocol === 'https' ? 'https' : 'http'}://${port.connectHost}:${port.port}`
  }))
}

export async function readOmapiScreen(
  { screen, project, item, kind, page }: OmapiReadQuery,
  scan: ScanPorts
): Promise<OmapiReadResult> {
  const content = await runOmapi(
    [
      'read',
      screen,
      ...(project ? [`--project=${project}`] : []),
      ...(item ? [`--item=${item}`] : []),
      ...(kind ? ['--kind', kind] : []),
      ...(page ? ['--page', String(page)] : [])
    ],
    screen === 'ports' ? await openPorts(scan) : undefined
  )
  return { content, readAt: Date.now() }
}
