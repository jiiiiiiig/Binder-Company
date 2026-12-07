# Binder release versions

Follow [Semantic Versioning 2.0.0](https://semver.org/lang/ko/).
The stored version is `MAJOR.MINOR.PATCH`; display it as `v1.1.2`.
Use integers without leading zeroes. The current stable product remains on 1.x;
do not reset it to 0.x or replace historical numbers with sequential integers.

| Change | Increment | Example |
| --- | --- | --- |
| Fix a defect, label or presentation while preserving existing behavior | PATCH | 1.1.1 → 1.1.2 |
| Add functionality while preserving existing integrations and data | MINOR; reset PATCH | 1.1.2 → 1.2.0 |
| Break the declared compatibility contract | MAJOR; reset MINOR and PATCH | 1.2.0 → 2.0.0 |

Binder's compatibility contract includes supported application/server interfaces,
RPC input/output, stored-data interpretation and promised import/export formats.
A number change never authorizes a DB migration, data conversion or changed
calculation rule. Those changes still need their own review and authorization.
For combined changes, apply the highest relevant increment.

Before a new release, update `APP_VERSION`, `package.json.version` and prepend one
entry to `app/updates/releases.ts` with `changeType` and concrete patch notes.
Keep older entries and the date-based archive. The UI entry point stays in its
existing position and is named **패치노트**.

The build rejects malformed/duplicate/nonsequential catalog versions, a mismatched
package version or latest entry, and reuse of a version with a different source
fingerprint in locally recorded verified demo releases. Existing Git release
fingerprints remain the authority for promotion; a visible number alone is not
deployment approval or proof of code parity.

Building the same source again or promoting the demo-tested commit to an operating
environment keeps the same version. Rolling back a known artifact restores its
original version; it does not invent a new number or modify its contents. These
actions retain the existing authorization, backup and data-preservation gates.
