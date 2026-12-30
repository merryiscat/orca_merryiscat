const MAX_CHARS = 20 * 1024 * 1024
const EXPIRES_MS = 2 * 60_000

type Upload = { parts: string[]; size: number; expire: NodeJS.Timeout }

const uploads = new Map<string, Upload>()

function drop(id: string): void {
  clearTimeout(uploads.get(id)?.expire)
  uploads.delete(id)
}

export function addUploadPart(id: string, part: number, text: string): void {
  const { parts, size } = uploads.get(id) ?? { parts: [], size: 0 }
  drop(id)
  if (part !== parts.length) {
    throw new Error('custom_upload_out_of_order')
  }
  const waiting = [...uploads.values()].reduce((total, upload) => total + upload.size, 0)
  if (waiting + size + text.length > MAX_CHARS) {
    throw new Error('custom_drawing_too_large')
  }
  const expire = setTimeout(() => uploads.delete(id), EXPIRES_MS)
  expire.unref()
  uploads.set(id, { parts: [...parts, text], size: size + text.length, expire })
}

export function takeUpload(id: string): string {
  const upload = uploads.get(id)
  if (!upload) {
    throw new Error('custom_upload_missing')
  }
  drop(id)
  return upload.parts.join('')
}
