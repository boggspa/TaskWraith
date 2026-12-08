// Provider Hub's settings vocabulary for TaskWraith: a titled group holding
// one rounded panel whose rows are split by hairlines, each row opening in
// place. A row header carries a mark (logo or glyph) with a status light, a
// name, one status line, an optional trailing note and a chevron that turns
// down while the row is open. The body sits under a hairline in the row's
// accent tint and uses small uppercase section labels.
//
// Purely presentational: the caller owns which row is open and what each
// body renders. Every dependency is renderer-local, so this adds no
// renderer→main runtime edge.

import type React from 'react'
import type { ProviderAuthVariant } from '../../lib/providerAuthSummary'
import './SettingsDisclosureRows.css'

function settingsDisclosureHeaderId(idPrefix: string, id: string): string {
  return `${idPrefix}-header-${id}`
}

function settingsDisclosureBodyId(idPrefix: string, id: string): string {
  return `${idPrefix}-body-${id}`
}

export interface SettingsDisclosureToolbarProps {
  query: string
  onQueryChange: (query: string) => void
  placeholder: string
  /** Monospaced counts on the right, e.g. "4 connected · 10 providers". */
  summary?: React.ReactNode
  onRefresh?: () => void
  refreshDisabled?: boolean
  refreshTitle?: string
}

export function SettingsDisclosureToolbar({
  query,
  onQueryChange,
  placeholder,
  summary,
  onRefresh,
  refreshDisabled,
  refreshTitle
}: SettingsDisclosureToolbarProps): React.JSX.Element {
  return (
    <div className="settings-disclosure-toolbar">
      <label className="settings-disclosure-filter">
        <svg
          className="settings-disclosure-filter-icon"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="7" cy="7" r="4.2" />
          <path d="m10.3 10.3 3.2 3.2" />
        </svg>
        <input
          type="text"
          value={query}
          placeholder={placeholder}
          aria-label={placeholder}
          spellCheck={false}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query) {
              event.preventDefault()
              onQueryChange('')
            }
          }}
        />
        {query && (
          <button
            type="button"
            className="settings-disclosure-filter-clear"
            aria-label="Clear filter"
            onClick={() => onQueryChange('')}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="8" cy="8" r="6.5" fill="currentColor" />
              <path
                d="m5.8 5.8 4.4 4.4m0-4.4-4.4 4.4"
                stroke="var(--settings-disclosure-clear-ink)"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </button>
        )}
      </label>
      {summary && <span className="settings-disclosure-stats">{summary}</span>}
      {onRefresh && (
        <button
          type="button"
          className="settings-disclosure-button"
          onClick={onRefresh}
          disabled={refreshDisabled}
          title={refreshTitle}
        >
          Refresh
        </button>
      )}
    </div>
  )
}

export interface SettingsDisclosureGroupProps {
  title: string
  detail?: React.ReactNode
  children: React.ReactNode
}

export function SettingsDisclosureGroup({
  title,
  detail,
  children
}: SettingsDisclosureGroupProps): React.JSX.Element {
  return (
    <section className="settings-disclosure-group" aria-label={title}>
      <div className="settings-disclosure-group-heading">
        <h4>{title}</h4>
        {detail && <p>{detail}</p>}
      </div>
      <div className="settings-disclosure-panel">{children}</div>
    </section>
  )
}

export type SettingsDisclosureStatusTone = 'default' | 'warning' | 'danger'

export interface SettingsDisclosureRowProps {
  id: string
  idPrefix: string
  /** Logo or glyph, drawn in a 30px square. */
  mark: React.ReactNode
  /** Status light at the mark's corner; omitted for rows with no status. */
  light?: ProviderAuthVariant | null
  /** Fades the mark, for providers that are not connected. */
  dimmed?: boolean
  title: string
  status?: React.ReactNode
  statusTone?: SettingsDisclosureStatusTone
  /** Short plain note on the right (never a control: the header is a button). */
  trailing?: React.ReactNode
  /** CSS colour for the open row's tint and focus ring. */
  accent?: string
  /** Provider id stamped on the header, for styling and tests. */
  provider?: string
  expanded: boolean
  onToggle: (id: string) => void
  /** Rendered only while the row is open. */
  children?: React.ReactNode
}

export function SettingsDisclosureRow({
  id,
  idPrefix,
  mark,
  light,
  dimmed,
  title,
  status,
  statusTone = 'default',
  trailing,
  accent,
  provider,
  expanded,
  onToggle,
  children
}: SettingsDisclosureRowProps): React.JSX.Element {
  const headerId = settingsDisclosureHeaderId(idPrefix, id)
  const bodyId = settingsDisclosureBodyId(idPrefix, id)
  return (
    <div
      className={['settings-disclosure-row', expanded ? 'is-expanded' : '']
        .filter(Boolean)
        .join(' ')}
      data-disclosure-row={id}
      style={
        accent ? ({ '--settings-disclosure-accent': accent } as React.CSSProperties) : undefined
      }
    >
      <button
        type="button"
        id={headerId}
        className="settings-disclosure-row-header"
        aria-expanded={expanded}
        aria-controls={bodyId}
        data-provider={provider}
        onClick={() => onToggle(id)}
      >
        <span
          className={['settings-disclosure-mark', dimmed ? 'is-dimmed' : '']
            .filter(Boolean)
            .join(' ')}
        >
          <span className="settings-disclosure-mark-art">{mark}</span>
          {light && (
            <span
              className={`settings-provider-auth-status-dot settings-provider-auth-status-dot-${light} settings-disclosure-light`}
              aria-hidden="true"
            />
          )}
        </span>
        <span className="settings-disclosure-title-block">
          <span className="settings-disclosure-title">{title}</span>
          {status && (
            <span className="settings-disclosure-status" data-tone={statusTone}>
              {status}
            </span>
          )}
        </span>
        {trailing && <span className="settings-disclosure-trailing">{trailing}</span>}
        <svg
          className="settings-disclosure-chevron"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 3.8 4.2 4.2L6 12.2" />
        </svg>
      </button>
      {expanded && (
        <div
          className="settings-disclosure-row-body"
          id={bodyId}
          role="region"
          aria-labelledby={headerId}
          data-provider-pane={id}
        >
          {children}
        </div>
      )}
    </div>
  )
}

export interface SettingsDisclosureSectionLabelProps {
  children: React.ReactNode
  trailing?: React.ReactNode
}

/** Small uppercase label that opens a section of a row body (ACCOUNTS, CREDENTIAL). */
export function SettingsDisclosureSectionLabel({
  children,
  trailing
}: SettingsDisclosureSectionLabelProps): React.JSX.Element {
  return (
    <div className="settings-disclosure-section-label">
      <span>{children}</span>
      {trailing && <span>{trailing}</span>}
    </div>
  )
}

export type SettingsDisclosureGlyphKind =
  | 'install'
  | 'folder'
  | 'tools'
  | 'usage'
  | 'cache'
  | 'policy'
  | 'audit'

/** Monoline marks for the page's non-provider rows, in the settings sidebar's line weight. */
export function SettingsDisclosureGlyph({
  kind
}: {
  kind: SettingsDisclosureGlyphKind
}): React.JSX.Element {
  const common = {
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.25,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true
  }
  const art =
    kind === 'install' ? (
      <svg {...common}>
        <rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1.8" />
        <path d="m4.8 6.2 2 1.8-2 1.8M8.4 10h2.8" />
      </svg>
    ) : kind === 'folder' ? (
      <svg {...common}>
        <path d="M2.4 4.4a1 1 0 0 1 1-1h2.9l1.2 1.4h5.1a1 1 0 0 1 1 1v6.4a1 1 0 0 1-1 1H3.4a1 1 0 0 1-1-1Z" />
        <path d="M5.4 9.4h5.2" />
      </svg>
    ) : kind === 'tools' ? (
      <svg {...common}>
        <path d="M9.9 2.6a3 3 0 0 0-3.6 3.9L2.7 10.1a1.4 1.4 0 0 0 2 2l3.6-3.6a3 3 0 0 0 3.9-3.6l-1.8 1.8-1.7-.4-.4-1.7Z" />
      </svg>
    ) : kind === 'usage' ? (
      <svg {...common}>
        <path d="M3 12.8V8.6M6.3 12.8V5.4M9.7 12.8V7.2M13 12.8V3.2" />
      </svg>
    ) : kind === 'cache' ? (
      <svg {...common}>
        <ellipse cx="8" cy="4.2" rx="4.8" ry="1.7" />
        <path d="M3.2 4.2v7.6c0 .9 2.1 1.7 4.8 1.7s4.8-.8 4.8-1.7V4.2M3.2 8c0 .9 2.1 1.7 4.8 1.7s4.8-.8 4.8-1.7" />
      </svg>
    ) : kind === 'policy' ? (
      <svg {...common}>
        <path d="M8 2.2 12.8 4v3.4c0 3-1.8 5.2-4.8 6.4-3-1.2-4.8-3.4-4.8-6.4V4Z" />
        <path d="m5.8 8 1.4 1.4 3-3.2" />
      </svg>
    ) : (
      <svg {...common}>
        <circle cx="7" cy="7" r="4.2" />
        <path d="m10.2 10.2 3.2 3.2M5.2 7h3.6" />
      </svg>
    )
  return <span className="settings-disclosure-glyph">{art}</span>
}
