# Manual save response guard

A manual save reads the latest state, checks legacy settings and submits a
version-conditional update. Previously these requests could wait indefinitely,
leaving the save button busy. This code defect does not identify the original
cause of any particular delayed request.

The save attempt now has a 30-second deadline and fixed stage descriptions.
Expiry cancels its requests, releases the button and preserves the draft. Every
asynchronous boundary checks the captured attempt before any later write or UI
update. Late replies cannot replace newer input. If a write has started, the UI
describes its result as unconfirmed; retry still reads and compares the latest
server version before writing. There is no automatic reload, logout, browser
storage reset, database migration or automatic application rollback.

Patch application clones the input workspace once instead of once per changed
cell. Assigned patch values remain separately cloned, preserving input and patch
immutability. Conflict checks, saved history and version restoration retain
their existing behavior.

Validate stalled reads and writes, edits during a request, safe retry and late
reply handling with disposable fixtures. Provider health probes alone cannot
verify a user's actual save path, browser session or unsaved draft recovery.
