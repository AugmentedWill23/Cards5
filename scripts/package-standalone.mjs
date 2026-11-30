import {
  access,
  cp,
  lstat,
  mkdir,
  readdir,
  readlink,
  rm,
  symlink,
  unlink,
} from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'

const standalone = resolve('.next/standalone')
const bundle = resolve('.next-bundle')

try {
  await access(`${standalone}/server.js`)
} catch {
  throw new Error(
    'Standalone server.js is missing. Check the Next.js outputFileTracingRoot before packaging.',
  )
}

const isWithin = (root, target) => {
  const rel = relative(root, target)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

async function makeSymlinksPortable(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const entryPath = resolve(directory, entry.name)

    if (entry.isSymbolicLink()) {
      const originalTarget = await readlink(entryPath)
      const resolvedTarget = resolve(dirname(entryPath), originalTarget)

      if (!isWithin(standalone, resolvedTarget)) {
        throw new Error(
          `Standalone output contains a symlink that escapes its bundle: ${entryPath} -> ${originalTarget}`,
        )
      }

      // Absolute targets retain the build machine's path after copying. Rewrite
      // links that point inside standalone as relative links so they also work
      // from the Anybuild bundle (and remain valid in the Docker output).
      if (isAbsolute(originalTarget)) {
        const portableTarget = relative(dirname(entryPath), resolvedTarget) || '.'
        await unlink(entryPath)
        await symlink(portableTarget, entryPath)
      }
    } else if (entry.isDirectory()) {
      await makeSymlinksPortable(entryPath)
    }
  }
}

// Complete the Next.js standalone directory before making the Anybuild copy.
await mkdir(`${standalone}/.next`, { recursive: true })
await cp('public', `${standalone}/public`, { recursive: true })
await cp('.next/static', `${standalone}/.next/static`, { recursive: true })

// Next.js can preserve absolute pnpm links. Make internal links portable first.
await makeSymlinksPortable(standalone)

// Anybuild expects the production bundle at .next-bundle. Keep .next/standalone
// intact as well, since the Dockerfile and the normal pnpm start script use it.
await rm(bundle, { recursive: true, force: true })
await cp(standalone, bundle, { recursive: true })

console.log('Standalone server packaged with portable symlinks for Anybuild.')
