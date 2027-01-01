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
