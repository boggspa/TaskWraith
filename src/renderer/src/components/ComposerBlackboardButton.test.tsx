import { readFileSync } from 'node:fs'
import { describe, it, expect, vi } from 'vitest'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { BlackboardEntry, ChatRecord } from '../../../main/store/types'
import {
  ComposerBlackboardButton,
  ComposerBlackboardDeleteButton,
  ComposerBlackboardPostForm,
  BLACKBOARD_POST_SECTION_OPTIONS,
  BLACKBOARD_SELF_DELETE_OPTIONS,
  buildComposerBlackboardColumns,
  buildBlackboardGroups
} from './ComposerBlackboardButton'
import { BlackboardRemoveAllButton } from './BlackboardRemoveAllButton'

const blackboardCss = readFileSync(
  new URL('../assets/css/08-theme-picker-overrides.css', import.meta.url),
  'utf8'
)

function entry(
  partial: Partial<BlackboardEntry> & Pick<BlackboardEntry, 'key' | 'value'>
): BlackboardEntry {
  return {
    id: partial.id ?? `${partial.key}-id`,
    chatId: 'chat-1',
    roundId: partial.roundId ?? 'round-1',
    participantId: partial.participantId ?? 'ensemble-grok',
    category: partial.category ?? 'note',
    scope: partial.scope ?? 'session',
    createdAt: partial.createdAt ?? '2026-07-09T10:00:00.000Z',
    ...partial
  }
}

function chatWith(entries: BlackboardEntry[]): ChatRecord {
  // Only the id + ensemble.blackboard paths are read by these components; the
  // cast keeps the fixture minimal without reproducing the whole ChatRecord.
  return { appChatId: 'chat-1', ensemble: { blackboard: entries } } as unknown as ChatRecord
}

describe('buildBlackboardGroups', () => {
  it('drops empty key/value entries and groups by category in canonical order', () => {
    const groups = buildBlackboardGroups([
      entry({ key: 'n1', value: 'a note', category: 'note' }),
      entry({ key: 'd1', value: 'a decision', category: 'decision' }),
      entry({ key: 'blank', value: '   ', category: 'risk' }), // dropped (empty value)
      entry({ key: '   ', value: 'no key', category: 'fact' }), // dropped (empty key)
      entry({ key: 'r1', value: 'a risk', category: 'risk' })
    ])
    // decision before risk before note (canonical order), fact absent (its only
    // entry was dropped).
    expect(groups.map((g) => g.category)).toEqual(['decision', 'risk', 'note'])
  })

  it('returns no groups for an empty blackboard', () => {
    expect(buildBlackboardGroups([])).toEqual([])
  })

  it('sorts within a category newest-first by createdAt', () => {
    const groups = buildBlackboardGroups([
      entry({
        key: 'old',
        value: 'older',
        category: 'fact',
        createdAt: '2026-07-09T09:00:00.000Z'
      }),
      entry({ key: 'new', value: 'newer', category: 'fact', createdAt: '2026-07-09T11:00:00.000Z' })
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].entries.map((e) => e.key)).toEqual(['new', 'old'])
  })
})

describe('buildComposerBlackboardColumns', () => {
  it('keeps all five canonical columns stable while preserving grouped entry order', () => {
    const columns = buildComposerBlackboardColumns([
      entry({ key: 'note', value: 'Later', category: 'note' }),
      entry({ key: 'decision', value: 'Ship it', category: 'decision' })
    ])

    expect(columns.map((column) => column.category)).toEqual([
      'decision',
      'fact',
      'risk',
      'do-not-repeat',
      'note'
    ])
    expect(columns.find((column) => column.category === 'decision')?.entries[0]?.key).toBe(
      'decision'
    )
    expect(columns.find((column) => column.category === 'fact')?.entries).toEqual([])
    expect(columns.find((column) => column.category === 'note')?.entries[0]?.key).toBe('note')
  })

  it('keeps the browse area horizontal, each category vertical, and the compose shelf fixed below it', () => {
    expect(blackboardCss).toMatch(
      /\.composer-blackboard-list\s*\{[^}]*flex:\s*1 1 auto;[^}]*grid-auto-flow:\s*column;[^}]*grid-auto-columns:\s*clamp\(230px, 30vw, 290px\);[^}]*overflow-x:\s*auto;[^}]*overflow-y:\s*hidden;/s
    )
    expect(blackboardCss).toMatch(
      /\.composer-blackboard-list > \.blackboard-group\s*\{[^}]*height:\s*100%;[^}]*overflow-x:\s*hidden;[^}]*overflow-y:\s*auto;/s
    )
    expect(blackboardCss).toMatch(
      /\.composer-blackboard-footer\s*\{[^}]*flex:\s*0 0 auto;[^}]*flex-direction:\s*column;[^}]*border-top:/s
    )
  })

  /**
   * `overflow-x: hidden` still makes each lane a scroll container on the X
   * axis — one that can never scroll. A blanket `overscroll-behavior: contain`
   * therefore SWALLOWED every horizontal wheel/trackpad delta the pointer
   * delivered over a lane instead of chaining it to the board, so the board
   * could only be panned from the 10px lane gaps or by dragging the scrollbar
   * (measured 2026-08-05: 0px over a lane body, 400px over a gap). The lane
   * must contain the Y axis only.
   */
  it('lets a horizontal gesture over a lane chain out to the board', () => {
    const laneBlock = blackboardCss.slice(
      blackboardCss.indexOf('.composer-blackboard-list > .blackboard-group {'),
      blackboardCss.indexOf(
        '}',
        blackboardCss.indexOf('.composer-blackboard-list > .blackboard-group {')
      ) + 1
    )

    expect(laneBlock).toContain('overscroll-behavior: auto contain')
    expect(laneBlock).not.toMatch(/overscroll-behavior:\s*contain\s*;/)
    // The board itself is still the wall — the chain stops there, never
    // reaching the transcript behind the popover.
    expect(blackboardCss).toMatch(
      /\.composer-blackboard-list\s*\{[^}]*overscroll-behavior:\s*contain;/s
    )
  })
})

describe('ComposerBlackboardButton (static render)', () => {
  it('renders a bare hint-pill trigger consistent with the other footer icons', () => {
    const html = renderToStaticMarkup(
      <ComposerBlackboardButton chat={null} provider="grok" composerStyle="obsidian" />
    )
    expect(html).toContain('aria-label="Blackboard"')
    expect(html).toContain('composer-blackboard-trigger')
    expect(html).toContain('composer-hint-pill')
    expect(html).toContain('data-hint-label="Blackboard"')
    expect(html).toContain('data-composer-control="blackboard"')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).toContain('aria-expanded="false"')
    // Popover is portaled + collapsed by default → not in the static markup.
    expect(html).not.toContain('composer-blackboard-popover')
  })

  it('shows the presence dot only when the blackboard has entries', () => {
    const empty = renderToStaticMarkup(
      <ComposerBlackboardButton chat={chatWith([])} provider="grok" composerStyle="obsidian" />
    )
    expect(empty).not.toContain('composer-blackboard-trigger-dot')

    const filled = renderToStaticMarkup(
      <ComposerBlackboardButton
        chat={chatWith([entry({ key: 'k', value: 'v' })])}
        provider="grok"
        composerStyle="obsidian"
      />
    )
    expect(filled).toContain('composer-blackboard-trigger-dot')
    expect(filled).toContain('Blackboard — 1 entries')
  })

  it('reflects the disabled prop on the trigger', () => {
    const html = renderToStaticMarkup(
      <ComposerBlackboardButton chat={null} provider="grok" composerStyle="obsidian" disabled />
    )
    expect(html).toContain('disabled')
  })
})

describe('ComposerBlackboardPostForm (static render)', () => {
  it('renders the compact user post controls for an Ensemble chat', () => {
    const html = renderToStaticMarkup(<ComposerBlackboardPostForm chat={chatWith([])} />)

    expect(html).toContain('class="composer-blackboard-compose"')
    expect(html).toContain('aria-label="Post to Blackboard"')
    expect(html).toContain('aria-label="Blackboard entry"')
    expect(html).toContain('Post a note to the Blackboard...')
    expect(html).toContain('rows="4"')
    expect(html).toContain('aria-label="Blackboard section"')
    expect(html).toContain('aria-label="Blackboard self-delete timer"')
    expect(html).toContain('Post to')
    expect(html).toContain('Self-delete')
    expect(html).toContain('<option value="note" selected="">Notes</option>')
    expect(html).toContain('<option value="" selected="">Never</option>')
    expect(html).toContain('type="submit"')
    expect(html).toContain('disabled')
    expect(html).toContain('>Post</button>')
  })

  it('offers every canonical Blackboard section in its shared render order', () => {
    expect(BLACKBOARD_POST_SECTION_OPTIONS).toEqual([
      { category: 'decision', label: 'Decisions' },
      { category: 'fact', label: 'Facts' },
      { category: 'risk', label: 'Risks' },
      { category: 'do-not-repeat', label: 'Do not repeat' },
      { category: 'note', label: 'Notes' }
    ])
  })

  it('offers bounded opt-in self-delete windows and defaults to durable', () => {
    expect(BLACKBOARD_SELF_DELETE_OPTIONS).toEqual([
      { label: 'Never', minutes: null },
      { label: '5 minutes', minutes: 5 },
      { label: '15 minutes', minutes: 15 },
      { label: '1 hour', minutes: 60 },
      { label: '4 hours', minutes: 240 },
      { label: '24 hours', minutes: 1_440 },
      { label: '7 days', minutes: 10_080 }
    ])
  })

  it('stays hidden when no Ensemble chat can accept the post', () => {
    expect(renderToStaticMarkup(<ComposerBlackboardPostForm chat={null} />)).toBe('')
    expect(renderToStaticMarkup(<ComposerBlackboardPostForm chat={chatWith([])} disabled />)).toBe(
      ''
    )
  })
})

describe('ComposerBlackboardDeleteButton (static render)', () => {
  it('uses the existing compact Blackboard delete action', () => {
    const target = entry({ key: 'stale-note', value: 'Remove me' })
    const html = renderToStaticMarkup(
      <ComposerBlackboardDeleteButton
        entry={target}
        deletingEntryId={null}
        onDelete={() => undefined}
      />
    )

    expect(html).toContain('class="pinned-blackboard-entry-delete"')
    expect(html).toContain('aria-label="Delete blackboard entry stale-note"')
    expect(html).toContain('title="Delete blackboard entry"')
    expect(html).not.toContain('disabled')
  })

  it('disables the action while its entry is being deleted', () => {
    const target = entry({ id: 'delete-me', key: 'stale-note', value: 'Remove me' })
    const html = renderToStaticMarkup(
      <ComposerBlackboardDeleteButton
        entry={target}
        deletingEntryId="delete-me"
        onDelete={() => undefined}
      />
    )

    expect(html).toContain('disabled')
    expect(html).toContain('title="Deleting..."')
  })

  it('disables individual deletes while a board-wide delete is running', () => {
    const target = entry({ key: 'stale-note', value: 'Remove me' })
    const html = renderToStaticMarkup(
      <ComposerBlackboardDeleteButton
        entry={target}
        deletingEntryId={null}
        clearingAll
        onDelete={() => undefined}
      />
    )

    expect(html).toContain('disabled')
  })
})

describe('BlackboardRemoveAllButton', () => {
  it('asks before removing all posts and honors cancellation', () => {
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
    const onRemove = vi.fn()
    vi.stubGlobal('window', { confirm })
    try {
      const button = BlackboardRemoveAllButton({
        className: 'composer-blackboard-clear-all',
        removing: false,
        disabled: false,
        onRemove
      }) as ReactElement<{ onClick: () => void }>
      expect(renderToStaticMarkup(button)).toContain('>Remove all</button>')
      button.props.onClick()
      expect(confirm).toHaveBeenCalledWith(
        'Remove all posts from this Blackboard? This cannot be undone.'
      )
      expect(onRemove).not.toHaveBeenCalled()

      button.props.onClick()
      expect(onRemove).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('disables the action while the board is being cleared', () => {
    const html = renderToStaticMarkup(
      <BlackboardRemoveAllButton
        className="pinned-blackboard-clear-all"
        removing
        disabled={false}
        onRemove={() => undefined}
      />
    )
    expect(html).toContain('disabled')
    expect(html).toContain('>Removing…</button>')
  })
})
