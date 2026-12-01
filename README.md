# Weftline 0.1.0 candidate

Weftline is an early-stage shared task-review workflow and versioned HTML knowledge store for people and agents. Appwrite is the selected datastore. This repository contains a working synthetic candidate, not a production-ready release.

## Candidate capabilities

- The review-v1 task workflow creates a `ready` task, lets an authorized worker claim and submit it for review, and lets a different authorized reviewer approve or reject it. A reviewer can hold only an unclaimed `ready` task; release returns it to `ready`. Claimed/review tasks are not pausable, and there is no free-form blocked reason.
- The human review-board page and optional knowledge pages are served by the experimental review-v1 listener. Appwrite-backed auth, task routes, and versioned knowledge routes are opt-in and require explicit, validated runtime configuration.
- The experimental stdio MCP adapter can expose review discovery/resolution, task mutations, and versioned knowledge tools when each group is separately enabled and configured. When the listener and agent adapter use the same validated handoff namespace, task versions persist an instruction-document ID and a claim-specific deliverable-document ID; `resolve` returns the stored links, and the human board displays them. `handoff_candidates` remains advisory only and is not the source of truth. Linking an ID does not prove that the document exists, is current, or is readable; the separate knowledge authorization still applies.
- Knowledge writes require exact-intent journaling and receipt reconciliation. The current serialized-version limit is at most 1,024 UTF-8 bytes. The browser's local draft is not durable; only a confirmed backend write is persistent.

## Production boundary and known gaps

Do not create test users, memberships, tasks, documents, or permissions in production Appwrite resources, and do not change production configuration or deploy without exact scoped authorization. Use synthetic fixtures for development and tests. Do not put credentials or private project data in this public repository, logs, or chat.

The public hostname currently serves a preview. The versioned-knowledge page labels itself a local experiment and its unsaved draft is lost on reload or authentication change. Synthetic tests do not establish production Appwrite permissions, independently authenticated Codex/T3/Hermes access, effective revocation, login-abuse protection, or deployment security. Automatic agent execution is not provided. Weftline 0.1.0 is not release-ready until those gaps are addressed and the authenticated human and independent-agent workflows are verified against the authorized target.

## Local verification

Requires Node.js 22 or newer. From the repository root:

```sh
pnpm --dir experimental/agent-mcp install --frozen-lockfile --ignore-scripts
pnpm test
node --test experimental/agent-mcp/test/*.test.js
```

The root suite and dedicated MCP suite overlap; do not add their counts. Optional Hermes/Codex client probes are not part of the default run and may start provider sessions. No provider-backed probe is needed for routine synthetic tests.

Keep VaultBridge canonical until a replacement is explicitly approved and verified. Do not deploy, expose services, migrate data, or retire VaultBridge without separate authorization and validation.
