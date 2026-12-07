import { useState } from 'react'
import { renderRichText } from '../../utils/richText.jsx'

function describeActionChannel(action) {
  const href = String(action?.href || '').trim()
  if (/^mailto:/i.test(href)) {
    const email = href.replace(/^mailto:/i, '').split('?')[0].trim()
    return {
      kind: 'email',
      channelLabel: 'DIRECT EMAIL',
      displayValue: email,
      actionText: 'Send email',
      arrow: '→',
    }
  }
  if (/^tel:/i.test(href)) {
    return {
      kind: 'phone',
      channelLabel: 'DIRECT LINE',
      displayValue: href.replace(/^tel:/i, '').trim(),
      actionText: 'Call',
      arrow: '↗',
    }
  }
  try {
    const parsed = new URL(href)
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase()
    const path = parsed.pathname.replace(/\/+$/, '')
    if (host.includes('linkedin.com')) {
      return {
        kind: 'linkedin',
        channelLabel: 'PROFESSIONAL NETWORK',
        displayValue: `${host}${path}`,
        actionText: 'Connect on LinkedIn',
        arrow: '↗',
      }
    }
    if (host.includes('github.com')) {
      return {
        kind: 'github',
        channelLabel: 'CODE & REPOSITORIES',
        displayValue: `${host}${path}`,
        actionText: 'View GitHub',
        arrow: '↗',
      }
    }
    return {
      kind: 'link',
      channelLabel: 'EXTERNAL CHANNEL',
      displayValue: `${host}${path}`,
      actionText: 'Open link',
      arrow: '↗',
    }
  } catch {
    return {
      kind: 'link',
      channelLabel: 'CHANNEL',
      displayValue: href,
      actionText: 'Open',
      arrow: '↗',
    }
  }
}

export function ContactSection({ contact, actions = [], location = '' }) {
  const [copiedId, setCopiedId] = useState('')

  if (contact?.visible === false) {
    return null
  }

  const handleCopyEmail = async (id, email) => {
    if (!email || typeof navigator === 'undefined' || !navigator.clipboard) {
      return
    }
    try {
      await navigator.clipboard.writeText(email)
      setCopiedId(id)
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? '' : prev))
      }, 2400)
    } catch {
      // Ignore clipboard permission denials
    }
  }

  return (
    <section
      id="contact"
      className="section contact-section"
      aria-labelledby="contact-heading"
    >
      <p className="section-label" data-reveal="up" data-reveal-order="1">
        {contact.label}
      </p>
      <h2 id="contact-heading" data-reveal="up" data-reveal-order="2">
        {contact.heading}
      </h2>
      <p className="contact-intro" data-reveal="up" data-reveal-order="3">
        {renderRichText(contact.description)}
      </p>

      {actions.length > 0 && (
        <div className="contact-channels-grid">
          {actions.map((action) => {
            const isMailOrTel = /^(mailto|tel):/i.test(action.href || '')
            const openNewTab = action.newTab !== false && !isMailOrTel
            const meta = describeActionChannel(action)
            const isCopied = copiedId === action.id

            return (
              <div
                key={action.id}
                className={`contact-channel-card${action.variant === 'primary' ? ' is-primary' : ''}`}
                data-reveal="up"
              >
                <div className="contact-channel-head">
                  <span className="contact-channel-kicker">
                    {meta.channelLabel}
                  </span>
                  {meta.kind === 'email' && meta.displayValue && (
                    <button
                      type="button"
                      className="contact-copy-btn"
                      onClick={() => handleCopyEmail(action.id, meta.displayValue)}
                      aria-label={`Copy email address ${meta.displayValue}`}
                    >
                      {isCopied ? 'Copied ✓' : 'Copy'}
                    </button>
                  )}
                </div>

                <strong className="contact-channel-title">
                  {action.label.replace(/\s*[→↗]\s*$/, '')}
                </strong>

                {meta.displayValue && (
                  <span className="contact-channel-value" title={meta.displayValue}>
                    {meta.displayValue}
                  </span>
                )}

                <a
                  href={action.href}
                  target={openNewTab ? '_blank' : undefined}
                  rel={openNewTab ? 'me noopener noreferrer' : undefined}
                  className={
                    action.variant === 'primary'
                      ? 'primary-button contact-channel-cta'
                      : 'secondary-button contact-channel-cta'
                  }
                >
                  <span>{meta.actionText}</span>
                  <span aria-hidden="true">{meta.arrow}</span>
                </a>
              </div>
            )
          })}
        </div>
      )}

      {location && (
        <div className="contact-location-bar" data-reveal="soft">
          <span className="contact-location-dot" aria-hidden="true" />
          <span>Based in {location}</span>
        </div>
      )}
    </section>
  )
}
