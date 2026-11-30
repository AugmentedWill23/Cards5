import { access, cp, mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'

const standalone = resolve('.next/standalone')
const bundle = resolve('.next-bundle')

try {
  await access(`${standalone}/server.js`)
} catch {
  throw new Error(
    'Standalone server.js is missing. Check the Next.js outputFileTracingRoot before packaging.',
  )
}

// Complete the Next.js standalone directory before making the Anybuild copy.
await mkdir(`${standalone}/.next`, { recursive: true })
await cp('public', `${standalone}/public`, { recursive: true })
await cp('.next/static', `${standalone}/.next/static`, { recursive: true })

// Anybuild expects the production bundle at .next-bundle. Keep .next/standalone
// intact as well, since the Dockerfile and the normal pnpm start script use it.
await rm(bundle, { recursive: true, force: true })
await cp(standalone, bundle, { recursive: true })

console.log('Standalone server packaged for both Next.js and Anybuild.')
