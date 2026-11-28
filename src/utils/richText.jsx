/**
 * Render **bold** inline markdown spans safely as React nodes without raw HTML injection.
 */
export function renderRichText(text) {
  if (typeof text !== 'string' || !text.includes('**')) {
    return text
  }
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return parts.map((segment, index) => {
    if (segment.startsWith('**') && segment.endsWith('**') && segment.length > 4) {
      return <strong key={index}>{segment.slice(2, -2)}</strong>
    }
    return segment
  })
}
