import { useRef } from 'react'

/**
 * FIFA Quick-Match style Coverflow Card Carousel.
 *
 * Shows the currently focused choice prominently in the center, with the previous card
 * peeking on the left and the next card peeking on the right, plus tactile Left/Right
 * arrow controls, dot indicators, keyboard arrows, and touch swipe on mobile.
 */
export function ServiceCardCarousel({
  items = [],
  activeIndex = 0,
  onChangeIndex,
  onActivateCenter,
  renderCard,
  ariaLabel = 'Choose an option',
}) {
  const touchStartX = useRef(null)
  const count = Array.isArray(items) ? items.length : 0
  if (count === 0) return null

  const safeIdx = Math.max(0, Math.min(count - 1, Number(activeIndex) || 0))
  const canWrap = count >= 3
  const prevIdx = canWrap
    ? (safeIdx - 1 + count) % count
    : safeIdx > 0
      ? safeIdx - 1
      : -1
  const nextIdx = canWrap
    ? (safeIdx + 1) % count
    : safeIdx < count - 1
      ? safeIdx + 1
      : -1

  const goPrev = () => {
    if (prevIdx < 0) return
    onChangeIndex?.(prevIdx)
  }

  const goNext = () => {
    if (nextIdx < 0) return
    onChangeIndex?.(nextIdx)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      goPrev()
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      goNext()
    }
  }

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches?.[0]?.clientX ?? null
  }

  const handleTouchEnd = (e) => {
    if (touchStartX.current === null) return
    const endX = e.changedTouches?.[0]?.clientX ?? null
    if (endX !== null) {
      const dx = endX - touchStartX.current
      if (dx > 40) goPrev()
      else if (dx < -40) goNext()
    }
    touchStartX.current = null
  }

  return (
    <div
      className="fifa-carousel"
      role="region"
      aria-label={ariaLabel}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="fifa-carousel-stage">
        {/* Left Navigation Arrow */}
        {count > 1 && (
          <button
            type="button"
            className="fifa-nav-arrow fifa-nav-prev"
            aria-label="Previous option"
            disabled={prevIdx < 0}
            onClick={goPrev}
          >
            ‹
          </button>
        )}

        {/* 3-Slot Coverflow Track: Prev Peek | Center Active | Next Peek */}
        <div className={`fifa-carousel-track${count === 1 ? ' is-single' : ''}`}>
          {/* Left Peeking Card */}
          <div className="fifa-card-slot is-side is-left">
            {prevIdx >= 0 ? (
              <div
                className="fifa-side-clickable"
                role="button"
                tabIndex={-1}
                aria-label="Switch to previous option"
                onClick={goPrev}
              >
                {renderCard(items[prevIdx], {
                  position: 'prev',
                  isActive: false,
                  index: prevIdx,
                })}
              </div>
            ) : (
              <div className="fifa-side-spacer" aria-hidden="true" />
            )}
          </div>

          {/* Center Focused Card */}
          <div className="fifa-card-slot is-center">
            <div
              className="fifa-center-shell"
              onClick={() => onActivateCenter?.(items[safeIdx], safeIdx)}
            >
              {renderCard(items[safeIdx], {
                position: 'center',
                isActive: true,
                index: safeIdx,
              })}
            </div>
          </div>

          {/* Right Peeking Card */}
          <div className="fifa-card-slot is-side is-right">
            {nextIdx >= 0 ? (
              <div
                className="fifa-side-clickable"
                role="button"
                tabIndex={-1}
                aria-label="Switch to next option"
                onClick={goNext}
              >
                {renderCard(items[nextIdx], {
                  position: 'next',
                  isActive: false,
                  index: nextIdx,
                })}
              </div>
            ) : (
              <div className="fifa-side-spacer" aria-hidden="true" />
            )}
          </div>
        </div>

        {/* Right Navigation Arrow */}
        {count > 1 && (
          <button
            type="button"
            className="fifa-nav-arrow fifa-nav-next"
            aria-label="Next option"
            disabled={nextIdx < 0}
            onClick={goNext}
          >
            ›
          </button>
        )}
      </div>

      {/* Compact Dots & Position Counter */}
      {count > 1 && (
        <div className="fifa-carousel-dots-row">
          <div className="fifa-carousel-dots" role="tablist" aria-label="Choose slide">
            {items.map((item, idx) => (
              <button
                key={item?.id || item?.slug || idx}
                type="button"
                role="tab"
                aria-selected={idx === safeIdx}
                aria-label={`Option ${idx + 1} of ${count}`}
                className={`fifa-dot${idx === safeIdx ? ' is-active' : ''}`}
                onClick={() => onChangeIndex?.(idx)}
              />
            ))}
          </div>
          <span className="fifa-carousel-counter">
            {safeIdx + 1} of {count}
          </span>
        </div>
      )}
    </div>
  )
}
