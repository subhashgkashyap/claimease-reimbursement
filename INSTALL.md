# Installing ClaimEase on a new instance

> **Install status.** The v1.0.0 set *was* imported, on dev395175, when the original instance was
> lost. It committed 803 of 928 entries and skipped 125 — every one of them a `sys_hub_*` record —
> leaving the application running with **no approval automation**. The flows had to be rebuilt by
> hand.
>
> **Install `claimease-app-v1.4.4.xml`, with `claimease-global-rules.xml` and
> `claimease-portal-header-menu.xml` alongside it.** The application set is packaged by the
> platform's own Publish to Update Set, so the flows travel inside the entry payloads. It has been
> loaded back into dev395175 as a check: all **471 of 471** entries imported and linked, with the
> five flows, the twelve notifications, the Claim Details mail script, the Raise Claim Events,
> Reflect Approval Stage and Tidy Finished Stages rules, the My approvals page and widget and the
> Portal hero all present by name, and tidyUnreachedStages confirmed inside the payloads of all
> three records that use it. The global file imported the same way, 3 of 3. Both test imports were
> deleted afterwards.
>
> **All three files are required.** The two companions hold Global-scope records, which cannot
> travel inside a scoped application set - see steps 2b and 3.
>
> It also carries `ClaimEaseEventGuard`, a Global script include. The scope cannot read `sysevent`
> - a scoped query returns zero rows with `canRead()` true - and without that read an employee is
> thanked twice for one claim. **If you skip `claimease-global-rules.xml`, the application still
> works but sends duplicate acknowledgements**, and writes a warning to the log saying so.
>
> What v1.4.4 adds: a claim that finishes before every stage has been asked no longer leaves the
> skipped stage reading "Requested" for ever. On the parallel path, under the threshold, the manager
> and Finance are asked at the same time, so a manager rejection ends the claim while two Finance
> approvals are still live. The flow withdrew those approvals correctly, but the claim's own
> finance_approval field was never corrected - so a rejected claim showed "Finance review - waiting
> now" on the portal and in its email. Both stage fields also gain a **Not required** choice, which
> is what such a stage now reads.
>
> Earlier versions, for context: v1.4.3 put every notification on one design; v1.4.2 put the
> waiting-approval count on the My approvals tab; v1.3.1 stopped the claim page reporting
> "Not requested yet" for the second after submission.

Steps 4, 5 and 6 are not optional. They cover things that cannot be exported as application
metadata, and skipping them leaves an application that looks installed but misbehaves — in step 4's
case, silently.

---

## 1. Prerequisites

- A ServiceNow instance you can log into as `admin` (the UI is required; a web-service-only
  account cannot import update sets).
- The instance must not already have a scope named `x_2180676_claime_0`.
- Plugins: Service Portal and Flow Designer, both active by default on current releases.

---

## 2. Import the application

1. **System Update Sets → Retrieved Update Sets**
2. **Import Update Set from XML**, upload **`update-sets/claimease-app-v1.4.4.xml`**
3. Open the loaded set, **Preview Update Set**
4. Resolve anything the preview reports, then **Commit Update Set**

467 entries will load: the application record, 2 tables, 32 dictionary fields, 10 ACLs with 26 role
grants, 4 roles, 8 script includes, 9 business rules, **5 Flow Designer flows with their internals
bundled into the entry payload**, 2 custom Flow actions, the Service Portal with its 4 pages and 5
widgets, **the ClaimEase theme and the `claimease-portal` stylesheet**, the claim form layout
(1 Form Sections + 6 Form Layout + 1 List Layout entry), 2 relationships, 4 choice lists, the record
producer and its 6 variables, 12 notifications, and the 13 configuration properties.

> **Use v1.4.4, not `claimease-full-app.xml`.** The older file was assembled by
> `tools/build_updateset.py` from per-table exports. Flow internals are not reachable that way —
> `sys_hub_step_instance` and friends are not listed under a scope — so installing it produced an
> application with **no approval automation at all**. v1.1.0 was produced by the platform's own
> **Publish to Update Set**, which bundles each flow's steps into its payload. `claimease-full-app.xml`
> is kept only for provenance.

**If the preview reports problems with flows**, commit the rest, then open each flow in Flow
Designer and republish it. Flow snapshots are version-sensitive and are the most likely part of a
cross-instance move to need a nudge. The five flows are:

- ClaimEase – Reimbursement Approval Flow *(the trigger: `record_create_or_update` on the claim
  table, condition `approval_status=submitted`, strategy `unique_changes`)*
- ClaimEase - Request Manager Approval
- ClaimEase - Request Parallel Approval
- ClaimEase - Request Finance Group Approval
- ClaimEase - Record Approval Decision

---

## 2b. Import the portal header menu — **required**

Repeat step 2 with `update-sets/claimease-portal-header-menu.xml`. One entry: the widget
`ClaimEase - Header Menu`, a copy of the stock Header Menu that draws the count of waiting
approvals on the My approvals tab.

It is a separate file because it sits in the **Global** scope, and a scoped application set cannot
carry a Global record. The scope is not a preference: a copy of this widget inside the ClaimEase
scope renders the navigation but never runs its server script in the header context, so the count
never appears. That was established by building it both ways.

The navigation record (`ClaimEase navigation`, in the application set) points at this widget **by
sys_id**, which is why the file pins `1996bf41476d171010b4cbb9316d4392` rather than letting the
target mint a new one. Import the application set first, then this one; order does not matter to
the loader, but it does to anyone reading the preview.

If the navigation comes up with no tabs at all, this widget is missing or failed to commit. Point
`sp_instance_menu` "ClaimEase navigation" back at the stock **Header Menu** widget to restore the
navigation, then investigate; the badge is worth less than a working nav.

---

## 3. Import the global records — **required**

Repeat step 2 with `update-sets/claimease-global-rules.xml`. Three records, all in the **global**
scope, all therefore absent from the application export:

| Record | Table | When | Order |
|---|---|---|---|
| `ClaimEase - Enforce Receipt On Submitted` | `x_2180676_claime_0_claim` | `async_always` | 2000 |
| `ClaimEase - Restore Claim On Receipt` | `sys_attachment` | `after` insert | 2000 |
| `ClaimEaseEventGuard` | script include | — | accessible from all scopes |

Without the two rules the receipt requirement is not enforced on any path except editing a draft,
which is the original Defect 1.

Without the script include the application still runs, but **each employee is thanked twice for
the same claim**. The guard exists because the ClaimEase scope cannot read `sysevent`: a scoped
query returns zero rows with `canRead()` true — no error, just nothing — so the scope cannot tell
whether it has already said something. The shim crosses that boundary and nothing else. It must
keep **Accessible from: All application scopes**, or the caller falls back to a flag on the claim
that the approval flow overwrites, and the duplicate returns. A warning in the log names it when
that happens.

`Enforce Receipt On Submitted` uses `setWorkflow(false)` deliberately — its header comment explains
why, and it is not a mistake to tidy up. Read it before changing it.

---

## 4. Recreate the unique index on the lock table — **required**

The five `sys_index` records could not be exported: the table refuses both XML export (HTTP 403)
and REST reads. One of them is load-bearing.

`ClaimEaseLock._insertLock` decides whether another transaction already holds the per-employee
submission mutex by attempting an insert and **catching the unique-index violation**. If the index
is missing, the insert succeeds, both transactions believe they hold the lock, and duplicate
detection stops being race-safe. Nothing errors and nothing is logged — it just quietly stops
working under concurrency.

Create it:

1. **System Definition → Tables →** `ClaimEase Submission Lock` (`x_2180676_claime_0_claim_lock`)
2. Related Links → **Database Indexes → New**
3. Column: `lock_key` · **Unique: true**
4. Save, and wait for the index to build

Then confirm the behaviour rather than assuming it: submit two claims for the same employee in
immediate succession and check the second is judged a duplicate rather than accepted.

---

## 5. Create the two groups — **required**

The configuration references these groups **by name**, so they must match exactly. They are
`sys_user_group` records, which are data and do not travel with the application.

| Group name | Used for |
|---|---|
| `ClaimEase Finance Approvers` | The Finance approval step (`finance_group`) |
| `ClaimEase Claim Administrators` | The exception queue when no manager can be resolved (`fallback_approver_group`) |

If a name does not match, `resolveManager` falls back and every claim lands in the exception queue
with `exception_reason` set, rather than routing to an approver.

Add at least one member to each. For the Finance group, add **a member who does not hold `admin`** —
otherwise the field- and record-level ACLs cannot be tested at the privilege level they are written
for. That gap is why one ACL case was never verified on the source instance.

---

## 6. Currency configuration — **required**

The application normalises every amount to `base_currency` (USD). On the source instance this was
simplified so that USD is the only currency in play:

1. **System Localization → Currencies** — leave only `USD` active
2. Set `glide.i18n.single_currency` to `true`, and `glide.i18n.single_currency.code` to `USD`

Both are instance-wide platform configuration, not application metadata.

**Why this is not cosmetic.** `ClaimEaseCurrency.toBaseCurrency` treats a bare number as already
being in the base currency, and `GlideRecord.getValue()` on a currency field returns exactly that —
a bare number in the submitter's session currency. With one currency that assumption is true. With
several it is false, and claims are recorded at their foreign face value: on the source instance a
claim of INR 50 (about $0.53) was stored as `amount_usd = 50`, which pushed it over the $50
threshold, onto the wrong approval path, and out of duplicate detection entirely.

If you need genuine multi-currency support, fix `toBaseCurrency` to read the currency field's
reference value before you activate a second currency.

---

## 7. User data prerequisites

The application resolves an approver from `sys_user.manager` and notifies by `sys_user.email`.
For any employee expected to submit a claim:

- `email` must not be empty — on both the employee **and** their manager, or notifications go nowhere
- `manager` must be set and point to an **active** user
- the employee needs `x_2180676_claime_0.employee`

### Doing it in bulk

`tools/seed_user_data.js` does all three for every active user on the instance. Paste it into
**System Definition > Scripts - Background** with the application scope set to **Global** — a
scoped run cannot write `sys_user_has_role` and cannot use `gs.print`. It ships with
`DRY_RUN = true`, so the first run only reports what it would change; set that to `false` and run
it again to apply. A second real run grants nothing, so it is safe to repeat.

It builds the manager pool from the users who already manage somebody, and spreads the rest
evenly across them. It never makes a user their own manager, and it does not grant the role to
anyone whose email could not be set — an employee the application can never notify is worse than
being one employee short. Those appear under `SKIPPED` in the output.

The script was run on dev395175 against 694 active users: 63 emails filled, 645 managers assigned
across 17 managers (37–39 reports each), 693 role grants, 0 failures.

Note that some platform service accounts cannot be given an email at all. `mms-service-account` is
protected by a stock business rule that aborts every write to it, on any instance. On the original
instance `playbook.automation_runner` was blocked by an ACL as well, though a background script
running as admin updates it without trouble. Leave whatever refuses out rather than fighting it.

---

## 8. Verify the install

These are the scenarios that were run against the source instance after the fixes. Each is a claim
submitted through the Service Portal unless noted.

| # | Submit | Expect |
|---|---|---|
| 1 | 40 (below threshold) | `amount_usd` 40, parallel path: manager **and** both Finance approvers |
| 2 | A second claim below threshold, same employee | Parked as `duplicate`, `duplicate_of` set, **no approval started** |
| 3 | 105 (above threshold) | Sequential path: the manager alone |
| 4 | 50 exactly | Treated as large — sequential, and not duplicate-checked |
| 5 | Insert as `submitted` over the Table API with no attachment | Returned to `draft`, no actionable approval |
| 6 | As 5, then attach a receipt | Restored to Pending Manager Approval with a **fresh** approval record |
| 7 | Save a draft, attach a receipt, do not submit | Stays `draft` — must not submit itself |

7 is the one people forget: it proves the restore rule does not hijack a draft someone saved on
purpose. It works because the restore only fires on a claim carrying a cancelled approval, which a
never-submitted draft does not have.

Also confirm the per-employee mutex, per step 4.

---

## 9. The supported alternative

`update-sets/claimease-full-app.xml` was generated from exported XML by `tools/build_updateset.py`,
not produced by Studio. It is faithful — the payloads are the platform's own serialization, copied
verbatim — but it is not the vendor-supported route.

If you still have access to a working instance, the supported routes are better, and either gives
you a cleaner path to every future instance:

- **Studio → Source Control → Link to Source Control**, pointing at this GitHub repository. A new
  instance can then **Import from Source Control** and get the application directly. This is the
  best answer to "I want to use this anywhere", and it keeps the scoped app's own history.
- **Studio → Publish to Update Set**, which produces a Studio-generated set you can commit here
  alongside the generated one.

Both need the UI, so neither could be done from the web-service-only account used for this export.
Steps 3 to 7 still apply afterwards: source control carries the scoped application, and nothing
else on that list is in it.
