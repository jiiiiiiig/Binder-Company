# Workspace history validation performance

On 2026-12-03 the Primary company logs showed 25 statement timeouts in the bounded
06:20–07:06 UTC window. A provider-side aggregate classified 19 as involving
`binder_guard_workspace_write_v1`; no raw context, SQL, business rows or browser
storage was returned. Three interrupted database starts were observed separately.
Those restarts' host-level cause remains unconfirmed.

The existing guard expanded the retained history into a row set, sorted and
aggregated up to 499 entries, then made another whole history array without the
incoming head for comparison. ID reuse checks expanded the prior array again.
This work grows with accumulated revision content and happens while the single
workspace row is locked.

`20261203_workspace_history_streaming.sql` replaces only that existing function.
It compares each retained entry by JSONB value and array position and checks all
old IDs, including the dropped oldest entry. The 500-entry retention limit,
actor/role checks, ordered history protection, title/number audit matching and
atomic update timestamp boundary stay unchanged. There is no business-row scan,
rewrite, cleanup, grant, new credential, policy change or timeout increase.

The transaction stops after a two-second lock wait. It only accepts the reviewed
previous body or the exact new body and can be applied idempotently. An unknown
live body or trigger must stop rollout. This is a separately versioned database
change, compatible with the existing v1.1.6 application; it does not promote
unaccepted demo presentation changes or require a browser reload.

Local regression tests cover empty and full retention windows, order and nested
content tampering, duplicate revision IDs (including the dropped entry), actors,
unaudited project changes, unchanged contents during migration, unknown guards,
atomic concurrent saves, conflict reporting and uncertain responses. A local
Postgres-compatible benchmark with 500 fictional revisions and an 8.7MB payload
reduced update time from 520–569ms to 286–302ms. These are local measurements,
not a production latency or RAM guarantee; process peak RAM did not improve in
that benchmark. Do not claim the host restart cause is fixed from these tests.

Apply the identical SQL to the demo, validate ordinary and racing saves and
unauthorized denial, then use the applicable operating approval and opaque
encrypted preservation gate. Do not generate test writes on a company DB.
After rollout, use aggregate timeout, response-code and restart counts to check
for recurrence without fetching customer values. Application rollback must not
remove the guard. A database rollback needs separate review.
