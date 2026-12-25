// Checks dist/ after a build. Exits non-zero on anything a visitor or a search
// engine would trip over.
//
//   npm run verify

import * as cheerio from 'cheerio'
import {access, readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import {LANGUAGES, LEGAL, ROUTES, TOURS} from '../src/site.config.mjs'
import {loadRedirects, matchRedirect} from './lib/redirects.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(root, 'dist')

// Anchors of the former one-page site. Links to them are out in the world.
const LEGACY_ANCHORS = ['top', 'ueber-uns', 'reisen', 'wellness', 'impressionen', 'bewertungen', 'reiseinfos', 'anfrage', 'kontakt', ...TOURS.map((tour) => `tour-${tour.id}`)]

const problems = []
const fail = (where, message) => problems.push(`${where}: ${message}`)
const fileFor = (pathname) => path.join(DIST, pathname.endsWith('/') ? `${pathname}index.html` : pathname)
const exists = (file) => access(file).then(() => true, () => false)

const run = async () => {
  const documents = new Map()
  const load = async (pathname) => {
    try {
      documents.set(pathname, cheerio.load(await readFile(fileFor(pathname), 'utf8')))
    } catch {
      fail(pathname, 'page is missing')
    }
  }
  for (const route of ROUTES) for (const lang of LANGUAGES) await load(route.path[lang])
  for (const file of LEGAL) {
    await load(`/${file}`)
    await load(`/en/${file}`)
  }

  const sitemap = await readFile(path.join(DIST, 'sitemap.xml'), 'utf8')
  const origin = new URL(sitemap.match(/<loc>([^<]+)/)[1]).origin
  const listed = [...sitemap.matchAll(/<loc>([^<]+)/g)].map((match) => match[1])
  const seen = {title: new Map(), description: new Map(), h1: new Map()}

  for (const route of ROUTES) {
    for (const lang of LANGUAGES) {
      const here = route.path[lang]
      const $ = documents.get(here)
      if (!$) continue

      if ($('html').attr('lang') !== lang) fail(here, 'wrong lang attribute')
      if ($('h1').length !== 1) fail(here, `${$('h1').length} h1 elements`)
      const values = {title: $('title').text(), description: $('meta[name="description"]').attr('content'), h1: $('h1').text().trim()}
      for (const [name, value] of Object.entries(values)) {
        if (!value) fail(here, `empty ${name}`)
        // Headings may match across languages (proper names); within one they may not.
        const key = name === 'h1' ? `${lang}:${value}` : value
        if (seen[name].has(key)) fail(here, `${name} also used on ${seen[name].get(key)}`)
        seen[name].set(key, here)
      }

      if ($('link[rel="canonical"]').attr('href') !== origin + here) fail(here, 'canonical is not self-referencing')
      const expected = {de: route.path.de, en: route.path.en, 'x-default': route.path.de}
      for (const [code, target] of Object.entries(expected)) {
        if ($(`link[hreflang="${code}"]`).attr('href') !== origin + target) fail(here, `hreflang ${code} is wrong`)
      }
      if ($('meta[name="robots"]').length) fail(here, 'unexpected robots meta')
      if (!listed.includes(origin + here)) fail(here, 'not in sitemap')

      for (const other of LANGUAGES) {
        if ($(`[data-language="${other}"]`).attr('href') !== route.path[other]) fail(here, `language switch to ${other} is wrong`)
      }

      $('script[type="application/ld+json"]').each((_, element) => {
        const data = JSON.parse($(element).text())
        if (data.itemListElement.at(-1).item !== origin + here) fail(here, 'breadcrumb data does not end on this page')
      })
      if (route.id !== 'home' && !$('script[type="application/ld+json"]').length) fail(here, 'no breadcrumb data')

      $('img').each((_, element) => {
        const img = $(element)
        const src = img.attr('src') ?? ''
        if (!src.startsWith('https://cdn.sanity.io/')) fail(here, `image not on the CDN: ${src}`)
        for (const name of ['width', 'height', 'srcset', 'sizes']) if (!img.attr(name)) fail(here, `image without ${name}: ${src}`)
        if (img.attr('alt') === undefined) fail(here, `image without alt: ${src}`)
        if ((img.attr('loading') === 'lazy') === (img.attr('fetchpriority') === 'high')) fail(here, `image is neither lazy nor prioritised: ${src}`)
      })

      const leftovers = $('*').toArray().flatMap((element) => Object.keys(element.attribs ?? {})).filter((name) => /^data-(i18n|slot|route|enquire|legal$)/.test(name))
      if (leftovers.length) fail(here, `unresolved template attributes: ${[...new Set(leftovers)].join(', ')}`)
    }
  }
  if (listed.length !== ROUTES.length * LANGUAGES.length) fail('sitemap.xml', `${listed.length} URLs for ${ROUTES.length * LANGUAGES.length} pages`)

  // Links: every internal target exists, without a redirect, fragment included.
  const redirects = await loadRedirects(path.join(root, 'vercel.json'))
  let links = 0
  for (const [here, $] of documents) {
    const ids = $('[id]').toArray().map((element) => element.attribs.id)
    const repeated = ids.filter((id, index) => ids.indexOf(id) !== index)
    if (repeated.length) fail(here, `duplicate id: ${repeated.join(', ')}`)

    for (const element of $('a[href], link[href], script[src], source[src]').toArray()) {
      const value = element.attribs.href ?? element.attribs.src
      const url = new URL(value, origin + here)
      if (url.origin !== origin) continue
      links++
      const target = decodeURIComponent(url.pathname)
      if (matchRedirect(redirects, target)) fail(here, `link goes through a redirect: ${value}`)
      else if (!(await exists(fileFor(target)))) fail(here, `broken link: ${value}`)
      else if (url.hash && documents.has(target) && !documents.get(target)(`[id="${url.hash.slice(1)}"]`).length) fail(here, `missing fragment: ${value}`)
    }
  }

  for (const home of ['/', '/en/']) {
    for (const id of LEGACY_ANCHORS) if (!documents.get(home)?.(`[id="${id}"]`).length) fail(home, `old anchor #${id} is gone`)
  }

  // Every page has a slashless variant; it must reach the page in one hop.
  for (const pathname of [...documents.keys()].filter((entry) => entry.endsWith('/'))) {
    for (const variant of [pathname.slice(0, -1), `${pathname}index.html`].filter(Boolean)) {
      const hop = matchRedirect(redirects, variant)
      if (hop?.location !== pathname || hop.status !== 308) fail('vercel.json', `${variant} does not redirect to ${pathname}`)
    }
    if (matchRedirect(redirects, pathname)) fail('vercel.json', `${pathname} redirects`)
  }
  if (matchRedirect(redirects, '/api/submit-review')) fail('vercel.json', 'the review endpoint redirects')

  // The parts of the forms the handlers depend on.
  for (const lang of LANGUAGES) {
    const path = (id) => ROUTES.find((route) => route.id === id).path[lang]
    const enquiry = documents.get(path('contact'))?.('[data-enquiry-form]')
    if (enquiry?.attr('action') !== 'https://api.web3forms.com/submit') fail(path('contact'), 'enquiry form handler changed')
    for (const name of ['access_key', 'botcheck', 'destination', 'name', 'email', 'phone', 'people', 'travel_from', 'travel_to', 'interests', 'message', 'privacy']) {
      if (!enquiry?.find(`[name="${name}"]`).length) fail(path('contact'), `enquiry field ${name} is missing`)
    }
    if (enquiry?.find('[name="privacy"]').attr('required') === undefined) fail(path('contact'), 'consent is not required')
    for (const tour of TOURS) if (!enquiry?.find(`option[data-tour="${tour.id}"]`).length) fail(path('contact'), `${tour.id} cannot be selected`)

    const review = documents.get(path('reviews'))?.('[data-review-form]')
    if (review?.attr('action') !== '/api/submit-review') fail(path('reviews'), 'review form handler changed')
    if (review?.find('[name="consent"]').attr('required') === undefined) fail(path('reviews'), 'consent is not required')
  }

  console.log(`  ${documents.size} pages, ${links} internal links, ${redirects.length} redirect rules checked`)
  if (problems.length) {
    console.error(`\n✗ ${problems.length} problem(s):\n`)
    for (const problem of problems) console.error(`  ${problem}`)
    process.exit(1)
  }
  console.log('✓ Pages, metadata, links, images, forms and redirects are consistent.')
}

run().catch((error) => {
  console.error(`✗ ${error.message}`)
  process.exit(1)
})
