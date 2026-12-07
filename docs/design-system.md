# Binder interface standard

Binder uses a Fluent-inspired neutral workspace with a blue action accent and
Carbon-inspired data-table density/alignment. This is Binder's own implementation;
neither vendor's full component library or branding is installed.

Reference guidance: [Fluent principles](https://fluent2.microsoft.design/design-principles),
[Fluent color](https://fluent2.microsoft.design/color), and
[Carbon tables](https://www.carbondesignsystem.com/building-blocks/core/components/data-table/guidelines).
The spreadsheet-like participation editor retains its existing specialized behavior.

## Ownership

- `app/styles/tokens.css`: shared colors, type, spacing, sizing and surfaces.
- `foundation.css`: document defaults, focus and feedback.
- `shell.css`: navigation, workspace headings and responsive page boundaries.
- `forms.css`: controls and field layouts.
- `tables.css`: dense tables, frozen regions and internal scrolling.
- `panels.css`: dialogs, overlays and history.
- `workflows.css`: existing HR, project, finance and settings presentation.
- `app/ui/`: stateless presentation components; business state and navigation/save
  guards remain in their existing callers.

The explicit cascade order in `order.css` applies regardless of route load order.
Historical style sheets remain in two compatibility layers. Former `!important`
declarations retain their priority over historical normal declarations without
overriding the new component layers. Do not append new `v9` overrides or new rules
to compatibility sheets. Add or adjust a component's owning style module instead.
No new `!important` declarations are permitted in the new style modules.

## Visual and interaction rules

- Neutral canvas, white working surfaces, one blue accent. Status colors convey
  status with text; red/amber must not become decorative accents.
- Shared 4px spacing scale, 6px controls, 10px surfaces, 36px ordinary controls.
- Desktop navigation is a 224px sidebar; narrow screens use a native menu selector
  and contained module links. A page must never need sideways scrolling to reach its controls.
- Workspace switching (HR versus finance) is a distinct framed button group above
  the selected workspace's child menu. Global settings is a separate common action.
- Tables may scroll internally. Preserve every month/column, existing resizing,
  focus-year positioning and frozen columns. Default rows are 36px; dense
  multi-control labor cells retain extra height.
- Keep all numeric units, precision, rounding, validation and value formatting.
- Buttons retain their existing enabled/disabled conditions and handlers. Switching
  menus must retain the existing unsaved-work protection.
- History and dialogs remain above all sticky surfaces; keyboard focus and escape
  behavior stay with their existing lifecycle owners.
- Excel amounts and PDF masking remain separate workflows. Originals stay local.
- The insurance screen orders Excel, the single PDF upload/masking workspace, then
  document-name/employee mapping. Labor contains no PDF upload, notice or shortcut;
  its researcher-workbook output remains available.
- The existing approved researcher workbook is unchanged.
- Software updates live in a separate static patch-note log with SemVer versions
  (`major.minor.patch`; see `versioning.md`), displayed with `v`. Keep its existing
  entry-point position and label it 패치노트. They do not count as unread task notifications. Task
  alerts use short category filters and retain their existing completion records.
- Applying-project checkboxes use neutral surfaces and a blue selected state;
  yellow is reserved for attention or revision highlighting. Budget inputs and
  computed values share 36px value rows and matching label gaps.
- All displayed project lists place completed projects last using `project-order`.
  Stored arrays and calculation input order are not changed.
- Desktop side menus remain in one non-wrapping column. Overflow scrolls vertically;
  short viewports compact the surrounding chrome rather than creating new columns.
- HR menu group labels are static 12px/600 secondary text; desktop item labels are 14px/400
  primary text, indented 16px relative to the group label, in 36px rows. Use 8px
  below a label and 20px between groups. Groups have no boxes or click behavior;
  hover and selected indicators belong only to destination items. Keep the native
  mobile selector and the existing unsaved-navigation callback.
- Project status labels, alias buttons and summary badges share one palette:
  active blue, applying purple, completed neutral gray, rejected soft red.
  Yellow is reserved for warnings and revision highlights, not applying status.
- Loading, login, navigation and update pages share the same 256px PNG mark,
  scaled proportionally. Do not rebuild the mark from text or pseudo-elements.
- Project workspaces put the bounded project picker and history action in one row,
  the project summary below, then phase/save controls and evenly spaced budget cards.
  Use 16px between these blocks and 12px between cards; narrow layouts stack controls.
  The labor editor uses a compact variant: its project/phase pickers and save/history
  actions share a desktop row, the project summary has no separate card, and the
  budget cards use 12px padding with 8px gaps. The summary scrolls with the document
  so it cannot obscure the monthly participation table. Keep all controls, complete
  project descriptions and budget inputs/outputs; narrow screens wrap these blocks.
  Its summary shows the alias, status and description without redundant field labels.
  Keep 12px between alias and status. History is a compact secondary action beside
  the pickers; cancel/save stay at the far right in a distinct action group.
  Revision history uses a bounded 320px column with an auto-width panel, 16px padding,
  neutral author/time metadata, blue selection and equal-width before/after values.
  Preserve the read-only preview, yellow changed-cell highlights, and existing
  confirmation/restore guards. Narrow screens stack the history panel above the page.
- Expense descriptions align left and money aligns right. Expense category groups,
  subtotals and totals share the neutral table palette; project aliases, category
  labels and labor year headings retain their bold emphasis. The compact PDF
  project picker sits beside its download action and stacks on narrow screens.

## Readability and color

Use [WCAG text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
as the measurable minimum: 4.5:1 for normal text and 3:1 for large text. Actual
inactive controls are exempt; read-only table values and metadata are still readable
content. Essential control boundaries and state indicators use the
[3:1 non-text criterion](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).
Decorative dividers are not input boundaries and keep a lighter token.

Body and desktop navigation use 14px, following
[Fluent typography](https://fluent2.microsoft.design/typography) and
[Carbon side navigation](https://www.carbondesignsystem.com/building-blocks/core/components/ui-shell-left-panel/specifications).
Dense tables use 12px content and 10–11px secondary figures; these are Binder's
deliberate density adjustments, not an exact vendor type scale or a WCAG minimum
font-size rule. Avoid 8–9px inherited labels. Preserve the user's smaller cash/in-kind
labels while keeping them at 10px with 14px line height. Korean fallback fonts are
system fonts; no external font request is needed.

The sidebar uses the white surface token (#ffffff), while the main canvas remains
light gray (#f5f5f5). White data cards and the blue selection indicator remain.
This combination is the user's selected product palette, not a mandatory Fluent
or Carbon rule. Do not change it as a side effect of another audit.

Audit actual computed foreground/background colors, including ancestry and opacity,
not just palette tokens. Check desktop, narrow layouts, dialogs and focus states.
Do not call a half-width reflow check a real browser 200% zoom test, and do not claim
full WCAG conformity from contrast measurements alone.

## Verification and release

This redesign is authorized for the demo only. Do not deploy or change either
operating company. Do not read operating rows, files or browser storage.
Check each workspace at desktop and narrow widths, then exercise editable demo
fixtures, save/reload, history/highlights/restore and relevant export/upload paths.
Compare behavior with the pre-redesign baseline and run masked domain/security
tests plus TypeScript. Preserve the baseline source, outputs, form fingerprint and
operating release IDs in ignored local evidence. Never store company data in tests
or documentation. Record unresolved cases rather than claiming they passed.
