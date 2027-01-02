import { z } from 'zod'
import {
  CustomOmapiArchCreate,
  CustomOmapiArchDelete,
  CustomOmapiArchExport,
  CustomOmapiArchSave,
  CustomOmapiArchUpload,
  CustomOmapiBoardWrite,
  CustomOmapiRead,
  CustomOmapiService,
  CustomOmapiSettingsSave
} from '#shared/rpc-contract/custom-params'
import { lazyZodSchema } from '#shared/schema/lazy-zod-schema'
import { defineMethod } from '../rpc/core'
import { addUploadPart, takeUpload } from './arch-uploads'
import { assertPerson } from './assert-person'
import { readOmapiScreen } from './read-omapi-screen'
import { writeOmapi } from './run-omapi'
import { saveOmapiSettings } from './save-omapi-settings'

/** The person's name on the board. */
const ME = '나'
const Running = lazyZodSchema(() => z.object({ running: z.boolean() }))
const Created = lazyZodSchema(() => z.object({ id: z.string(), version: z.number() }))
const Saved = lazyZodSchema(() => z.object({ version: z.number() }))
const Exported = lazyZodSchema(() => z.object({ path: z.string() }))
const OK = { ok: true } as const
// A host answers at most 4 MiB, so a larger drawing could be saved but never opened again.
const MAX_SCENE_BYTES = 3.5 * 1024 * 1024

function readScene(text: string): Record<string, unknown> {
  if (Buffer.byteLength(text) > MAX_SCENE_BYTES) {
    throw new Error('custom_drawing_too_large')
  }
  return z.record(z.string(), z.unknown()).parse(JSON.parse(text))
}

export const OMAPI_METHODS = [
  defineMethod({
    name: 'custom.omapi.read',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: CustomOmapiRead,
    handler: async (params, context) => {
      assertPerson(context)
      return readOmapiScreen(params, () => context.runtime.parts.commands.workspacePorts.scan())
    }
  }),
  defineMethod({
    name: 'custom.omapi.service',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: CustomOmapiService,
    handler: async (params, context) => {
      assertPerson(context)
      const pid = params.to === 'stop' ? ['--pid', String(params.pid)] : []
      const { running } = Running.parse(await writeOmapi(['service', params.id, params.to, ...pid]))
      return { running }
    }
  }),
  defineMethod({
    name: 'custom.omapi.board.write',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: CustomOmapiBoardWrite,
    handler: async ({ post, comment, write }, context) => {
      assertPerson(context)
      const place = ['--post', String(post), ...(comment ? ['--comment', String(comment)] : [])]
      await (write === 'like'
        ? writeOmapi(['board', '.', '--by', ME, ...place, '--react', 'like'])
        : writeOmapi(['board', '--by', ME, ...place, '--', '.', write.text]))
      return OK
    }
  }),
  defineMethod({
    name: 'custom.omapi.settings.save',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: CustomOmapiSettingsSave,
    handler: async (params, context) => {
      assertPerson(context)
      await saveOmapiSettings(params)
      // Nothing to save means the PM bot was just made.
      if (params.schedule || Object.keys(params).length === 0) {
        await writeOmapi(['schedule', '--apply'])
      }
      return OK
    }
  }),
  defineMethod({
    name: 'custom.omapi.arch.create',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: CustomOmapiArchCreate,
    handler: async ({ title, project }, context) => {
      assertPerson(context)
      return Created.parse(
        await writeOmapi(['drawing', 'new', `--title=${title}`, `--project=${project}`])
      )
    }
  }),
  defineMethod({
    name: 'custom.omapi.arch.upload',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: CustomOmapiArchUpload,
    handler: async ({ upload, part, text }, context) => {
      assertPerson(context)
      addUploadPart(upload, part, text)
      return OK
    }
  }),
  defineMethod({
    name: 'custom.omapi.arch.save',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: CustomOmapiArchSave,
    handler: async ({ id, version, upload, ...named }, context) => {
      assertPerson(context)
      const change = upload ? { ...named, scene: readScene(takeUpload(upload)) } : named
      const saved = Saved.parse(
        await writeOmapi(['drawing', 'save', id, '--version', String(version)], change)
      )
      return { version: saved.version }
    }
  }),
  defineMethod({
    name: 'custom.omapi.arch.export',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: CustomOmapiArchExport,
    handler: async ({ id, upload, ...place }, context) => {
      assertPerson(context)
      const change = { ...place, png: takeUpload(upload) }
      return { path: Exported.parse(await writeOmapi(['drawing', 'export', id], change)).path }
    }
  }),
  defineMethod({
    name: 'custom.omapi.arch.delete',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: CustomOmapiArchDelete,
    handler: async ({ id }, context) => {
      assertPerson(context)
      await writeOmapi(['drawing', 'delete', id])
      return OK
    }
  })
]
