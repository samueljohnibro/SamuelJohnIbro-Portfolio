import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  DEFAULT_COLLAPSED_CREDENTIALS_LIMIT,
  buildSmartCredentialFilters,
  filterCredentialsBySearch,
  filterCredentialsBySelection,
  getVisibleCredentialsWindow,
  mergeCredentialsWithLegacyAttachments,
} from '../data/credentialFilters.js'
import {
  DEFAULT_PORTFOLIO,
  isProjectLive,
  normalizePortfolioData,
  sortProjectsByStatusAndTimeline,
} from '../data/defaultPortfolio.js'
import { groupExperiencesForPublic } from '../data/experienceMeta.js'
import {
  computeReviewsSummary,
  removeMyReviewSession,
} from '../data/reviewsMeta.js'
import { syncDocumentSeo } from '../seo/syncDocumentSeo.js'
import '../styles/commerce.css'
import { renderRichText } from '../utils/richText.jsx'
import { CredentialModal } from './CredentialModal.jsx'
import { CredentialsGrid } from './CredentialsGrid.jsx'
import { ProjectPreviewModal } from './ProjectPreview.jsx'
import { ProjectsGrid } from './ProjectsGrid.jsx'
import { ProjectsShowcase } from './ProjectsShowcase.jsx'
import { ReviewModal } from './ReviewModal.jsx'
import { ReviewsSection } from './ReviewsSection.jsx'
import { ServicesSection } from './ServicesSection.jsx'
import { SpaceBackground } from './SpaceBackground.jsx'
import { TrainingCarousel } from './TrainingCarousel.jsx'
import './brandLogo.css'
import { AboutSection } from './sections/AboutSection.jsx'
import { ContactSection } from './sections/ContactSection.jsx'
import { ExperienceSection } from './sections/ExperienceSection.jsx'
import { ExtrasSection } from './sections/ExtrasSection.jsx'
import { HeroSection } from './sections/HeroSection.jsx'
import { SiteFooter } from './sections/SiteFooter.jsx'
import { SkillsSection } from './sections/SkillsSection.jsx'
import { SectionHeader } from './ui/SectionHeader.jsx'

const PORTFOLIO_FONT =
  'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'

const PROJECTS_VIEW_STORAGE_KEY = 'sji_projects_view_mode'
let sessionResolvedProjectViewMode = null

/**
 * Resolve initial project layout mode once per page load:
 * - First visit ever -> randomly pick 'grid' or 'showcase'
 * - Subsequent visits / refreshes -> automatically flip to the opposite mode
 * Cached at module scope so React StrictMode double-mounts never double-flip.
 */
function resolveInitialProjectViewMode() {
  if (typeof window === 'undefined') return 'grid'
  if (sessionResolvedProjectViewMode) return sessionResolvedProjectViewMode

  let next
  try {
    const prev = window.localStorage.getItem(PROJECTS_VIEW_STORAGE_KEY)
    if (prev === 'grid') {
      next = 'showcase'
    } else if (prev === 'showcase') {
      next = 'grid'
    } else {
      next = Math.random() < 0.5 ? 'grid' : 'showcase'
    }
    window.localStorage.setItem(PROJECTS_VIEW_STORAGE_KEY, next)
  } catch {
    next = Math.random() < 0.5 ? 'grid' : 'showcase'
  }

  sessionResolvedProjectViewMode = next
  return next
}

function persistProjectViewMode(mode) {
  if (mode !== 'grid' && mode !== 'showcase') return
  sessionResolvedProjectViewMode = mode
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(PROJECTS_VIEW_STORAGE_KEY, mode)
  } catch {
    // Ignore storage restriction errors in private contexts
  }
}

export function PortfolioPage({
  initialData = DEFAULT_PORTFOLIO,
  initialYear = null,
  initialReviews = null,
  initialReviewsSummary = null,
  initialExperiences = null,
  initialServices = null,
  initialCredentials = null,
  initialCredentialSlug = '',
  onNavigate = null,
}) {
  const [portfolio, setPortfolio] = useState(() =>
    normalizePortfolioData(initialData)
  )
  const [isNavOpen, setIsNavOpen] = useState(false)
  const [heroRestartSignal, setHeroRestartSignal] = useState(0)
  const [projectViewMode, setProjectViewMode] = useState('grid')
  const [focusedShowcaseProject, setFocusedShowcaseProject] = useState({
    id: null,
    signal: 0,
  })
  const [expandedProject, setExpandedProject] = useState(null)
  const [expandedCredential, setExpandedCredential] = useState(null)
  const [experiences, setExperiences] = useState(() =>
    Array.isArray(initialExperiences) ? initialExperiences : []
  )
  const [experiencesLoading, setExperiencesLoading] = useState(
    () => !Array.isArray(initialExperiences)
  )
  const [services, setServices] = useState(() =>
    Array.isArray(initialServices) ? initialServices : []
  )
  const [servicesLoading, setServicesLoading] = useState(
    () => !Array.isArray(initialServices)
  )
  const [relationalCredentials, setRelationalCredentials] = useState(() =>
    Array.isArray(initialCredentials) ? initialCredentials : []
  )
  const [credentialFilterKey, setCredentialFilterKey] = useState('all')
  const [credentialSearch, setCredentialSearch] = useState('')
  const [credentialsExpanded, setCredentialsExpanded] = useState(false)
  const [expandedExperienceId, setExpandedExperienceId] = useState(null)
  const [reviews, setReviews] = useState(() =>
    Array.isArray(initialReviews) ? initialReviews : []
  )
  const [reviewsSummary, setReviewsSummary] = useState(() =>
    initialReviewsSummary ||
    computeReviewsSummary(Array.isArray(initialReviews) ? initialReviews : [])
  )
  const [reviewsLoading, setReviewsLoading] = useState(
    () => !Array.isArray(initialReviews)
  )
  const [reviewsSettings, setReviewsSettings] = useState({
    moderationMode: 'auto',
    publicSubmissionsEnabled: true,
  })
  const [reviewChallengeToken, setReviewChallengeToken] = useState('')
  const [turnstileSiteKey, setTurnstileSiteKey] = useState(null)
  const [reviewFilter, setReviewFilter] = useState('all')
  const [expandedReviewProjects, setExpandedReviewProjects] = useState({})
  const [inviteCode, setInviteCode] = useState('')
  const [inviteInfo, setInviteInfo] = useState(null)
  const [reviewModalState, setReviewModalState] = useState({
    open: false,
    target: 'overall',
    lockTarget: false,
    editingReview: null,
    sessionKey: 0,
  })
  const [deletingReviewId, setDeletingReviewId] = useState(null)
  const [reviewActionFeedback, setReviewActionFeedback] = useState(null)

  const previewReturnFocusRef = useRef(null)
  const navToggleRef = useRef(null)
  const handledDeepLinkSlugRef = useRef('')
  const bootstrapPresenceRef = useRef({
    portfolio: Boolean(initialData && initialData !== DEFAULT_PORTFOLIO),
    reviews: Array.isArray(initialReviews),
    experiences: Array.isArray(initialExperiences),
    services: Array.isArray(initialServices),
    credentials: Array.isArray(initialCredentials),
  })

  useEffect(() => {
    const timerId = window.setTimeout(() => {
      setProjectViewMode(resolveInitialProjectViewMode())
    }, 0)
    return () => window.clearTimeout(timerId)
  }, [])

  const handleChangeProjectViewMode = useCallback((mode) => {
    if (mode !== 'grid' && mode !== 'showcase') return
    persistProjectViewMode(mode)
    setProjectViewMode(mode)
  }, [])

  // Fetch live portfolio content from Worker/D1 on mount & listen for cross-tab admin publishes
  useEffect(() => {
    let active = true

    const loadLivePortfolio = async () => {
      try {
        const res = await fetch('/api/portfolio', {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        })
        if (!res.ok) return
        const payload = await res.json()
        if (active && payload?.data) {
          setPortfolio(normalizePortfolioData(payload.data))
        }
      } catch {
        // Gracefully retain bundled/bootstrapped portfolio when API is unreachable
      }
    }

    const loadLiveReviews = async () => {
      try {
        const res = await fetch('/api/reviews', {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        })
        if (!res.ok) return
        const payload = await res.json()
        if (!active) return
        const nextReviews = Array.isArray(payload?.reviews) ? payload.reviews : []
        setReviews(nextReviews)
        setReviewsSummary(
          payload?.summary || computeReviewsSummary(nextReviews)
        )
        if (payload?.settings) {
          setReviewsSettings({
            moderationMode:
              payload.settings.moderationMode === 'manual' ? 'manual' : 'auto',
            publicSubmissionsEnabled:
              payload.settings.publicSubmissionsEnabled !== false,
          })
        }
        if (payload?.challengeToken) {
          setReviewChallengeToken(payload.challengeToken)
        }
        setTurnstileSiteKey(payload?.turnstileSiteKey || null)
      } catch {
        // Gracefully retain empty reviews list when API is unreachable
      } finally {
        if (active) setReviewsLoading(false)
      }
    }

    const loadLiveExperiences = async () => {
      try {
        const res = await fetch('/api/experiences', {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        })
        if (!res.ok) return
        const payload = await res.json()
        if (!active) return
        if (Array.isArray(payload?.experiences)) {
          setExperiences(payload.experiences)
        }
      } catch {
        // Gracefully retain bootstrapped experiences when API is unreachable
      } finally {
        if (active) setExperiencesLoading(false)
      }
    }

    const loadLiveServices = async () => {
      try {
        const res = await fetch('/api/services', {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        })
        if (!res.ok) return
        const payload = await res.json()
        if (!active) return
        if (Array.isArray(payload?.services)) {
          setServices(payload.services)
        }
      } catch {
        // Gracefully retain bootstrapped services when API is unreachable
      } finally {
        if (active) setServicesLoading(false)
      }
    }

    const loadLiveCredentials = async () => {
      try {
        const res = await fetch('/api/credentials', {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        })
        if (!res.ok) return
        const payload = await res.json()
        if (!active) return
        if (Array.isArray(payload?.credentials)) {
          setRelationalCredentials(payload.credentials)
        }
      } catch {
        // Gracefully retain bundled credentials when API is unreachable
      }
    }

    const scheduleDeferred = (fn) => {
      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        const idleId = window.requestIdleCallback(fn, { timeout: 1400 })
        return () => window.cancelIdleCallback(idleId)
      }
      const timeoutId = window.setTimeout(fn, 650)
      return () => window.clearTimeout(timeoutId)
    }

    const presence = bootstrapPresenceRef.current
    const cancelDeferredTasks = []

    const queueRefresh = (alreadyBootstrapped, loader) => {
      if (alreadyBootstrapped) {
        cancelDeferredTasks.push(scheduleDeferred(loader))
      } else {
        loader()
      }
    }

    queueRefresh(presence.portfolio, loadLivePortfolio)
    queueRefresh(presence.reviews, loadLiveReviews)
    queueRefresh(presence.experiences, loadLiveExperiences)
    queueRefresh(presence.services, loadLiveServices)
    queueRefresh(presence.credentials, loadLiveCredentials)

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search)
      const urlInvite = (params.get('invite') || '').trim()
      const urlTarget = (params.get('reviewTarget') || '').trim()

      if (urlInvite) {
        fetch(`/api/reviews/invite?code=${encodeURIComponent(urlInvite)}`, {
          cache: 'no-store',
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((info) => {
            if (!active) return
            setInviteCode(urlInvite)
            if (info) setInviteInfo(info)
            const target =
              urlTarget ||
              (info?.valid && info.targetType === 'project' && info.targetId
                ? info.targetId
                : 'overall')
            if (target && target !== 'overall') {
              setReviewFilter(target)
              setExpandedReviewProjects((prev) => ({ ...prev, [target]: true }))
            }
            setReviewModalState({
              open: true,
              target,
              lockTarget: Boolean(target && target !== 'overall'),
              editingReview: null,
              sessionKey: Date.now(),
            })
            requestAnimationFrame(() => {
              document
                .getElementById('reviews')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            })
          })
          .catch(() => {})
      } else if (urlTarget) {
        Promise.resolve().then(() => {
          if (!active) return
          if (urlTarget !== 'overall') {
            setReviewFilter(urlTarget)
            setExpandedReviewProjects((prev) => ({ ...prev, [urlTarget]: true }))
          }
          setReviewModalState({
            open: true,
            target: urlTarget,
            lockTarget: urlTarget !== 'overall',
            editingReview: null,
            sessionKey: 1,
          })
          requestAnimationFrame(() => {
            document
              .getElementById('reviews')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          })
        })
      }
    }

    let channel = null
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('sji-portfolio-updates')
      channel.onmessage = (event) => {
        if (event?.data?.type === 'portfolio-updated' && event.data.data) {
          setPortfolio(normalizePortfolioData(event.data.data))
        } else if (event?.data?.type === 'reviews-updated') {
          loadLiveReviews()
        } else if (event?.data?.type === 'experiences-updated') {
          loadLiveExperiences()
        } else if (event?.data?.type === 'credentials-updated') {
          loadLiveCredentials()
        } else {
          loadLivePortfolio()
          loadLiveReviews()
          loadLiveExperiences()
          loadLiveCredentials()
        }
      }
    }

    return () => {
      active = false
      cancelDeferredTasks.forEach((cancel) => cancel?.())
      channel?.close()
    }
  }, [])

  // Sync document SEO metadata & JSON-LD structured data dynamically
  useEffect(() => {
    syncDocumentSeo({
      portfolio,
      pathname: '/',
      reviews,
      experiences,
      services,
      credentials: relationalCredentials,
    })
  }, [portfolio, reviews, experiences, services, relationalCredentials])

  const handleOpenPreview = useCallback((project, triggerElement) => {
    previewReturnFocusRef.current = triggerElement || null
    setExpandedProject(project)
  }, [])

  const handleClosePreview = useCallback(() => {
    setExpandedProject(null)
    const triggerEl = previewReturnFocusRef.current
    previewReturnFocusRef.current = null
    if (triggerEl && typeof triggerEl.focus === 'function') {
      requestAnimationFrame(() => {
        triggerEl.focus()
      })
    }
  }, [])

  const handleOpenCredential = useCallback((credential, triggerElement) => {
    previewReturnFocusRef.current = triggerElement || null
    setExpandedCredential(credential)
  }, [])

  const handleCloseCredential = useCallback(() => {
    setExpandedCredential(null)
    const triggerEl = previewReturnFocusRef.current
    previewReturnFocusRef.current = null
    if (triggerEl && typeof triggerEl.focus === 'function') {
      requestAnimationFrame(() => {
        triggerEl.focus()
      })
    }
  }, [])

  const handleOpenWriteReview = useCallback(
    (target = 'overall', triggerElement = null, options = {}) => {
      previewReturnFocusRef.current = triggerElement || null
      const resolvedTarget = target || 'overall'
      setReviewActionFeedback(null)
      setReviewModalState((prev) => ({
        open: true,
        target: resolvedTarget,
        lockTarget: Boolean(options?.lockTarget && resolvedTarget !== 'overall'),
        editingReview: null,
        sessionKey: prev.sessionKey + 1,
      }))
    },
    []
  )

  const handleEditReview = useCallback(
    (review, editToken = '', triggerElement = null) => {
      if (!review?.id) return
      previewReturnFocusRef.current = triggerElement || null
      setReviewActionFeedback(null)
      setReviewModalState((prev) => ({
        open: true,
        target: review.targetId || 'overall',
        lockTarget: true,
        editingReview: {
          ...review,
          editToken: editToken || '',
        },
        sessionKey: prev.sessionKey + 1,
      }))
    },
    []
  )

  const handleDeleteReview = useCallback(async (review, editToken = '') => {
    if (!review?.id) return
    setDeletingReviewId(review.id)
    setReviewActionFeedback(null)
    try {
      const res = await fetch(`/api/reviews/${encodeURIComponent(review.id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ editToken: editToken || '' }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(
          payload?.error || 'Could not delete this review. Please try again.'
        )
      }
      removeMyReviewSession(review.id)
      if (Array.isArray(payload?.reviews)) {
        setReviews(payload.reviews)
        setReviewsSummary(
          payload.summary || computeReviewsSummary(payload.reviews)
        )
      } else {
        setReviews((prev) => {
          const next = prev.filter((item) => item.id !== review.id)
          setReviewsSummary(computeReviewsSummary(next))
          return next
        })
      }
      setReviewActionFeedback({
        type: 'success',
        text: payload?.message || 'Your review was deleted.',
      })
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel('sji-portfolio-updates')
        ch.postMessage({ type: 'reviews-updated' })
        ch.close()
      }
    } catch (err) {
      setReviewActionFeedback({
        type: 'error',
        text: err.message || 'Could not delete this review.',
      })
    } finally {
      setDeletingReviewId(null)
    }
  }, [])

  const handleOpenProjectReview = useCallback(
    (projectId, triggerElement = null) => {
      handleOpenWriteReview(projectId, triggerElement, { lockTarget: true })
    },
    [handleOpenWriteReview]
  )

  const handleCloseReviewModal = useCallback(() => {
    setReviewModalState((prev) => ({
      ...prev,
      open: false,
      editingReview: null,
    }))
    const triggerEl = previewReturnFocusRef.current
    previewReturnFocusRef.current = null
    if (triggerEl && typeof triggerEl.focus === 'function') {
      requestAnimationFrame(() => {
        triggerEl.focus()
      })
    }
  }, [])

  const handleViewProjectReviews = useCallback((projectId) => {
    setReviewFilter(projectId || 'all')
    if (typeof document !== 'undefined') {
      document
        .getElementById('reviews')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [])

  const handleToggleProjectReviews = useCallback((projectId) => {
    if (!projectId) return
    setExpandedReviewProjects((prev) => ({
      ...prev,
      [projectId]: !prev[projectId],
    }))
  }, [])

  const handleReviewSubmitted = useCallback((payload) => {
    if (Array.isArray(payload?.reviews)) {
      setReviews(payload.reviews)
      setReviewsSummary(
        payload.summary || computeReviewsSummary(payload.reviews)
      )
    } else if (payload?.status === 'approved' && payload?.review) {
      setReviews((prev) => {
        const next = [payload.review, ...prev]
        setReviewsSummary(computeReviewsSummary(next))
        return next
      })
    }
    if (payload?.status === 'approved' && payload?.review) {
      setReviewFilter('all')
    }
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('sji-portfolio-updates')
      ch.postMessage({ type: 'reviews-updated' })
      ch.close()
    }
  }, [])

  const handleCardPointerMove = useCallback((event) => {
    if (event.pointerType === 'touch') return
    const card = event.target.closest(
      '.project-card, .credential-card, .service-card, .extra-card, .review-card, .reviews-overview-card, .skill-group-card, .training-details > article, .contact-channel-card, .experience-card, .hero-telemetry-card'
    )
    if (!card) return
    const rect = card.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    card.style.setProperty('--spot-x', `${x}px`)
    card.style.setProperty('--spot-y', `${y}px`)
  }, [])

  useEffect(() => {
    if (
      expandedProject ||
      expandedCredential ||
      reviewModalState.open
    ) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && isNavOpen) {
        setIsNavOpen(false)
        requestAnimationFrame(() => {
          navToggleRef.current?.focus()
        })
      }
    }

    const handlePointerDown = (event) => {
      if (isNavOpen && !event.target.closest?.('.navbar')) {
        setIsNavOpen(false)
      }
    }

    const handleResize = () => {
      if (window.innerWidth > 980) {
        setIsNavOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('resize', handleResize)

    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('resize', handleResize)
    }
  }, [
    isNavOpen,
    expandedProject,
    expandedCredential,
    reviewModalState.open,
  ])

  const { byProject: experiencesByProject } = useMemo(
    () => groupExperiencesForPublic(experiences),
    [experiences]
  )

  const handleToggleExperience = useCallback((expId) => {
    setExpandedExperienceId((prev) => (prev === expId ? null : expId))
  }, [])

  const handleSelectExperience = useCallback((expId) => {
    if (!expId) return
    setExpandedExperienceId(expId)
    if (typeof document !== 'undefined') {
      requestAnimationFrame(() => {
        const target =
          document.getElementById(`experience-${expId}`) ||
          document.getElementById('experience')
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    }
  }, [])

  const handleNavigateProject = useCallback((projectId) => {
    if (!projectId || typeof document === 'undefined') return
    setFocusedShowcaseProject((prev) => ({
      id: projectId,
      signal: prev.signal + 1,
    }))
    requestAnimationFrame(() => {
      const target =
        document.getElementById(`project-${projectId}`) ||
        document.getElementById('projects')
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }, [])

  const sortedProjects = useMemo(
    () => sortProjectsByStatusAndTimeline(portfolio.projects),
    [portfolio.projects]
  )

  const liveProjectCount = useMemo(
    () => sortedProjects.filter((project) => isProjectLive(project)).length,
    [sortedProjects]
  )

  const visibleNavLinks = useMemo(
    () => (portfolio.site?.navLinks || []).filter((link) => link.visible !== false),
    [portfolio.site?.navLinks]
  )

  // Omit the duplicate Contact text link in the top navbar because "Let's talk" already targets #contact.
  const navbarLinks = useMemo(
    () =>
      visibleNavLinks.filter(
        (link) =>
          link.id !== 'nav-contact' &&
          String(link.href || '').trim().toLowerCase() !== '#contact'
      ),
    [visibleNavLinks]
  )

  // Scroll-spy: highlight the nav item for the section currently in view.
  const [activeNavHref, setActiveNavHref] = useState('')
  useEffect(() => {
    if (typeof window === 'undefined') return undefined

    const ids = visibleNavLinks
      .map((link) => String(link.href || '').replace(/^#/, ''))
      .filter(Boolean)
    let frame = null

    const update = () => {
      frame = null
      const threshold = 160
      let bestId = ''
      let bestTop = -Infinity
      for (const id of ids) {
        const el = document.getElementById(id)
        if (!el) continue
        const top = el.getBoundingClientRect().top
        if (top <= threshold && top > bestTop) {
          bestTop = top
          bestId = id
        }
      }
      const atBottom =
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 4
      if (atBottom && ids.length > 0 && document.getElementById(ids[ids.length - 1])) {
        bestId = ids[ids.length - 1]
      }
      setActiveNavHref(bestId ? `#${bestId}` : '')
    }

    const onScroll = () => {
      if (frame === null) frame = window.requestAnimationFrame(update)
    }

    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [visibleNavLinks])

  const visibleSkills = useMemo(
    () => (portfolio.skills || []).filter((item) => item.visible !== false),
    [portfolio.skills]
  )

  const visibleTrainingMedia = useMemo(
    () =>
      (portfolio.training?.media || []).filter(
        (item) => item && item.visible !== false && item.src
      ),
    [portfolio.training?.media]
  )

  const trainingMediaKey = useMemo(
    () =>
      visibleTrainingMedia
        .map((m) => `${m.id}:${m.type}:${m.src}`)
        .join('|'),
    [visibleTrainingMedia]
  )

  const visibleTrainingDetails = useMemo(
    () =>
      (portfolio.training?.details || []).filter(
        (item) => item.visible !== false
      ),
    [portfolio.training?.details]
  )

  const allPublishedCredentials = useMemo(
    () =>
      mergeCredentialsWithLegacyAttachments(
        relationalCredentials,
        portfolio.credentials
      ),
    [relationalCredentials, portfolio.credentials]
  )

  const searchScopedCredentials = useMemo(
    () => filterCredentialsBySearch(allPublishedCredentials, credentialSearch),
    [allPublishedCredentials, credentialSearch]
  )

  const smartCredentialFilters = useMemo(
    () => buildSmartCredentialFilters(searchScopedCredentials),
    [searchScopedCredentials]
  )

  const activeCredentialFilterKey = smartCredentialFilters.validKeys.has(
    credentialFilterKey
  )
    ? credentialFilterKey
    : 'all'

  const filteredCredentials = useMemo(
    () =>
      filterCredentialsBySelection(
        allPublishedCredentials,
        activeCredentialFilterKey,
        credentialSearch
      ),
    [allPublishedCredentials, activeCredentialFilterKey, credentialSearch]
  )

  const credentialsWindow = useMemo(
    () =>
      getVisibleCredentialsWindow(filteredCredentials, {
        expanded: credentialsExpanded,
        collapsedLimit: DEFAULT_COLLAPSED_CREDENTIALS_LIMIT,
      }),
    [filteredCredentials, credentialsExpanded]
  )

  const totalPublishedCredentials = allPublishedCredentials.length

  useEffect(() => {
    if (typeof window === 'undefined' || allPublishedCredentials.length === 0) {
      return undefined
    }
    const hash = window.location.hash || ''
    const slugFromHash = hash.startsWith('#credential-')
      ? decodeURIComponent(hash.slice('#credential-'.length))
      : ''
    const targetSlug = String(initialCredentialSlug || slugFromHash || '').trim()
    if (!targetSlug || handledDeepLinkSlugRef.current === targetSlug) {
      return undefined
    }
    const matched = allPublishedCredentials.find((c) => c.slug === targetSlug)
    if (!matched) return undefined

    handledDeepLinkSlugRef.current = targetSlug
    const frameId = window.requestAnimationFrame(() => {
      document
        .getElementById('credentials')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      setCredentialsExpanded(true)
      setExpandedCredential(matched)
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [initialCredentialSlug, allPublishedCredentials])

  const visibleExtras = useMemo(
    () => (portfolio.extras || []).filter((item) => item.visible !== false),
    [portfolio.extras]
  )

  const visibleContactActions = useMemo(
    () =>
      (portfolio.contact?.actions || []).filter(
        (item) => item.visible !== false
      ),
    [portfolio.contact?.actions]
  )

  const currentYear = String(initialYear || new Date().getUTCFullYear())
  const footerLeftText = (
    portfolio.site?.footerLeft || '© {year} Samuel Silachomka John-Ibro'
  ).replace(/\{year\}/g, currentYear)
  const footerRightText =
    portfolio.site?.footerRight || 'Built by chomkaTECH™'
  const brandName = portfolio.site?.brandName || 'Samuel John-Ibro'
  const organizationName =
    portfolio.site?.seo?.organizationName || 'chomkaTECH™'
  const jobTitle =
    portfolio.site?.seo?.jobTitle || 'Software Engineer & Founder of chomkaTECH™'
  const location = portfolio.site?.seo?.location || ''

  return (
    <div
      className="portfolio-app"
      onPointerMove={handleCardPointerMove}
      style={{ fontFamily: PORTFOLIO_FONT }}
    >
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <SpaceBackground />

      <header className="navbar" data-reveal="down" data-reveal-priority="10">
        <a
          href="#home"
          className="brand"
          onClick={() => {
            setIsNavOpen(false)
            setHeroRestartSignal((n) => n + 1)
          }}
        >
          <img
            className="brand-logo"
            src="/assets/chomkatech-logo.svg"
            alt=""
            aria-hidden="true"
            width="44"
            height="28"
            decoding="async"
          />
          <span className="brand-text">
            <span className="brand-name">{brandName}</span>
            {organizationName && (
              <span className="brand-sub">{organizationName}</span>
            )}
          </span>
        </a>

        <button
          ref={navToggleRef}
          type="button"
          className={`nav-toggle ${isNavOpen ? 'active' : ''}`}
          onClick={() => setIsNavOpen((prev) => !prev)}
          aria-label={isNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={isNavOpen}
          aria-controls="primary-navigation-drawer"
        >
          <span className="nav-toggle-bar" />
          <span className="nav-toggle-bar" />
          <span className="nav-toggle-bar" />
        </button>

        <nav
          id="primary-navigation-drawer"
          aria-label="Primary navigation"
          className={`nav-links ${isNavOpen ? 'nav-links-open' : ''}`}
        >
          {navbarLinks.map((link) => {
            const isActive = activeNavHref === link.href
            return (
              <a
                key={link.id}
                href={link.href}
                className={isActive ? 'is-active' : undefined}
                aria-current={isActive ? 'location' : undefined}
                onClick={() => setIsNavOpen(false)}
              >
                {link.label}
              </a>
            )
          })}

          <a
            href="#contact"
            className={`nav-cta-mobile${activeNavHref === '#contact' ? ' is-active' : ''}`}
            aria-current={activeNavHref === '#contact' ? 'location' : undefined}
            onClick={() => setIsNavOpen(false)}
          >
            <span>Let&rsquo;s talk</span>
            <span aria-hidden="true">→</span>
          </a>
        </nav>

        <a
          href="#contact"
          className={`nav-cta${activeNavHref === '#contact' ? ' is-active' : ''}`}
          aria-current={activeNavHref === '#contact' ? 'location' : undefined}
          onClick={() => setIsNavOpen(false)}
        >
          <span>Let&rsquo;s talk</span>
          <span className="nav-cta-icon" aria-hidden="true">
            →
          </span>
        </a>
      </header>

      <main id="main-content">
        <HeroSection
          hero={portfolio.hero}
          brandName={brandName}
          organizationName={organizationName}
          jobTitle={jobTitle}
          location={location}
          skills={visibleSkills}
          credentials={allPublishedCredentials}
          liveProjectCount={liveProjectCount}
          restartSignal={heroRestartSignal}
        />

        <AboutSection
          about={portfolio.about}
          brandName={brandName}
          organizationName={organizationName}
          credentials={allPublishedCredentials}
          location={location}
        />

        <ExperienceSection
          experienceSection={portfolio.experienceSection}
          experiences={experiences}
          expandedId={expandedExperienceId}
          onToggleExpand={handleToggleExperience}
          onNavigateProject={handleNavigateProject}
          onOpenProjectPreview={handleOpenPreview}
          onOpenMedia={handleOpenCredential}
          loading={experiencesLoading}
        />

        {portfolio.projectsSection?.visible !== false && (
          <section
            id="projects"
            className="section"
            aria-labelledby="projects-heading"
          >
            <SectionHeader
              label={portfolio.projectsSection.label}
              heading={portfolio.projectsSection.heading}
              headingId="projects-heading"
              aside={
                sortedProjects.length > 0 ? (
                  <div className="projects-header-controls">
                    <div
                      className="projects-view-toggle"
                      role="group"
                      aria-label="Project layout view mode"
                    >
                      <button
                        type="button"
                        className={`projects-view-btn${projectViewMode === 'showcase' ? ' is-active' : ''}`}
                        aria-pressed={projectViewMode === 'showcase'}
                        onClick={() => handleChangeProjectViewMode('showcase')}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 16 16"
                          fill="none"
                          aria-hidden="true"
                        >
                          <rect
                            x="3"
                            y="2"
                            width="10"
                            height="2.2"
                            rx="1"
                            fill="currentColor"
                            opacity="0.45"
                          />
                          <rect
                            x="2"
                            y="5"
                            width="12"
                            height="9"
                            rx="2"
                            stroke="currentColor"
                            strokeWidth="1.4"
                          />
                        </svg>
                        <span>Showcase</span>
                      </button>
                      <button
                        type="button"
                        className={`projects-view-btn${projectViewMode === 'grid' ? ' is-active' : ''}`}
                        aria-pressed={projectViewMode === 'grid'}
                        onClick={() => handleChangeProjectViewMode('grid')}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 16 16"
                          fill="none"
                          aria-hidden="true"
                        >
                          <rect
                            x="2"
                            y="2"
                            width="5"
                            height="5"
                            rx="1.2"
                            stroke="currentColor"
                            strokeWidth="1.4"
                          />
                          <rect
                            x="9"
                            y="2"
                            width="5"
                            height="5"
                            rx="1.2"
                            stroke="currentColor"
                            strokeWidth="1.4"
                          />
                          <rect
                            x="2"
                            y="9"
                            width="5"
                            height="5"
                            rx="1.2"
                            stroke="currentColor"
                            strokeWidth="1.4"
                          />
                          <rect
                            x="9"
                            y="9"
                            width="5"
                            height="5"
                            rx="1.2"
                            stroke="currentColor"
                            strokeWidth="1.4"
                          />
                        </svg>
                        <span>Grid</span>
                      </button>
                    </div>

                    <div className="section-meta-badge">
                      <span>PORTFOLIO</span>
                      <strong>
                        {liveProjectCount} Live · {sortedProjects.length} Total
                      </strong>
                    </div>
                  </div>
                ) : null
              }
            />

            {(() => {
              const sharedProjectViewProps = {
                projects: sortedProjects,
                isPreviewModalOpen: Boolean(expandedProject),
                onOpenPreview: handleOpenPreview,
                showReviewsIntegration:
                  portfolio.reviewsSection?.visible !== false &&
                  portfolio.reviewsSection?.showProjectBadges !== false,
                reviews,
                reviewsByTarget: reviewsSummary?.byTarget,
                expandedReviewProjects,
                onToggleProjectReviews: handleToggleProjectReviews,
                onViewProjectReviews: handleViewProjectReviews,
                onReviewProject: handleOpenProjectReview,
                onEditReview: handleEditReview,
                onDeleteReview: handleDeleteReview,
                deletingReviewId,
                experiencesByProject,
                onSelectExperience: handleSelectExperience,
              }

              return projectViewMode === 'showcase' ? (
                <ProjectsShowcase
                  {...sharedProjectViewProps}
                  focusedProjectId={focusedShowcaseProject.id}
                  focusedProjectSignal={focusedShowcaseProject.signal}
                />
              ) : (
                <ProjectsGrid {...sharedProjectViewProps} />
              )
            })()}
          </section>
        )}

        <ServicesSection
          servicesSection={portfolio.servicesSection}
          services={services}
          loading={servicesLoading}
          onNavigate={onNavigate}
        />

        <SkillsSection
          skillsSection={portfolio.skillsSection}
          skills={visibleSkills}
        />

        {portfolio.training?.visible !== false && (
          <section
            id="training"
            className="section training-section"
            aria-labelledby="training-heading"
          >
            <p className="section-label" data-reveal="up" data-reveal-order="1">
              {portfolio.training.label}
            </p>

            <div className="training-heading">
              <div data-reveal="up" data-reveal-order="2">
                <h2 id="training-heading">{portfolio.training.heading}</h2>
                <p>{renderRichText(portfolio.training.description)}</p>
              </div>

              {(portfolio.training.metaLabel || portfolio.training.metaValue) && (
                <div className="training-meta" data-reveal="soft" data-reveal-order="3">
                  <span>{portfolio.training.metaLabel}</span>
                  <strong>{portfolio.training.metaValue}</strong>
                </div>
              )}
            </div>

            {visibleTrainingMedia.length > 0 && (
              <TrainingCarousel
                key={trainingMediaKey}
                mediaItems={visibleTrainingMedia}
              />
            )}

            {visibleTrainingDetails.length > 0 && (
              <div className="training-details">
                {visibleTrainingDetails.map((detail) => (
                  <article key={detail.id} data-reveal="up">
                    <p className="training-detail-label">{detail.label}</p>
                    <h3>{detail.title}</h3>
                    <p>{detail.description}</p>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {portfolio.credentialsSection?.visible !== false && (
          <section
            id="credentials"
            className="section credentials-section"
            aria-labelledby="credentials-heading"
          >
            <SectionHeader
              label={portfolio.credentialsSection.label}
              heading={portfolio.credentialsSection.heading}
              headingId="credentials-heading"
              aside={
                totalPublishedCredentials > 0 ? (
                  <div className="section-meta-badge">
                    <span>VERIFIED</span>
                    <strong>{totalPublishedCredentials} Credentials</strong>
                  </div>
                ) : null
              }
            />

            {(smartCredentialFilters.shouldShowFilters ||
              totalPublishedCredentials > DEFAULT_COLLAPSED_CREDENTIALS_LIMIT) && (
              <div
                className="credentials-filter-bar"
                role="region"
                aria-label="Filter credentials"
                data-reveal="soft"
              >
                {smartCredentialFilters.shouldShowFilters && (
                  <div className="credentials-filter-chips">
                    <button
                      type="button"
                      className={`catalog-chip-btn${activeCredentialFilterKey === 'all' ? ' is-active' : ''}`}
                      onClick={() => {
                        setCredentialFilterKey('all')
                        setCredentialsExpanded(false)
                      }}
                    >
                      All ({smartCredentialFilters.allCount})
                    </button>

                    {smartCredentialFilters.typeFilters.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        className={`catalog-chip-btn${activeCredentialFilterKey === opt.key ? ' is-active' : ''}`}
                        onClick={() => {
                          setCredentialFilterKey((prev) =>
                            prev === opt.key ? 'all' : opt.key
                          )
                          setCredentialsExpanded(false)
                        }}
                      >
                        {opt.label} ({opt.count})
                      </button>
                    ))}

                    {smartCredentialFilters.typeFilters.length > 0 &&
                      smartCredentialFilters.categoryFilters.length > 0 && (
                        <span
                          className="credentials-filter-divider"
                          aria-hidden="true"
                        />
                      )}

                    {smartCredentialFilters.categoryFilters.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        className={`catalog-chip-btn${activeCredentialFilterKey === opt.key ? ' is-active' : ''}`}
                        onClick={() => {
                          setCredentialFilterKey((prev) =>
                            prev === opt.key ? 'all' : opt.key
                          )
                          setCredentialsExpanded(false)
                        }}
                      >
                        {opt.label} ({opt.count})
                      </button>
                    ))}
                  </div>
                )}

                {totalPublishedCredentials > DEFAULT_COLLAPSED_CREDENTIALS_LIMIT && (
                  <div className="credentials-search-wrap">
                    <label className="sr-only" htmlFor="credentials-home-search">
                      Search credentials
                    </label>
                    <input
                      id="credentials-home-search"
                      type="search"
                      className="catalog-search-input credentials-search-input"
                      placeholder="Search credentials, issuers, skills..."
                      value={credentialSearch}
                      onChange={(e) => {
                        setCredentialSearch(e.target.value)
                        setCredentialsExpanded(false)
                      }}
                    />
                  </div>
                )}
              </div>
            )}

            {credentialsWindow.visibleItems.length === 0 ? (
              <div
                className="experience-empty-card"
                style={{ marginTop: 28 }}
                data-reveal="up"
              >
                <span className="experience-empty-kicker">CREDENTIALS SEARCH</span>
                <h3>
                  No credentials match &ldquo;{credentialSearch.trim()}&rdquo;
                </h3>
                <p>
                  Clear the search text to view all published degrees,
                  certifications, and courses.
                </p>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setCredentialSearch('')
                    setCredentialFilterKey('all')
                  }}
                >
                  Clear search
                </button>
              </div>
            ) : (
              <CredentialsGrid
                credentials={credentialsWindow.visibleItems}
                onOpenCredential={handleOpenCredential}
              />
            )}

            {credentialsWindow.hasOverflow && (
              <div className="credentials-expand-bar" data-reveal="soft">
                <span className="credentials-expand-status">
                  Showing {credentialsWindow.visibleItems.length} of{' '}
                  {credentialsWindow.totalCount} credentials
                </span>
                <button
                  type="button"
                  className="secondary-button credentials-expand-btn"
                  aria-expanded={credentialsWindow.isExpanded}
                  onClick={() => {
                    const nextExpanded = !credentialsWindow.isExpanded
                    setCredentialsExpanded(nextExpanded)
                    if (!nextExpanded && typeof document !== 'undefined') {
                      document
                        .getElementById('credentials')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }
                  }}
                >
                  <span>
                    {credentialsWindow.isExpanded
                      ? `Hide list (Show ${credentialsWindow.collapsedLimit})`
                      : `Expand list (+${credentialsWindow.hiddenCount} more)`}
                  </span>
                  <span aria-hidden="true">
                    {credentialsWindow.isExpanded ? '↑' : '↓'}
                  </span>
                </button>
              </div>
            )}

            {portfolio.credentialsSection.summary && (
              <p className="credentials-summary" data-reveal="soft">
                {portfolio.credentialsSection.summary}
              </p>
            )}
          </section>
        )}

        <ExtrasSection
          extrasSection={portfolio.extrasSection}
          extras={visibleExtras}
          isPreviewModalOpen={Boolean(expandedProject)}
          onOpenPreview={handleOpenPreview}
        />

        {portfolio.reviewsSection?.visible !== false && (
          <ReviewsSection
            sectionConfig={portfolio.reviewsSection}
            projects={sortedProjects}
            reviews={reviews}
            summary={reviewsSummary}
            activeFilter={reviewFilter}
            onChangeFilter={setReviewFilter}
            onOpenWriteReview={handleOpenWriteReview}
            onEditReview={handleEditReview}
            onDeleteReview={handleDeleteReview}
            deletingReviewId={deletingReviewId}
            actionFeedback={reviewActionFeedback}
            onDismissFeedback={() => setReviewActionFeedback(null)}
            loading={reviewsLoading}
          />
        )}

        <ContactSection
          contact={portfolio.contact}
          actions={visibleContactActions}
          location={location}
        />
      </main>

      <SiteFooter
        footerLeftText={footerLeftText}
        footerRightText={footerRightText}
        brandName={brandName}
        navLinks={visibleNavLinks}
      />

      {expandedProject && (
        <ProjectPreviewModal
          key={expandedProject.id}
          project={expandedProject}
          reviews={reviews}
          onClose={handleClosePreview}
          onReviewProject={handleOpenProjectReview}
          onEditReview={handleEditReview}
          onDeleteReview={handleDeleteReview}
          deletingReviewId={deletingReviewId}
        />
      )}

      {expandedCredential && (
        <CredentialModal
          key={expandedCredential.id}
          credential={expandedCredential}
          allProjects={sortedProjects}
          onNavigateProject={(projectId) => {
            handleCloseCredential()
            handleNavigateProject(projectId)
          }}
          onClose={handleCloseCredential}
        />
      )}

      {reviewModalState.open && (
        <ReviewModal
          key={reviewModalState.sessionKey}
          isOpen={reviewModalState.open}
          onClose={handleCloseReviewModal}
          projects={sortedProjects}
          initialTarget={reviewModalState.target}
          lockTarget={reviewModalState.lockTarget}
          inviteCode={inviteCode}
          inviteInfo={inviteInfo}
          challengeToken={reviewChallengeToken}
          onChallengeRefresh={setReviewChallengeToken}
          moderationMode={reviewsSettings.moderationMode}
          publicSubmissionsEnabled={reviewsSettings.publicSubmissionsEnabled}
          turnstileSiteKey={turnstileSiteKey}
          editingReview={reviewModalState.editingReview}
          onSubmitted={handleReviewSubmitted}
          onJumpToProject={(projectId) => {
            handleCloseReviewModal()
            if (projectId) {
              setExpandedReviewProjects((prev) => ({ ...prev, [projectId]: true }))
              handleNavigateProject(projectId)
            }
          }}
        />
      )}
    </div>
  )
}
