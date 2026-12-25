import {readFile} from 'node:fs/promises'

// Understands the subset of Vercel's redirect syntax used in vercel.json:
// literal paths plus :name(regex) segments.
export async function loadRedirects(file) {
  const {redirects = []} = JSON.parse(await readFile(file, 'utf8'))
  return redirects.map(({source, destination, permanent}) => ({
    pattern: new RegExp(
      `^${source
        .split(/(:\w+\([^)]*\))/)
        .map((part) => part.replace(/^:(\w+)\(([^)]*)\)$/, '(?<$1>$2)'))
        .map((part) => (part.startsWith('(?<') ? part : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
        .join('')}$`,
    ),
    destination,
    status: permanent ? 308 : 307,
  }))
}

export function matchRedirect(redirects, pathname) {
  for (const {pattern, destination, status} of redirects) {
    const match = pattern.exec(pathname)
    if (match) return {status, location: destination.replace(/:(\w+)/g, (_, name) => match.groups[name])}
  }
  return null
}
