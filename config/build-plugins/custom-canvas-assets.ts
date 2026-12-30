import { cpSync, readFileSync, statSync } from 'node:fs'
import { extname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const SERVED_AT = 'custom-canvas'
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2'
}

/** Serves the drawing canvas as its own page: Excalidraw brings another React and loads files by name. */
export function createCustomCanvasAssetsPlugin(): Plugin {
  const root = fileURLToPath(new URL('../../custom/omapi/canvas', import.meta.url))
  return {
    name: 'custom-canvas-assets',
    configureServer(server) {
      server.middlewares.use(`/${SERVED_AT}`, (request, response, next) => {
        const { pathname } = new URL(request.url ?? '/', 'http://localhost')
        const file = resolve(root, `.${decodeURIComponent(pathname)}`)
        const inside = relative(root, file)
        const type = TYPES[extname(file)]
        if (!type || inside.startsWith('..') || isAbsolute(inside)) {
          next()
          return
        }
        if (!statSync(file, { throwIfNoEntry: false })?.isFile()) {
          next()
          return
        }
        response.setHeader('Content-Type', type)
        response.end(readFileSync(file))
      })
    },
    writeBundle({ dir }) {
      if (dir) {
        cpSync(root, join(dir, SERVED_AT), {
          recursive: true,
          filter: (source) => !source.endsWith('README.md')
        })
      }
    }
  }
}
