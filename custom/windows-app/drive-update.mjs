// Presses check, download and restart in a running app, as a person would.
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

async function findPage() {
  for (let i = 0; i < 60; i++) {
    const pages = await fetch('http://127.0.0.1:9333/json').then(
      (answer) => answer.json(),
      () => []
    )
    const page = pages.find((one) => one.type === 'page' && !one.url.startsWith('devtools'))
    if (page) {
      return page
    }
    await sleep(2000)
  }
  throw new Error('the app opened no page')
}

const socket = new WebSocket((await findPage()).webSocketDebuggerUrl)
await new Promise((done) => (socket.onopen = done))
const waiting = new Map()
socket.onmessage = ({ data }) => {
  const answer = JSON.parse(data)
  waiting.get(answer.id)?.(answer)
}
let id = 0
const ask = async (expression) => {
  const mine = ++id
  const answer = await new Promise((done) => {
    waiting.set(mine, done)
    socket.send(
      JSON.stringify({
        id: mine,
        method: 'Runtime.evaluate',
        params: { expression, awaitPromise: true, returnByValue: true }
      })
    )
  })
  return answer.result?.result?.value
}

async function waitFor(state, minutes) {
  let last = ''
  for (const end = Date.now() + minutes * 60_000; Date.now() < end; await sleep(2000)) {
    const status = await ask('window.api.updater.getStatus()')
    const shown = `${status?.state} ${status?.version ?? ''} ${status?.message ?? ''}`
    if (shown !== last) {
      console.log(shown)
      last = shown
    }
    if (status?.state === state || status?.state === 'downloaded') {
      return
    }
    if (status?.state === 'error') {
      throw new Error(shown)
    }
  }
  throw new Error(`never reached ${state}`)
}

await sleep(15_000)
console.log('running', await ask('window.api.updater.getVersion()'))
await ask('window.api.updater.check()')
await waitFor('available', 3)
void ask('window.api.updater.download()')
await waitFor('downloaded', 10)
void ask('window.api.updater.quitAndInstall()')
await sleep(5000)
process.exit()
