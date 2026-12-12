'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const { toLegacyFatChatListItem } = require('./materializeUserData.cjs')
const { until } = require('./packagedSession.cjs')

const THREADS = 5
const AREA = 'textarea.composer-textarea'
const MODEL = 'scripted-llama:latest'

function seedProfile({ home, profile }, baseUrl) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseUrl)) throw new Error('Expected loopback replay')
  const write = (file, value) => {
    fs.writeFileSync(path.join(profile, file), JSON.stringify(value), { flag: 'wx', mode: 0o600 })
  }
  const now = Date.now()
  const workspacePath = path.join(home, 'sample')
  fs.mkdirSync(workspacePath)
  const workspace = {
    id: 'tw-input',
    displayName: 'Input probe',
    path: workspacePath,
    realPath: workspacePath,
    createdAt: now,
    lastOpenedAt: now,
    isGitRepo: false,
    pinned: false,
    lastActiveChatId: 'tw-input-1'
  }
  write('settings.json', { ollamaBaseUrl: baseUrl, ollamaDefaultModel: MODEL })
  write('workspaces.json', [workspace])
  fs.mkdirSync(path.join(profile, 'chats'))
  const index = {}
  for (let number = 1; number <= THREADS; number++) {
    const appChatId = `tw-input-${number}`
    const thread = {
      appChatId,
      scope: 'workspace',
      chatKind: 'solo',
      provider: 'ollama',
      providerMetadata: { selectedModelType: 'custom', customModel: MODEL, approvalMode: 'plan' },
      title: `Input probe ${number}`,
      workspaceId: workspace.id,
      workspacePath,
      createdAt: now - number,
      updatedAt: now - number,
      persistenceRevision: 1,
      archived: false,
      pinned: true,
      messages: [],
      runs: []
    }
    write(`chats/${appChatId}.json`, thread)
    index[appChatId] = toLegacyFatChatListItem(thread)
  }
  write('chat-list-index.json', index)
}

async function click(desktop, selector) {
  const point = await until(`clickable ${selector}`, () =>
    desktop.evaluate(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)})
      if (!element || element.disabled) return null
      element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
      const rect = element.getBoundingClientRect()
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      const hit = document.elementFromPoint(x, y)
      if (!element.contains(hit)) return null
      return { x, y }
    })()`)
  )
  for (const type of ['mousePressed', 'mouseReleased']) {
    await desktop.send('Input.dispatchMouseEvent', {
      ...point,
      type,
      button: 'left',
      clickCount: 1
    })
  }
}

async function selectThread(desktop, number) {
  const selector = `.sidebar-pinned-item[data-chat-id="tw-input-${number}"]`
  await until('probe thread list', () =>
    desktop.evaluate(`(() => {
      const tab = document.getElementById('sidebar-threads-tab')
      if (tab?.getAttribute('aria-selected') === 'false') tab.click()
      if (document.querySelector('${selector}')) return true
      document.querySelector('button[title="Expand Pinned"]')?.click()
      return false
    })()`)
  )
  await click(desktop, selector)
  await until('active isolated Ollama thread', () =>
    desktop.evaluate(`Boolean(document.querySelector('${selector}.active.provider-ollama')) &&
      document.querySelector('.chat-corner-thread-title')?.title === 'Input probe ${number}'`)
  )
  await until('focused empty probe draft', async () => {
    await click(desktop, AREA)
    await wait(200)
    return accepted(desktop, '')
  })
}

function press(desktop, key) {
  const letter = key.length === 1
  const code = letter ? `Key${key.toUpperCase()}` : key
  const windowsVirtualKeyCode = letter ? key.toUpperCase().charCodeAt(0) : 8
  const params = { key, code, windowsVirtualKeyCode }
  return Promise.all([
    desktop.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      text: letter ? key : '',
      ...params
    }),
    desktop.send('Input.dispatchKeyEvent', { type: 'keyUp', ...params })
  ])
}

async function accepted(desktop, value) {
  return desktop.evaluate(`(() => {
    const field = document.querySelector('${AREA}')
    return field && field === document.activeElement && field.value === ${JSON.stringify(value)}
  })()`)
}

async function focusComposer(desktop, firstLaunch) {
  if (firstLaunch) await click(desktop, '.first-launch-sheet-close')
  await until('initial chat selected', () =>
    desktop.evaluate(`(() => {
      const row = document.querySelector('.sidebar-recents-item.active, .sidebar-pinned-item.active')
      return Boolean(row && row.title === document.querySelector('.chat-corner-thread-title')?.title)
    })()`)
  )
  await until('focused empty composer', async () => {
    await click(desktop, AREA)
    return accepted(desktop, '')
  })
}

async function startStreams(desktop, daemon) {
  await click(desktop, '.first-launch-sheet-close')
  const endpoint = JSON.stringify(daemon.address().baseUrl)
  for (let number = 1; number <= THREADS; number++) {
    await selectThread(desktop, number)
    const prompt = `Stream sample ${number} without tools.`
    await until('stable synthetic draft', async () => {
      await click(desktop, AREA)
      if (await accepted(desktop, '')) await desktop.send('Input.insertText', { text: prompt })
      await wait(200)
      return accepted(desktop, prompt)
    })
    const safe = await desktop.evaluate(`(async () => {
      const settings = await window.api.getSettings()
      return settings.ollamaBaseUrl === ${endpoint} && settings.ollamaDefaultModel === '${MODEL}' &&
        Boolean(document.querySelector('[data-composer-control="model"][data-provider="ollama"]')) &&
        document.querySelector('[data-composer-control="custom-model"] input')?.value === '${MODEL}' &&
        document.querySelector('.chat-corner-thread-title')?.title === 'Input probe ${number}' &&
        document.querySelector('${AREA}')?.value === ${JSON.stringify(prompt)} &&
        Boolean(document.querySelector('[data-chat-id="tw-input-${number}"].active.provider-ollama'))
    })()`)
    if (!safe) throw new Error('Refusing send outside the scripted local provider')
    await click(desktop, '.composer-action-btn.run-btn')
    await until(`replay ${number}`, () => daemon.state().inFlight === number)
  }
  await until('five independent running threads', () =>
    desktop.evaluate(
      `document.querySelectorAll('[data-chat-id^="tw-input-"][aria-busy="true"]').length === ${THREADS}`
    )
  )
  await selectThread(desktop, 1)
}

module.exports = { AREA, THREADS, accepted, focusComposer, press, seedProfile, startStreams }
