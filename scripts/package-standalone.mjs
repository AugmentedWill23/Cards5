import { access, cp, mkdir, readdir, rm } from 'node:fs/promises'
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

await mkdir(`${standalone}/.next`, { recursive: true })
await cp('public', `${standalone}/public`, { recursive: true })
await cp('.next/static', `${standalone}/.next/static`, { recursive: true })

// Next uses this runtime helper, but standalone tracing can omit this
// transitive pnpm package. Keep a physical copy at the root lookup location.
const swcHelpersSource = resolve('node_modules/@swc/helpers')
const swcHelpersTarget = resolve(standalone, 'node_modules/@swc/helpers')
await access(`${swcHelpersSource}/esm/_interop_require_default.js`)
await rm(swcHelpersTarget, { recursive: true, force: true })
await mkdir(resolve(standalone, 'node_modules/@swc'), { recursive: true })
await cp(swcHelpersSource, swcHelpersTarget, {
  recursive: true,
  dereference: true,
})
await access(`${swcHelpersTarget}/esm/_interop_require_default.js`)

// Copy the standalone tree into Anybuild's expected location. Dereferencing
// every symlink is important for pnpm's nested dependency links (for example,
// Sharp), which can otherwise point back into the temporary build filesystem.
await rm(bundle, { recursive: true, force: true })
await cp(standalone, bundle, {
  recursive: true,
  dereference: true,
})

// Fail during build, with a useful path, if any symlink remains in the bundle.
async function assertNoSymlinks(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const entryPath = resolve(directory, entry.name)
    if (entry.isSymbolicLink()) {
      throw new Error(`Standalone bundle still contains a symlink: ${entryPath}`)
    }
    if (entry.isDirectory()) {
      await assertNoSymlinks(entryPath)
    }
  }
}

await assertNoSymlinks(bundle)
await access(`${bundle}/server.js`)
await access(`${bundle}/node_modules/@swc/helpers/esm/_interop_require_default.js`)

console.log('Standalone server packaged as a self-contained Anybuild bundle.')
