# ClaimEase portal — visual design

The portal at `/claimease` was restyled on dev395175 on 2027-01-01. This file records
what was built, why, and what is not yet portable.

## What the design is trying to do

A reimbursement claim is a question about money: *where is mine, and who is holding it
up*. So the amount and the approval stage are the two things the design makes loud, and
everything else is kept quiet. The home page answers the question in a sentence before it
offers anything else — "$222.50 across 2 claims is on its way back to you", then
"CLM0001115 is with Bridget Knightly" — because that is what someone came to find out.

Deliberately avoided: stat-tile dashboards (the default treatment for this kind of page),
all-caps eyebrow labels, and a card for every paragraph.

## Tokens

Defined once as CSS custom properties in the `claimease-portal` stylesheet, used by the
widgets through `var()`, so no widget file carries a raw hex value.

| Token | Value | Used for |
|---|---|---|
| `--ce-ink` | `#15233B` | primary text, headlines |
| `--ce-slate` | `#55647E` | secondary text |
| `--ce-mute` | `#8494A8` | labels, metadata |
| `--ce-paper` | `#F4F6FA` | page background |
| `--ce-surface` | `#FFFFFF` | cards |
| `--ce-line` / `--ce-line-soft` | `#E3E8F0` / `#EDF1F7` | borders, row rules |
| `--ce-action` / `--ce-action-dark` | `#2C4C8C` / `#1E3668` | primary action |
| `--ce-wait` / `--ce-wait-bg` / `--ce-wait-edge` | `#8A5D00` / `#FFF6E0` / `#F0DFB4` | waiting on someone |
| `--ce-settled` / `--ce-settled-bg` | `#13654B` / `#E4F2EC` | approved |
| `--ce-stop` / `--ce-stop-bg` | `#A1201A` / `#FBEAE9` | rejected, duplicate |

Type is IBM Plex Sans, loaded from Google Fonts with a system fallback stack. Amounts and
dates use `font-variant-numeric: tabular-nums` so figures line up down a column.

## Records created on the instance

| Record | Table | sys_id |
|---|---|---|
| Theme `ClaimEase` | `sp_theme` | `7b1b07014729171010b4cbb9316d4311` |
| Stylesheet `claimease-portal` | `sp_css` | `b31b07014729171010b4cbb9316d4322` |
| Include `claimease-portal` | `sp_css_include` | `ff1b07014729171010b4cbb9316d4323` |
| Widget `ClaimEase - Portal hero` | `sp_widget` | `31dcc3c14729171010b4cbb9316d437e` |

The portal was **not** restyled by editing the stock `Coral` theme, which the `/sp` portal
also uses. A new theme was cloned from it — all 18,937 characters of its SCSS variables
copied verbatim, plus its two stylesheet includes — and the ClaimEase portal repointed at
the clone. `/sp` still renders on Coral, unchanged.

The home page now holds one widget, the hero. The old `ClaimEase - Submit or track a
claim` widget is left in place but no longer instantiated; the stock `widget-simple-list`
instance was removed because it rendered at zero height with nothing in it.

## Two faults the build turned up

Both were found by looking at the rendered page against the data, not by reading the code.

**`GlideAggregate` SUM returns the first row, not the total.** On
`x_2180676_claime_0_claim.amount_usd`, `addAggregate('SUM', 'amount_usd')` returned
`42.50` where an explicit loop over the same query totalled `222.50`. Adding `COUNT` and
`SUM` to one aggregate compounds it — the platform appears to group by the summed field,
so `next()` yields the first group. The hero now accumulates totals in one explicit pass
and does not use `GlideAggregate` for sums. `COUNT` on its own is fine and is still used
for the approvals badge.

**`GlideDateTime.setDisplayValue()` threw and took the page's data with it.** Building the
year boundary as `gdt.setDisplayValue(gdt.getByFormat('yyyy') + '-01-01 00:00:00')` throws,
and because it sat mid-script every assignment after it — including the recent claims list
— never ran. The page rendered its empty state while the headline above it showed real
figures. Use the `new GlideDateTime('yyyy-MM-dd HH:mm:ss')` constructor, and wrap anything
decorative so a failure cannot cost the page.

## Not yet portable

`update-sets/claimease-app-v1.1.0.xml` predates all of this and **does not contain the
theme, the stylesheet, the hero widget or the home page change**. A fresh instance built
from this repository today gets the working application with the old portal look.

To close that, re-run **Publish to Update Set** from the ClaimEase application record (see
`docs/flows-specification.md` for why this, and never a hand-assembled export) and commit
the result as v1.2.0. `src/portal/claimease-portal.css` is a review copy of the stylesheet
only — its CSS is byte-identical to the instance, verified by hashing both with comments
stripped; the comment wording differs in two places.
