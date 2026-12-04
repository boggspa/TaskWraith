# AntiGravity combined-mode threat model and migration contract

This contract applies to the existing `antigravity` provider and its two
separately governed lanes. It certifies the implementation at `d5dbf7919`,
which was source-ahead when this was written and **has since shipped**: the
bring-your-own-Gemini-API-key lane went GA in v1.8.8 (2026-07-24) and was
extended through v1.9.5. `d5dbf7919` is an ancestor of both tags. This is a
certification contract, not a new provider or a request to remove or disable
an existing user capability.

## Scope and assets

The mode has two intentionally separate lanes under the existing
`antigravity` provider:

- The official user-installed `agy` transport owns AntiGravity subscription
  models and AntiGravity quota.
- The Gemini API lane uses only an explicitly entered project API key and the
  official `@google/genai` SDK against its public API. Its models are
  namespaced as `gemini-api:gemini-*`, labelled Gemini API / separate billing,
  and are not AntiGravity Claude/GPT models or subscription quota.

Assets include the user-entered API key, the nonsecret disclosure timestamp,
authenticated model ids and labels, usage/rate-limit state, and the paired
device catalog. The key is the sensitive asset; model rows, statuses, labels,
timestamps, and fixed failure categories are nonsecret projections.

## Trust boundaries and transport

The key crosses only the main-renderer IPC bridge after its input boundary
checks. It is held transiently by the renderer password control and is cleared
in `finally`; the renderer and paired iOS device never receive the key or
ciphertext. Main constructs the dedicated, purpose-bound
`AntigravityGeminiApiSecretStore` after Electron is ready. The store uses
platform encryption plus an atomic owner-only record and fails closed when
`safeStorage` is unavailable or its backend is unsafe (including Linux
`basic_text`/unknown backends).

The Gemini API lane uses the official `@google/genai` SDK and its public API
surface only. It must not read or reuse OAuth, keyring, official `agy`,
AntiGravity, retired Gemini, Vertex, legacy Gemini-profile, environment, or
argv credentials, and must not call private endpoints. Discovery and turns use
bounded requests, exact namespaced model validation, abort handling, and fixed
nonsecret failure statuses; raw SDK errors, keys, sentinels, and endpoint data
do not cross a projection boundary.

## Upgrade, set, clear, and rollback semantics

An existing installation upgrades with no migration of credentials or legacy
Gemini state. AntiGravity is a live provider through the supported official
Google runtime. The legacy ban-risk acknowledgement has been removed from
setup and launch. Only the separate Gemini API route requires a configured
dedicated secret and its billing and data-use acknowledgement. The retired
`gemini` identity remains available for historical decoding.

The separate disclosure is accepted only by an explicit user action and stores
only a bounded nonsecret timestamp. A successful key set or clear starts a new
configured-provider discovery generation before broadcasting pending-empty
catalog state to paired devices, withdrawing stale rows immediately. A
successful set leaves the new key available only to the dedicated store; a
successful clear removes that record and the next generation cannot discover
Gemini API rows. Failed set/clear operations do not emit the success
invalidation path. A write is temporary-file-fsynced and renamed before the
directory durability fsync: a post-rename durability error can therefore
return `writeFailed` after the new record is already authoritative, so a
previous usable state is not guaranteed on every failure path. A clear failure
returns `clearFailed` and does not claim deletion; an absent record is already
clear. If discovery, encryption, or transport fails, the affected lane returns
a fixed empty or unavailable result; the AGY lane remains independent.

The dedicated record can remain encrypted and configured while its lane is
ineligible. This is the **dormant** state: a configured Gemini API key record
becomes dormant when the separate Gemini API data-use disclosure is missing
or withdrawn — that alone blocks API-lane admission, key loading, discovery,
and turns without deleting the record. Official AGY sign-in is handled by the
CLI. Restoring the
Gemini disclosure can make a dormant record eligible again. Only an explicit
clear removes the dedicated record. Restart or downgrade cannot migrate or
silently resurrect a legacy credential or stale API admission.

## Billing, data use, and quota

The UI must state that this is Gemini-only, separately metered/billed, subject
to project limits, and does not consume AntiGravity subscription quota or
expose AntiGravity Claude/GPT models. Free-versus-Paid Google data-use terms
are disclosed, including that Free-tier content may be used to improve Google
products while Paid Services content is not; TaskWraith cannot infer the
project's tier and must not promise one. Gemini API usage and rate-limit state
are isolated from `agy`; the AntiGravity quota path is eligible only when an
authenticated AGY catalog row exists. An API-only catalog must not probe the
authenticated AGY resolver or PTY quota path.

## Electron and paired-iOS projection

Electron owns the key, discovery, admission, and catalog generation. Renderer
state receives only allowlisted status, fixed errors, disclosure state, and
nonsecret model rows. Paired iOS receives the dynamic `antigravity` catalog
through the existing provider-models broadcast. A valid row such as
`gemini-api:gemini-3.5-flash` decodes as an AntiGravity model. The iOS
live provider list mirrors the desktop and preserves the historical Gemini
identity.

## Invariants and review evidence

Keep Antigravity account credentials inside the official runtime. Use its
supported CLI or ACP interfaces, including `agy usage --json` for quotas.
Preserve the Gemini API secret store, SDK transport, billing and data-use
acknowledgement, exact model namespace, and route isolation.
[Google Antigravity Additional Terms of Service](https://antigravity.google/terms)

The source regression suites cover successful set and clear ordering, dynamic
paired-iOS wire decoding/admission, and the unchanged retired/static provider
boundaries.
