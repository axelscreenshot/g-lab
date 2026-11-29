const api = Bun.spawn(['bun', 'server/index.ts'], {
  stdout: 'inherit',
  stderr: 'inherit',
  env: process.env,
})

const web = Bun.spawn(['bun', 'run', 'dev:web'], {
  stdout: 'inherit',
  stderr: 'inherit',
  env: process.env,
})

let stopping = false

function stop(code = 0) {
  if (stopping) return
  stopping = true
  api.kill()
  web.kill()
  process.exit(code)
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

const exited = await Promise.race([
  api.exited.then((code) => ({ name: 'api', code })),
  web.exited.then((code) => ({ name: 'web', code })),
])

console.error(`[G-Lab] ${exited.name} stopped with exit code ${exited.code}`)
stop(exited.code ?? 0)
