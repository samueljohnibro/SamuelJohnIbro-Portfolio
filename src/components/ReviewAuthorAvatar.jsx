import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  getReviewerInitials,
  repairStoredProfiles,
} from '../data/reviewsMeta.js'
import { useImageBrokenCheck } from '../utils/imageFallback.js'
import { PlatformIcon } from './ProfilePlatformBadge.jsx'

export function ReviewAuthorAvatar({
  review,
  size = 'md',
  className = '',
  onPopoverVisibilityChange,
}) {
  const [failedAvatarUrl, setFailedAvatarUrl] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [coords, setCoords] = useState(null)
  const triggerRef = useRef(null)
  const popoverRef = useRef(null)
  const closeTimerRef = useRef(null)
  const avatarImgRef = useRef(null)

  const profiles = repairStoredProfiles(review?.profiles).profiles
  const hasProfiles = profiles.length > 0
  const avatarUrl = review?.avatarUrl || ''
  const showImage = Boolean(avatarUrl && failedAvatarUrl !== avatarUrl)
  const handleAvatarBroken = useCallback(() => {
    if (avatarUrl) {
      setFailedAvatarUrl(avatarUrl)
    }
  }, [avatarUrl])
  useImageBrokenCheck(
    avatarImgRef,
    showImage ? avatarUrl : '',
    handleAvatarBroken,
    { rejectTinyPlaceholder: true }
  )
  const initials = getReviewerInitials(review?.reviewerName)

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const updatePosition = useCallback(() => {
    const el = triggerRef.current
    if (!el || typeof window === 'undefined') return
    const rect = el.getBoundingClientRect()
    const popoverWidth = Math.min(310, window.innerWidth - 24)
    const preferredLeft = rect.left
    const clampedLeft = Math.max(
      12,
      Math.min(preferredLeft, window.innerWidth - popoverWidth - 12)
    )
    const placeBelow = rect.top < 220
    setCoords({
      left: clampedLeft,
      top: placeBelow ? rect.bottom + 10 : undefined,
      bottom: placeBelow ? undefined : window.innerHeight - rect.top + 10,
      width: popoverWidth,
      placeBelow,
    })
  }, [])

  const setVisibility = useCallback(
    (next) => {
      setIsOpen(next)
      onPopoverVisibilityChange?.(next)
    },
    [onPopoverVisibilityChange]
  )

  const openPopover = useCallback(() => {
    clearCloseTimer()
    updatePosition()
    setVisibility(true)
  }, [clearCloseTimer, setVisibility, updatePosition])

  const scheduleClose = useCallback(() => {
    clearCloseTimer()
    closeTimerRef.current = window.setTimeout(() => {
      setVisibility(false)
    }, 180)
  }, [clearCloseTimer, setVisibility])

  useEffect(() => {
    return () => clearCloseTimer()
  }, [clearCloseTimer])

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return undefined
    const handleOutside = (event) => {
      if (
        triggerRef.current?.contains(event.target) ||
        popoverRef.current?.contains(event.target)
      ) {
        return
      }
      clearCloseTimer()
      setVisibility(false)
    }
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        clearCloseTimer()
        setVisibility(false)
      }
    }
    const handleReposition = () => updatePosition()

    document.addEventListener('click', handleOutside)
    document.addEventListener('keydown', handleEscape)
    window.addEventListener('scroll', handleReposition, true)
    window.addEventListener('resize', handleReposition)
    return () => {
      document.removeEventListener('click', handleOutside)
      document.removeEventListener('keydown', handleEscape)
      window.removeEventListener('scroll', handleReposition, true)
      window.removeEventListener('resize', handleReposition)
    }
  }, [clearCloseTimer, isOpen, setVisibility, updatePosition])

  const sizeClass = size === 'sm' ? ' is-sm' : size === 'xs' ? ' is-xs' : ''

  const avatarVisual = showImage ? (
    <img
      ref={avatarImgRef}
      src={review.avatarUrl}
      alt={review.reviewerName}
      className="review-author-avatar-img"
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={(e) => {
        if (
          e.currentTarget.naturalWidth <= 1 &&
          e.currentTarget.naturalHeight <= 1
        ) {
          handleAvatarBroken()
        }
      }}
      onError={handleAvatarBroken}
    />
  ) : (
    <span className="review-author-avatar-initials" aria-hidden="true">
      {initials}
    </span>
  )

  if (!hasProfiles) {
    return (
      <div
        className={`review-author-avatar${sizeClass}${className ? ` ${className}` : ''}`}
        aria-hidden="true"
      >
        {avatarVisual}
      </div>
    )
  }

  const popoverNode =
    isOpen && coords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            className={`review-avatar-popover is-portal is-open${coords.placeBelow ? ' is-below' : ''}`}
            role="region"
            aria-label={`${review.reviewerName}'s tagged profiles`}
            style={{
              left: `${coords.left}px`,
              top: coords.top !== undefined ? `${coords.top}px` : 'auto',
              bottom: coords.bottom !== undefined ? `${coords.bottom}px` : 'auto',
              minWidth: `${Math.min(248, coords.width)}px`,
              maxWidth: `${coords.width}px`,
            }}
            onPointerEnter={(e) => {
              if (e.pointerType !== 'mouse') return
              clearCloseTimer()
            }}
            onPointerLeave={(e) => {
              if (e.pointerType !== 'mouse') return
              scheduleClose()
            }}
          >
            <div className="review-popover-head">
              <span className="review-popover-title">
                Tagged {profiles.length === 1 ? 'Profile' : 'Profiles'}
              </span>
              <span className="review-popover-sub">{review.reviewerName}</span>
            </div>

            <div className="review-popover-links">
              {profiles.map((profile, idx) => (
                <a
                  key={`${review.id}-pop-${idx}`}
                  href={profile.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow ugc"
                  className={`review-popover-link platform-${profile.platform || 'website'}`}
                  title={profile.url}
                >
                  <PlatformIcon platform={profile.platform} />
                  <span className="review-popover-link-meta">
                    <strong className="review-popover-platform">
                      {profile.label || 'Profile'}
                    </strong>
                    <span className="review-popover-handle">
                      {profile.handle || profile.display || profile.url}
                    </span>
                  </span>
                  <span className="review-popover-arrow" aria-hidden="true">
                    ↗
                  </span>
                </a>
              ))}
            </div>
          </div>,
          document.body
        )
      : null

  return (
    <div
      className={`review-avatar-popover-wrap${isOpen ? ' is-open' : ''}`}
      onPointerEnter={(e) => {
        if (e.pointerType !== 'mouse') return
        openPopover()
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'mouse') return
        scheduleClose()
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        data-profile-count={profiles.length}
        className={`review-author-avatar${sizeClass} review-author-avatar-interactive${className ? ` ${className}` : ''}`}
        onClick={(e) => {
          e.stopPropagation()
          clearCloseTimer()
          if (isOpen) {
            setVisibility(false)
          } else {
            updatePosition()
            setVisibility(true)
          }
        }}
        onFocus={openPopover}
        onBlur={(e) => {
          if (popoverRef.current?.contains(e.relatedTarget)) return
          scheduleClose()
        }}
        aria-expanded={isOpen}
        aria-haspopup="true"
        aria-label={`${review.reviewerName} (${profiles.length} tagged ${profiles.length === 1 ? 'profile' : 'profiles'})`}
      >
        {avatarVisual}
        <span className="review-avatar-link-badge" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="none">
            <path
              d="M4.75 11.25L11.25 4.75M6.25 4.75H11.25V9.75"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </button>
      {popoverNode}
    </div>
  )
}
