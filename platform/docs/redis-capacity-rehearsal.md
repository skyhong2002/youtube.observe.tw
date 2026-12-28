# Redis capacity change proposal

This is an offline review aid. Production activation needs separate approval.
Increasing capacity can restore new queue writes, but cannot recover every missed
slot. PING can succeed during a memory-related write refusal.

## Scope

In a fresh copy of the managed stack, append the two arguments
`--maxmemory`, `256mb` **after** the existing Redis configuration path and
change only `services.redis.deploy.resources.limits.memory` from `224M` to
`384M`. The command-line override keeps the existing mounted configuration
intact. Preserve the pinned image, authentication, AOF settings, noeviction,
data mount, stop-first order, health checks, scheduling and every other service.
Leave the development Compose file alone.

Render both documents under the same project and directory with
`docker compose -f - config --no-env-resolution --no-interpolate --format json`.
Parse the output in memory on the deployment host. Import `checkRedisResize`
from `tools/check-redis-resize.mjs` and call it with the parsed baseline and
candidate. A thrown error stops the review. Never log or commit either document.
The comparison checks the exact change to this configuration shape. Separately
verify the baseline against the live service, including its secret mount,
effective 160 MiB Redis limit, policy, persistence, image and data directory.
Check the Swarm rendering, host capacity, active writers and rollback plan
before requesting approval.

## Rehearsal and acceptance

- Use the same pinned Redis image on a disconnected test network with a fresh
  local configuration and synthetic data. Never connect a test worker to a
  production queue. Reproduce a rejected SET and XADD, check the scheduler's
  audit and watermark errors, then stop the single writer gracefully.
- Reopen the same test AOF with the proposed limits. Verify counted memory,
  persistence, retained bindings, and an enqueue through completion using a
  local no-op consumer. Retry the same slot and verify no duplicate. Exercise
  AOF rewrite with writes in flight, restart, and check memory pressure, peak
  anonymous memory, file cache, evictions and OOM events. The 128 MiB difference
  between limits is not a guaranteed allowance for copy-on-write.
- Keep a separately verified recovery point. A stop-first restart interrupts
  Redis clients. Check for active jobs, uncertain notifications and acknowledgments
  before any switch. A Swarm rollback can reinstate the exhausted limits.
  Only rehearse a downgrade on a small disposable dataset. Do not downgrade a
  live dataset unless it fits both old limits with measured headroom throughout
  loading and rewriting. Preserve the latest AOF and bindings on failure.
- After an approved switch, verify the effective limits in bytes (268435456
  and 402653184), policy, image and mount, and compare counters within one
  Redis lifetime. Require healthy persistence, no new rejections or evictions,
  stable scheduler progress, and a fresh natural job observed from enqueue to
  completion. Reconcile previous gaps separately. The scheduler normally plans
  the current and preceding minute. Never replay ambiguous deliveries, expire
  bindings or infer completion from readiness or the attempted-minute watermark.
