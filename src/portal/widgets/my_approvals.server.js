/**
 * ClaimEase - My approvals (widget server script)
 * ============================================================================
 * SECURITY CONTRACT
 *
 *   1. The table is a constant. This widget only ever reads approvals whose
 *      source_table is the claim table, whatever the URL carries.
 *   2. The set of approvers the caller may act for is built on the SERVER,
 *      from gs.getUserID() and the platform's own delegation records. The
 *      browser never says who it is acting for, and nothing it sends can widen
 *      that set.
 *   3. Every decision is re-checked against that set immediately before it is
 *      written, by re-reading the approval row. A sys_id posted by hand for
 *      somebody else's approval is refused, and refused with the same wording
 *      as one that has already been decided, so the response cannot be used to
 *      discover whether an approval exists.
 *   4. Plain GlideRecord is used deliberately: a delegate is not the approver,
 *      so a secure read would hide the very rows they are entitled to act on.
 *      Authorisation is therefore this script's own job, done at (2) and (3),
 *      and nowhere else.
 *   5. Only whitelisted claim fields are returned. An approver needs to know
 *      what they are approving - who, how much, what for - and nothing else.
 */
(function () {
    var CLAIMS = 'x_2180676_claime_0_claim';
    var me = gs.getUserID();

    data.rows = [];
    data.flash = '';
    data.error = '';

    var allowed = approverIdsICanActFor();

    if (input && input.action) {
        decide(input.action + '', input.sysId + '', (input.comment || '') + '');
    }

    data.rows = waitingOn(allowed);

    // ------------------------------------------------------------------
    /**
     * Me, plus anybody who has delegated their approvals to me for a period
     * that covers right now. Delegation is the platform's own feature
     * (sys_user_delegate); this reads it, it does not invent its own.
     */
    function approverIdsICanActFor() {
        var ids = {};
        ids[me] = { self: true, name: '' };

        var now = new GlideDateTime();
        var d = new GlideRecord('sys_user_delegate');
        d.addQuery('delegate', me);
        d.addQuery('approvals', true);
        d.query();
        while (d.next()) {
            var starts = d.getValue('starts');
            var ends = d.getValue('ends');
            if (starts && new GlideDateTime(starts).after(now)) {
                continue;
            }
            if (ends && new GlideDateTime(ends).before(now)) {
                continue;
            }
            var who = d.getValue('user') + '';
            if (who && who !== me) {
                ids[who] = { self: false, name: d.getDisplayValue('user') + '' };
            }
        }
        return ids;
    }

    /**
     * Outstanding claim approvals addressed to anyone in that set.
     */
    function waitingOn(allowed) {
        var list = [];
        var keys = [];
        for (var id in allowed) {
            keys.push(id);
        }
        if (!keys.length) {
            return list;
        }

        var ap = new GlideRecord('sysapproval_approver');
        ap.addQuery('source_table', CLAIMS);
        ap.addQuery('state', 'requested');
        ap.addQuery('approver', 'IN', keys.join(','));
        ap.orderBy('sys_created_on');
        ap.query();

        while (ap.next()) {
            var claim = new GlideRecord(CLAIMS);
            if (!claim.get(ap.getValue('document_id'))) {
                continue;
            }
            var on = allowed[ap.getValue('approver') + ''];
            list.push({
                sysId: ap.getUniqueValue() + '',
                claimId: claim.getUniqueValue() + '',
                number: claim.getValue('number') + '',
                requestedFor: claim.getDisplayValue('requested_for') + '',
                category: claim.getDisplayValue('category') + '',
                amount: claim.getDisplayValue('amount') + '',
                expenseDate: claim.getDisplayValue('expense_date') + '',
                summary: text(claim.getValue('short_description')),
                description: text(claim.getValue('description')),
                asked: ap.getDisplayValue('sys_created_on') + '',
                stage: stageLabel(claim, ap.getValue('approver') + ''),
                onBehalfOf: (on && !on.self) ? on.name : '',
                comment: '',
                busy: false,
                error: ''
            });
        }
        return list;
    }

    /**
     * Whether this approver is being asked as the claim's manager or as part
     * of the Finance review. Worth saying: the two carry different weight.
     */
    function stageLabel(claim, approverId) {
        if ((claim.getValue('manager') + '') === approverId) {
            return gs.getMessage('Your decision as their manager');
        }
        return gs.getMessage('Finance review');
    }

    /**
     * Record one decision. Everything here is deliberately re-read from the
     * database: the browser's copy of a row is a convenience, never evidence.
     */
    function decide(action, sysId, comment) {
        var REFUSED = gs.getMessage('That approval is no longer waiting for you.');

        if (action !== 'approve' && action !== 'reject') {
            data.error = REFUSED;
            return;
        }
        if (!sysId) {
            data.error = REFUSED;
            return;
        }

        var ap = new GlideRecord('sysapproval_approver');
        if (!ap.get(sysId)) {
            data.error = REFUSED;
            return;
        }
        // Same wording for every refusal: wrong table, wrong person, already
        // decided. The caller learns nothing they did not already know.
        if ((ap.getValue('source_table') + '') !== CLAIMS ||
            (ap.getValue('state') + '') !== 'requested' ||
            !allowed[ap.getValue('approver') + '']) {
            data.error = REFUSED;
            gs.info('[ClaimEase] My approvals refused a decision that was not the caller\'s to make.');
            return;
        }
        if (action === 'reject' && !comment.replace(/^\s+|\s+$/g, '')) {
            data.error = gs.getMessage('Tell them why before rejecting.');
            return;
        }

        var acting = allowed[ap.getValue('approver') + ''];
        var note = comment;
        if (acting && !acting.self) {
            // The record should say who actually pressed the button.
            note = (note ? note + '\n\n' : '') +
                gs.getMessage('Decided by {0} as delegate.', [gs.getUserDisplayName()]);
        }

        if (note) {
            // comments is a journal_input. setValue() on one writes nothing at
            // all - no entry, no error - so the note has to be assigned. That
            // silence cost a whole approval's worth of comments before it was
            // spotted: the decision recorded fine, the reason vanished.
            ap.comments = note;
        }
        ap.setValue('state', action === 'approve' ? 'approved' : 'rejected');
        ap.update();

        var claim = new GlideRecord(CLAIMS);
        var number = claim.get(ap.getValue('document_id')) ? claim.getValue('number') : '';
        data.flash = action === 'approve'
            ? gs.getMessage('{0} approved.', [number])
            : gs.getMessage('{0} rejected.', [number]);
    }

    function text(value) {
        var v = value + '';
        return (!v || v === 'null' || v === 'undefined') ? '' : v;
    }
})();
