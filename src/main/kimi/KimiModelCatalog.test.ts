import {
  normalizeCliProviderModel,
  kimiAcpModelConfigValue
} from '../providers/StaticProviderModels'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { getStaticProviderModels } from '../providers/StaticProviderModels'
import {
  discoverKimiManagedModelRows,
  parseKimiManagedModelAliases,
  projectKimiManagedModelRows
} from './KimiModelCatalog'

import { projectKimiRuntimeModels } from '../../host-shared/kimi/KimiRuntimeModelCatalog'
import { readAcpAdvertisedModels } from '../../host-shared/AcpModelDiscovery'

const FULL_CONFIG = `
default_model = "kimi-code/kimi-for-coding"
api_key = "must-never-be-read-as-model-metadata"

[providers."managed:kimi-code"]
type = "kimi"
api_key = "also-ignored"

[models."kimi-code/kimi-for-coding"]
provider = "managed:kimi-code"
model = "kimi-for-coding"
max_context_size = 1048576
display_name = "K2.8 Preview"
support_efforts = [ "low", "high", "max" ]
default_effort = "max"

[models."kimi-code/kimi-for-coding-highspeed"]
provider = "managed:kimi-code"
model = "kimi-for-coding-highspeed"
max_context_size = 262144
display_name = "K2.7 Coding Highspeed"

[models."kimi-code/k3"]
provider = "managed:kimi-code"
model = "k3"
max_context_size = 1048576
display_name = "K3"
support_efforts = [ "low", "high", "max" ]
default_effort = "high"

[models."kimi-code/k3-256k"]
provider = "managed:kimi-code"
model = "k3-256k"
max_context_size = 262144
display_name = "K3-256k"
support_efforts = [ "low", "high", "max" ]
default_effort = "high"

[models."kimi-code/k3.1-pro"]
provider = "managed:kimi-code"
model = "k3.1-pro"
max_context_size = 1048576
display_name = "K3.1 Pro"
support_efforts = [ "low", "high", "max" ]
default_effort = "high"
`

const fallbackRows = () => getStaticProviderModels('kimi')

describe('KimiModelCatalog', () => {
  it('parses only managed model aliases and their credential-free metadata', () => {
    const aliases = parseKimiManagedModelAliases(FULL_CONFIG)
    // Kimi Code still configures both K3 routes; TaskWraith retired them for
    // K3.1 Pro (2026-10-27), so their tables are not read at all.
    expect([...aliases.keys()]).toEqual([
      'kimi-code/kimi-for-coding',
      'kimi-code/kimi-for-coding-highspeed',
      'kimi-code/k3.1-pro'
    ])
    expect(aliases.get('kimi-code/kimi-for-coding')).toEqual({
      alias: 'kimi-code/kimi-for-coding',
      modelId: 'kimi-for-coding',
      displayName: 'K2.8 Preview',
      supportEfforts: ['low', 'high', 'max'],
      defaultEffort: 'max',
      maxContextSize: 1_048_576
    })
    expect(aliases.get('kimi-code/k3.1-pro')).toEqual({
      alias: 'kimi-code/k3.1-pro',
      modelId: 'k3.1-pro',
      displayName: 'K3.1 Pro',
      supportEfforts: ['low', 'high', 'max'],
      defaultEffort: 'high',
      maxContextSize: 1_048_576
    })
    expect(JSON.stringify([...aliases.values()])).not.toContain('must-never')
    expect(JSON.stringify([...aliases.values()])).not.toContain('also-ignored')
  })

  it('projects K2.8, Highspeed, and K3.1 Pro as distinct rows, never the retired K3 routes', () => {
    const rows = projectKimiManagedModelRows(FULL_CONFIG, fallbackRows())
    expect(rows?.map((row) => row.id)).toEqual([
      'kimi-k2.8-preview',
      'kimi-k2.7-code-highspeed',
      'kimi-k3.1-pro'
    ])
    const standard = rows?.find((row) => row.id === 'kimi-k2.8-preview')
    expect(standard).toMatchObject({
      label: 'K2.8 Preview',
      defaultReasoningEffort: 'max',
      contextWindow: 1_048_576
    })
    expect(standard?.supportedReasoningEfforts?.map((effort) => effort.reasoningEffort)).toEqual([
      'low',
      'high',
      'max'
    ])
    expect(standard?.additionalSpeedTiers).toBeUndefined()
    const highspeed = rows?.find((row) => row.id === 'kimi-k2.7-code-highspeed')
    expect(highspeed).toMatchObject({
      label: 'K2.7 Coding Highspeed',
      defaultReasoningEffort: 'on',
      contextWindow: 262_144
    })
    expect(highspeed?.additionalSpeedTiers).toBeUndefined()
    const k31Pro = rows?.find((row) => row.id === 'kimi-k3.1-pro')
    expect(k31Pro).toMatchObject({
      label: 'K3.1 Pro',
      defaultReasoningEffort: 'high',
      contextWindow: 1_048_576
    })
    expect(k31Pro?.supportedReasoningEfforts?.map((effort) => effort.reasoningEffort)).toEqual([
      'low',
      'high',
      'max'
    ])
    expect(k31Pro?.additionalSpeedTiers).toBeUndefined()
  })

  it("reads K3.1 Pro's configured window and omits Highspeed when its alias is unavailable", () => {
    const config = FULL_CONFIG.replace(
      /\n\[models\."kimi-code\/kimi-for-coding-highspeed"\][\s\S]*?(?=\n\[models\.)/,
      '\n'
    ).replace(
      /(\[models\."kimi-code\/k3\.1-pro"\][\s\S]*?max_context_size = )1048576/,
      (_match, prefix: string) => `${prefix}262144`
    )
    const rows = projectKimiManagedModelRows(config, fallbackRows())

    expect(rows?.map((row) => row.id)).not.toContain('kimi-k2.7-code-highspeed')
    expect(rows?.find((row) => row.id === 'kimi-k2.8-preview')?.contextWindow).toBe(1_048_576)
    expect(rows?.find((row) => row.id === 'kimi-k3.1-pro')).toMatchObject({
      label: 'K3.1 Pro',
      contextWindow: 262_144
    })
  })

  it('honors a user context override without borrowing another alias window', () => {
    const config = `${FULL_CONFIG}
[models."kimi-code/k3.1-pro".overrides]
max_context_size = 262144
`
    const rows = projectKimiManagedModelRows(config, fallbackRows())
    expect(rows?.find((row) => row.id === 'kimi-k3.1-pro')?.contextWindow).toBe(262_144)
    expect(rows?.find((row) => row.id === 'kimi-k2.8-preview')?.contextWindow).toBe(1_048_576)
  })

  it('omits absent managed routes and falls back when no recognized alias exists', () => {
    const standardOnly = `
[models."kimi-code/kimi-for-coding"]
max_context_size = 1048576
`
    expect(projectKimiManagedModelRows(standardOnly, fallbackRows())?.map((row) => row.id)).toEqual(
      ['kimi-k2.8-preview']
    )
    expect(
      projectKimiManagedModelRows('[models."custom/kimi"]\nmax_context_size = 1', fallbackRows())
    ).toBeNull()
  })

  it('drops a remapped K3.1 Pro alias and never exposes unknown effort tokens', () => {
    const remapped = FULL_CONFIG.replace('model = "k3.1-pro"', 'model = "not-k3.1-pro"')
    expect(
      projectKimiManagedModelRows(remapped, fallbackRows())?.map((row) => row.id)
    ).not.toContain('kimi-k3.1-pro')

    const invented = FULL_CONFIG.replace(
      'display_name = "K3.1 Pro"\nsupport_efforts = [ "low", "high", "max" ]',
      'display_name = "K3.1 Pro"\nsupport_efforts = [ "low", "invented", "max" ]'
    )
    expect(
      projectKimiManagedModelRows(invented, fallbackRows())
        ?.find((row) => row.id === 'kimi-k3.1-pro')
        ?.supportedReasoningEfforts?.map((effort) => effort.reasoningEffort)
    ).toEqual(['low', 'max'])
  })

  it('loads config.toml from the selected Kimi home and returns null on read failure', async () => {
    const readFile = vi.fn(async () => FULL_CONFIG)
    await expect(
      discoverKimiManagedModelRows('/tmp/kimi-home', fallbackRows(), readFile)
    ).resolves.toHaveLength(3)
    // The catalog joins the config filename onto the home with path.join, whose
    // separator is platform-specific; build the expectation the same way.
    expect(readFile).toHaveBeenCalledWith(join('/tmp/kimi-home', 'config.toml'))

    await expect(
      discoverKimiManagedModelRows('/tmp/kimi-home', fallbackRows(), async () => {
        throw new Error('missing')
      })
    ).resolves.toBeNull()
  })
})

it('exposes a newly advertised managed alias and still filters retired routes', () => {
  const config =
    FULL_CONFIG +
    `
[models."kimi-code/k3.1-pro-highspeed"]
model = "k3.1-pro-highspeed"
support_efforts = ["low", "high", "max"]
default_effort = "high"
max_context_size = 1048576
`
  const models = readAcpAdvertisedModels({
    configOptions: [
      {
        id: 'model',
        currentValue: 'kimi-code/k3.1-pro-highspeed',
        options: [
          { value: 'kimi-code/k3.1-pro-highspeed', name: 'K3.1 Pro Highspeed' },
          { value: 'kimi-code/k3', name: 'Retired K3' },
          { value: 'custom/kimi', name: 'Different credential lane' }
        ]
      }
    ]
  })
  const rows = projectKimiRuntimeModels(models, config, fallbackRows())
  expect(rows).toEqual([
    expect.objectContaining({
      id: 'kimi-code/k3.1-pro-highspeed',
      isDefault: true,
      contextWindow: 1_048_576,
      defaultReasoningEffort: 'high',
      supportedReasoningEfforts: [
        { reasoningEffort: 'low' },
        { reasoningEffort: 'high' },
        { reasoningEffort: 'max' }
      ]
    })
  ])
  expect(normalizeCliProviderModel('kimi', rows[0].id)).toBe(rows[0].id)
  expect(kimiAcpModelConfigValue(rows[0].id, 'fast')).toBe(rows[0].id)
})
