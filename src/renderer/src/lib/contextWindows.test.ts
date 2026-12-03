import { describe, expect, it } from 'vitest'
import { contextPercent, formatContextTokens, resolveContextWindow } from './contextWindows'
import type { ContextWindowProviderId } from '../../../shared/contextWindows'

describe('resolveContextWindow', () => {
  it('prefers a positive finite stats token limit over model and provider defaults', () => {
    expect(resolveContextWindow('codex', 'gpt-5.5', 123_456)).toBe(123_456)
  })

  it('ignores invalid stats token limits and falls back to known model windows', () => {
    expect(resolveContextWindow('codex', 'gpt-5.3-codex-spark', 0)).toBe(200_000)
    expect(resolveContextWindow('grok', 'grok-4.3', Number.NaN)).toBe(1_000_000)
    expect(resolveContextWindow('gemini', 'flash-lite', Number.POSITIVE_INFINITY)).toBe(200_000)
  })

  it("keeps the Mistral GLM-5.3 row off Devin's identically-named model", () => {
    // CONTEXT_WINDOWS_BY_MODEL is keyed by BARE model id and consulted for
    // every provider, so Mistral's Vibe-subscription GLM-5.3 takes the bare
    // `glm-5-3` id (1M) while its API-key sibling keeps the `zai-` prefix.
    // Devin owns the same bare id, so PROVIDER_MODEL_CONTEXT_WINDOW_OVERRIDES
    // pins Devin's row to its 262K fallback rather than widening it to 1M.
    expect(resolveContextWindow('mistral', 'glm-5-3')).toBe(1_000_000)
    expect(resolveContextWindow('mistral', 'zai-glm-5-3')).toBe(1_000_000)
    expect(resolveContextWindow('devin', 'glm-5-3')).toBe(262_144)
    expect(resolveContextWindow('devin', 'glm-5-3-flash')).toBe(262_144)
  })

  it('gives Mistral Large 4 the window the API reports, not the model-card 1M', () => {
    expect(resolveContextWindow('mistral', 'mistral-large-4')).toBe(524_288)
  })

  it('resolves representative model ids across providers', () => {
    expect(resolveContextWindow('gemini', 'pro')).toBe(1_048_576)
    // GPT-5.6 trio — official raw API window (GA 2026-07-09).
    expect(resolveContextWindow('codex', 'gpt-5.6-sol')).toBe(1_050_000)
    expect(resolveContextWindow('codex', 'gpt-5.6-terra')).toBe(1_050_000)
    expect(resolveContextWindow('codex', 'gpt-5.6-luna')).toBe(1_050_000)
    expect(resolveContextWindow('codex', 'gpt-5.5')).toBe(1_050_000)
    expect(resolveContextWindow('codex', 'gpt-5.4')).toBe(1_050_000)
    expect(resolveContextWindow('codex', 'gpt-5.4-mini')).toBe(400_000)
    expect(resolveContextWindow('claude', 'claude-opus-4-8-1m')).toBe(1_000_000)
    expect(resolveContextWindow('claude', 'claude-fable-5-2')).toBe(1_000_000)
    expect(resolveContextWindow('claude', 'claude-fable-5-1')).toBe(1_000_000)
    expect(resolveContextWindow('claude', 'claude-fable-5')).toBe(1_000_000)
    expect(resolveContextWindow('claude', 'claude-fable-5-1m')).toBe(1_000_000)
    expect(resolveContextWindow('claude', 'claude-mythos-5')).toBe(1_000_000)
    expect(resolveContextWindow('claude', 'claude-sonnet-5')).toBe(1_000_000)
    expect(resolveContextWindow('claude', 'claude-sonnet-4-6')).toBe(200_000)
    expect(resolveContextWindow('claude', 'claude-haiku-5-5')).toBe(1_000_000)
    // d19931eb8 feat(kimi): distinguish K3 context routes — kimi-k3 is the
    // 1M route; kimi-k3-256k keeps the 256K window.
    expect(resolveContextWindow('kimi', 'kimi-k3')).toBe(1_048_576)
    expect(resolveContextWindow('kimi', 'kimi-k3-256k')).toBe(262_144)
    expect(resolveContextWindow('kimi', 'kimi-k2.7-code')).toBe(262_144)
    expect(resolveContextWindow('kimi', 'kimi-k2.6')).toBe(262_144)
    expect(resolveContextWindow('pi', 'openrouter/cohere/north-mini-code:free')).toBe(256_000)
    expect(resolveContextWindow('pi', 'openrouter/minimax/minimax-m3:free')).toBe(1_048_576)
    expect(resolveContextWindow('pi', 'openrouter/stealth/union-alpha')).toBe(262_144)
    expect(resolveContextWindow('pi', 'openrouter/unbiased/pareto')).toBe(262_144)
    expect(resolveContextWindow('pi', 'openrouter/typesafe/jev-1.13')).toBe(32_000)
    expect(resolveContextWindow('pi', 'openrouter/thinkingmachines/inkling:free')).toBe(1_048_576)
    expect(resolveContextWindow('pi', 'openrouter/thinkingmachines/inkling-small:free')).toBe(
      1_048_576
    )
    expect(resolveContextWindow('grok', 'grok-composer-2.5-fast')).toBe(200_000)
    expect(resolveContextWindow('grok', 'grok-4.5')).toBe(500_000)
    expect(resolveContextWindow('grok', 'grok-4.6')).toBe(500_000)
    expect(resolveContextWindow('grok', 'grok-build')).toBe(500_000)
    expect(resolveContextWindow('cursor', 'composer-2.5-fast')).toBe(200_000)
    expect(resolveContextWindow('cursor', 'grok-4.5')).toBe(500_000)
    expect(resolveContextWindow('cursor', 'grok-4.6')).toBe(256_000)
    expect(resolveContextWindow('cursor', 'cursor-grok-4.6-high')).toBe(256_000)
    expect(resolveContextWindow('cursor', 'cursor-grok-4.6-xhigh-fast')).toBe(256_000)
    expect(resolveContextWindow('ollama', 'qwen3:4b-instruct')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'qwen3.5:9b')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'qwen3.6:35b')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'qwen3.6:35b-a3b')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'qwen3.8:27b-mlx')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'qwen3.8-flash-next:125b-mlx')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'gemma4:12b')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'gemma4:12b-it-q4_K_M')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'gemma4:31b-mlx')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'ornith')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'ornith:latest')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'ornith:9b')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'ornith:35b')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'ornith-1.5:35b')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'laguna-xs-2.1:q8_0')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'gpt-oss')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'gpt-oss:20b')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'minicpm-v4.5:8b')).toBe(40_960)
    expect(resolveContextWindow('ollama', 'granite4.1:3b')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'granite4.1:30b')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'granite4.2:3b')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'granite4.2:8b')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'granite4.2:30b')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'nemotron3:33b')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'nemotron-3.5-lightning:30b-mlx')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'qwen3.5:4b')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'qwen3.5:2b')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'gemma3:4b')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'lfm2.5-thinking:1.2b')).toBe(128_000)
    expect(resolveContextWindow('ollama', 'granite4:3b')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'nemotron-3-nano:4b')).toBe(262_144)
    // Both read off the live daemon's `mistral3.context_length`, not the
    // upstream Mistral API tier — Devstral Small 2 is 384k locally.
    expect(resolveContextWindow('ollama', 'devstral-small-2:24b')).toBe(393_216)
    expect(resolveContextWindow('ollama', 'mistral-medium-3.5:latest')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'mistral-medium-3.5:128b')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'ministral-3:14b')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'ministral-3:3b')).toBe(262_144)
    expect(resolveContextWindow('ollama', 'muse-glimmer:30b-mlx')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'llama3.1:8b')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'deepseek-r1:1.5b')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'deepseek-r1:8b')).toBe(131_072)
    expect(resolveContextWindow('ollama', 'rnj-1')).toBe(32_768)
    expect(resolveContextWindow('ollama', 'rnj-1:latest')).toBe(32_768)
    expect(resolveContextWindow('ollama', 'glm-4.7-flash:q4_K_M')).toBe(202_752)
    expect(resolveContextWindow('ollama', 'north-mini-code-1.0:q4_K_M')).toBe(500_000)
    expect(resolveContextWindow('ollama', 'llama3.2:3b')).toBe(131_072)
  })

  it('prefers provider-discovered context lengths over static tables', () => {
    expect(resolveContextWindow('ollama', 'qwen3.5:9b', undefined, 128_000)).toBe(128_000)
    expect(resolveContextWindow('ollama', 'unknown-local', undefined, 65_536)).toBe(65_536)
    expect(resolveContextWindow('kimi', 'kimi-k3', undefined, 1_048_576)).toBe(1_048_576)
    expect(resolveContextWindow('kimi', 'kimi-k3', undefined, 262_144)).toBe(262_144)
  })

  it('uses provider fallbacks for all ten provider identities when the model is unknown', () => {
    const expected: Record<ContextWindowProviderId, number> = {
      gemini: 1_048_576,
      codex: 1_050_000,
      claude: 200_000,
      kimi: 262_144,
      grok: 500_000,
      cursor: 200_000,
      ollama: 262_144,
      antigravity: 1_048_576,
      pi: 1_000_000,
      // Both Vibe seat models sit at 262_144 — NOT Pi's 1_000_000, despite the
      // shared brand word. The two `mistral` identities are different providers.
      mistral: 262_144,
      muse: 200_000,
      // Devin publishes no per-model window; conservative fallback, parity with mistral.
      devin: 262_144
    }

    for (const [provider, limit] of Object.entries(expected) as Array<
      [ContextWindowProviderId, number]
    >) {
      expect(resolveContextWindow(provider, 'unknown-model')).toBe(limit)
    }
  })

  it('uses the conservative default when provider and model are missing', () => {
    expect(resolveContextWindow(undefined, undefined)).toBe(200_000)
  })
})

describe('formatContextTokens', () => {
  it('formats million-scale windows with one decimal place under 10M', () => {
    expect(formatContextTokens(1_000_000)).toBe('1.0M')
    expect(formatContextTokens(1_048_576)).toBe('1.0M')
  })

  it('rounds thousand-scale windows to compact k labels', () => {
    expect(formatContextTokens(199_500)).toBe('200k')
    expect(formatContextTokens(400_000)).toBe('400k')
  })

  it('leaves sub-thousand values as plain numbers', () => {
    expect(formatContextTokens(999)).toBe('999')
    expect(formatContextTokens(0)).toBe('0')
  })
})

describe('contextPercent', () => {
  it('clamps usage percentages to finite meter bounds', () => {
    expect(contextPercent(50_000, 200_000)).toBe(25)
    expect(contextPercent(500_000, 200_000)).toBe(100)
    expect(contextPercent(-5, 200_000)).toBe(0)
    expect(contextPercent(50_000, 0)).toBe(0)
  })
})

describe('antigravity gemini-api windows', () => {
  it('resolves wire model ids in both bare and catalog-prefixed spellings', () => {
    expect(resolveContextWindow('antigravity', 'gemini-2.5-flash')).toBe(1_048_576)
    expect(resolveContextWindow('antigravity', 'gemini-api:gemini-2.5-pro')).toBe(1_048_576)
    expect(resolveContextWindow('antigravity', 'gemini-2.0-flash')).toBe(1_048_576)
  })

  it('falls back to the 1M family window for unknown antigravity models', () => {
    expect(resolveContextWindow('antigravity', 'gemini-9.9-experimental')).toBe(1_048_576)
  })
})
