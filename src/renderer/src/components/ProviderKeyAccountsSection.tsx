import { useEffect, useState } from 'react'
import { PillButton } from './PillButton'

type KeyAccount = { id: string; label: string }

export function ProviderKeyAccountsSection({
  provider
}: {
  provider: 'claude' | 'codex' | 'mistral' | 'antigravity' | 'devin'
}) {
  const [accounts, setAccounts] = useState<KeyAccount[]>([])
  const [adding, setAdding] = useState(false)
  const [label, setLabel] = useState('')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const api = typeof window === 'undefined' ? undefined : window.api

  useEffect(() => {
    if (typeof api?.listProviderKeyAccounts !== 'function') return
    let active = true
    void api
      .listProviderKeyAccounts(provider)
      .then((rows) => {
        if (active) setAccounts(rows)
      })
      .catch(() => {
        if (active) setError('Could not load API key accounts.')
      })
    return () => {
      active = false
    }
  }, [api, provider])

  if (typeof api?.addProviderKeyAccount !== 'function') return null

  const save = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const result = await api.addProviderKeyAccount(provider, label, key)
      if (!result.ok) {
        setError(result.error)
        return
      }
      setAccounts((previous) => [...previous, result.value])
      setAdding(false)
      setLabel('')
      setKey('')
      window.dispatchEvent(
        new CustomEvent('taskwraith-provider-connections-changed', { detail: provider })
      )
    } catch {
      setError('Could not save the API key.')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (account: KeyAccount): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await api.removeProviderKeyAccount(provider, account.id)
      setAccounts((previous) => previous.filter(({ id }) => id !== account.id))
      window.dispatchEvent(
        new CustomEvent('taskwraith-provider-connections-changed', { detail: provider })
      )
    } catch {
      setError('Could not remove the API key.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="Additional API keys">
      {accounts.map((account) => (
        <div className="settings-provider-auth-action-row" key={account.id}>
          <span>{account.label}</span>
          <span className="settings-hint">Key saved</span>
          <PillButton
            size="compact"
            variant="danger"
            disabled={busy}
            onClick={() => void remove(account)}
          >
            Remove {account.label}
          </PillButton>
        </div>
      ))}
      {adding ? (
        <form
          className="settings-provider-auth-action-row"
          onSubmit={(event) => {
            event.preventDefault()
            if (!busy && label.trim() && key.trim()) void save()
          }}
        >
          <input
            aria-label="API key account name"
            className="settings-select"
            value={label}
            maxLength={40}
            placeholder="Account name"
            onChange={(event) => setLabel(event.target.value)}
          />
          <input
            aria-label="API key"
            className="settings-select"
            type="password"
            autoComplete="off"
            maxLength={4096}
            value={key}
            placeholder="API key"
            onChange={(event) => setKey(event.target.value)}
          />
          <PillButton
            size="compact"
            variant="primary"
            type="submit"
            disabled={busy || !label.trim() || !key.trim()}
          >
            Save key
          </PillButton>
          <PillButton
            size="compact"
            disabled={busy}
            onClick={() => {
              setAdding(false)
              setLabel('')
              setKey('')
              setError('')
            }}
          >
            Cancel
          </PillButton>
        </form>
      ) : (
        <PillButton
          size="compact"
          disabled={busy || accounts.length >= 8}
          onClick={() => setAdding(true)}
        >
          Add API key
        </PillButton>
      )}
      {error && (
        <p className="settings-hint" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
