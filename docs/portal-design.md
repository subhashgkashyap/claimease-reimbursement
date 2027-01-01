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

## My approvals (added after v1.2.0)

A fourth page in the portal nav, for whoever has claims waiting on them.

| Record | Table | sys_id |
|---|---|---|
| `ClaimEase - My approvals` widget | `sp_widget` | `1fddd34d4769171010b4cbb9316d43e2` |
| `My approvals` page | `sp_page` | `8d6e53c147a9171010b4cbb9316d4360` |
| nav item (order 400) | `sp_rectangle_menu_item` | `b96e53c147a9171010b4cbb9316d43b2` |
| `ClaimEase - Reflect Approval Stage` | `sys_script` | `cf0d1f0147a9171010b4cbb9316d4342` |
| `ClaimEase Approvals` relationship | `sys_relationship` | `0e9c1b4d4769171010b4cbb9316d438d` |

The page shows approvals the signed-in person holds, plus any belonging to
someone who has delegated approvals to them within an active window. Each card
carries Approve and Reject buttons; a rejection needs a note, and the note is
written to the approval as a journal entry with the delegate named if one acted.

### What the build taught us

**Portal navigation is `sp_instance_menu`, not `sp_rectangle_menu`.** The field
on `sp_portal` is *named* `sp_rectangle_menu` but references `sp_instance_menu`.
There is no `sp_rectangle_menu` table on this instance, and a scoped background
script that queries it throws and rolls back the whole transaction silently.

**Scoped background scripts cannot insert into the global portal tables.**
`sp_page`, `sp_container`, `sp_row`, `sp_column`, `sp_instance` and
`sp_rectangle_menu_item` all have `create_access: false`, so `insert()` returns
`null` with no error. The REST Table API does the same inserts successfully.

**`comments` on `sysapproval_approver` is a `journal_input`.** `setValue()` on
one writes nothing at all - no entry, no error. It has to be assigned
(`gr.comments = text`). A whole approval's worth of reasoning was lost to this
before it was noticed: the decision recorded, the reason silently dropped.

**A stage is only as settled as its policy.** The first version of the stage
rule treated any rejection as settling the stage. Under the Finance
`anyone approves` policy that is wrong twice over: one rejection does not settle
a stage while somebody else could still say yes, and once a second approver has
said yes the stage has carried regardless. The rule now reads
`x_2180676_claime_0.finance_group_policy` rather than assuming.

**`sys_ui_section` records alone do not make a multi-section form.** The claim
form rendered only one section until `sys_ui_form_section` rows linked all four
to `sys_ui_form` with positions. `sys_ui_section` has no `position` field.

**`GlideCacheManager.flush()` from a background script is not enough for form
layout changes.** Loading `/cache.do` is. Two layout fixes looked like failures
until that was tried.

**`sys_relationship.apply_to` and `query_from` are script fields, not table
names.** They want `answer = (table_name == '...')` and `answer = '...'`. Set as
plain table names they save without complaint and the related list never appears.

### Packaged in v1.3.0

`update-sets/claimease-app-v1.3.0.xml`, 453 entries. Verified by loading it back into
dev395175: 453 of 453 linked, with the My approvals page and widget, the Reflect Approval Stage
rule, the ClaimEase Approvals relationship and the claim form layout all present by name. The
test import was deleted afterwards.

One thing worth knowing before the next repackage: `sys_ui_form_section` has **no `sys_scope`
field at all**, so the rows linking the four sections to the form cannot be put in the
application's scope. They travel anyway - Publish to Update Set emits them as a single
`Form Sections` entry alongside six `Form Layout` entries. Worth checking rather than assuming,
since an unscoped record is normally skipped.

### Still not rendering

The `ClaimEase Approvals` related list does not appear on the claim form. `apply_to` and
`query_from` are now correct scripts rather than the plain table names they were first given,
and the `sys_ui_related_list` row names it for the Default view, but the form shows no related
list. It is harmless, and the same rows are visible in the Approvals list filtered by the claim.

## The stage that read "Not requested yet" (v1.3.1)

The approval flow is triggered by the claim's own update and runs **after that
transaction commits**. On a real submission the gap measured one second: claim
created at 18:37:56, the approval and the stage stamp at 18:37:57.

One second is enough. The record producer hands the employee straight to the
claim page, which renders inside that gap, reads `manager_approval` as
`not_requested`, and shows **"Not Requested / Not requested yet"**. Nothing
ever re-read it, so the page kept saying that until the person reloaded - and
the obvious reading of those words is that nobody will be asked at all.

The record was never wrong. Checking the data first is what showed that: the
business rule had fired correctly and the claim read `requested` /
`pending_manager` with its manager holding the approval. The defect was
entirely in what the page had captured and never refreshed.

Two halves to the fix, both in `ClaimEase - Claim detail`:

- **Server.** When the claim is `submitted` and neither step has been asked
  yet, that is not "not requested" - it is *being arranged*. The widget now
  sets `data.routingPending` and labels both steps **Being arranged / Just
  submitted - setting up the approval**.
- **Client.** While `routingPending` holds, the controller re-reads every 3
  seconds, at most 5 times, and stops the moment the approvals exist. The page
  settles on the truth on its own.

Verified by putting a claim into exactly that state (submitted with
`setWorkflow(false)`, so no approvals), loading the page - **Being arranged** -
then triggering the real submission with the page still open. Within a few
seconds it moved to **Requested / Waiting for a decision**, with Finance still
correctly **Not Requested** on the sequential path.

A first attempt at that test appeared to fail. It had not: the poll gives up
after 15 seconds and the trigger came 25 seconds in. The fix was fine; the test
was too slow.

## "Waiting on you" - the navigation badge

The ask was an indication in the navigation bar that approvals are waiting.
Three routes exist and only the third survives contact with the platform.

**Cloning the header menu widget does not work.** The badge markup already
exists in the stock Header Menu widget, but each menu item is drawn by an
`sp_ng_template` record (`menuTemplate`), and that table refuses inserts - 403
over the Table API and a silent `insert()` of null from a background script in
the application's own scope. A clone of the widget without its templates
renders nothing, so pointing the portal at one breaks the whole navigation
bar. The clone was deleted and the portal put back on the stock widget within
the same minute.

**Converting My approvals to a scripted item does not work either.** Every
anchor in `menuTemplate` for a scripted item is guarded by
`ng-if="item.scriptedItems.count > 0"`, so at zero the item disappears from the
bar entirely - and the tab has to stay reachable when there is nothing waiting.

**What works** is a second menu item, type Scripted List, order 410, sitting
immediately after the permanent My approvals tab. It renders nothing at all
when the count is zero and a counted badge when it is not, which is exactly
the wanted behaviour, and it needs no change to a single stock record. Its
script lives at `src/portal/menu/waiting_on_you.record_script.js`.

Two details worth keeping:

- **Count what you can show.** The first version counted with a
  `GlideAggregate` and listed with a separate query that skipped approvals
  whose claim had gone. Five such orphans existed on the instance at the time,
  left behind by deleted test claims, three of them still `requested` - so
  Bridget Knightly's badge would have read 2 above an empty dropdown. The
  count and the list are now built in one pass that skips the same rows.
- `sp_rectangle_menu_item`'s parent field is **`sp_rectangle_menu`**, not
  `sp_instance_menu`. A query on the wrong name is not rejected; it is logged
  as "Invalid query detected" and returns the entire table, which looks like a
  successful listing of every menu item on the instance.

## getByFormat belongs to GlideTime, not GlideDateTime

The portal hero logged `TypeError: Cannot find function getByFormat` on every
single page load. It was caught, so the page looked fine, and the only visible
symptom was a year-to-date line that never appeared for anyone.

Probing the scoped API settled which call was at fault rather than guessing:

    new GlideDateTime().getByFormat('yyyy')           THROWS
    new GlideDateTime().getYearLocalTime()            2027
    new GlideDateTime().getLocalTime().getByFormat('HH')   11

So `getByFormat` is a GlideTime method. The greeting, which calls it on
`getLocalTime()`, was always correct and was left alone; only the year was
wrong. Worth stating plainly, because the obvious reading of the error is that
both calls are broken.

## Publishing v1.4.0: the dialog needs its form

`publish_app_dialog.do` opens standalone and looks complete - version field,
description, Publish button - and the button does nothing. Its `onSubmit`
reads `g_form.validators.version` from the parent form and then calls
`GlideAjax('com.snc.apps.AppsAjaxProcessor')`; with no parent form there is no
validator and the call never lands. Nothing fails visibly: no error, no update
set, and the application version stays where it was. That last detail is the
reliable check - if `sys_app.version` has not moved, the publish did not run.

The route that works is the classic form at `/sys_app.do?sys_id=<app>`, which
carries `g_form` and the Related Link. The unified-navigation wrapper does not
expose the link to the accessibility tree, so the link has to be located in the
DOM and clicked by coordinate.

### The DELETE entries are not a problem, but check them

Publishing emits `DELETE` entries for records deleted during development. v1.4.0
carried four: the abandoned `ClaimEase - Header Menu` clone, an `sp_instance`,
and two `sys_ui_section` rows. Worth checking rather than assuming, because a
DELETE of a form section would undo the admin-visibility fix. They target
different sys_ids from the four sections the set inserts, so they remove only
the sections discarded along the way - no-ops on a fresh instance.

### Getting 2.4 MB off the instance

`export_update_set.do` still answers page JavaScript with an empty body, so the
file is still assembled from the entry list: gzip and base64 in the page, then
across in six chunks. Each chunk arrives as a JSON-quoted string with the tool
annotation appended after the closing quote, so slicing on the quote - not
stripping non-base64 characters, which the annotation also contains - is what
makes the reassembly exact. Both sizes matched to the character: 320,208
base64 chars, 2,392,123 of XML, 456 records.

---

## The approvals count on the My approvals tab (v1.4.1)

v1.4.0 drew the count as a second navigation tab, "Waiting on you", beside My
approvals. Two tabs leading to the same place is one too many, so the count now
sits on the My approvals tab itself and the second tab is gone.

Four things about the Service Portal make that harder than it sounds, and all
four were found by building it the wrong way first.

### A scripted menu item vanishes when its count is zero

The obvious route is to convert the My approvals item to `type: scripted` and
return a count: the stock template already draws a badge for scripted items.
But the stock template only renders that branch under `item.scriptedItems.count
> 0`, and a scripted item with no count renders nothing at all - the tab
disappears from the navigation entirely. That was confirmed on the instance,
not inferred: after the conversion, a search of the rendered page found no My
approvals link.

A badge that removes the tab when there is nothing to do is worse than no
badge. The scripted branch is therefore left alone, and the count is attached
to the ordinary page item instead, as `item.ceWaiting`.

### `sp_ng_template.id` is unique instance-wide

The stock Header Menu widget draws each top-level item with
`ng-include="'menuTemplate'"`. The natural move is to give the cloned widget
its own copy of `menuTemplate` with the badge added.

It cannot be done. Inserting `sp_ng_template` with `id` = `menuTemplate` fails
with a 403 - `Error during insert of sp_ng_template (menuTemplate)` - while the
same body under any other id inserts fine, and a trivial body under the id
`menuTemplate` fails the same way. Template ids are a global namespace, and the
stock `menuTemplate` is shared with every other portal on the instance.

So the markup is inlined into the cloned widget's own `template` field instead.
Sub-items still use the stock include; only the top-level item is inlined.

### The widget must be in the Global scope

A copy of the widget in the ClaimEase scope renders the navigation correctly
and never runs its server script. No error in `syslog`, no difference after a
cache flush, and a `data.ceDebug` marker added to the script could not be found
on any Angular scope - the script simply does not execute in the header
context. The same widget in the Global scope works immediately.

Two theories were checked and discarded on the way: that the scoped widget
could not read `sp_page` (it can - `canRead=true`, `found=true` from a scoped
background script), and that the counting logic itself was wrong (a replica run
in the ClaimEase scope returned the right number).

This is why the widget ships as its own update set. A scoped application set
cannot carry a Global record, and `sys_scope` cannot be set across scopes: both
an insert with `sys_scope` set and a later PATCH of it were silently overridden
by the session's scope.

### Counting and listing must be one query

The first version counted with a `GlideAggregate` and listed with a separate
query that skipped approvals whose claim had been deleted. Five such orphans
were on the instance from earlier test claims, three of them still `requested`,
so one user's badge would have read **2** above an empty dropdown. Count and
list now come from a single pass that skips an approval whose claim has gone.

### Publishing v1.4.1: switch the application picker first

`Publish to Update Set...` is not in Related Links when the application picker
is on **Global** - the form shows "The ClaimEase application cannot be changed
because Global is selected in your application picker" instead, and the link is
simply absent. Switch the picker to ClaimEase (`PUT
/api/now/ui/concoursepicker/application`) and reload before looking for it.

The dialog has its own fields, `app_version` and `update_set_description`,
which are not the form's `sys_app.version`. Setting the form field does nothing
to the dialog.

## Why no ClaimEase notification ever arrived (v1.4.2)

Twelve notifications shipped with the application from the start and not one
of them had ever sent. Three separate causes, found by watching `sys_email`
against real portal claims rather than by reading the records.

### 1. Nothing raised the events

Four notifications are event-driven - manager approval requested, finance
approval requested, and the two support alerts - and nothing in the whole
application ever called `gs.eventQueue`. A grep over `src/` and `export/`
returned zero hits and `sysevent` held no ClaimEase rows. The notifications
were complete and correct; they were simply never triggered.

`ClaimEase - Raise Claim Events` now raises them.

### 2. A record-condition notification cannot fire on the portal path

`ClaimEase - Claim Submitted` and `ClaimEase - Claim Marked Duplicate` were
conditions on the claim ("approval_status changes to submitted"). On
`submit_producer` the platform hands synchronous business rules - and the
notification engine with them - a **null record**, so there is nothing for a
condition to read. A probe rule confirmed it: `Cannot convert null to an
object` on that path, clean everywhere else.

Both are now event-driven. An **async** rule is unaffected, because it runs
after the transaction commits with the record re-read from the database, so
that is where the events are raised from.

**`generation_type` must be set as well.** Setting `event_name` on a
notification is not enough: while `generation_type` stays `engine` the
notification ignores the event entirely, with no error and no log line. This
cost an hour, and was found only by diffing a working notification against a
silent one field by field.

### 3. The stage rule swallowed the decision notifications

`Reflect Approval Stage` wrote `manager_approval`, `finance_approval` and
`approval_status` with `setWorkflow(false)`, which suppresses the notification
engine as well as business rules. It consumed the change first, so when the
decision script later wrote the same value nothing changed and "Manager
Approved" never evaluated. The rule now writes only `requested` - it reflects
what is pending, and leaves settled values to the decision path.

### Four traps underneath those

**The engine collapses sends per notification and record.** Firing one event
per approval row produced a single email, to whichever approver resolved
first; the second Finance approver heard nothing. One event per stage,
carrying every recipient in parm 1, is what works.

**The stage field moves on the first row of a stage.** On a two-approver
Finance stage the second row does not exist yet when the rule runs, so the
rows are an incomplete list of who was asked. Recipients come from the
approval group instead - `sysapproval_group.assignment_group` is the real
`sys_user_group` behind it.

**`previous` is null on every async run on this path, not just the first.** A
probe logged `cur=pending_manager prev=NULL` on a later run, so an "entered the
process" test passed twice and one claim was acknowledged twice. A scoped read
of `sysevent` cannot settle it either: the query returns zero rows with
`canRead()` true, which was measured rather than assumed. The claim carries a
`submission_acknowledged` flag instead.

**The flag alone is still not enough.** The approval flow holds a copy of the
claim from the moment it started, so its decision script saves a stale record
and rolls the flag back to false. The rule also checks whether a stage has
already been decided - a claim whose manager has decided is plainly not newly
submitted.

### Mail delivery needs seeding, and fails silently without it

Two things must be true of every recipient, and on a fresh instance neither
reliably is. `sys_user.notification` must be `2`, and the user must own an
active Email device in `cmn_notif_device`. The engine drops the recipient
either way and says so only in `syslog`:

- *excluded recipients because user's "Notification" setting is disabled*
- *excluded recipients because user has no usable devices*

On this instance **638 of 694 active users had no device at all**. Both are
now seeded by `tools/seed_user_data.js`.
