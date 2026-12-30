;(() => {
  const { React, ReactDOM, ExcalidrawLib: lib } = window
  const SETTLE_MS = 300
  const PNG_SCALE = 2
  const WHITE = '#ffffff'

  const send = (message) => window.parent.postMessage(message, '*')
  let api = null
  let quiet = true
  let seenVersion = -1
  let settling = 0

  const scene = () => {
    const { viewBackgroundColor, gridSize } = api.getAppState()
    return {
      type: 'excalidraw',
      version: 2,
      source: 'omapi',
      elements: api.getSceneElements(),
      appState: { viewBackgroundColor, gridSize: gridSize || null },
      files: api.getFiles()
    }
  }

  function load(saved) {
    quiet = true
    clearTimeout(settling)
    const elements = lib.restoreElements(saved?.elements ?? [], null)
    api.resetScene()
    const files = Object.values(saved?.files ?? {})
    if (files.length) {
      api.addFiles(files)
    }
    api.updateScene({
      elements,
      appState: { viewBackgroundColor: saved?.appState?.viewBackgroundColor ?? WHITE }
    })
    api.history.clear()
    seenVersion = lib.getSceneVersion(elements)
    // Excalidraw reports the loaded elements as a change on its next frames.
    setTimeout(() => {
      if (elements.length) {
        api.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.85 })
      }
      quiet = false
    }, 60)
  }

  async function png() {
    const elements = api.getSceneElements()
    if (!elements.length) {
      return null
    }
    const blob = await lib.exportToBlob({
      elements,
      files: api.getFiles(),
      mimeType: 'image/png',
      exportPadding: 24,
      appState: {
        exportBackground: true,
        viewBackgroundColor: api.getAppState().viewBackgroundColor ?? WHITE,
        exportScale: PNG_SCALE
      }
    })
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
  }

  window.addEventListener('message', ({ source, data }) => {
    if (source !== window.parent || !api) {
      return
    }
    if (data.kind === 'load') {
      load(data.scene)
    } else if (data.kind === 'png') {
      png().then(
        (base64) => send({ kind: 'png', base64 }),
        () => send({ kind: 'png', base64: null })
      )
    }
  })

  const App = () =>
    React.createElement(lib.Excalidraw, {
      langCode: new URLSearchParams(location.search).get('lang') === 'ko' ? 'ko-KR' : 'en',
      excalidrawAPI: (ready) => {
        const first = !api
        api = ready
        if (first) {
          setTimeout(() => send({ kind: 'ready' }), 0)
        }
      },
      onChange: (elements) => {
        const version = lib.getSceneVersion(elements)
        if (quiet || version === seenVersion) {
          return
        }
        seenVersion = version
        clearTimeout(settling)
        settling = setTimeout(() => send({ kind: 'changed', scene: scene() }), SETTLE_MS)
      },
      UIOptions: { canvasActions: { saveToActiveFile: false, toggleTheme: false } }
    })
  ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(App))
})()
