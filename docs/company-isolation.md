# Company separation and domain transition

The existing production Binder belongs to Primary company. Secondary company starts with an
independent Supabase project and no copied business records or accounts.

| Site | Intended origin | Data boundary |
| --- | --- | --- |
| Primary company | `https://binder-company.example-account.workers.dev` | Existing Primary company project, preserved |
| Secondary company | `https://binder-secondary.example.invalid` | New Secondary company company-owned project |
| Demo | `https://binder-demo.example.invalid` | Existing demo project, example records only |

## Implementation status

- The active Primary company target remains the existing `binder` Worker and origin.
  `plannedPrimaryOrigin` is planning metadata; it does not redirect or rename it.
- `BINDER_SITE=secondary` selects only the Secondary company production target.
  Existing commands without this option retain their reviewed primary target.
  An explicit unknown, empty or incomplete selection is rejected.
- Company DB project references, origins and Worker names must be different.
  The demo cannot select a company's production connection.
- The runtime still pins its exact origin and one backend. CSP and the fetch
  guard limit outbound application requests to that selected backend.
- Company manifests are checked against their registered origin and DB. Artifact
  scanning rejects other companies' project references and backend endpoints.
- Each additional company's release ledger and readiness receipt have separate
  paths. A primary-company readiness or cost receipt cannot certify that company.
- A new company can load an explicitly initialized workspace with no projects
  or employees. Existing malformed or unmarked empty payloads remain errors;
  they are never replaced with example data.
- Secondary company and its demo use a 2026 calendar start in build configuration.
  This changes visible month columns, new empty allocation defaults and month
  input bounds. It does not delete or rewrite saved periods, salary values,
  employees, projects, revisions or browser records. The primary company's
  legacy calendar remains configured through its existing 2024 default.
- `makeFreshSchema` prepares only the common baseline. It refuses existing public
  tables, Auth accounts, buckets or files and never executes SQL itself.

## Required before the first Secondary company release

1. Confirm the company-owned project's Free plan, chosen region and exact target.
2. Apply the separately reviewed fresh schema only to that new empty project.
   Do not run the demo seed. Initialize an empty workspace separately.
3. Configure the company's own sign-in provider, allowed app origin and first
   explicitly designated administrator. Close unneeded sign-in methods.
   `makeCompanySeed` only prepares a separate initial-data operation. It accepts
   one designated, verified Google identity in a fresh additional-company DB,
   initializes empty workspaces, and refuses existing records. It never creates
   an Auth account or runs during an application release.
4. Verify anonymous, outsider, viewer and editor access with disposable fixtures,
   including direct database/API calls and private Storage access. Remove the
   disposable fixtures through a separately scoped cleanup; do not inspect rows
   in the existing Primary company project.
5. Connect an independent encrypted backup and a reviewed initial Worker baseline.
   Until then the release gate rejects the additional company. It cannot use the
   Primary company backup reader or credential file.
   Additional installations use `Documents/BinderBackup-SITE_ID` and a distinct
   scheduled-task name. The reviewed package must contain the common company
   registry and match the selected project's origin, reference and Worker.
   Missing credentials, preservation receipts or package evidence still stop
   deployment; source support does not establish a live backup connection.
6. Configure only the `binder-secondary.example.invalid` hostname, its certificate and new
   Worker. Preserve the domain's root, mail and other DNS records. Create only
   per-Worker deployment credentials, stored encrypted outside Git.
7. Verify that Workers and Supabase remain Free and automatic builds are off.
   Publish a private release branch and validate the common commit on demo first.
   Promotion and later rollback use the same source, template and migration
   fingerprints; DB changes remain separate from application releases.

## Primary company origin transition

Keep the existing Primary company origin available while preparing its new free origin.
Current source persists table widths and the selected project in localStorage,
and the login session/navigation preference in sessionStorage. The code does not
read historical browser-only business records, and this observation does not prove
that old browser records are absent.

Before switching users, verify a fresh encrypted DB/file backup and preserve
browser-only records with the existing local preservation tool, checking only its
receipt. Do not inspect plaintext, clear storage, force logout or delete the old
Worker. Review Auth redirects for both origins during the transition. Make no
automatic data import or schema reversal as part of the address change.

## What has not been established

Local tests establish configuration boundaries and schema behavior on disposable
data. They do not establish the new hosted DB's policies, Google login, live
custom domain, company backup, first-release rollback or end-to-end operation.
Leave readiness checks false until those steps have real matching evidence.
