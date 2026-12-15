import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import './App.css'
import './styles/projects-showcase.css'
import './styles/commerce.css'
import { ConfirmDialogProvider } from './components/ConfirmDialogProvider.jsx'
import { OrderTrackingPage } from './components/OrderTrackingPage.jsx'
import { PortfolioPage } from './components/PortfolioPage.jsx'
import { ServiceDetailPage } from './components/ServiceDetailPage.jsx'
import { ServicesCatalogPage } from './components/ServicesCatalogPage.jsx'
import { DEFAULT_PORTFOLIO, normalizePortfolioData } from './data/defaultPortfolio.js'
import { useViewportPriorityReveal } from './hooks/useViewportPriorityReveal.js'
import { syncDocumentSeo } from './seo/syncDocumentSeo.js'

const AdminApp = lazy(() => import('./admin/AdminApp.jsx'))

function normalizeClientPath(pathname) {
  if (!pathname || pathname === '/') return '/'
  return pathname.replace(/\/+$/, '') || '/'
}

function isKnownPublicSubpath(pathname) {
  return (
    pathname === '/' ||
    pathname === '/services' ||
    pathname.startsWith('/services/') ||
    pathname === '/credentials' ||
    pathname.startsWith('/credentials/') ||
    pathname.startsWith('/orders/')
  )
}

function App({
  initialData,
  initialPathname = null,
  initialYear = null,
  initialReviews = null,
  initialReviewsSummary = null,
  initialExperiences = null,
  initialServices = null,
  initialServiceCategories = null,
  initialCredentials = null,
}) {
  const [pathname, setPathname] = useState(() => {
    if (initialPathname) return normalizeClientPath(initialPathname)
    return typeof window !== 'undefined'
      ? normalizeClientPath(window.location.pathname)
      : '/'
  })
  const [routeMode, setRouteMode] = useState(() => {
    if (typeof window !== 'undefined' && window.__PORTFOLIO_ADMIN_ROUTE__ === true) {
      return 'admin'
    }
    return isKnownPublicSubpath(pathname) ? 'portfolio' : 'checking'
  })
  const pathnameRef = useRef(pathname)
  useEffect(() => {
    pathnameRef.current = pathname
  }, [pathname])

  const [portfolioData, setPortfolioData] = useState(() =>
    normalizePortfolioData(initialData || DEFAULT_PORTFOLIO)
  )
  const [services, setServices] = useState(() =>
    Array.isArray(initialServices) ? initialServices : []
  )
  const [serviceCategories, setServiceCategories] = useState(() =>
    Array.isArray(initialServiceCategories) ? initialServiceCategories : []
  )
  const [credentials, setCredentials] = useState(() =>
    Array.isArray(initialCredentials) ? initialCredentials : []
  )
  const appShellRef = useRef(null)

  useViewportPriorityReveal(appShellRef, {
    enabled: routeMode === 'portfolio',
    routeKey: pathname,
  })

  const navigate = useCallback((nextPath) => {
    if (typeof window === 'undefined') return
    const normalized = normalizeClientPath(nextPath)
    if (normalized !== window.location.pathname) {
      window.history.pushState({}, '', nextPath)
    }
    setPathname(normalized)
    setRouteMode(isKnownPublicSubpath(normalized) ? 'portfolio' : 'checking')
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const onPopState = () => {
      const next = normalizeClientPath(window.location.pathname)
      if (next === pathnameRef.current) return
      setPathname(next)
      setRouteMode(
        window.__PORTFOLIO_ADMIN_ROUTE__ === true && next === pathnameRef.current
          ? 'admin'
          : isKnownPublicSubpath(next)
            ? 'portfolio'
            : 'checking'
      )
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    if (routeMode === 'admin' || isKnownPublicSubpath(pathname)) return undefined
    let active = true

    const verifyRoute = async () => {
      try {
        const res = await fetch(
          `/api/portal-check?path=${encodeURIComponent(pathname)}`,
          { cache: 'no-store' }
        )
        if (res.ok) {
          const payload = await res.json()
          if (active) {
            setRouteMode(payload?.isAdminRoute ? 'admin' : 'portfolio')
          }
          return
        }
      } catch {
        // Fallback when running standalone Vite dev server without Worker proxy
      }

      if (active) {
        if (import.meta.env.DEV && pathname === '/admin') {
          setRouteMode('admin')
        } else {
          setRouteMode('portfolio')
        }
      }
    }

    verifyRoute()
    return () => {
      active = false
    }
  }, [pathname, routeMode])

  // Fetch live catalogue data when navigating onto subpages directly in client mode
  useEffect(() => {
    if (routeMode !== 'portfolio' || pathname === '/') return undefined
    let active = true

    if (pathname.startsWith('/services') && services.length === 0) {
      fetch('/api/services', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((res) => {
          if (!active || !res) return
          if (Array.isArray(res.services)) setServices(res.services)
          if (Array.isArray(res.categories)) setServiceCategories(res.categories)
        })
        .catch(() => {})
    }

    if (pathname.startsWith('/credentials') && credentials.length === 0) {
      fetch('/api/credentials', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((res) => {
          if (!active || !res) return
          if (Array.isArray(res.credentials)) setCredentials(res.credentials)
        })
        .catch(() => {})
    }

    if (!initialData) {
      fetch('/api/portfolio', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((res) => {
          if (active && res?.data) {
            setPortfolioData(normalizePortfolioData(res.data))
          }
        })
        .catch(() => {})
    }

    return () => {
      active = false
    }
  }, [routeMode, pathname, services.length, credentials.length, initialData])

  useEffect(() => {
    if (typeof window === 'undefined' || !pathname.startsWith('/credentials')) {
      return undefined
    }
    const slug = pathname.startsWith('/credentials/')
      ? pathname.slice('/credentials/'.length).split('/')[0]
      : ''
    const targetHash = slug ? `#credential-${encodeURIComponent(slug)}` : '#credentials'
    window.history.replaceState({}, '', `/${targetHash}`)
    const frameId = window.requestAnimationFrame(() => {
      document
        .getElementById('credentials')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [pathname, routeMode])

  useEffect(() => {
    if (
      routeMode !== 'portfolio' ||
      pathname === '/' ||
      pathname.startsWith('/credentials')
    ) {
      return
    }
    const matchedService = pathname.startsWith('/services/')
      ? services.find((s) => s.slug === pathname.slice('/services/'.length).split('/')[0]) || null
      : null

    syncDocumentSeo({
      portfolio: portfolioData,
      pathname,
      reviews: initialReviews || [],
      experiences: initialExperiences || [],
      services,
      credentials,
      service: matchedService,
    })
  }, [
    routeMode,
    pathname,
    portfolioData,
    services,
    credentials,
    initialReviews,
    initialExperiences,
  ])

  const currentYear = String(initialYear || new Date().getUTCFullYear())
  const brandName = portfolioData.site?.brandName || 'Samuel John-Ibro'
  const footerLeftText = (
    portfolioData.site?.footerLeft || '© {year} Samuel Silachomka John-Ibro'
  ).replace(/\{year\}/g, currentYear)
  const footerRightText = portfolioData.site?.footerRight || 'Built by chomkaTECH™'

  let pageContent
  if (routeMode === 'checking') {
    pageContent = (
      <div
        style={{
          minHeight: '100vh',
          backgroundColor: '#070707',
        }}
        aria-hidden="true"
      />
    )
  } else if (routeMode === 'admin') {
    pageContent = (
      <Suspense
        fallback={
          <div
            style={{
              minHeight: '100vh',
              backgroundColor: '#070707',
            }}
          />
        }
      >
        <AdminApp />
      </Suspense>
    )
  } else if (pathname === '/services') {
    pageContent = (
      <ServicesCatalogPage
        services={services}
        categories={serviceCategories}
        brandName={brandName}
        footerLeftText={footerLeftText}
        footerRightText={footerRightText}
        onNavigate={navigate}
      />
    )
  } else if (pathname.startsWith('/services/')) {
    const slug = pathname.slice('/services/'.length).split('/')[0]
    const matched = services.find((s) => s.slug === slug) || null
    pageContent = (
      <ServiceDetailPage
        service={matched}
        allProjects={portfolioData.projects || []}
        allCredentials={credentials}
        brandName={brandName}
        footerLeftText={footerLeftText}
        footerRightText={footerRightText}
        onNavigate={navigate}
      />
    )
  } else if (pathname === '/credentials' || pathname.startsWith('/credentials/')) {
    const slug = pathname.startsWith('/credentials/')
      ? pathname.slice('/credentials/'.length).split('/')[0]
      : ''
    pageContent = (
      <PortfolioPage
        initialData={initialData}
        initialYear={initialYear}
        initialReviews={initialReviews}
        initialReviewsSummary={initialReviewsSummary}
        initialExperiences={initialExperiences}
        initialServices={initialServices}
        initialServiceCategories={initialServiceCategories}
        initialCredentials={initialCredentials}
        initialCredentialSlug={slug}
        onNavigate={navigate}
      />
    )
  } else if (pathname.startsWith('/orders/')) {
    const token = pathname.slice('/orders/'.length).split('/')[0]
    pageContent = (
      <OrderTrackingPage
        trackingToken={token}
        brandName={brandName}
        footerLeftText={footerLeftText}
        footerRightText={footerRightText}
        onNavigate={navigate}
      />
    )
  } else {
    pageContent = (
      <PortfolioPage
        initialData={initialData}
        initialYear={initialYear}
        initialReviews={initialReviews}
        initialReviewsSummary={initialReviewsSummary}
        initialExperiences={initialExperiences}
        initialServices={initialServices}
        initialServiceCategories={initialServiceCategories}
        initialCredentials={initialCredentials}
        onNavigate={navigate}
      />
    )
  }

  return (
    <ConfirmDialogProvider>
      <div ref={appShellRef} className="app-route-shell">
        {pageContent}
      </div>
    </ConfirmDialogProvider>
  )
}

export default App
