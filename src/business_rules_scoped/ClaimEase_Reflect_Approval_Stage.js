/**
 * ClaimEase - Reflect Approval Stage
 * ============================================================================
 * Table      sysapproval_approver
 * When       after insert, after update
 * Condition  current.source_table == 'x_2180676_claime_0_claim'
 * Order      100
 *
 * WHY THIS EXISTS
 *
 * The approval flow creates sysapproval_approver rows when it asks someone to
 * decide, but nothing wrote that fact back onto the claim. `manager_approval`
 * and `finance_approval` were only ever set by the Record Approval Decision
 * subflow, which runs when a STAGE COMPLETES - so a claim sat at
 * "Not Requested" on the portal while its manager already had the approval in
 * their queue, and on the parallel path it stayed that way even after the
 * manager had approved, because the stage was not finished until Finance
 * answered too.
 *
 * This rule makes the claim's own stage fields a reflection of the approval
 * records, which are the thing that is actually true.
 *
 * WHAT IT WILL NOT DO
 *
 *   - It never downgrades a stage. Once a stage reads approved or rejected,
 *     Record Approval Decision owns it; this rule leaves it alone. That keeps
 *     the two from fighting over the same field, and means a Finance policy of
 *     "anyone approves" is still the subflow's call, not this rule's.
 *   - It never touches a claim in a terminal state, and never writes a
 *     terminal approval_status. Approving and rejecting stay with the flow.
 *   - It never writes decision_by, decision_on or comments. Who decided and
 *     what they said is recorded by the subflow from the approval record.
 *
 * The update runs with setWorkflow(false). It has to: Protect Approval Fields
 * allows manager_approval only to the recorded manager or an admin, and this
 * rule fires in the session of whoever just acted on the approval - which on
 * the parallel path can be a Finance approver, who is neither. Suppressing
 * business rules here grants nobody anything: the only values written are
 * derived from approval records the platform itself created, and the rule can
 * only ever move a stage forward.
 */
(function executeRule(current, previous /*null when async*/) {
    var CLAIMS = 'x_2180676_claime_0_claim';

    // States that say nothing about whether a stage is outstanding.
    var IGNORED = { not_required: 1, cancelled: 1, not_entitled: 1 };

    // A claim here is finished, or not yet in the process at all.
    var TERMINAL = { approved: 1, rejected: 1, cancelled: 1, duplicate: 1, draft: 1 };

    // A stage this rule must not overwrite - the subflow decided it.
    var SETTLED = { approved: 1, rejected: 1 };

    var claimId = current.getValue('document_id') + '';
    if (!claimId) {
        return;
    }

    var claim = new GlideRecord(CLAIMS);
    if (!claim.get(claimId)) {
        return;
    }

    var status = claim.getValue('approval_status') + '';
    if (TERMINAL[status]) {
        return;
    }

    var managerId = claim.getValue('manager') + '';
    var managerStates = [];
    var financeStates = [];

    var rows = new GlideRecord('sysapproval_approver');
    rows.addQuery('source_table', CLAIMS);
    rows.addQuery('document_id', claimId);
    rows.query();
    while (rows.next()) {
        var state = rows.getValue('state') + '';
        if (IGNORED[state]) {
            continue;
        }
        if (managerId && (rows.getValue('approver') + '') === managerId) {
            managerStates.push(state);
        } else {
            financeStates.push(state);
        }
    }

    // The Finance stage is only as settled as its policy says. A manager
    // stage has one approver, so it is always "everyone".
    var financePolicy = (gs.getProperty('x_2180676_claime_0.finance_group_policy', 'anyone') + '')
        .toLowerCase();

    var changed = [];
    changed = changed.concat(stageField(claim, 'manager_approval', roll(managerStates, 'everyone')));
    changed = changed.concat(stageField(claim, 'finance_approval', roll(financeStates, financePolicy)));

    // Headline status, for the claim list and the portal's status chip. Only
    // ever one of the two waiting states, and only from a waiting state.
    var MOVEABLE = { submitted: 1, pending_manager: 1, pending_finance: 1 };
    if (MOVEABLE[status]) {
        var wanted = '';
        if (claim.getValue('manager_approval') + '' === 'requested') {
            wanted = 'pending_manager';
        } else if (claim.getValue('manager_approval') + '' === 'approved' &&
                   claim.getValue('finance_approval') + '' === 'requested') {
            wanted = 'pending_finance';
        }
        if (wanted && wanted !== status) {
            claim.setValue('approval_status', wanted);
            changed.push('approval_status -> ' + wanted);
        }
    }

    if (!changed.length) {
        return;
    }

    claim.setWorkflow(false);
    claim.update();
    gs.info('[ClaimEase] Stage reflected on ' + claim.getValue('number') + ': ' + changed.join(', '));

    /**
     * One stage's standing, read off its approval records.
     * A rejection anywhere settles it; anything still outstanding keeps the
     * stage open; otherwise every approver has said yes.
     */
    function roll(states, policy) {
        if (!states.length) {
            return 'not_requested';
        }
        var anyRequested = false, anyApproved = false, anyRejected = false;
        for (var i = 0; i < states.length; i++) {
            if (states[i] === 'requested' || states[i] === 'not requested') {
                anyRequested = true;
            } else if (states[i] === 'approved') {
                anyApproved = true;
            } else if (states[i] === 'rejected') {
                anyRejected = true;
            }
        }
        // Under "anyone approves" a single yes has already carried the stage,
        // whatever anyone else said or has yet to say.
        if (policy === 'anyone' && anyApproved) {
            return 'approved';
        }
        // Otherwise anyone still to be heard from keeps it open - one no does
        // not settle a stage while somebody could still say yes.
        if (anyRequested) {
            return 'requested';
        }
        if (anyRejected) {
            return 'rejected';
        }
        return 'approved';
    }

    /**
     * Sets a stage field unless it is already settled or already correct.
     * Returns a list so the caller can say what it did, or nothing.
     */
    function stageField(record, field, wanted) {
        var held = record.getValue(field) + '';
        if (SETTLED[held] || held === wanted || wanted === 'not_requested') {
            return [];
        }
        record.setValue(field, wanted);
        return [field + ': ' + held + ' -> ' + wanted];
    }
})(current, previous);
