# Company handoff development

- This is a separate repository. Never connect to or deploy any original personal/company environment.
- Use only this checkout, its configured local fixtures and explicit company-owned targets. Missing hosted configuration must stop execution; never fall back to another environment.
- Preserve payroll, insurance import, PDF masking, allocation, project, revision and restore input/output behavior during refactoring.
- Keep the approved blank workbook unchanged. Do not restore retired assets or old company records.
- Keep credentials outside Git. Never print secrets, private rows, original files or raw provider errors. Use masked checks.
- Keep component and hook responsibilities focused. Domain calculations must remain independently testable; styles must have explicit ownership and cascade order.
- Run meaningful regression checks, TypeScript, local build and local browser verification before publishing a handoff.
- This task authorizes a new private GitHub repository and source upload. It does not authorize deployment, operating DB changes, invitations, paid CI or changes to the original repository.
- GitHub Actions must not run automatically on push. Never copy the old Git history, local release ledger, backups, credentials or work folders.
- Follow semantic versioning and preserve useful historical patch notes without personal deployment metadata.
