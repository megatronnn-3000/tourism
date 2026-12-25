// Builds the static site into dist/: one HTML file per page and language.
//
//   node --env-file-if-exists=.env build.mjs
//
// Content is baked in at build time rather than fetched in the browser, so each
// page ships complete (Google indexes it, no flash of stale text) and visitor
// traffic never touches Sanity's API quota.
//
//   src/site.config.mjs   which pages exist and their URLs
//   src/layout.html       head, header and footer
//   src/pages/*.html      page bodies
//   src/translations.mjs  default copy; Sanity overrides it

import {createClient} from '@sanity/client'
import {createImageUrlBuilder} from '@sanity/image-url'
import * as cheerio from 'cheerio'
import {readFile, writeFile, mkdir, rm, cp} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import {TRANSLATIONS} from './src/translations.mjs'
import {DEFAULT_SITE_URL, GALLERY, LANGUAGES, LEGAL, PAGES, ROUTES, TOURS} from './src/site.config.mjs'
import {toFieldName} from './scripts/lib/translations.mjs'
import {requireEnv, optionalEnv, requireProjectId} from './scripts/lib/env.mjs'

const root = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(root, 'src')
const DIST = path.join(root, 'dist')

// Copied verbatim into dist. [source, published name]
const STATIC_FILES = [
  ['video-gast.mp4', 'video-gast.mp4'],
  ['src/404.html', '404.html'],
  ['src/favicon.svg', 'favicon.svg'],
  ['src/legal.css', 'legal.css'],
  ['src/site.css', 'site.css'],
  ['src/site.js', 'site.js'],
  ['src/fonts.css', 'fonts.css'],
  ['src/fonts', 'fonts'],
]

const SITE_URL = optionalEnv('SITE_URL', DEFAULT_SITE_URL).replace(/\/+$/, '')
const OG_LOCALE = {de: 'de_DE', en: 'en_GB'}
const IMAGE_WIDTHS = [320, 480, 640, 800, 1080, 1280, 1600, 1920]

// The legal pages ship with marked blanks (postal address, email, cancellation
// percentages). Launching with those visible would be worse than having no page,
// so the build counts them and says so rather than letting them slip through.
const PLACEHOLDER = /class="todo"/g

// Review text is stored bare so a guest who never types „ or “ renders the same
// as everyone else. DE opens low, EN opens high, both close high.
const QUOTES = {de: ['„', '“'], en: ['“', '”']}

// reviews.N.* only feed scripts/seed-reviews.mjs. The site shows approved
// `review` documents and nothing else.
const REVIEW_KEY = /^reviews\.\d+\./

// Guests often type their own quotation marks. The build adds the typographic
// pair, so strip any the guest supplied or the card shows them twice.
const bareQuote = (text) => String(text ?? '').trim().replace(/^["'„“”‚‘’«»]+/, '').replace(/["'„“”‚‘’«»]+$/, '').trim()

const QUERY = `{
  "content": *[_id == "siteContent"][0],
  "images": *[_type == "siteImage"]{slot, image, "size": image.asset->metadata.dimensions{width, height}},
  "reviews": *[_type == "review" && status == "approved"] | order(submittedAt desc){
    author, city, rating, quoteDe, quoteEn, quoteOriginal, language
  }
}`

// Review text is written by the public, so it is escaped even though Govind
// reads every review first.
const escapeHtml = (value) =>
  String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const jsonForScript = (value) => JSON.stringify(value).replace(/<\//g, '<\\/')

const I18N_ATTRIBUTES = [
  ['data-i18n-alt', 'alt'],
  ['data-i18n-aria-label', 'aria-label'],
  ['data-i18n-placeholder', 'placeholder'],
  ['data-i18n-href', 'href'],
  ['data-i18n-msg-sending', 'data-msg-sending'],
  ['data-i18n-msg-success', 'data-msg-success'],
  ['data-i18n-msg-error', 'data-msg-error'],
]

// Sanity wins; the repo's copy fills in for keys not migrated yet.
const buildDictionaries = (content) => {
  const dictionaries = {de: {}, en: {}}
  const missing = []
  for (const key of Object.keys(TRANSLATIONS.de)) {
    if (REVIEW_KEY.test(key)) continue
    const stored = content[toFieldName(key)]
    if (stored?.de === undefined && stored?.en === undefined) missing.push(key)
    for (const lang of LANGUAGES) {
      dictionaries[lang][key] = stored?.[lang] || TRANSLATIONS[lang][key]
      if (!dictionaries[lang][key]) throw new Error(`"${key}" has no ${lang} text`)
    }
  }
  return {dictionaries, missing}
}

const run = async () => {
  const client = createClient({
    projectId: requireProjectId(),
    dataset: optionalEnv('SANITY_DATASET', 'production'),
    // The dataset is private, so a token is required even to read.
    token: optionalEnv('SANITY_READ_TOKEN', null) ?? requireEnv('SANITY_WRITE_TOKEN'),
    apiVersion: '2024-10-01',
    // Builds must see what was just published, not a cached copy.
    useCdn: false,
  })

  const {content, images, reviews} = await client.fetch(QUERY)
  if (!content) throw new Error('No siteContent document found. Run: npm run migrate')

  const {dictionaries, missing} = buildDictionaries(content)
  const usedKeys = new Set()
  const bySlot = new Map(images.map((image) => [image.slot, image]))
  const urls = createImageUrlBuilder(client)

  const imageFor = (slot) => {
    const record = bySlot.get(slot)
    if (!record?.size) throw new Error(`No siteImage in Sanity for slot "${slot}". Run: npm run migrate`)
    // A crop set in the Studio changes the proportions the browser receives.
    const {top = 0, bottom = 0, left = 0, right = 0} = record.image.crop ?? {}
    const width = Math.round(record.size.width * (1 - left - right))
    const height = Math.round(record.size.height * (1 - top - bottom))
    const url = (w) => urls.image(record.image).width(w).quality(75).auto('format').url()
    return {width, height, url}
  }

  const applyImage = (img) => {
    const slot = img.attr('src').replace(/^images\//, '').replace(/\.[^.]+$/, '')
    if (!img.attr('sizes')) throw new Error(`Image "${slot}" has no sizes attribute`)
    const {width, height, url} = imageFor(slot)
    const widths = [...new Set([...IMAGE_WIDTHS.filter((w) => w < width), Math.min(width, IMAGE_WIDTHS.at(-1))])]
    img.attr({
      src: url(widths.findLast((w) => w <= 1080)),
      srcset: widths.map((w) => `${url(w)} ${w}w`).join(', '),
      width: String(width),
      height: String(height),
      decoding: 'async',
    })
    if (!img.attr('fetchpriority')) img.attr('loading', 'lazy')
  }

  const layout = await readFile(path.join(SRC, 'layout.html'), 'utf8')
  const templates = {}
  for (const name of [...PAGES.map((page) => page.id), 'tour']) {
    templates[name] = await readFile(path.join(SRC, 'pages', `${name}.html`), 'utf8')
  }

  const pathOf = (id, lang) => {
    const route = ROUTES.find((candidate) => candidate.id === id)
    if (!route) throw new Error(`Unknown route "${id}"`)
    return route.path[lang]
  }

  // Fragments use data-i18n like the page files, so the same pass fills them.

  const tourCards = (tours, heading, priority) =>
    tours
      .map(
        (tour, index) => `<article class="tour-card" id="tour-${tour.id}">
          <img src="images/${tour.image}.jpg" data-i18n-alt="tour.${tour.key}.alt" sizes="(min-width: 960px) 630px, (min-width: 640px) 50vw, 100vw"${priority && index === 0 ? ' fetchpriority="high"' : ''}>
          <${heading} data-i18n="tour.${tour.key}.title"></${heading}>
          <p data-i18n="tour.${tour.key}.text"></p>
          <a data-route="tour-${tour.id}"><span data-i18n="tour.cta"></span><span class="sr-only">: <span data-i18n="tour.${tour.key}.title"></span></span></a>
        </article>`,
      )
      .join('\n')

  // By number of photos in the row; see .photo-row in site.css.
  const photoSizes = {1: '(min-width: 1280px) 1280px, 100vw', 2: '50vw', many: '(min-width: 960px) 310px, 50vw'}

  const photo = ([slot, key, keep], sizes) =>
    `<figure><img src="images/${slot}.jpg" data-i18n-alt="${key}" sizes="${sizes}"${keep ? ` class="keep-${keep}"` : ''}><figcaption aria-hidden="true" data-i18n="${key}"></figcaption></figure>`

  const trust = () =>
    `<dl class="trust" data-i18n-aria-label="trust.aria">${[1, 2, 3, 4]
      .map((n) => `<div><dt data-i18n="trust.${n}.label"></dt><dd data-i18n="trust.${n}.figure"></dd></div>`)
      .join('')}</dl>`

  const feedback = (lang, heading, limit) => {
    const cards = reviews.slice(0, limit).map((review) => {
      const rating = Math.min(5, Math.max(1, Math.round(Number(review.rating)) || 5))
      // Fall back across languages: an untranslated review still shows its text,
      // marked with the language it is actually in.
      const other = lang === 'de' ? 'en' : 'de'
      const own = lang === 'de' ? review.quoteDe : review.quoteEn
      const translated = lang === 'de' ? review.quoteEn : review.quoteDe
      const text = bareQuote(own || translated || review.quoteOriginal)
      const textLang = own ? lang : translated ? other : review.language || lang
      return `<figure class="quote">
          <div class="stars" role="img" aria-label="${rating}/5">${'★'.repeat(rating)}${'☆'.repeat(5 - rating)}</div>
          <blockquote${textLang === lang ? '' : ` lang="${textLang}"`}>${QUOTES[textLang][0]}${escapeHtml(text)}${QUOTES[textLang][1]}</blockquote>
          <figcaption>${escapeHtml(review.author)}${review.city ? `, ${escapeHtml(review.city)}` : ''}</figcaption>
        </figure>`
    })
    // No approved review is a legitimate state, not a build failure.
    return `<div class="video">
        <video controls playsinline preload="none" poster="images/video-gast-poster.jpg" data-i18n-aria-label="reviews.videoAria">
          <source src="/video-gast.mp4" type="video/mp4">
          <p data-i18n="reviews.videoFallback"></p>
        </video>
        <div><${heading} data-i18n="reviews.videoTitle"></${heading}><p data-i18n="reviews.videoText"></p></div>
      </div>
      ${cards.length ? `<div class="quotes">${cards.join('\n')}</div>` : ''}`
  }

  const enquiryBand = (route) => `<div class="wrap">
      <div><h2 data-i18n="enquiry.title"></h2><p data-i18n="enquiry.lede"></p></div>
      <a class="btn btn-large" data-enquire data-i18n="${route.tour ? 'tour.enquire' : 'hero.cta'}"></a>
    </div>`

  const renderPage = (route, lang) => {
    const t = (key) => {
      const value = dictionaries[lang][key]
      if (value === undefined) throw new Error(`Unknown key "${key}" on page "${route.id}"`)
      usedKeys.add(key)
      return value
    }
    const {tour} = route

    let body = templates[tour ? 'tour' : route.id]
    if (tour) body = body.replaceAll('{tour}', tour.key).replaceAll('{image}', tour.image)

    const $ = cheerio.load(layout)
    $('main').html(body)

    const crumbs = [
      {label: t('nav.start'), path: pathOf('home', lang)},
      ...(tour ? [{label: t('nav.journeys'), path: pathOf('journeys', lang)}] : []),
      {label: t(tour ? `tour.${tour.key}.title` : route.nav), path: route.path[lang]},
    ]

    const slots = {
      breadcrumb: () =>
        `<nav class="breadcrumb" data-i18n-aria-label="nav.breadcrumb"><ol>${crumbs
          .map((crumb, index) =>
            index === crumbs.length - 1
              ? `<li aria-current="page">${escapeHtml(crumb.label)}</li>`
              : `<li><a href="${crumb.path}">${escapeHtml(crumb.label)}</a></li>`,
          )
          .join('')}</ol></nav>`,
      tours: (slot) => tourCards(TOURS, slot.attr('data-heading'), slot.attr('data-priority') !== undefined),
      'other-tours': (slot) => {
        const at = TOURS.indexOf(tour)
        const next = [1, 2, 3].map((step) => TOURS[(at + step) % TOURS.length])
        return tourCards(next, slot.attr('data-heading'), false)
      },
      'tour-photos': () => tour.photos.map((entry) => photo(entry, photoSizes[tour.photos.length] ?? photoSizes.many)).join(''),
      gallery: () => GALLERY.map((entry) => photo(entry, '(min-width: 900px) 420px, 50vw')).join('\n'),
      trust,
      feedback: (slot) => feedback(lang, slot.attr('data-heading'), Number(slot.attr('data-limit')) || Infinity),
      'enquiry-band': () => enquiryBand(route),
      destinations: () =>
        `<option value="" data-i18n="form.destinationOpen"></option>${TOURS.map(
          (entry) => `<option data-tour="${entry.id}" value="${escapeHtml(t(`tour.${entry.key}.title`))}" data-i18n="tour.${entry.key}.title"></option>`,
        ).join('')}`,
    }

    if (tour && !tour.photos.length) $('[data-tour-photos]').remove()
    $('[data-slot]').each((_, element) => {
      const slot = $(element)
      slot.html(slots[slot.attr('data-slot')](slot))
      for (const name of ['data-slot', 'data-heading', 'data-limit', 'data-priority']) slot.removeAttr(name)
    })
    $('[data-tour-photos]').removeAttr('data-tour-photos')

    $('[data-i18n]').each((_, element) => {
      const node = $(element)
      node.text(t(node.attr('data-i18n'))).removeAttr('data-i18n')
    })
    for (const [source, target] of I18N_ATTRIBUTES) {
      $(`[${source}]`).each((_, element) => {
        const node = $(element)
        node.attr(target, t(node.attr(source))).removeAttr(source)
      })
    }

    // Links
    $('[data-route]').each((_, element) => {
      const link = $(element)
      const id = link.attr('data-route')
      link.attr('href', pathOf(id, lang)).removeAttr('data-route')
      if (link.closest('.nav-panel').length) {
        if (id === route.id) link.attr('aria-current', 'page')
        else if (tour && id === 'journeys') link.attr('aria-current', 'true')
      }
    })
    const contact = pathOf('contact', lang)
    $('[data-enquire]').attr('href', tour ? `${contact}?tour=${tour.id}#anfrage` : contact).removeAttr('data-enquire')
    $('[data-legal]').each((_, element) => {
      const link = $(element)
      link.attr('href', `${lang === 'de' ? '' : '/en'}/${link.attr('data-legal')}`).removeAttr('data-legal')
    })
    $('[data-language]').each((_, element) => {
      const link = $(element)
      const target = link.attr('data-language')
      link.attr('href', route.path[target])
      if (target === lang) link.attr('aria-current', 'true')
    })

    // Images
    $('img[src^="images/"]').each((_, element) => applyImage($(element)))
    $('video[poster^="images/"]').each((_, element) => {
      const video = $(element)
      const {width, height, url} = imageFor('video-gast-poster')
      video.attr({poster: url(Math.min(width, 604)), width: String(width), height: String(height)})
    })

    // Head
    const title = t(route.title) + (tour ? ' | Indivoya Tours' : '')
    const description = tour
      ? `${t(`tour.${tour.key}.text`)} ${t('tour.bestLabel')}: ${t(`tour.${tour.key}.best`)}.`
      : t(route.description)
    const canonical = SITE_URL + route.path[lang]
    const share = imageFor(tour ? tour.image : route.share).url(1200)

    $('html').attr('lang', lang)
    $('title').text(title)
    $('meta[name="description"]').attr('content', description)

    const meta = [
      ['og:title', title],
      ['og:description', route.ogDescription ? t(route.ogDescription) : description],
      ['og:url', canonical],
      ['og:image', share],
      ['og:locale', OG_LOCALE[lang]],
      ['og:locale:alternate', OG_LOCALE[lang === 'de' ? 'en' : 'de']],
    ].map(([property, value]) => `  <meta property="${property}" content="${escapeHtml(value)}">`)
    const links = [
      `  <link rel="canonical" href="${canonical}">`,
      ...LANGUAGES.map((code) => `  <link rel="alternate" hreflang="${code}" href="${SITE_URL}${route.path[code]}">`),
      `  <link rel="alternate" hreflang="x-default" href="${SITE_URL}${route.path.de}">`,
    ]
    const breadcrumbs =
      route.id === 'home'
        ? []
        : [
            `  <script type="application/ld+json">${jsonForScript({
              '@context': 'https://schema.org',
              '@type': 'BreadcrumbList',
              itemListElement: crumbs.map((crumb, index) => ({
                '@type': 'ListItem',
                position: index + 1,
                name: crumb.label,
                item: SITE_URL + crumb.path,
              })),
            })}</script>`,
          ]
    $('head').append([...links, ...meta, ...breadcrumbs, ''].join('\n'))

    return $.html().replace(/<!--[\s\S]*?-->\s*/g, '')
  }

  // The legal files carry both languages in one document so they are reviewed
  // together. Published, each language is its own page.
  const renderLegal = (source, file, lang) => {
    const $ = cheerio.load(source.replace(/^\uFEFF/, ''))
    const other = lang === 'de' ? 'en' : 'de'
    const prefix = lang === 'de' ? '' : '/en'

    $(`[data-lang-block="${other}"]`).remove()
    $('[data-lang-block]').removeAttr('data-lang-block')
    $('html').attr('lang', lang)
    const [heading, brand] = $('title').text().split(' – ')
    $('title').text(`${heading.split(' · ')[lang === 'de' ? 0 : 1]} – ${brand}`)
    const [backDe, backEn] = $('footer.bar a').text().replace('← ', '').split(' · ')
    $('footer.bar a').text(`← ${lang === 'de' ? backDe : backEn}`)

    $('a[href^="/"]').each((_, element) => {
      const link = $(element)
      link.attr('href', prefix + link.attr('href'))
    })
    $('.lang-switch').html(
      LANGUAGES.map(
        (code) =>
          `<a href="${code === 'de' ? '' : '/en'}/${file}" hreflang="${code}" lang="${code}"${code === lang ? ' aria-current="true"' : ''}>${code.toUpperCase()}</a>`,
      ).join(' '),
    )
    return $.html()
  }

  // Render everything before touching dist, so a failed build leaves the last
  // good output in place.
  const output = new Map()
  for (const route of ROUTES) {
    for (const lang of LANGUAGES) output.set(`${route.path[lang].slice(1)}index.html`, renderPage(route, lang))
  }

  let placeholders = 0
  for (const file of LEGAL) {
    const source = await readFile(path.join(SRC, file), 'utf8')
    placeholders += (source.match(PLACEHOLDER) ?? []).length
    for (const lang of LANGUAGES) output.set(lang === 'de' ? file : `en/${file}`, renderLegal(source, file, lang))
  }

  const today = new Date().toISOString().slice(0, 10)
  const sitemapEntry = (route, lang) =>
    `  <url>\n    <loc>${SITE_URL}${route.path[lang]}</loc>\n    <lastmod>${today}</lastmod>\n` +
    [...LANGUAGES.map((code) => [code, route.path[code]]), ['x-default', route.path.de]]
      .map(([code, href]) => `    <xhtml:link rel="alternate" hreflang="${code}" href="${SITE_URL}${href}"/>\n`)
      .join('') +
    '  </url>\n'
  output.set(
    'sitemap.xml',
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
      ROUTES.flatMap((route) => LANGUAGES.map((lang) => sitemapEntry(route, lang))).join('') +
      '</urlset>\n',
  )
  output.set('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`)

  await rm(DIST, {recursive: true, force: true})
  for (const [name, contents] of output) {
    const target = path.join(DIST, name)
    await mkdir(path.dirname(target), {recursive: true})
    await writeFile(target, contents, 'utf8')
  }
  for (const [source, published] of STATIC_FILES) {
    await cp(path.join(root, source), path.join(DIST, published), {recursive: true})
  }

  console.log(`✓ dist/ — ${ROUTES.length} pages × ${LANGUAGES.length} languages, plus ${LEGAL.length} legal pages in each`)
  console.log(`  ${Object.keys(dictionaries.de).length} keys · ${images.length} images · ${reviews.length} approved review(s)`)
  console.log(`  canonical URLs, hreflang and sitemap for ${SITE_URL}`)

  const unused = Object.keys(dictionaries.de).filter((key) => !usedKeys.has(key))
  if (unused.length) console.log(`\n⚠ ${unused.length} key(s) no page uses: ${unused.join(', ')}`)
  if (missing.length) {
    console.log(`\n⚠ ${missing.length} key(s) not in Sanity yet, using the text from src/translations.mjs.`)
    console.log('  Run npm run migrate to make them editable in the Studio.')
  }
  if (placeholders) {
    console.log(`\n⚠ ${placeholders} unfilled placeholder(s) in the legal pages — do not launch with these.`)
  }
}

run().catch((error) => {
  console.error(`✗ ${error.message}`)
  process.exit(1)
})
