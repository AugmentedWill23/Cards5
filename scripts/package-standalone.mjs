import {
  access,
  cp,
  mkdir,
  readFile,
  readdir,
  rm,
} from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'

const standalone = resolve('.next/standalone')
const bundle = resolve('.next-bundle')
const nextPackageRoot = resolve('node_modules/next')
const nextPackageFile = resolve(nextPackageRoot, 'package.json')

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

// Next's own runtime dependencies are sometimes omitted by standalone tracing
// when pnpm stores them as links beside the Next package. Materialize each
// dependency at the root location where Next's runtime expects to resolve it.
const nextManifest = JSON.parse(await readFile(nextPackageFile, 'utf8'))
const requireFromNext = createRequire(nextPackageFile)

async function findPackageRoot(entryFile, packageName) {
  let directory = dirname(entryFile)
  while (true) {
    try {
      const manifest = JSON.parse(
        await readFile(resolve(directory, 'package.json'), 'utf8'),
      )
      if (manifest.name === packageName) return directory
    } catch {
      // Keep walking up until the package's own manifest is found.
    }

    const parent = dirname(directory)
    if (parent === directory) break
    directory = parent
  }
  throw new Error(`Could not locate installed package root for ${packageName}`)
}

for (const dependencyName of Object.keys(nextManifest.dependencies ?? {})) {
  const resolvedEntry = requireFromNext.resolve(dependencyName)
  const source = await findPackageRoot(resolvedEntry, dependencyName)
  const destination = resolve(standalone, 'node_modules', dependencyName)

  await rm(destination, { recursive: true, force: true })
  await mkdir(dirname(destination), { recursive: true })
  await cp(source, destination, {
    recursive: true,
    dereference: true,
  })
}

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

// Check resolution from the same Next.js config module that failed at runtime.
const requireFromBundledNext = createRequire(
  resolve(bundle, 'node_modules/next/dist/server/config.js'),
)
for (const dependencyName of Object.keys(nextManifest.dependencies ?? {})) {
  requireFromBundledNext.resolve(dependencyName)
}
requireFromBundledNext.resolve('@swc/helpers/_/_interop_require_default')
requireFromBundledNext.resolve('@next/env')

console.log('Standalone server packaged with all Next.js runtime dependencies.')
