export function LoadingSkeleton({
  label,
  variant,
  rows = 1
}: {
  label: string
  variant: 'sidebar' | 'heatmap' | 'dashboard' | 'transcript'
  rows?: number
}): React.JSX.Element {
  return (
    <div
      className={`loading-skeleton loading-skeleton--${variant}`}
      role="status"
      aria-label={label}
    >
      {Array.from({ length: rows }, (_, index) => (
        <span key={index} className="loading-skeleton__bar" aria-hidden />
      ))}
    </div>
  )
}
