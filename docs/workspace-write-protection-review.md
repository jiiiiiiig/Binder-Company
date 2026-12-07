# Workspace write protection review

The deployed Primary company source was verified as `c994663` through public release
metadata only. No operating payload, attachment, browser record or backup
contents were inspected. Incident times, counts and the specific historical
writer therefore remain unconfirmed.

## Confirmed reproduction

The current repository schema allows an authorized editor to send an
unconditional full `app_state` update. In the local PostgreSQL-compatible
fixture, an old payload replaced a newer project title and number and removed
the newer saved history. Current client timestamp checks protect compliant
clients, but the existing database does not require them from older writers.

The project-info sidebar also omitted older project summary records without
structured cell revisions. The UI fix displays their existing actor, time and
summary. It cannot manufacture missing before/after values or recover entries
already removed from the payload.

## Separately approved database change

The user approved this exact scope for demo, Primary company and Secondary company on
2026-11-23. Approval is not evidence of execution; keep per-environment
application and metadata verification receipts before reporting it installed.

`supabase/migrations/20261123_workspace_save_boundary.sql` adds one trigger
function and one `BEFORE UPDATE` trigger to the selected environment's existing
`app_state`. It changes no business rows, table columns, memberships, RLS grants,
keys, files or paid resources. Applying it does not scan business contents.

For browser-role updates, the trigger requires:

- An allowed editor and matching authenticated actor.
- A newer timestamp and a fresh saved-revision identity.
- Exactly the current ordered history prefix, plus the new save. This is a
  database-enforced version boundary even for a writer omitting the timestamp
  filter. The existing 500-entry retention window is preserved.
- Matching before/after project-name and project-number revisions for changes
  to those fields. Normalization of unrelated legacy defaults is unaffected.

Stale history is rejected as terminal HTTP409. Unsupported history-free clients
receive HTTP412; malformed audit data receives HTTP422. The updated client keeps
drafts and rebases ordinary409 races. It does not automatically reload a user's
window or retry an unsupported write indefinitely.

Current structured-history writes remain compatible with the trigger. Older
history-free windows cannot save through it; users must preserve their unsaved
input before moving to a current window. Database administrator maintenance
remains privileged; this trigger does not grant that access to a browser.

DDL uses a two-second lock timeout and a fifteen-second statement timeout. A
busy table or unknown existing guard stops the transaction. A function-body
fingerprint prevents replacing an unrecognized guard silently.

## Rollout and preservation

Apply the exact reviewed change to demo first, verify
normal saves, stale whole-row denial, history continuity and access boundaries
with demo records, then apply to the approved operating targets after opaque
encrypted preservation. Release commands never run this SQL automatically.
Record each applied SQL hash and metadata-only outcome separately from the
application source release. Keep all operating contents withheld.

The updated application is compatible with both the old schema and this guard.
For each operating environment, its one opaque pre-deployment backup can cover
the application promotion followed by the separate DDL transaction. The schema
review identifies compatibility and the migration-set fingerprint, not an
assertion that remote DDL has already run. Report rollout complete only after
the guard's function fingerprint and enabled trigger are verified through
catalog metadata.

Application rollback must select a structured-history-compatible release. It
must not remove the database guard automatically. Removing this protection is
a separate security change requiring explicit approval and does not restore
business values or history.

Already overwritten fields and missing history are not reconstructed by this
change. Restoring actual past values requires independently confirmed source
material and a separately authorized, narrowly scoped recovery operation.
