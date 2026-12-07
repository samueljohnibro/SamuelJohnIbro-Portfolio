import {
  buildJsonLdGraph,
  resolveCanonicalOrigin,
  resolveRouteSeoMetadata,
} from './portfolioSeo.js'

function upsertHeadMeta(selector, createAttrName, createAttrValue, content) {
  if (typeof document === 'undefined') return
  const existing = document.querySelector(selector)
  if (!content) return
  if (existing) {
    existing.setAttribute('content', content)
    return
  }
  const el = document.createElement('meta')
  el.setAttribute(createAttrName, createAttrValue)
  el.setAttribute('content', content)
  document.head.appendChild(el)
}

function removeHeadMetaIfEmpty(selector, value) {
  if (typeof document === 'undefined' || value) return
  document.querySelector(selector)?.remove()
}

export function syncDocumentSeo({
  portfolio,
  pathname = '/',
  reviews = [],
  experiences = [],
  services = [],
  credentials = [],
  service = null,
  credential = null,
} = {}) {
  if (typeof document === 'undefined') return

  const origin = resolveCanonicalOrigin(
    portfolio,
    typeof window !== 'undefined' ? window.location.href : ''
  )
  const seoMeta = resolveRouteSeoMetadata(portfolio, origin, null, {
    pathname,
    service,
    credential,
    publishedServicesCount: Array.isArray(services) ? services.length : null,
    publishedCredentialsCount: Array.isArray(credentials)
      ? credentials.length
      : null,
    experiences,
    services,
    credentials,
  })

  document.title = seoMeta.title

  upsertHeadMeta('meta[name="description"]', 'name', 'description', seoMeta.description)
  upsertHeadMeta('meta[name="keywords"]', 'name', 'keywords', seoMeta.keywordsContent)
  upsertHeadMeta('meta[name="author"]', 'name', 'author', seoMeta.author)
  upsertHeadMeta('meta[name="robots"]', 'name', 'robots', seoMeta.robots)

  let canonicalLink = document.querySelector('link[rel="canonical"]')
  if (!canonicalLink && seoMeta.canonicalUrl) {
    canonicalLink = document.createElement('link')
    canonicalLink.setAttribute('rel', 'canonical')
    document.head.appendChild(canonicalLink)
  }
  if (canonicalLink && seoMeta.canonicalUrl) {
    canonicalLink.setAttribute('href', seoMeta.canonicalUrl)
  }

  upsertHeadMeta('meta[property="og:url"]', 'property', 'og:url', seoMeta.canonicalUrl)
  upsertHeadMeta('meta[property="og:title"]', 'property', 'og:title', seoMeta.title)
  upsertHeadMeta(
    'meta[property="og:description"]',
    'property',
    'og:description',
    seoMeta.description
  )
  upsertHeadMeta(
    'meta[property="og:site_name"]',
    'property',
    'og:site_name',
    seoMeta.siteName
  )
  upsertHeadMeta('meta[name="image"]', 'name', 'image', seoMeta.ogImageUrl)
  upsertHeadMeta('meta[property="og:image"]', 'property', 'og:image', seoMeta.ogImageUrl)
  upsertHeadMeta(
    'meta[property="og:image:secure_url"]',
    'property',
    'og:image:secure_url',
    seoMeta.ogImageUrl
  )
  upsertHeadMeta(
    'meta[property="og:image:type"]',
    'property',
    'og:image:type',
    seoMeta.ogImageType
  )
  upsertHeadMeta(
    'meta[property="og:image:width"]',
    'property',
    'og:image:width',
    seoMeta.ogImageWidth
  )
  removeHeadMetaIfEmpty('meta[property="og:image:width"]', seoMeta.ogImageWidth)
  upsertHeadMeta(
    'meta[property="og:image:height"]',
    'property',
    'og:image:height',
    seoMeta.ogImageHeight
  )
  removeHeadMetaIfEmpty('meta[property="og:image:height"]', seoMeta.ogImageHeight)
  upsertHeadMeta(
    'meta[property="og:image:alt"]',
    'property',
    'og:image:alt',
    seoMeta.ogImageAlt
  )

  upsertHeadMeta('meta[name="twitter:card"]', 'name', 'twitter:card', seoMeta.twitterCard)
  upsertHeadMeta('meta[name="twitter:url"]', 'name', 'twitter:url', seoMeta.canonicalUrl)
  upsertHeadMeta('meta[name="twitter:title"]', 'name', 'twitter:title', seoMeta.title)
  upsertHeadMeta(
    'meta[name="twitter:description"]',
    'name',
    'twitter:description',
    seoMeta.description
  )
  upsertHeadMeta(
    'meta[name="twitter:image"]',
    'name',
    'twitter:image',
    seoMeta.ogImageUrl
  )
  upsertHeadMeta(
    'meta[name="twitter:image:alt"]',
    'name',
    'twitter:image:alt',
    seoMeta.ogImageAlt
  )

  const oembedLink = document.querySelector(
    'link[rel="alternate"][type="application/json+oembed"]'
  )
  if (oembedLink) {
    oembedLink.setAttribute('href', seoMeta.oembedUrl)
    oembedLink.setAttribute('title', seoMeta.title)
  }

  let ldScript = document.getElementById('sji-structured-data')
  if (!ldScript) {
    ldScript = document.createElement('script')
    ldScript.id = 'sji-structured-data'
    ldScript.type = 'application/ld+json'
    document.head.appendChild(ldScript)
  }
  ldScript.textContent = JSON.stringify(
    buildJsonLdGraph(
      portfolio,
      origin,
      null,
      null,
      reviews,
      experiences,
      services,
      credentials,
      { pathname, service, credential }
    )
  )
}
