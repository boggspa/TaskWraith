import type { ReactElement } from 'react'

interface BlackboardRemoveAllButtonProps {
  className: string
  removing: boolean
  disabled: boolean
  onRemove: () => void
}

export function BlackboardRemoveAllButton({
  className,
  removing,
  disabled,
  onRemove
}: BlackboardRemoveAllButtonProps): ReactElement {
  return (
    <button
      type="button"
      className={className}
      disabled={disabled || removing}
      onClick={() => {
        if (window.confirm('Remove all posts from this Blackboard? This cannot be undone.')) {
          onRemove()
        }
      }}
      title={removing ? 'Removing all Blackboard posts…' : 'Remove all Blackboard posts'}
    >
      {removing ? 'Removing…' : 'Remove all'}
    </button>
  )
}
