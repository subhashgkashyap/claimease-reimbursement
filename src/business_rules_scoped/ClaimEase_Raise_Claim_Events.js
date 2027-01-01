/**
 * ClaimEase - Raise Claim Events
 * ============================================================================
 * Raises the event behind the two notifications that tell an employee what
 * happened to the claim they just sent: it is now in the approval process, or
 * it was refused as a duplicate.
 *
 * WHY AN EVENT, AND WHY ASYNC
 *
 * Both notifications used to be field-change conditions on the claim
 * ("approval_status changes to submitted"), and on the portal neither ever
 * fired. On the submit_producer path the platform hands the synchronous
 * business rules - and the notification engine with them - a null record, so
 * at insert there is nothing for a condition to read. A probe rule confirmed
 * it: "Cannot convert null to an object" on exactly that path, and a clean
 * run everywhere else.
 *
 * An async rule is not affected, because it runs after the transaction
 * commits with the record re-read from the database.
 *
 * WHY IT DOES NOT LOOK FOR "submitted"
 *
 * By the time this rule runs the claim has usually left that value behind:
 * the flow and Reflect Approval Stage have already moved it to
 * pending_manager. What the employee is being told is that their claim is in
 * the approval process, so that is what is tested for.
 *
 * WHY THE FLAG, AND NOT previous
 *
 * On this path previous is null on EVERY run, not just the first, so
 * "entered the process" read true twice and one claim was acknowledged
 * twice. The event log cannot settle it either: a scoped read of sysevent
 * returns zero rows even with canRead() true, which was measured rather than
 * assumed. So the claim carries the fact itself.
 */
(function executeRule(current, previous /*unreliable here: see header*/) {
    if (!current) {
        return;
    }

    // A claim holding any of these is in the approval process.
    var IN_PROCESS = { submitted: 1, pending_manager: 1, pending_finance: 1 };

    // Stages that have already been decided.
    var SETTLED = { approved: 1, rejected: 1 };

    var status = current.getValue('approval_status') + '';

    if (IN_PROCESS[status]) {
        if (current.getValue('submission_acknowledged') + '' === 'true') {
            return;
        }
        // The flag alone is not enough. The approval flow holds a copy of the
        // claim from the moment it started, so when its decision script saves
        // that copy the flag is quietly rolled back to false and this rule
        // thanks the employee a second time - which is what happened on
        // CLM0001142. A claim whose manager has already decided is plainly not
        // newly submitted, so that is the second thing asked.
        if (SETTLED[current.getValue('manager_approval') + ''] ||
            SETTLED[current.getValue('finance_approval') + '']) {
            return;
        }
        gs.eventQueue('x_2180676_claime_0.claim.submitted', current,
            current.getValue('requested_for'), current.getValue('number'));
        // Written back suppressed: this is bookkeeping about a message, not a
        // change to the claim, and it must not start the rules again.
        var mark = new GlideRecord('x_2180676_claime_0_claim');
        if (mark.get(current.getUniqueValue())) {
            mark.setValue('submission_acknowledged', true);
            mark.setWorkflow(false);
            mark.update();
        }
        return;
    }

    if (status === 'duplicate' && !previous) {
        gs.eventQueue('x_2180676_claime_0.claim.duplicate', current,
            current.getValue('requested_for'), current.getValue('number'));
    }
})(current, previous);
