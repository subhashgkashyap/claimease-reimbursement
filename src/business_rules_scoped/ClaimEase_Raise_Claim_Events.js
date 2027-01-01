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
 * TELLING THEM ONCE
 *
 * Three things were tried before the event log. previous is null on EVERY
 * async run on this path, not just the first, so it cannot tell a first run
 * from a later one. A flag on the claim is rolled back by the approval flow,
 * which holds a copy of the claim from the moment it started and writes it
 * back stale - that produced a second email on CLM0001142 and CLM0001143. A
 * scoped read of sysevent returns zero rows with canRead() true, so the log
 * cannot be read from here directly.
 *
 * What works is the log read through a global shim, ClaimEaseEventGuard:
 * nothing rewrites the event log. The claim flag is kept as a fallback for
 * an instance where the global script include was not installed, where it is
 * better to risk a duplicate than to send nothing.
 */
;(function executeRule(current, previous /*unreliable here: see header*/) {
    if (!current) {
        return;
    }

    // A claim holding any of these is in the approval process.
    var IN_PROCESS = { submitted: 1, pending_manager: 1, pending_finance: 1 };

    // Stages that have already been decided.
    var SETTLED = { approved: 1, rejected: 1 };

    var status = current.getValue('approval_status') + '';

    if (IN_PROCESS[status]) {
        // A claim whose manager or Finance has decided is not newly submitted.
        if (SETTLED[current.getValue('manager_approval') + ''] ||
            SETTLED[current.getValue('finance_approval') + '']) {
            return;
        }
        raiseOnce('x_2180676_claime_0.claim.submitted', mark);
        return;
    }

    if (status === 'duplicate') {
        raiseOnce('x_2180676_claime_0.claim.duplicate');
    }

    /**
     * Raises an event for this claim exactly once, against two different
     * races.
     *
     * The event log settles it for any run that starts after the first one
     * has committed. It cannot settle two runs in the SAME second, which is
     * the common case here: saving a claim and arming its approval are two
     * updates milliseconds apart, each queues this rule, and neither can see
     * the other's event row yet. That is not a guess - on CLM0001143 and
     * CLM0001144 both events were logged at the same second, and the employee
     * was thanked twice.
     *
     * So the log is checked first, and then the application's own mutex
     * decides between runs that are genuinely concurrent. The owner token is
     * per RUN, not per claim: ClaimEaseLock treats a repeat of the same token
     * as re-entrant and lets it through, which is right for a nested update
     * and exactly wrong here.
     *
     * The lock is deliberately not released. It expires on its own, and by
     * the time it does the event row is committed, so the log guard takes
     * over. Releasing it would reopen the same-second window.
     */
    function raiseOnce(eventName, afterwards) {
        if (alreadyTold(eventName)) {
            return;
        }
        var held = new ClaimEaseLock().acquire(
            'notice:' + current.getUniqueValue() + ':' + eventName,
            gs.generateGUID(),
            60,
            'Telling the employee about ' + current.getValue('number') + ' once.');
        if (!held.acquired) {
            gs.info('[ClaimEase] ' + current.getValue('number') + ': another run is already raising ' +
                eventName + ', standing down.');
            return;
        }
        gs.eventQueue(eventName, current, current.getValue('requested_for'),
            current.getValue('number'));
        if (afterwards) {
            afterwards();
        }
    }

    /**
     * Has this already been said? The event log first, because nothing
     * rewrites it; the claim's own flag only if the global shim is missing.
     */
    function alreadyTold(eventName) {
        try {
            return new global.ClaimEaseEventGuard().alreadyRaised(eventName, current.getUniqueValue());
        } catch (noShim) {
            gs.warn('[ClaimEase] ClaimEaseEventGuard is not installed (' + noShim +
                '), falling back to the claim flag, which the approval flow can roll back.');
            return (current.getValue('submission_acknowledged') + '') === 'true';
        }
    }

    /** Best effort only: the flow can roll this back. The log is the record. */
    function mark() {
        var claim = new GlideRecord('x_2180676_claime_0_claim');
        if (claim.get(current.getUniqueValue())) {
            claim.setValue('submission_acknowledged', true);
            claim.setWorkflow(false);
            claim.update();
        }
    }
})(current, previous);
