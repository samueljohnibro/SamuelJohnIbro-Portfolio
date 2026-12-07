import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PORTFOLIO,
  sortProjectsByStatusAndTimeline,
} from '../src/data/defaultPortfolio.js'
import {
  DEFAULT_CARD_OG_IMAGE_PATH,
  DEFAULT_PORTRAIT_OG_IMAGE_PATH,
  applyLargeCardPreviewVariant,
  buildBingSiteAuthXml,
  buildJsonLdGraph,
  buildLlmsTxt,
  buildOembedPayload,
  buildRobotsTxt,
  buildSitemapXml,
  buildSocialPreviewHtml,
  isLargeCardOnlyBot,
  isSocialPreviewBot,
  resolveFallbackHostRedirectUrl,
  resolveRouteSeoMetadata,
  resolveSeoMetadata,
} from '../src/seo/portfolioSeo.js'

describe('portfolio social preview & SEO metadata', () => {
  it('defaults ogImageUrl to the square portrait JPEG even when legacy card path is stored', () => {
    const legacyPortfolio = {
      ...DEFAULT_PORTFOLIO,
      site: {
        ...DEFAULT_PORTFOLIO.site,
        seo: {
          ...DEFAULT_PORTFOLIO.site.seo,
          ogImage: DEFAULT_CARD_OG_IMAGE_PATH,
        },
      },
    }

    const meta = resolveSeoMetadata(legacyPortfolio, 'https://sji.sjip.workers.dev')
    expect(meta.ogImageUrl).toBe(
      `https://sji.sjip.workers.dev${DEFAULT_PORTRAIT_OG_IMAGE_PATH}`
    )
    expect(meta.ogImageType).toBe('image/jpeg')
    expect(meta.ogImageWidth).toBe('600')
    expect(meta.ogImageHeight).toBe('600')
    expect(meta.twitterCard).toBe('summary')
    expect(meta.cardOgImageUrl).toBe(
      `https://sji.sjip.workers.dev${DEFAULT_CARD_OG_IMAGE_PATH}`
    )
  })

  it('honors a genuinely custom uploaded ogImage path', () => {
    const customPortfolio = {
      ...DEFAULT_PORTFOLIO,
      site: {
        ...DEFAULT_PORTFOLIO.site,
        seo: {
          ...DEFAULT_PORTFOLIO.site.seo,
          ogImage: '/media/abc123/custom-banner.png',
        },
      },
    }

    const meta = resolveSeoMetadata(customPortfolio, 'https://sji.sjip.workers.dev')
    expect(meta.ogImageUrl).toBe(
      'https://sji.sjip.workers.dev/media/abc123/custom-banner.png'
    )
    expect(meta.ogImageType).toBe('image/png')
  })

  it('reserves the large 1200x630 business card strictly for LinkedInBot', () => {
    expect(isLargeCardOnlyBot('LinkedInBot/1.0 (compatible; Mozilla/5.0)')).toBe(true)

    const nonCardUAs = [
      'WhatsApp/2.24.16.76 A',
      'TelegramBot (like TwitterBot)',
      'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0',
      'Twitterbot/1.0',
      'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
      'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    ]
    for (const ua of nonCardUAs) {
      expect(isLargeCardOnlyBot(ua)).toBe(false)
    }

    const baseMeta = resolveSeoMetadata(DEFAULT_PORTFOLIO, 'https://sji.sjip.workers.dev')
    const cardMeta = applyLargeCardPreviewVariant(baseMeta, 'https://sji.sjip.workers.dev')
    expect(cardMeta.ogImageUrl).toBe(
      `https://sji.sjip.workers.dev${DEFAULT_CARD_OG_IMAGE_PATH}`
    )
    expect(cardMeta.ogImageWidth).toBe('1200')
    expect(cardMeta.ogImageHeight).toBe('630')
    expect(cardMeta.twitterCard).toBe('summary_large_image')
  })

  it('detects social preview bots without matching search engines or browsers', () => {
    const previewBots = [
      'WhatsApp/2.23.20.0',
      'TelegramBot (like TwitterBot)',
      'facebookexternalhit/1.1',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) facebookexternalhit/1.1 Facebot Twitterbot/1.0',
      'Instagram 317.0.0.29.109',
      'Twitterbot/1.0',
      'LinkedInBot/1.0',
      'Slackbot-LinkExpanding 1.0',
      'Discordbot/2.0',
      'Signal/6.0',
      'Viber/18.0',
    ]
    for (const ua of previewBots) {
      expect(isSocialPreviewBot(ua)).toBe(true)
    }

    const nonSocialUAs = [
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
      'DuckDuckBot/1.0',
      'YandexBot/3.0',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    ]
    for (const ua of nonSocialUAs) {
      expect(isSocialPreviewBot(ua)).toBe(false)
    }
  })

  it('builds a compact social preview HTML document with exact share URL and portrait image', () => {
    const meta = resolveSeoMetadata(DEFAULT_PORTFOLIO, 'https://sji.sjip.workers.dev')
    const html = buildSocialPreviewHtml(meta, {
      requestUrl: 'https://sji.sjip.workers.dev/?reviewTarget=project-mwnmzy74-zrw3k#reviews',
      updatedAt: '2026-12-06T00:00:00Z',
    })

    expect(html.length).toBeLessThan(4096)
    expect(html).toContain(`<title>${meta.title.replace('&', '&amp;')}</title>`)
    expect(html).toContain(`<meta property="og:title" content="${meta.title.replace('&', '&amp;')}" />`)
    expect(html).toContain(`<meta property="og:description" content="${meta.description.replace('&', '&amp;')}" />`)
    expect(html).toContain(
      '<meta property="og:image" content="https://sji.sjip.workers.dev/assets/samuel-portrait-og.jpg" />'
    )
    expect(html).toContain('<meta name="twitter:card" content="summary" />')
    expect(html).toContain(
      '<meta property="og:url" content="https://sji.sjip.workers.dev/?reviewTarget=project-mwnmzy74-zrw3k" />'
    )
    expect(html).toContain('<link rel="canonical" href="https://sji.sjip.workers.dev/" />')
  })

  it('outputs portrait thumbnail metadata in oEmbed payload', () => {
    const payload = buildOembedPayload(DEFAULT_PORTFOLIO, 'https://sji.sjip.workers.dev')
    expect(payload.thumbnail_url).toBe(
      'https://sji.sjip.workers.dev/assets/samuel-portrait-og.jpg'
    )
    expect(payload.thumbnail_width).toBe(600)
    expect(payload.thumbnail_height).toBe(600)
  })

  it('positions DF1 as project 01 with frame-safe preview and indexes it in SEO outputs', () => {
    const sorted = sortProjectsByStatusAndTimeline(DEFAULT_PORTFOLIO.projects)
    expect(sorted[0].id).toBe('df1')
    expect(sorted[0].number).toBe('01')
    expect(sorted[0].liveUrl).toBe('https://df1.sjip.workers.dev/')
    expect(sorted[0].previewImage).toBe('/assets/df1-preview.jpg')

    const graph = buildJsonLdGraph(DEFAULT_PORTFOLIO, 'https://sji.sjip.workers.dev')
    const projectsNode = graph['@graph'].find((n) => n['@id']?.endsWith('/#projects'))
    expect(projectsNode.itemListElement[0].item.name).toBe('DF1')
    expect(projectsNode.itemListElement[0].item.url).toBe('https://df1.sjip.workers.dev/')

    const sitemap = buildSitemapXml(DEFAULT_PORTFOLIO, 'https://sji.sjip.workers.dev')
    expect(sitemap).toContain('/assets/df1-logo.png')
    expect(sitemap).toContain('/assets/df1-preview.jpg')

    const llms = buildLlmsTxt(DEFAULT_PORTFOLIO, 'https://sji.sjip.workers.dev')
    expect(llms).toContain('### DF1 (LIVE)')
    expect(llms).toContain('https://df1.sjip.workers.dev/')
  })

  it('produces RFC 9309 compliant robots.txt rules across every User-agent group', () => {
    const robots = buildRobotsTxt('https://sji.sjip.workers.dev')
    const blocks = robots.split(/\r?\n\r?\n/).filter((b) => b.includes('User-agent:'))
    expect(blocks.length).toBeGreaterThanOrEqual(11)
    for (const block of blocks) {
      expect(block).toContain('Disallow: /api/')
      expect(block).toContain('Disallow: /admin')
      expect(block).toContain('Disallow: /orders/')
    }
    expect(robots).toContain('Sitemap: https://sji.sjip.workers.dev/sitemap.xml')
  })

  it('emits Schema.org-valid Person Occupation/OrganizationRole, ProfilePage, and zero /api/ images', () => {
    const sampleExperiences = [
      {
        id: 'exp-1',
        classification: 'current',
        title: 'Founder & Software Engineer',
        organization: 'chomkaTECH™',
        startDate: '2024-06',
        isCurrent: true,
        shortDescription: 'Founder of chomkaTECH™.',
        skills: ['TypeScript'],
      },
      {
        id: 'exp-2',
        classification: 'past',
        title: 'Cloud Computing Trainer',
        organization: 'Management Edge LTD',
        startDate: '2024-04',
        endDate: '2024-08',
        isCurrent: false,
        shortDescription: 'Delivered AWS training.',
        skills: ['AWS'],
      },
    ]

    const graph = buildJsonLdGraph(
      DEFAULT_PORTFOLIO,
      'https://sji.sjip.workers.dev',
      '2026-12-07T00:00:00Z',
      null,
      [],
      sampleExperiences
    )

    const person = graph['@graph'].find((n) => n['@id'] === 'https://sji.sjip.workers.dev/#person')
    expect(person.image[0]).toBe('https://sji.sjip.workers.dev/assets/samuel-profile.webp')
    expect(person.hasOccupation.every((o) => o['@type'] === 'Occupation' && !o.memberOf)).toBe(true)
    expect(Array.isArray(person.worksFor)).toBe(true)
    expect(person.worksFor[0]).toEqual({ '@id': 'https://sji.sjip.workers.dev/#organization' })
    expect(person.worksFor[1]['@type']).toBe('OrganizationRole')
    expect(person.worksFor[1].worksFor.name).toBe('Management Edge LTD')

    const webpage = graph['@graph'].find((n) => n['@id'] === 'https://sji.sjip.workers.dev/#webpage')
    expect(webpage['@type']).toBe('ProfilePage')
    expect(webpage.dateCreated).toBe('2024-06-01T00:00:00Z')
    expect(webpage.mainEntity).toEqual({ '@id': 'https://sji.sjip.workers.dev/#person' })

    const serialized = JSON.stringify(graph)
    expect(serialized).not.toContain('/api/favicon')
  })

  it('builds route-specific JSON-LD graphs for services and credentials pages', () => {
    const sampleService = {
      id: 'svc-1',
      slug: 'cloud-architecture',
      title: 'Cloud Architecture Audit',
      tagline: 'Edge & AWS review',
      shortDescription: 'Full audit of cloud infrastructure.',
      categoryName: 'Cloud & Infrastructure',
      priceVisible: true,
      basePriceMinor: 50000,
      currency: 'USD',
      availabilityStatus: 'available',
      updatedAt: '2026-12-07T00:00:00Z',
    }
    const sampleCred = {
      id: 'cred-1',
      slug: 'aws-certified-cloud-practitioner',
      officialTitle: 'AWS Certified Cloud Practitioner',
      publicTitle: 'AWS Certified Cloud Practitioner',
      credentialTypeLabel: 'Professional Certification',
      issuingOrganization: 'Amazon Web Services',
      issueDate: '2024-05-01',
      shortDescription: 'Foundational AWS certification.',
      skills: ['AWS', 'Cloud Security'],
      attachment: { type: 'image', src: '/media/aws-cert.png' },
      documentVisibility: 'public_preview',
      updatedAt: '2026-12-07T00:00:00Z',
    }

    const servicesGraph = buildJsonLdGraph(
      DEFAULT_PORTFOLIO,
      'https://sji.sjip.workers.dev',
      null,
      null,
      [],
      [],
      [sampleService],
      [sampleCred],
      { pathname: '/services' }
    )
    const svcIndexPage = servicesGraph['@graph'].find((n) => n['@type'] === 'CollectionPage')
    expect(svcIndexPage.url).toBe('https://sji.sjip.workers.dev/services')
    expect(
      servicesGraph['@graph'].find((n) => n['@type'] === 'BreadcrumbList').itemListElement
    ).toHaveLength(2)

    const svcDetailGraph = buildJsonLdGraph(
      DEFAULT_PORTFOLIO,
      'https://sji.sjip.workers.dev',
      null,
      null,
      [],
      [],
      [sampleService],
      [sampleCred],
      { pathname: '/services/cloud-architecture', service: sampleService }
    )
    const svcItemPage = svcDetailGraph['@graph'].find((n) => n['@type'] === 'ItemPage')
    expect(svcItemPage.mainEntity['@id']).toBe(
      'https://sji.sjip.workers.dev/services/cloud-architecture#service'
    )
    expect(
      svcDetailGraph['@graph'].find((n) => n['@type'] === 'BreadcrumbList').itemListElement
    ).toHaveLength(3)

    const credIndexGraph = buildJsonLdGraph(
      DEFAULT_PORTFOLIO,
      'https://sji.sjip.workers.dev',
      null,
      null,
      [],
      [],
      [sampleService],
      [sampleCred],
      { pathname: '/credentials' }
    )
    expect(
      credIndexGraph['@graph'].find((n) => n['@type'] === 'CollectionPage').mainEntity['@id']
    ).toBe('https://sji.sjip.workers.dev/#credentials')

    const credDetailGraph = buildJsonLdGraph(
      DEFAULT_PORTFOLIO,
      'https://sji.sjip.workers.dev',
      null,
      null,
      [],
      [],
      [sampleService],
      [sampleCred],
      {
        pathname: '/credentials/aws-certified-cloud-practitioner',
        credential: sampleCred,
      }
    )
    const credItemPage = credDetailGraph['@graph'].find((n) => n['@type'] === 'ItemPage')
    expect(credItemPage.mainEntity['@id']).toBe(
      'https://sji.sjip.workers.dev/credentials/aws-certified-cloud-practitioner#credential'
    )
    const credEntity = credDetailGraph['@graph'].find(
      (n) => n['@type'] === 'EducationalOccupationalCredential'
    )
    expect(credEntity.image).toBe('https://sji.sjip.workers.dev/media/aws-cert.png')
  })

  it('applies thin-page noindex guard and dynamic sitemap filtering', () => {
    const emptyServicesMeta = resolveRouteSeoMetadata(
      DEFAULT_PORTFOLIO,
      'https://sji.sjip.workers.dev',
      null,
      { pathname: '/services', publishedServicesCount: 0 }
    )
    expect(emptyServicesMeta.robots).toBe('noindex, follow')

    const populatedServicesMeta = resolveRouteSeoMetadata(
      DEFAULT_PORTFOLIO,
      'https://sji.sjip.workers.dev',
      null,
      { pathname: '/services', publishedServicesCount: 2 }
    )
    expect(populatedServicesMeta.robots).toContain('index, follow')

    const emptySitemap = buildSitemapXml(
      DEFAULT_PORTFOLIO,
      'https://sji.sjip.workers.dev',
      '2026-12-07T00:00:00Z',
      [],
      []
    )
    expect(emptySitemap).not.toContain('/services</loc>')
    expect(emptySitemap).not.toContain('/credentials</loc>')
    expect(emptySitemap).toContain('/assets/samuel-profile.webp</image:loc>')
    expect(emptySitemap).not.toContain('/api/')

    const populatedSitemap = buildSitemapXml(
      DEFAULT_PORTFOLIO,
      'https://sji.sjip.workers.dev',
      '2026-12-07T00:00:00Z',
      [{ slug: 'qa-audit', title: 'QA Audit', updatedAt: '2026-12-07T00:00:00Z' }],
      [
        {
          slug: 'aws-ccp',
          title: 'AWS CCP',
          attachment: { type: 'image', src: '/media/aws.png' },
          documentVisibility: 'public_preview',
          updatedAt: '2026-12-07T00:00:00Z',
        },
      ]
    )
    expect(populatedSitemap).toContain('<loc>https://sji.sjip.workers.dev/services</loc>')
    expect(populatedSitemap).toContain('<loc>https://sji.sjip.workers.dev/services/qa-audit</loc>')
    expect(populatedSitemap).toContain('<loc>https://sji.sjip.workers.dev/credentials</loc>')
    expect(populatedSitemap).toContain('<image:loc>https://sji.sjip.workers.dev/media/aws.png</image:loc>')
  })

  it('builds BingSiteAuth.xml only when a token is configured', () => {
    expect(buildBingSiteAuthXml('')).toBe('')
    const xml = buildBingSiteAuthXml('ABC123DEF456')
    expect(xml).toContain('<user>ABC123DEF456</user>')
    expect(xml).toContain('<users>')
  })

  it('resolves safe 301 fallback-host redirects while protecting admin, APIs, assets, and verification files', () => {
    expect(
      resolveFallbackHostRedirectUrl(
        'https://sji.sjip.workers.dev/',
        'https://samueljohnibro.is-a.dev'
      )
    ).toBe('https://samueljohnibro.is-a.dev/')

    expect(
      resolveFallbackHostRedirectUrl(
        'https://samueljohnibro.pages.dev/credentials/aws-ccp?ref=li',
        'https://samueljohnibro.is-a.dev/'
      )
    ).toBe('https://samueljohnibro.is-a.dev/credentials/aws-ccp?ref=li')

    expect(
      resolveFallbackHostRedirectUrl(
        'https://sji.sjip.workers.dev/',
        'https://samueljohnibro.pages.dev'
      )
    ).toBe('https://samueljohnibro.pages.dev/')

    // Same origin or empty canonical or local hosts or non-fallback domains must NOT redirect
    expect(resolveFallbackHostRedirectUrl('https://sji.sjip.workers.dev/', '')).toBe('')
    expect(
      resolveFallbackHostRedirectUrl(
        'https://samueljohnibro.is-a.dev/',
        'https://samueljohnibro.is-a.dev'
      )
    ).toBe('')
    expect(
      resolveFallbackHostRedirectUrl(
        'http://127.0.0.1:8787/',
        'https://samueljohnibro.is-a.dev'
      )
    ).toBe('')
    expect(
      resolveFallbackHostRedirectUrl(
        'http://localhost:8787/',
        'https://samueljohnibro.is-a.dev'
      )
    ).toBe('')
    expect(
      resolveFallbackHostRedirectUrl(
        'https://custom.samueljohnibro.dev/',
        'https://samueljohnibro.is-a.dev'
      )
    ).toBe('')

    // Admin, APIs, assets, media, orders, crawlers & verification endpoints must NEVER redirect
    const protectedPaths = [
      '/admin',
      '/admin/login',
      '/api/portfolio',
      '/assets/index.js',
      '/media/abc/img.png',
      '/orders/tok-123',
      '/robots.txt',
      '/sitemap.xml',
      '/llms.txt',
      '/oembed.json',
      '/google6aa11f3467599d2c.html',
      '/BingSiteAuth.xml',
      '/favicon.png',
    ]
    for (const p of protectedPaths) {
      expect(
        resolveFallbackHostRedirectUrl(
          `https://sji.sjip.workers.dev${p}`,
          'https://samueljohnibro.is-a.dev'
        )
      ).toBe('')
    }
  })
})
