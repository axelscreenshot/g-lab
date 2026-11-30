import { resolve, sep } from 'node:path'
import { handleRequest } from './server/index'

const staticDirectory = resolve(import.meta.dir, 'dist')

async function handleAppRequest(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url)
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    return handleRequest(request)
  }

  let relativePath: string
  try {
    relativePath = decodeURIComponent(pathname === '/' ? '/index.html' : pathname)
  } catch {
    return new Response('Not found.', { status: 404 })
  }

  const filePath = resolve(staticDirectory, `.${relativePath}`)
  if (filePath !== staticDirectory && !filePath.startsWith(`${staticDirectory}${sep}`)) {
    return new Response('Not found.', { status: 404 })
  }

  const file = Bun.file(filePath)
  if (await file.exists()) return new Response(file)

  const indexFile = Bun.file(resolve(staticDirectory, 'index.html'))
  if (!(await indexFile.exists())) {
    return new Response('The frontend build is missing.', { status: 503 })
  }
  return new Response(indexFile)
}

Bun.serve({ fetch: handleAppRequest })
