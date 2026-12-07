import { ChomkaNationWordmark } from './ChomkaNationWordmark.jsx'

export function SiteFooter({ footerLeftText, footerRightText, brandName, navLinks = [] }) {
  const scrollToTop = () => {
    if (typeof window === 'undefined') return
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <>
      <footer className="site-footer" data-reveal="up">
        <div className="site-footer-top">
          <div className="site-footer-brand">
            <span className="brand-orbit-icon" aria-hidden="true" />
            <div>
              <strong>{brandName}</strong>
              <span>{footerRightText}</span>
            </div>
          </div>

          {navLinks.length > 0 && (
            <nav className="site-footer-nav" aria-label="Footer navigation">
              {navLinks.map((link) => (
                <a key={link.id} href={link.href}>
                  {link.label}
                </a>
              ))}
            </nav>
          )}

          <button
            type="button"
            className="site-footer-top-btn"
            onClick={scrollToTop}
            aria-label="Scroll back to top"
          >
            <span>Back to top</span>
            <span aria-hidden="true">↑</span>
          </button>
        </div>

        <div className="site-footer-bottom">
          <p>{footerLeftText}</p>
          <p>{footerRightText}</p>
        </div>
      </footer>

      <div className="chomka-nation-bottom-band" data-reveal="soft">
        <ChomkaNationWordmark />
      </div>
    </>
  )
}
