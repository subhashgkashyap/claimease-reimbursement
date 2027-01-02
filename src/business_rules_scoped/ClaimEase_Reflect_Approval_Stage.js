/**
 * ClaimEase - Reflect Approval Stage
 * ============================================================================
 * WHY THIS EXISTS
 *
 * The approval flow creates sysapproval_approver rows when it asks someone to
 * decide, but nothing wrote that fact back onto the claim. manager_approval
 * and finance_approval were only ever set by the Record Approval Decision
 * subflow, which runs when a STAGE COMPLETES - so a claim sat at
 * "Not Requested" on the portal while its manager already had the approval in
 * their queue.
 *
 * This rule makes the claim's own stage fields a reflection of the approval
 * records, which are the thing that is actually true, and raises the event
 * that tells the approver they have something waiting.
 *
 * WHAT IT WILL NOT DO
 *
 *   - It only ever moves a stage to "requested". Approved and rejected belong
 *     to Record Approval Decision, which writes them without suppressing
 *     business rules so the decision notifications fire. An earlier version of
 *     this rule wrote those values too; because it writes with
 *     setWorkflow(false) it consumed the change, the subflow's own update then
 *     changed nothing, and "Manager Approved" / "Finance Approved" / "Claim
 *     Fully Approved" were never sent. Do not widen stageField again without
 *     moving those notifications onto events.
 *   - It never writes a terminal approval_status, and on a finished claim it
 *     does only one thing: see TIDYING UP below.
 *   - It never writes decision_by, decision_on or comments.
 *
 * TIDYING UP A STAGE THAT WAS NEVER REACHED
 *
 * When a claim finishes before every stage has been asked, the stage that was
 * skipped is left reading "requested" for ever. On the parallel path the
 * manager and Finance are asked at the same time, so a manager rejection ends
 * the claim while two Finance approvals are still outstanding. The flow
 * withdraws those approvals correctly - they end up not_required - but nothing
 * wrote that back, so CLM0001146 sat at Rejected with finance_approval still
 * reading Requested. The portal drew "Finance review - waiting now" under a
 * dead claim, and the email rail said the same.
 *
 * So on a finished claim this rule hands over to
 * ClaimEaseApprovalDecision.tidyUnreachedStages, which corrects a stage that
 * still claims to be waiting when nothing is waiting on it. That method is
 * also called from an async rule on the claim, because the withdrawal and the
 * rejection land in either order - read its comment before changing either
 * caller. It never revives a claim and never touches approval_status.
 *
 * The update runs with setWorkflow(false). It has to: Protect Approval Fields
 * allows manager_approval only to the recorded manager or an admin, and this
 * rule fires in the session of whoever just acted on the approval - which on
 * the parallel path can be a Finance approver, who is neither. Suppressing
 * business rules here grants nobody anything: the only values written are
 * derived from approval records the platform itself created, and the rule can
 * only ever move a stage forward.
 *
 * Because the suppressed update also stops the notification engine, the two
 * "approval requested" messages are raised here as events rather than left to
 * a field-change condition. They are queued after the update, so a failure to
 * save never produces a message about something that did not happen.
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
        // draft is in TERMINAL but is not finished: a claim returned to draft
        // has its stages reset to not_requested by the receipt rule, and
        // writing not_required over that would be wrong.
        // The withdrawal of a skipped stage's approvals and the claim's own
        // rejection land in either order, so the same tidy-up is called from
        // here and from an async rule on the claim: whichever happens last
        // does the work. See ClaimEaseApprovalDecision.tidyUnreachedStages.
        ClaimEaseApprovalDecision.tidyUnreachedStages(claim);
        return;
    }

    var managerId = claim.getValue('manager') + '';
    var managerStates = [];
    var financeStates = [];
    // Who is actually being asked, so the event can name its recipients.
    var managerAsked = [];
    var financeAsked = [];

    var rows = new GlideRecord('sysapproval_approver');
    rows.addQuery('source_table', CLAIMS);
    rows.addQuery('document_id', claimId);
    rows.query();
    while (rows.next()) {
        var state = rows.getValue('state') + '';
        if (IGNORED[state]) {
            continue;
        }
        var approver = rows.getValue('approver') + '';
        if (managerId && approver === managerId) {
            managerStates.push(state);
            if (state === 'requested' && approver) {
                managerAsked.push(approver);
            }
        } else {
            financeStates.push(state);
            if (state === 'requested' && approver) {
                financeAsked.push(approver);
            }
        }
    }

    // The Finance stage is only as settled as its policy says. A manager
    // stage has one approver, so it is always "everyone".
    var financePolicy = (gs.getProperty('x_2180676_claime_0.finance_group_policy', 'anyone') + '')
        .toLowerCase();

    var changed = [];
    var askedNow = { manager_approval: false, finance_approval: false };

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

    // Only now, with the claim saved, tell the approvers who have been asked.
    tellStage('manager_approval', 'x_2180676_claime_0.mgr.approval.request', managerAsked);
    tellStage('finance_approval', 'x_2180676_claime_0.fin.approval.request', financeAsked);

    /**
     * Tells a stage's approvers they have been asked - once per stage.
     *
     * Two things had to be got right here, both found by watching real mail
     * rather than by reading the code.
     *
     * One message, not one per approver. The notification engine collapses
     * sends for the same notification and record, so firing the event once
     * per approval row produced a single email to whichever approver the
     * engine resolved first; the other Finance approver heard nothing.
     *
     * Recipients come from the approval GROUP, not from the rows this rule
     * can see. The stage field moves on the FIRST row of a stage, and on a
     * two-approver Finance stage the second row does not exist yet, so the
     * rows give an incomplete list. The group on the row is the thing that
     * was actually asked.
     */
    function tellStage(field, event, asked) {
        if (!askedNow[field]) {
            return;
        }
        var recipients = asked.slice();
        var groupId = groupBehind();
        if (groupId) {
            var member = new GlideRecord('sys_user_grmember');
            member.addQuery('group', groupId);
            member.query();
            while (member.next()) {
                var uid = member.getValue('user') + '';
                if (uid && recipients.indexOf(uid) === -1) {
                    recipients.push(uid);
                }
            }
        }
        if (!recipients.length) {
            return;
        }
        gs.eventQueue(event, claim, recipients.join(','), claim.getValue('number'));
    }

    /** The real user group behind this approval, where there is one. */
    function groupBehind() {
        var approvalGroup = current.getValue('group') + '';
        if (!approvalGroup) {
            return '';
        }
        var ag = new GlideRecord('sysapproval_group');
        if (!ag.get(approvalGroup)) {
            return '';
        }
        return ag.getValue('assignment_group') + '';
    }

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
     * Sets a stage field to "requested", and to nothing else.
     *
     * Settled values are deliberately left to Record Approval Decision: this
     * rule's update is suppressed, so writing them here would swallow the
     * decision notifications. See the header.
     */
    function stageField(record, field, wanted) {
        var held = record.getValue(field) + '';
        if (wanted !== 'requested' || SETTLED[held] || held === wanted) {
            return [];
        }
        record.setValue(field, wanted);
        askedNow[field] = true;
        return [field + ': ' + held + ' -> ' + wanted];
    }
})(current, previous);
