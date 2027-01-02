# Approval flows — recovered specification

The five Flow Designer flows did **not** survive the export. This file is what could be
recovered of them, so they can be rebuilt without the source instance.

Recovered on 1 January 2027 from `export/sys_hub_flow.xml` and `export/sys_hub_flow_input.xml`
/ `export/sys_hub_flow_output.xml`, while restoring the application onto a new instance after
the original (`dev314379`) was lost.

## What survived, and what did not

| | |
|---|---|
| Names, types, `run_as`, descriptions | **recovered** — below |
| Input and output signatures | **recovered** — below |
| Step sequences (the actual logic) | **lost** |

The step sequences are gone because `sys_hub_step_instance`, `sys_hub_action_instance` and
`sys_hub_flow_logic_instance` were never exported, and the `sys_hub_flow_block` records that
*were* exported are empty shells carrying only `sys_*` columns — no name, type, order or parent.
The descriptions below are therefore the specification. They are the flows' own words.

All five run as **system**.

---

## ClaimEase — Reimbursement Approval Flow  *(flow)*

`claimease_reimbursement_approval_flow`

> ClaimEase reimbursement approval automation. Triggered when flow_started changes to true on a
> submitted claim. Re-checks eligibility and the duplicate rule server-side, resolves the Manager
> (with fallback approver group) and Finance approvers, then routes to the parallel path for small
> claims or the sequential path at or above the configured threshold using native Flow Designer
> approvals. Captures the full audit trail and never auto-approves an unknown outcome.

**Trigger** — from `sys_flow_record_trigger`, which was also never exported:

| Setting | Value |
|---|---|
| Type | Created or Updated (`record_create_or_update`) |
| Table | `x_2180676_claime_0_claim` |
| Condition | `approval_status=submitted` |
| Run Trigger | For each unique change (`unique_changes`) |
| Run on extended tables | false |
| Run flow in | background |

Note the discrepancy: the description says "triggered when flow_started changes to true", but the
trigger record conditions on `approval_status=submitted`. The trigger record is authoritative —
the description appears to predate a change. "For each unique change" is what allows a claim
restored by *ClaimEase - Restore Claim On Receipt* to re-enter approval.

**Inputs** (trigger-supplied): `current` (document_id), `changed_fields` (string),
`table_name` (table_name).

---

## ClaimEase - Request Manager Approval  *(subflow)*

`claimease__request_manager_approval`

> Requests Manager approval for a ClaimEase claim using the native Ask For Approval action. The
> approver list is the recorded manager, or the active members of the fallback approver group when
> the employee has no usable manager — approval is never skipped.

| Direction | Label | Name | Type |
|---|---|---|---|
| in | Claim | `claim` | reference |
| in | Manager approver user sys_ids | `managerApproverUsers` | string |
| out | Approval state | `approvalState` | string |

---

## ClaimEase - Request Finance Group Approval  *(subflow)*

`claimease__request_finance_group_approval`

> Requests Finance approval for a ClaimEase claim from the configured Finance approver group using
> the native Ask For Approval action. Honours the finance_group_policy property: anyone (one member
> suffices) or everyone (all members must approve).

| Direction | Label | Name | Type |
|---|---|---|---|
| in | Claim | `claim` | reference |
| in | Finance approver group sys_id | `financeGroup` | string |
| in | Finance group policy | `financePolicy` | string |
| out | Approval state | `approvalState` | string |

---

## ClaimEase - Request Parallel Approval  *(subflow)*

`claimease__request_parallel_approval`

> Requests the Manager approval and the Finance group approval simultaneously for a small ClaimEase
> claim, using one native Ask For Approval action whose rule set ANDs the Manager rule with the
> Finance rule. Resolves to approved only when both sides approve, and to rejected as soon as either
> side rejects. Honours the finance_group_policy property.

| Direction | Label | Name | Type |
|---|---|---|---|
| in | Claim | `claim` | reference |
| in | Manager approver user sys_ids | `managerApproverUsers` | string |
| in | Finance approver group sys_id | `financeGroup` | string |
| in | Finance group policy | `financePolicy` | string |
| out | Approval state | `approvalState` | string |

One action, not two: the rule set ANDs the two rules together.

---

## ClaimEase - Record Approval Decision  *(subflow)*

`claimease__record_approval_decision`

> Reads one finished ClaimEase approval stage from sysapproval_approver and records the decision on
> the claim: the stage approval field, approver comments, approver, decision timestamp, the new
> approval_status and rejection_reason. Any outcome that is not a clean approval or rejection leaves
> the claim pending and sets exception_reason — it never approves.

| Direction | Label | Name | Type |
|---|---|---|---|
| in | Claim | `claim` | reference |
| in | Approval stage | `stage` | string |
| in | Stage label | `stageLabel` | string |
| in | Candidate approver user sys_ids | `approverUsers` | string |
| in | Approver group sys_id | `approverGroup` | string |
| in | approval_status to set when approved | `approvedStatus` | string |
| in | approval_status to set when rejected | `rejectedStatus` | string |
| in | exception_reason for an inconclusive outcome | `pendingExceptionReason` | string |
| out | Outcome | `outcome` | string |
| out | Approver | `approver` | string |
| out | Approver comments | `comments` | string |

---

## Rebuilding notes

The decision fields this subflow writes are guarded by *ClaimEase - Protect Approval Fields*
(order 150), which allows `manager_approval` and `finance_approval` to be set only by the recorded
manager, a ClaimEase admin, or the approval automation. The automation route is the documented
bypass in `ClaimEaseValidator.isApprovalAutomation`, requiring **all three** of:

1. `current.flow_started` is true;
2. the session scratchpad flag `x_2180676_claime_0.approval_automation` is `'true'`, set
   immediately before the write and cleared after; and
3. the session holds a ClaimEase approval role.

A rebuilt flow must satisfy that bypass, or *Protect Approval Fields* will refuse its writes.

Routing thresholds come from the application properties, not from anything hard-coded in the
flows: `approval_threshold` (50), `threshold_boundary` (`sequential`, so a claim exactly at the
threshold counts as large), and `finance_group_policy` (`anyone`).

## Why this keeps happening

Five tables the application depends on sit outside what `sys_metadata` lists for a scope, so a
scope-filtered export never sees them: `sys_hub_step_instance`, `sys_hub_action_type_base`,
`sys_hub_category`, `sys_flow_record_trigger` and `sys_choice`. The first four cost the flows; the
fifth cost every choice list in the application. Until `tools/export_app.py` collects these
explicitly, a future restore will lose the same things again.

---

## Rebuild notes — what the new instance required

Workflow Studio on dev395175 offers **no Script flow logic**: the Flow Logic list has
If / Else / For Each / Do-until / Assign Subflow Outputs / Set Flow Variables / Try,
and no script step. A script step *is* available inside **Action Designer**
(Utilities → Script), so the decision logic lives in a custom action rather than
directly in the subflow.

### ClaimEase - Apply Approval Decision  *(custom action, published)*

Same 8 inputs and 3 outputs as the `Record Approval Decision` subflow. Its single
Script step calls the new script include and copies the result to the action outputs.

The real logic is in **`ClaimEaseApprovalDecision`** (`src/script_includes/`), not in
the action, deliberately: a script include exports cleanly, while flow internals are
exactly what failed to survive the first export.

### No session automation flag is needed

`ClaimEaseValidator.canSetManagerApproval` allows the write when
`isClaimEaseAdmin()` is true, and that resolves to `gs.hasRole('admin')`. A subflow
running as **System user** satisfies it, so the documented
`approval_automation` session-flag bypass is not required on this path.

### Flow Designer storage quirks observed

- `element` on `sys_hub_action_input` is immutable after insert — to rename an input,
  delete the row and create a new one.
- The **script body is only written on Publish**, not on Save; a reload before
  publishing silently restores the placeholder. Data-pill bindings, by contrast,
  persist on Save.
- Publish is refused while any action output has no value assigned.
- `sys_variable_value` rejects REST writes (403), so script text must be typed in the UI.

---

# The rebuild as it was actually built (dev395175, verified)

The five flows below were rebuilt in Workflow Studio on dev395175 after the
original instance was lost, and driven end to end with real claims. All five
are `published`, `active`, `run_as = system`.

## Main flow — ClaimEase - Reimbursement Approval Flow

Trigger: Reimbursement Claim, Created or Updated, `approval_status=submitted`,
Run Trigger *For each unique change*.

```
1  Action   ClaimEase - Resolve Approval Routing      claim <- trigger record
2  If       eligible is True
3  | If     parallel is True
4  | |  Subflow  Request Parallel Approval             (manager + finance together)
5  | Else
6  | |  Subflow  Request Manager Approval              (manager alone)
7  | Subflow  Record Approval Decision                 stage manager
8  | If     step 7 Outcome = approved
9  | |  If   parallel is False
10 | |  |  Subflow  Request Finance Group Approval
11 | |  Subflow  Record Approval Decision              stage finance
```

Stage parameters, as passed:

| | manager stage | finance stage |
|---|---|---|
| `stage` / `stageLabel` | `manager` / Manager | `finance` / Finance |
| `approverUsers` | routing `managerusers` | *(empty)* |
| `approverGroup` | *(empty)* | routing `financegroup` |
| `approvedStatus` | `pending_finance` | `approved` |
| `rejectedStatus` | `rejected` | `rejected` |

The real logic lives in two script includes, `ClaimEaseApprovalRouting` and
`ClaimEaseApprovalDecision`, called from two custom actions. That is
deliberate: script includes export cleanly, and flow internals are exactly
what failed to survive the original export.

## What the end-to-end test proved

| Case | Result |
|---|---|
| 200 USD, sequential | manager asked alone; on approval → `pending_finance`, then Finance asked; on approval → `approved` |
| 30 USD, parallel | manager + both Finance members asked at once; all approve → `approved` |
| 300 USD, manager rejects | `rejected`, `rejection_reason` captured, Finance never asked |
| Routing log | "routing SEQUENTIALLY at 105 USD" / "routing in PARALLEL at 40 USD" |

Approver attribution and comments land on the claim per stage
(`manager_decision_by`, `manager_comments`, and the Finance equivalents).

## Four defects the test exposed, and their fixes

1. **The claim table does not extend `task`**, so the native Ask For Approval
   action records the claim in `document_id` / `source_table` and leaves
   `sysapproval` empty. `_finishedApproval` now matches either.
2. **A Reference input arrives as a GlideRecord**, not a sys_id, so
   `claim.get(...)` threw `ScopedGlideRecord cannot be cast to
   ScopedGlideElement`. `_sysId()` now accepts both.
3. **The approval's `group` points at a `sysapproval_group` record**, not at
   the `sys_user_group` the flow was given, so a group filter never matched.
   The Finance stage now matches on the group's members.
4. **`ClaimEase - Lifecycle Stamps` overwrote `*_decision_by` with the session
   user**, which is `system` when the flow writes it, losing the real
   approver. It now only stamps when the caller has not already named one.

`comments` on an approval is a journal field: `getValue` returns the pending
input, which is empty once written. `_journal()` reads the latest entry and
strips its `<date> - <user> (Comments)` header.

## Known gaps

- In the parallel case, if the manager rejects, the outstanding Finance
  approval is not cancelled.
- The three approval subflows were published without their `approvalState`
  output mapped. Nothing reads it — Record Approval Decision reads the
  finished stage from `sysapproval_approver` — but it is unassigned.
- The native action logs `Journal field 'approval_history' is not valid in
  table 'x_2180676_claime_0_claim'`. Harmless; add the field to silence it.

## Now in this repository

`update-sets/claimease-app-v1.1.0.xml` (429 entries) was produced by the
platform's own **Publish to Update Set** on dev395175 and contains all of it:
the five flows with their steps bundled into each entry's payload, both new
script includes, both custom actions, and the corrected business rules.

That matters because the earlier `claimease-full-app.xml` could not contain
the flows. It was assembled from per-table unload XML, and flow internals —
`sys_hub_step_instance`, `sys_hub_action_instance`, `sys_flow_record_trigger` —
are not listed under a scope, so no scope-filtered export can reach them.
A single Flow entry in v1.1.0 carries a 130 KB payload holding exactly what
the per-table export could not see.

The lesson for any future move: package a scoped app with **Publish to Update
Set**, or link it to source control from Studio. Do not hand-assemble an
update set from table exports.


---

## The parallel path, and why a stage is tidied from two places

On the parallel path — below the threshold — the manager and Finance are asked at the same time.
That means a claim can finish while a stage it never reached is still marked as waiting.

**What was wrong.** A manager rejection ends the claim. The flow withdraws the outstanding Finance
approvals correctly (they become `not_required`), but nothing wrote that back to the claim, so
`finance_approval` stayed at `requested` for ever. CLM0001146 and CLM0001148 both sat at Rejected
while the portal drew "Finance review — waiting now" beneath them, and the email rail agreed.

**What the fix is.** `ClaimEaseApprovalDecision.tidyUnreachedStages` writes `not_required` over a
stage that still claims to be waiting, but only once every approval for that stage has stopped
being outstanding. A claim that somehow finishes with a live approval on it keeps saying so.

**Why two callers.** The withdrawal of the approvals and the claim's own rejection land in either
order. Measured on CLM0001148: the Finance rows went to `not_required` in the same second as the
rejection, *while the claim was still pending* — so `Reflect Approval Stage`, which fires on the
approval record, correctly saw a live claim and did nothing, and no approval was ever touched
again. `Tidy Finished Stages`, an async rule on the claim, is the other half. Whichever of the two
happens last does the work. **Neither is redundant**; removing one reopens the defect in one of the
two orderings.

### Three traps this cost, all worth knowing

**`ClaimEaseApprovalDecision` is not a constructor.** It is an object returned by an IIFE, not a
`Class.create` prototype. `new ClaimEaseApprovalDecision()` throws *"[object Object] is not a
function"* — and from an async rule that failure is silent at the point of the decision, surfacing
only in the error log. Call it directly.

**A no-op update fires no rules.** Setting only a journal field (`comments`) changes nothing, so
the update is skipped and the business rule never runs. Testing a rule that way proves nothing; set
a real field.

**Deleting a retrieved update set needs the global scope.** `sys_remote_update_set` and
`sys_update_xml` are global tables. From a scoped background script the deletes are silently
ignored — and a query in the same transaction still reports them gone, so the script cheerfully
reports success. Three test imports survived two rounds of "cleanup" that way. Verify in a separate
request, and run the delete with `sys_scope: 'global'`.

### The choice that was missing

Neither `manager_approval` nor `finance_approval` had a `not_required` choice, so the value
displayed raw. The mail script already handled `not_required` — only the choice list was missing.
Both fields now carry **Not required**.

Choices travel in a scoped update set as a grouped **Choice list** entry named
`sys_choice_<table>_<element>`, not as individual `Choice` records, and the individual rows carry
no `sys_scope`. Checking for the choice's own sys_id in the entry list finds nothing and looks like
a packaging failure; check the Choice list entry's payload instead.
