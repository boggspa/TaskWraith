import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  useWorkingSeatTokenTarget,
  type WorkingSeatTokenInput
} from '../hooks/useWorkingSeatTokenTarget'
import {
  groupMemberActivities,
  memberActivityBucketLabel,
  memberActivitySpokenLine,
  type MemberActivity
} from '../lib/memberActivityStrip'
import { compactWorkingTokenOdometer } from '../lib/participantWorkingTelemetryModel'
import { DigitOdometer } from './DigitOdometer'
import { ProviderBrandLogo } from './icons/ProviderBrandLogo'

export type MemberActivityStripRow = MemberActivity & {
  accentStyle?: CSSProperties
  onJump?: () => void
  jumpTitle?: string
  contextHint?: ReactNode
}

export type MemberActivityTokenSeat = WorkingSeatTokenInput & { key: string }

const TOKEN_TICK_MS = 500

function ShimmerText({ text, live }: { text: string; live: boolean }): ReactNode {
  return live ? (
    <span className="message-working-label member-activity-shimmer" data-label={text}>
      {text}
    </span>
  ) : (
    <span className="member-activity-still">{text}</span>
  )
}

function MemberMark({ providerClass }: { providerClass: string | null }): ReactNode {
  if (!providerClass) return null
  return (
    <span className={`member-activity-mark provider-${providerClass}`} aria-hidden="true">
      <ProviderBrandLogo provider={providerClass} />
    </span>
  )
}

function MemberLine({ row }: { row: MemberActivityStripRow }): ReactNode {
  const spoken = memberActivitySpokenLine(row)
  const content = (
    <>
      <MemberMark providerClass={row.providerClass} />
      {row.name && <span className="member-activity-name">{row.name}</span>}
      <ShimmerText text={row.verb} live={row.live} />
      {row.subject && (
        <span className={`member-activity-subject${row.code ? ' is-code' : ''}`}>
          {row.subject}
        </span>
      )}
      {row.contextHint}
    </>
  )
  return row.onJump ? (
    <button
      type="button"
      className="member-activity-line is-jump"
      style={row.accentStyle}
      title={row.jumpTitle}
      aria-label={row.jumpTitle ? `${spoken}. ${row.jumpTitle}` : spoken}
      onClick={row.onJump}
    >
      {content}
    </button>
  ) : (
    <div className="member-activity-line" style={row.accentStyle} aria-label={spoken}>
      {content}
    </div>
  )
}

type TokenSum = { tokens: number; estimated: boolean; available: number }

function TokenTotalReadout({ sum, seats }: { sum: TokenSum; seats: number }): ReactNode {
  const target = sum.tokens
  const targetRef = useRef(target)
  const [displayed, setDisplayed] = useState(target)
  // A member leaving drops the total at once; growth eases toward sparse
  // provider snapshots exactly as the old per-seat readout did.
  if (target < displayed) setDisplayed(target)
  useEffect(() => {
    targetRef.current = target
  }, [target])
  useEffect(() => {
    const timer = window.setInterval(() => {
      setDisplayed((current) => {
        const next = targetRef.current
        if (next <= current) return next
        return Math.min(next, current + Math.max(1, Math.ceil((next - current) / 2)))
      })
    }, TOKEN_TICK_MS)
    return () => window.clearInterval(timer)
  }, [])
  if (sum.available === 0) {
    return (
      <span
        className="member-activity-tokens is-unavailable"
        title="Current-context token usage unavailable"
        aria-hidden="true"
      >
        — tokens
      </span>
    )
  }
  const compact = compactWorkingTokenOdometer(Math.min(displayed, target))
  const scope = seats > 1 ? `across ${seats} members` : 'for this turn'
  return (
    <span
      className="member-activity-tokens"
      title={`${target.toLocaleString()} current-context tokens ${scope}${
        sum.estimated ? ' (includes live estimates)' : ''
      }`}
      aria-hidden="true"
    >
      {sum.estimated && <span className="member-activity-tokens-estimate">≈</span>}
      <DigitOdometer
        key={`${compact.suffix}:${compact.decimalPlaces}`}
        value={compact.value}
        decimalPlaces={compact.decimalPlaces}
        ariaLabel={compact.label}
      />
      <span className="member-activity-tokens-suffix">{compact.suffix}</span>
    </span>
  )
}

/**
 * Each link reads one seat's token hook and hands the running sum down, so the
 * total is declarative on first paint and a seat's snapshot re-renders only
 * the links from that seat onward.
 */
function TokenTotalChain({
  seats,
  index,
  sum
}: {
  seats: readonly MemberActivityTokenSeat[]
  index: number
  sum: TokenSum
}): ReactNode {
  const seat = seats[index]
  if (!seat) return <TokenTotalReadout sum={sum} seats={seats.length} />
  return <TokenTotalLink key={seat.key} seats={seats} index={index} sum={sum} />
}

function TokenTotalLink({
  seats,
  index,
  sum
}: {
  seats: readonly MemberActivityTokenSeat[]
  index: number
  sum: TokenSum
}): ReactNode {
  const seat = seats[index]!
  const target = useWorkingSeatTokenTarget(seat)
  const unavailable =
    target.isPostCompactionUnknown ||
    (target.resolvedContextState === 'unavailable' &&
      !seat.contextBaselineAvailable &&
      !target.providerSnapshot &&
      target.targetTokens <= 0 &&
      seat.estimatedCurrentTurnTokens <= 0)
  const next: TokenSum = unavailable
    ? sum
    : {
        tokens: sum.tokens + target.targetTokens,
        estimated: sum.estimated || target.isEstimated,
        available: sum.available + 1
      }
  return <TokenTotalChain seats={seats} index={index + 1} sum={next} />
}

function ChevronMark({ expanded }: { expanded: boolean }): ReactNode {
  return (
    <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
      <path
        d={expanded ? 'M2 3.5 5 6.5 8 3.5' : 'M3.5 2 6.5 5 3.5 8'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * The live activity strip above the composer. One working member is one line;
 * several collapse to a count per state with each member's provider mark, and
 * expand back to the individual lines. The cumulative current-context token
 * total for every member sits at the right of the same row.
 */
export function MemberActivityStrip({
  rows,
  tokenSeats,
  defaultExpanded = false
}: {
  rows: readonly MemberActivityStripRow[]
  tokenSeats: readonly MemberActivityTokenSeat[]
  defaultExpanded?: boolean
}): ReactNode {
  const [expanded, setExpanded] = useState(defaultExpanded)
  if (rows.length === 0) return null
  const multi = rows.length > 1
  const toggle = (): void => setExpanded((value) => !value)
  const buckets = multi ? groupMemberActivities(rows) : []
  const accentFor = (member: MemberActivity): CSSProperties | undefined =>
    rows.find((row) => row.id === member.id)?.accentStyle
  return (
    <div
      className={`member-activity-strip${multi ? ' is-team' : ''}${expanded ? ' is-expanded' : ''}`}
      role="group"
      aria-label="Live activity"
    >
      <div className="member-activity-strip-head">
        {multi ? (
          <>
            <button
              type="button"
              className="member-activity-toggle"
              aria-expanded={expanded}
              aria-label={expanded ? 'Hide individual activity' : 'Show individual activity'}
              onClick={toggle}
            >
              <ChevronMark expanded={expanded} />
            </button>
            <div className="member-activity-buckets">
              {buckets.map((bucket) => {
                const first = bucket.members[0]
                return (
                  <button
                    key={bucket.title}
                    type="button"
                    className="member-activity-bucket"
                    style={first ? accentFor(first) : undefined}
                    aria-label={memberActivityBucketLabel(bucket)}
                    onClick={toggle}
                  >
                    <span className="member-activity-bucket-marks">
                      {bucket.members.map((member) => (
                        <MemberMark key={member.id} providerClass={member.providerClass} />
                      ))}
                    </span>
                    <ShimmerText
                      text={`${bucket.members.length} ${bucket.title}`}
                      live={bucket.live}
                    />
                  </button>
                )
              })}
            </div>
          </>
        ) : (
          <MemberLine row={rows[0]!} />
        )}
        {tokenSeats.length > 0 && (
          <TokenTotalChain
            seats={tokenSeats}
            index={0}
            sum={{ tokens: 0, estimated: false, available: 0 }}
          />
        )}
      </div>
      {multi && expanded && (
        <div className="member-activity-lines">
          {rows.map((row) => (
            <MemberLine key={row.id} row={row} />
          ))}
        </div>
      )}
    </div>
  )
}
