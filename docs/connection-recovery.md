# Connection failures

The provider's project status is useful metadata, but it does not prove a browser request can acquire a Data API connection. Diagnose the actual Auth and Data API response codes. [Supabase's error reference](https://supabase.com/docs/guides/api/rest/postgrest-error-codes) identifies PGRST003 as a Data API pool-acquisition timeout and PGRST002 as a schema-cache connection failure. Neither code by itself proves the database's maximum connection count was exhausted.

Query existing logs through SQL Editor > query source Logs. Return fixed route categories, request methods, time buckets, error codes and counts. Do not return event messages, URLs/query strings, IPs, JWTs, actor identifiers, SQL text, details or request/response bodies. OPTIONS 200 is a preflight, not proof a GET succeeded. Separate an approved maintenance window from the incident. Check field coverage and retention before interpreting zero matching errors. Timestamp proximity alone does not link two events to the same request. See [the official query guide](https://supabase.com/docs/guides/observability/advanced-log-filtering).

All three login routes bound their initial session/permission/data checks to 15 seconds and ignore late responses. Transient server failures offer a connection retry while retaining the stored session; they do not force a new OAuth attempt or clear browser records. Displayed descriptions are fixed text rather than database/SDK message bodies. A timer is cancelled after a completed initialization and cannot expire an existing editor during token renewal.

HR background reads are single-flight, abort after 15 seconds, skip hidden tabs, and ignore disposed/aborted results. A read that remains stuck inside an SDK lock never starts a queue of retries. Existing unsaved edits retain the existing conflict notice behavior. These controls limit client-side amplification; they do not guarantee the provider cannot fail again. Writes are not retried automatically.

## Optional readiness function

`20261109_connection_health.sql` is a separately reviewed DB change, not an automatically executed step. It adds only `public.binder_connection_health_v1()`. The invoker function returns the fixed object `{"ready":true,"schemaVersion":1}`. It has no arguments and reads no table, Auth user, Storage object or company data. PUBLIC's default execute grant is removed; only anon/authenticated receive execution on this one constant-return function. Existing business permissions, RLS, users and records are unchanged. A colliding function name stops the transaction instead of overwriting it. Application code does not depend on this optional function, so older application versions remain compatible.

Once the exact function has been approved, installed and its definition verified in that environment, record a private ignored review JSON with `installed: true`, `definitionVerified: true`, its environment/projectRef, `signature: "public.binder_connection_health_v1()"`, and the migration file's SHA-256. Then run:

```
node scripts/check-connection.mjs --environment demo --review work/connection-health-demo-review.json
```

The environment's publishable key belongs in `BINDER_SUPABASE_PUBLISHABLE_KEY`, supplied by that environment's safe local store. Never supply service_role or a Secret key. The probe refuses missing review/configuration and shared demo/production references. It requests only the exact constant-return RPC with no credentials/cookies/session, makes one bounded attempt, and prints fixed status metadata. It never falls back to reading a business row. Installing the function does not enable a scheduler, paid monitoring or an automatic restart. Production requires its own exact review record and approval.

## Operating changes

Do not increase connection limits, upgrade, rotate credentials, terminate sessions or restart automatically. Before any operating change, present its exact scope and interruption risk, verify the approved encrypted preservation, and obtain the user's approval. A single restart approval does not permit repeated restarts. The separate 40001-to-PT409 migration addresses a documented retry risk; absence of 40001 in an incident's retained records means it must not be asserted as that incident's cause.
