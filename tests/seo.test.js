import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PORTFOLIO,
  sortProjectsByStatusAndTimeline,
} from '../src/data/defaultPortfolio.js'
import {
  DEFAULT_CARD_OG_IMAGE_PATH,
  DEFAULT_PORTRAIT_OG_IMAGE_PATH,
  applyLargeCardPreviewVariant,
  buildJsonLdGraph,
  buildLlmsTxt,
  buildOembedPayload,
  buildSitemapXml,
  buildSocialPreviewHtml,
  isLargeCardOnlyBot,
  isSocialPreviewBot,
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
})
