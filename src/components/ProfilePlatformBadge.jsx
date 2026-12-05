export function PlatformIcon({ platform = 'website' }) {
  switch (platform) {
    case 'linkedin':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="currentColor"
            d="M6.94 8.5H3.56V19.5H6.94V8.5ZM5.25 3.5C4.14 3.5 3.25 4.39 3.25 5.5C3.25 6.6 4.14 7.5 5.25 7.5C6.35 7.5 7.25 6.6 7.25 5.5C7.25 4.39 6.35 3.5 5.25 3.5ZM20.44 13.02C20.44 9.88 18.76 8.22 16.16 8.22C14.37 8.22 13.48 9.2 13.02 9.93V8.5H9.65C9.7 9.48 9.65 19.5 9.65 19.5H13.02V13.36C13.02 13.02 13.05 12.69 13.15 12.45C13.42 11.78 14.03 11.09 15.07 11.09C16.41 11.09 17.06 12.11 17.06 13.6V19.5H20.44V13.02Z"
          />
        </svg>
      )
    case 'github':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="currentColor"
            d="M12 2C6.48 2 2 6.58 2 12.23C2 16.75 4.87 20.58 8.84 21.93C9.34 22.02 9.52 21.71 9.52 21.44C9.52 21.2 9.51 20.4 9.51 19.55C7 20.02 6.35 18.92 6.15 18.35C6.04 18.06 5.55 17.18 5.12 16.94C4.77 16.75 4.27 16.28 5.11 16.27C5.9 16.26 6.46 17.01 6.65 17.32C7.55 18.87 8.99 18.43 9.56 18.17C9.65 17.5 9.91 17.06 10.2 16.81C7.98 16.55 5.66 15.67 5.66 11.77C5.66 10.66 6.05 9.74 6.69 9.03C6.59 8.77 6.24 7.72 6.79 6.3C6.79 6.3 7.63 6.03 9.54 7.35C10.34 7.12 11.19 7.01 12.04 7.01C12.89 7.01 13.74 7.12 14.54 7.35C16.45 6.02 17.29 6.3 17.29 6.3C17.84 7.72 17.49 8.77 17.39 9.03C18.03 9.74 18.42 10.65 18.42 11.77C18.42 15.68 16.09 16.55 13.87 16.81C14.24 17.13 14.56 17.75 14.56 18.71C14.56 20.09 14.55 21.1 14.55 21.44C14.55 21.71 14.73 22.03 15.24 21.93C19.14 20.58 22 16.74 22 12.23C22 6.58 17.52 2 12 2Z"
          />
        </svg>
      )
    case 'x':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="currentColor"
            d="M18.244 2.25H21.552L14.325 10.51L22.827 21.75H16.17L10.956 14.933L4.99 21.75H1.68L9.41 12.915L1.254 2.25H8.08L12.793 8.481L18.244 2.25ZM17.083 19.77H18.916L7.084 4.126H5.117L17.083 19.77Z"
          />
        </svg>
      )
    case 'instagram':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            d="M7.5 3.5H16.5C18.71 3.5 20.5 5.29 20.5 7.5V16.5C20.5 18.71 18.71 20.5 16.5 20.5H7.5C5.29 20.5 3.5 18.71 3.5 16.5V7.5C3.5 5.29 5.29 3.5 7.5 3.5Z"
          />
          <circle cx="12" cy="12" r="3.8" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="17.2" cy="6.8" r="1" fill="currentColor" />
        </svg>
      )
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="currentColor"
            d="M21.58 7.19C21.35 6.33 20.67 5.65 19.81 5.42C18.25 5 12 5 12 5C12 5 5.75 5 4.19 5.42C3.33 5.65 2.65 6.33 2.42 7.19C2 8.75 2 12 2 12C2 12 2 15.25 2.42 16.81C2.65 17.67 3.33 18.35 4.19 18.58C5.75 19 12 19 12 19C12 19 18.25 19 19.81 18.58C20.67 18.35 21.35 17.67 21.58 16.81C22 15.25 22 12 22 12C22 12 22 8.75 21.58 7.19ZM10 15V9L15.2 12L10 15Z"
          />
        </svg>
      )
    case 'facebook':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="currentColor"
            d="M13.5 21V12.8H16.2L16.6 9.6H13.5V7.55C13.5 6.62 13.76 6 15.09 6H16.75V3.14C16.46 3.1 15.48 3 14.34 3C11.95 3 10.31 4.46 10.31 7.14V9.6H7.55V12.8H10.31V21H13.5Z"
          />
        </svg>
      )
    case 'tiktok':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="currentColor"
            d="M16.6 5.82C15.91 5.04 15.5 4.02 15.5 2.9H12.4V15.4C12.4 16.83 11.24 18 9.8 18C8.36 18 7.2 16.83 7.2 15.4C7.2 13.97 8.36 12.8 9.8 12.8C10.07 12.8 10.33 12.84 10.57 12.92V9.74C10.32 9.7 10.06 9.68 9.8 9.68C6.65 9.68 4.1 12.24 4.1 15.4C4.1 18.56 6.65 21.1 9.8 21.1C12.95 21.1 15.5 18.56 15.5 15.4V9.04C16.75 9.94 18.29 10.47 19.95 10.47V7.38C18.67 7.38 17.48 6.8 16.6 5.82Z"
          />
        </svg>
      )
    case 'threads':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            d="M19.5 12C19.5 7.5 16.4 4 12 4C7.6 4 4.5 7.5 4.5 12C4.5 16.5 7.6 20 12 20C14.7 20 16.9 18.9 18.2 17.2M15.4 12C15.4 14.1 14 15.5 12 15.5C10.2 15.5 9 14.2 9 12.4C9 10.7 10.3 9.5 12.1 9.5C13.9 9.5 15.2 10.5 15.4 12ZM15.4 12C15.6 13.7 16.7 14.5 17.9 14.2C18.9 13.9 19.5 13 19.5 11.7"
          />
        </svg>
      )
    case 'telegram':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="currentColor"
            d="M21.4 4.3L3.1 11.4C1.9 11.9 1.9 12.6 2.9 12.9L7.6 14.4L18.4 7.6C18.9 7.3 19.4 7.5 19 7.8L10.3 15.7L10 20.1C10.5 20.1 10.7 19.9 11 19.6L13.4 17.3L18.4 21C19.3 21.5 20 21.2 20.2 20.1L22.5 5.7C22.8 4.4 22.1 3.9 21.4 4.3Z"
          />
        </svg>
      )
    case 'bluesky':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="currentColor"
            d="M12 10.8C10.9 8.6 8 4.7 5.3 3.4C3.1 2.3 2.3 3.4 2.3 5.2C2.3 7.6 3.6 11.6 4.7 12.9C6 14.4 8.2 14.8 9.9 14.5C7 15 4.4 16.1 6.7 18.8C9.2 21.6 11.1 18.4 12 16.4C12.9 18.4 14.8 21.6 17.3 18.8C19.6 16.1 17 15 14.1 14.5C15.8 14.8 18 14.4 19.3 12.9C20.4 11.6 21.7 7.6 21.7 5.2C21.7 3.4 20.9 2.3 18.7 3.4C16 4.7 13.1 8.6 12 10.8Z"
          />
        </svg>
      )
    case 'twitch':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="currentColor"
            d="M4.3 3L3 6.3V19.3H7.5V22L10.3 19.3H14.5L21 12.8V3H4.3ZM19 11.9L15.7 15.2H11.5L8.7 17.9V15.2H5.2V5H19V11.9ZM15.5 7.5H13.5V12.5H15.5V7.5ZM11 7.5H9V12.5H11V7.5Z"
          />
        </svg>
      )
    case 'reddit':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <circle cx="12" cy="13.5" r="7" fill="none" stroke="currentColor" strokeWidth="1.7" />
          <circle cx="9.5" cy="12.8" r="1.1" fill="currentColor" />
          <circle cx="14.5" cy="12.8" r="1.1" fill="currentColor" />
          <path fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" d="M9.6 16C10.8 16.9 13.2 16.9 14.4 16M12 6.5L13.5 3.5L17.5 4.5" />
        </svg>
      )
    case 'gitlab':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="currentColor"
            d="M12 20.5L15.6 9.5H8.4L12 20.5ZM12 20.5L8.4 9.5H3.3L12 20.5ZM3.3 9.5L2.2 12.8C2.1 13.1 2.2 13.5 2.5 13.7L12 20.5L3.3 9.5ZM3.3 9.5H8.4L6.2 2.8C6.1 2.5 5.6 2.5 5.5 2.8L3.3 9.5ZM12 20.5L15.6 9.5H20.7L12 20.5ZM20.7 9.5L21.8 12.8C21.9 13.1 21.8 13.5 21.5 13.7L12 20.5L20.7 9.5ZM20.7 9.5H15.6L17.8 2.8C17.9 2.5 18.4 2.5 18.5 2.8L20.7 9.5Z"
          />
        </svg>
      )
    case 'snapchat':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
            d="M12 3.5C8.9 3.5 7 5.7 7 8.8V11.2L5.2 12.1C4.7 12.3 4.8 13.1 5.4 13.2L6.9 13.6C6.4 15.1 5 16.4 3.5 17C4.8 18.2 6.8 18.6 8.3 18.5C9.2 19.6 10.5 20.5 12 20.5C13.5 20.5 14.8 19.6 15.7 18.5C17.2 18.6 19.2 18.2 20.5 17C19 16.4 17.6 15.1 17.1 13.6L18.6 13.2C19.2 13.1 19.3 12.3 18.8 12.1L17 11.2V8.8C17 5.7 15.1 3.5 12 3.5Z"
          />
        </svg>
      )
    case 'medium':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <circle cx="7.2" cy="12" r="4.2" fill="currentColor" />
          <ellipse cx="14.8" cy="12" rx="2.3" ry="4" fill="currentColor" />
          <ellipse cx="19.3" cy="12" rx="1" ry="3.5" fill="currentColor" />
        </svg>
      )
    case 'pinterest':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="currentColor"
            d="M12 2.5C6.75 2.5 2.5 6.75 2.5 12C2.5 16.03 5.01 19.47 8.55 20.85C8.47 20.1 8.4 18.95 8.58 18.14L9.73 13.27C9.73 13.27 9.44 12.69 9.44 11.83C9.44 10.48 10.22 9.47 11.2 9.47C12.03 9.47 12.43 10.09 12.43 10.84C12.43 11.67 11.9 12.92 11.63 14.07C11.4 15.04 12.12 15.83 13.07 15.83C14.8 15.83 16.13 14.01 16.13 11.38C16.13 9.05 14.46 7.42 12.07 7.42C9.3 7.42 7.68 9.5 7.68 11.64C7.68 12.48 8 13.38 8.41 13.87C8.49 13.97 8.5 14.06 8.48 14.16L8.21 15.27C8.17 15.44 8.07 15.48 7.89 15.4C6.69 14.84 5.94 13.08 5.94 11.66C5.94 8.62 8.15 5.83 12.31 5.83C15.66 5.83 18.26 8.21 18.26 11.4C18.26 14.72 16.17 17.39 13.26 17.39C12.28 17.39 11.37 16.88 11.05 16.29L10.45 18.58C10.23 19.42 9.64 20.47 9.25 21.1C10.12 21.36 11.04 21.5 12 21.5C17.25 21.5 21.5 17.25 21.5 12C21.5 6.75 17.25 2.5 12 2.5Z"
          />
        </svg>
      )
    case 'devto':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <rect
            x="3"
            y="5.5"
            width="18"
            height="13"
            rx="2.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M6.4 9.5H7.7C8.6 9.5 9.2 10.1 9.2 12C9.2 13.9 8.6 14.5 7.7 14.5H6.4V9.5ZM11.3 9.5H13.6M11.3 12H13.1M11.3 14.5H13.6M11.3 9.5V14.5M15.4 9.5L16.7 14.5L18 9.5"
          />
        </svg>
      )
    case 'dribbble':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <circle cx="12" cy="12" r="8.8" fill="none" stroke="currentColor" strokeWidth="1.75" />
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            d="M8.8 3.9C11.4 7.3 13.4 11.2 14.8 19.9M3.5 10.8C9.2 10.9 14.4 9.6 18.3 6.2M5.5 17.8C9 14.1 13.7 12.6 20.6 13.6"
          />
        </svg>
      )
    case 'behance':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 8H8.2C9.4 8 10.2 8.7 10.2 9.8C10.2 10.8 9.5 11.4 8.5 11.6C9.7 11.8 10.6 12.5 10.6 13.8C10.6 15.1 9.6 16 8.2 16H4V8ZM4 11.7H8.2M14.2 8.5H18.4M13.5 13.3C13.5 11.6 14.7 10.4 16.4 10.4C18.1 10.4 19.3 11.6 19.3 13.3H13.5ZM13.5 13.3C13.5 15 14.7 16 16.6 16C17.6 16 18.5 15.6 19 14.9"
          />
        </svg>
      )
    case 'substack':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="currentColor"
            d="M5 4H19V6.2H5V4ZM5 8H19V10.2H5V8ZM5 12H19V20L12 16.2L5 20V12Z"
          />
        </svg>
      )
    case 'portfolio':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 7.5C4 6.4 4.9 5.5 6 5.5H18C19.1 5.5 20 6.4 20 7.5V17.5C20 18.6 19.1 19.5 18 19.5H6C4.9 19.5 4 18.6 4 17.5V7.5ZM9 5.5V4.5C9 3.67 9.67 3 10.5 3H13.5C14.33 3 15 3.67 15 4.5V5.5"
          />
        </svg>
      )
    default:
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="review-platform-icon">
          <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            d="M3.6 9H20.4M3.6 15H20.4M12 3C14.5 5.4 15.9 8.6 15.9 12C15.9 15.4 14.5 18.6 12 21M12 3C9.5 5.4 8.1 8.6 8.1 12C8.1 15.4 9.5 18.6 12 21"
          />
        </svg>
      )
  }
}

export function ProfileTagLink({ profile, reviewerName = 'Reviewer' }) {
  if (!profile?.url) return null

  return (
    <a
      href={profile.url}
      target="_blank"
      rel="noopener noreferrer nofollow ugc"
      className={`review-profile-chip platform-${profile.platform || 'website'}`}
      aria-label={`Visit ${reviewerName}'s ${profile.label || 'profile'} (${profile.display || profile.url})`}
      title={profile.url}
    >
      <PlatformIcon platform={profile.platform} />
      <span className="review-profile-chip-text">
        {profile.display || profile.label || 'Profile'}
      </span>
      <span className="review-profile-chip-arrow" aria-hidden="true">
        ↗
      </span>
    </a>
  )
}
