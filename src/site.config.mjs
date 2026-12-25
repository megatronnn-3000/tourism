// The site map: which pages exist, where each language lives, and which photos
// belong to which journey. The build, the sitemap, the language switch and
// scripts/verify-build.mjs all read this file.
//
// Adding a page: add it here, create src/pages/<id>.html, add its strings to
// src/translations.mjs, and add its paths to the redirects in vercel.json.

export const LANGUAGES = ['de', 'en']

// The apex domain redirects to www, so canonicals must use www. SITE_URL
// overrides this if the domain ever changes.
export const DEFAULT_SITE_URL = 'https://www.indivoyatours.com'

export const PAGES = [
  {id: 'home', nav: 'nav.start', title: 'meta.title', description: 'meta.description', ogDescription: 'meta.ogDescription', share: 'hero-taj', path: {de: '/', en: '/en/'}},
  {id: 'journeys', nav: 'nav.journeys', title: 'meta.journeys.title', description: 'meta.journeys.description', share: 'golden-triangle-taj', path: {de: '/reisen/', en: '/en/journeys/'}},
  {id: 'wellness', nav: 'nav.wellness', title: 'meta.wellness.title', description: 'meta.wellness.description', share: 'rishikesh-shiva', path: {de: '/wellness/', en: '/en/wellness/'}},
  {id: 'about', nav: 'nav.about', title: 'meta.about.title', description: 'meta.about.description', share: 'govind', path: {de: '/ueber-uns/', en: '/en/about/'}},
  {id: 'info', nav: 'nav.info', title: 'meta.info.title', description: 'meta.info.description', share: 'hero-taj', path: {de: '/reiseinfos/', en: '/en/travel-info/'}},
  {id: 'gallery', nav: 'nav.gallery', title: 'meta.gallery.title', description: 'meta.gallery.description', share: 'gallery/taj-haupttor', path: {de: '/galerie/', en: '/en/gallery/'}},
  {id: 'reviews', nav: 'nav.reviews', title: 'meta.reviews.title', description: 'meta.reviews.description', share: 'gallery/govind-gast-taj', path: {de: '/bewertungen/', en: '/en/reviews/'}},
  {id: 'contact', nav: 'nav.contact', title: 'meta.contact.title', description: 'meta.contact.description', share: 'hero-camel', path: {de: '/kontakt/', en: '/en/contact/'}},
]

// `key` is the prefix in the dictionary (tour.<key>.*). `id` is the value of
// ?tour= on the contact page and the old homepage anchor (#tour-<id>), so it
// must not change. Photos are [image slot, dictionary key of its description,
// which edge to keep when cropping]. Some gallery files have an English slogan
// set into the picture; the crop edge is what keeps it off these pages.
export const TOURS = [
  {
    id: 'golden-triangle', key: 'goldenTriangle', slug: {de: 'golden-triangle', en: 'golden-triangle'}, image: 'golden-triangle-taj',
    photos: [['gallery/taj-haupttor', 'gallery.tajGate'], ['gallery/hawa-mahal', 'gallery.hawaMahal'], ['gallery/india-gate', 'gallery.indiaGate'], ['gallery/qutub-minar', 'gallery.qutub', 'top']],
  },
  {
    id: 'rajasthan', key: 'rajasthan', slug: {de: 'rajasthan', en: 'rajasthan'}, image: 'jaisalmer-fort',
    photos: [['hero-camel', 'hero.alt'], ['gallery/jaisalmer-gasse', 'gallery.jaisalmerLane'], ['gallery/rajasthani-portrait', 'gallery.rajasthani'], ['gallery/amber-fort-lichtshow', 'gallery.amberShow']],
  },
  {
    id: 'ranthambore', key: 'ranthambore', slug: {de: 'ranthambore', en: 'ranthambore'}, image: 'ranthambore-tiger',
    photos: [['gallery/tiger-ranthambore', 'gallery.tiger']],
  },
  // REAL PHOTO TODO: Kerala, Ladakh and Varanasi have one photograph each. The
  // photo section appears on their pages as soon as `photos` lists something.
  {id: 'kerala', key: 'kerala', slug: {de: 'kerala', en: 'kerala'}, image: 'kerala', photos: []},
  {id: 'ladakh', key: 'ladakh', slug: {de: 'ladakh', en: 'ladakh'}, image: 'ladakh', photos: []},
  {id: 'varanasi', key: 'varanasi', slug: {de: 'varanasi', en: 'varanasi'}, image: 'varanasi', photos: []},
  {
    id: 'south-india', key: 'southIndia', slug: {de: 'suedindien', en: 'south-india'}, image: 'tour-suedindien',
    photos: [['gallery/gopuram-detail', 'gallery.gopuram', 'bottom'], ['gallery/darasuram-tempel', 'gallery.darasuram', 'top']],
  },
]

export const GALLERY = [
  ['govind-gast-taj', 'govindGuest'], ['amber-fort-nacht', 'amber'], ['taj-mahal', 'taj'], ['gopuram-detail', 'gopuram'],
  ['gwalior-fort', 'gwalior'], ['darasuram-tempel', 'darasuram'], ['khajuraho', 'khajuraho'], ['srirangam', 'srirangam'],
  ['shiva-wandbild', 'shiva'], ['mahabalipuram', 'mahabalipuram'], ['qutub-minar', 'qutub'], ['hawa-mahal', 'hawaMahal'],
  ['goldener-tempel', 'goldenTemple'], ['taj-haupttor', 'tajGate'], ['jaisalmer-gasse', 'jaisalmerLane'], ['tiger-ranthambore', 'tiger'],
  ['rajasthani-portrait', 'rajasthani'], ['fatehpur-sikri', 'fatehpur'], ['amber-fort-lichtshow', 'amberShow'], ['india-gate', 'indiaGate'],
].map(([file, key]) => [`gallery/${file}`, `gallery.${key}`])

// Established URLs with a file extension. English gets its own copy under /en/.
export const LEGAL = ['legal-notice.html', 'privacy.html', 'terms.html']

// Every page including the journeys, in sitemap order.
export const ROUTES = [
  ...PAGES,
  ...TOURS.map((tour) => ({
    id: `tour-${tour.id}`,
    tour,
    title: `tour.${tour.key}.heading`,
    path: {de: `/reisen/${tour.slug.de}/`, en: `/en/journeys/${tour.slug.en}/`},
  })),
]
