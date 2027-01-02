import { z } from 'zod'
import { runProcess } from '@orca/process-host'
import type { OmapiReadResult } from '#shared/custom/custom-rpc-results'
import type { OmapiReadQuery } from '#shared/custom/omapi-screens'
import { dottedIPv4FromMappedTail } from '#shared/network/ipv4-mapped-address'
import { isLoopbackAddress } from '#shared/network/loopback-address'
import { lazyZodSchema } from '#shared/schema/lazy-zod-schema'
import type {
  WorkspacePort,
  WorkspacePortScanResult
} from '#shared/workspace/ports/workspace-ports'
import { runOmapi } from './run-omapi'

type ScanPorts = () => Promise<WorkspacePortScanResult>

const SERVE_STATUS_TIMEOUT_MS = 3_000
const WILDCARD_HOSTS = new Set(['*', '0.0.0.0', '::'])

const ServeStatus = lazyZodSchema(() => {
  const config = z.object({
    TCP: z
      .record(
        z.string(),
        z.object({ HTTPS: z.boolean().nullish(), HTTP: z.boolean().nullish() }).nullable()
      )
      .nullish(),
    Web: z
      .record(
        z.string(),
        z
          .object({
            Handlers: z
              .record(z.string(), z.object({ Proxy: z.string().nullish() }).nullable())
              .nullish()
          })
          .nullable()
      )
      .nullish()
  })
  return config.extend({ Foreground: z.record(z.string(), config.nullable()).nullish() })
})

/** One spelling per address: `0:0:0:0:0:ffff:7f00:1` and `::ffff:127.0.0.1` are both `127.0.0.1`. */
function plainHost(host: string): string {
  if (!host.includes(':')) {
    return host
  }
  try {
    const short = new URL(`http://[${host}]`).hostname.slice(1, -1)
    const mapped = short.match(/^::ffff:(.+)$/)
    return mapped ? dottedIPv4FromMappedTail(mapped[1]!) : short
  } catch {
    return host
  }
}

function proxiedLoopbackPort(proxy: string | null | undefined): number | null {
  try {
    const url = new URL((proxy ?? '').replace(/^https\+insecure:/, 'https:'))
    if (!isLoopbackAddress(url.hostname)) {
      return null
    }
    return Number(url.port) || (url.protocol === 'https:' ? 443 : 80)
  } catch {
    return null
  }
}

/** Each port of this host that Tailscale Serve hands to other devices, with the address it answers at. */
async function tailscaleServedAddresses(): Promise<Map<number, string>> {
  const served = new Map<number, string>()
  try {
    const { code, stdout } = await runProcess({
      program: 'tailscale',
      args: ['serve', 'status', '--json'],
      timeoutMs: SERVE_STATUS_TIMEOUT_MS
    })
    if (code !== 0) {
      return served
    }
    const status = ServeStatus.parse(JSON.parse(stdout))
    for (const config of [status, ...Object.values(status.Foreground ?? {})]) {
      for (const [hostPort, site] of Object.entries(config?.Web ?? {})) {
        const listener = config?.TCP?.[hostPort.slice(hostPort.lastIndexOf(':') + 1)]
        const scheme = listener?.HTTPS ? 'https' : listener?.HTTP ? 'http' : null
        for (const [mount, handler] of Object.entries(site?.Handlers ?? {})) {
          const port = proxiedLoopbackPort(handler?.Proxy)
          if (scheme && port && (mount === '/' || !served.has(port))) {
            served.set(port, new URL(`${scheme}://${hostPort}${mount}`).href)
          }
        }
      }
    }
  } catch {
    // A host without Tailscale hands no port to other devices.
  }
  return served
}

/** Empty unless another device can open it: a loopback address only opens on this host. */
function addressForOtherDevices(port: WorkspacePort, served: Map<number, string>): string {
  const host = plainHost(port.bindHost)
  if (isLoopbackAddress(host) || WILDCARD_HOSTS.has(host)) {
    return served.get(port.port) ?? ''
  }
  // A link-local address with a zone names an interface of this host.
  if (host.includes('%')) {
    return ''
  }
  const scheme = port.protocol === 'https' ? 'https' : 'http'
  return `${scheme}://${host.includes(':') ? `[${host}]` : host}:${port.port}`
}

async function openPorts(scan: ScanPorts): Promise<object[]> {
  const [{ ports, unavailableReason }, served] = await Promise.all([
    scan(),
    tailscaleServedAddresses()
  ])
  if (unavailableReason) {
    throw new Error(`custom_omapi: ${unavailableReason}`)
  }
  return ports.map((port) => ({
    port: port.port,
    pid: port.pid,
    process: port.processName,
    url: addressForOtherDevices(port, served)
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
