import React, { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { useTranslate } from '@/i18n/use-translate'

const CanvasMessage = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ready') }),
  z.object({ kind: z.literal('changed'), scene: z.record(z.string(), z.unknown()) }),
  z.object({ kind: z.literal('png'), base64: z.string().nullable() })
])

export type DrawingCanvasHandle = {
  /** Null for an empty drawing. */
  png: () => Promise<string | null>
}

/** Excalidraw in a page of its own; `scene` is loaded again only when `loadKey` changes. */
export function DrawingCanvas({
  ref,
  loadKey,
  scene,
  onChange
}: {
  ref: React.Ref<DrawingCanvasHandle>
  loadKey: string
  scene: unknown
  onChange: (scene: Record<string, unknown>) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { i18n } = useTranslation()
  const frame = useRef<HTMLIFrameElement>(null)
  const waiting = useRef<((base64: string | null) => void)[]>([])
  const [ready, setReady] = useState(false)
  const latest = useRef({ scene, onChange })
  useEffect(() => {
    latest.current = { scene, onChange }
  })
  useEffect(() => {
    const listen = ({ source, data }: MessageEvent): void => {
      if (source !== frame.current?.contentWindow) {
        return
      }
      const message = CanvasMessage.safeParse(data).data
      if (message?.kind === 'ready') {
        setReady(true)
      } else if (message?.kind === 'changed') {
        latest.current.onChange(message.scene)
      } else if (message?.kind === 'png') {
        waiting.current.splice(0).forEach((resolve) => resolve(message.base64))
      }
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [])
  const post = (message: object): void => frame.current?.contentWindow?.postMessage(message, '*')
  useEffect(() => {
    if (ready) {
      post({ kind: 'load', scene: latest.current.scene })
    }
  }, [ready, loadKey])
  useImperativeHandle(ref, () => ({
    png: () =>
      new Promise((resolve) => {
        waiting.current.push(resolve)
        post({ kind: 'png' })
      })
  }))
  const [src] = useState(
    () => new URL(`custom-canvas/index.html?lang=${i18n.language}`, document.baseURI).href
  )
  return (
    // oxlint-disable-next-line react/iframe-missing-sandbox -- our own page, which loads its fonts same-origin
    <iframe
      ref={frame}
      src={src}
      title={t('custom.omapi.canvas', 'Drawing')}
      className="min-h-0 w-full flex-1 border-0"
    />
  )
}
