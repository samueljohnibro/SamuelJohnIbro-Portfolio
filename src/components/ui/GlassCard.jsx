export function GlassCard({
  as: Tag = 'article',
  className = '',
  children,
  ...rest
}) {
  const classes = ['glass-surface', className].filter(Boolean).join(' ')
  return (
    <Tag className={classes} {...rest}>
      {children}
    </Tag>
  )
}
