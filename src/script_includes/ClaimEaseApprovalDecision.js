var ClaimEaseApprovalDecision = (function () {
    var STAGES = { manager: true, finance: true }

    /**
     * Flow Designer hands a Reference input to an action as a GlideRecord,
     * while a script passes a sys_id string. Reduce either to a sys_id.
     */
    function _sysId(value) {
        if (!value) { return '' }
        if (typeof value === 'object') {
            if (typeof value.getUniqueValue === 'function') { return '' + value.getUniqueValue() }
            if (typeof value.getValue === 'function') { return '' + value.getValue() }
        }
        return '' + value
    }

    /**
     * Find the finished approval for one stage of a claim.
     * Matches on the candidate approvers the flow asked, so the manager stage
     * never picks up a Finance decision and vice versa. Falls back to any
     * finished approval on the claim when neither filter was supplied.
     *
     * The claim table does not extend task, so the native Ask For Approval
     * action records the claim in document_id / source_table and leaves
     * sysapproval (a task reference) empty. Approvals raised by anything that
     * does populate sysapproval still match, so both shapes are accepted.
     */
    /**
     * `comments` on an approval is a journal field: getValue returns the
     * pending input, which is empty once the entry has been written. Read the
     * latest journal entry and fall back to the raw value.
     */
    function _journal(gr, field) {
        try {
            var entry = '' + (gr[field].getJournalEntry(1) || '')
            if (entry) {
                // getJournalEntry prefixes each entry with a
                // "<date> - <user> (Comments)" header line. Keep the text.
                var nl = entry.indexOf('\n')
                if (nl > -1 && /^\d{4}-\d{2}-\d{2} /.test(entry)) {
                    entry = entry.substring(nl + 1)
                }
                return entry.replace(/\s+$/, '')
            }
        } catch (e) { /* not a journal field on this instance */ }
        return '' + (gr.getValue(field) || '')
    }

    function _groupMemberIds(groupSysId) {
        var ids = []
        var m = new GlideRecord('sys_user_grmember')
        m.addQuery('group', groupSysId)
        m.query()
        while (m.next()) { ids.push('' + m.getValue('user')) }
        return ids
    }

    function _finishedApproval(claimId, approverUsers, approverGroup) {
        var gr = new GlideRecord('sysapproval_approver')
        gr.addQuery('sysapproval', claimId).addOrCondition('document_id', claimId)
        gr.addQuery('state', 'IN', 'approved,rejected')
        if (approverUsers) {
            gr.addQuery('approver', 'IN', approverUsers)
        } else if (approverGroup) {
            // The approval's own `group` points at a sysapproval_group record,
            // not at the sys_user_group the flow was given, so match on the
            // group's members instead.
            var members = _groupMemberIds(approverGroup)
            if (!members.length) { return null }
            gr.addQuery('approver', 'IN', members.join(','))
        }
        gr.orderByDesc('sys_updated_on')
        gr.setLimit(1)
        gr.query()
        return gr.next() ? gr : null
    }

    return {
        /**
         * Record one finished approval stage on a claim.
         *
         * Never approves on anything but a clean 'approved'. Anything else -
         * no finished approval, a cancelled or withdrawn one, an unreadable
         * claim - leaves approval_status untouched and writes
         * pendingExceptionReason into exception_reason instead.
         *
         * @return {Object} { outcome, approver, comments }
         */
        apply: function (params) {
            var p = params || {}
            var stage = ('' + (p.stage || '')).toLowerCase()
            var result = { outcome: 'pending', approver: '', comments: '' }

            if (!STAGES[stage]) {
                gs.error('[ClaimEase] Approval decision called with an unknown stage: ' + p.stage)
                return result
            }

            // A Reference input arrives from Flow Designer as a GlideRecord,
            // and from a script as a sys_id string. Accept either.
            var claimId = _sysId(p.claim)

            var claim = new GlideRecord('x_2180676_claime_0_claim')
            if (!claimId || !claim.get(claimId)) {
                gs.error('[ClaimEase] Approval decision could not read claim ' + claimId)
                return result
            }

            var approval = _finishedApproval(claimId, p.approverUsers, p.approverGroup)
            var state = approval ? '' + approval.getValue('state') : ''
            var comments = approval ? _journal(approval, 'comments') : ''
            var approver = approval ? '' + (approval.getValue('approver') || '') : ''

            result.approver = approver
            result.comments = comments

            if (state !== 'approved' && state !== 'rejected') {
                claim.setValue('exception_reason', p.pendingExceptionReason || '')
                claim.update()
                gs.info(
                    '[ClaimEase] ' + claim.getValue('number') + ': the ' + (p.stageLabel || stage) +
                        ' stage finished without a clean decision; the claim stays pending.'
                )
                return result
            }

            claim.setValue(stage + '_approval', state)
            claim.setValue(stage + '_comments', comments)
            if (approver) {
                claim.setValue(stage + '_decision_by', approver)
            }
            claim.setValue(stage + '_decision_on', new GlideDateTime().getValue())

            if (state === 'approved') {
                claim.setValue('approval_status', p.approvedStatus || '')
            } else {
                claim.setValue('approval_status', p.rejectedStatus || '')
                claim.setValue('rejection_reason', comments)
            }
            claim.update()

            result.outcome = state
            gs.info(
                '[ClaimEase] ' + claim.getValue('number') + ': the ' + (p.stageLabel || stage) +
                    ' stage was ' + state + '.'
            )
            return result
        },

        /**
         * Corrects a stage that still reads "requested" on a claim that has
         * finished, once nothing is waiting on that stage any more.
         *
         * WHY THIS IS NEEDED
         *
         * On the parallel path the manager and Finance are asked at the same
         * time, so a manager rejection ends the claim while two Finance
         * approvals are still outstanding. The flow withdraws those approvals
         * correctly - they end up not_required - but nothing wrote that back
         * to the claim, so CLM0001146 and CLM0001148 both sat at Rejected with
         * finance_approval still reading Requested. The portal drew
         * "Finance review - waiting now" under a dead claim and the email rail
         * said the same.
         *
         * WHY IT IS CALLED FROM TWO PLACES
         *
         * The withdrawal and the claim's own rejection land in either order,
         * and measurement says the withdrawal usually comes first: on
         * CLM0001148 the Finance rows went to not_required in the same second
         * as the rejection, while the claim was still pending, so the
         * approval-side rule saw a live claim and did nothing - and nothing
         * touched an approval again afterwards. Calling this from both the
         * approval side and an async rule on the claim means whichever of the
         * two happens LAST does the work. Neither call alone is enough; do not
         * remove one as a duplicate.
         *
         * It writes only not_required, only over "requested", and only once
         * every approval for that stage has stopped being outstanding - a
         * claim that somehow finishes with a live approval on it keeps saying
         * so, which is a fault worth seeing rather than hiding.
         *
         * The update is suppressed with setWorkflow(false), as everywhere else
         * that writes a stage field: Protect Approval Fields admits only the
         * recorded manager or an admin, and this runs in the session of
         * whoever acted last. Nothing is granted by it - the values come from
         * approval records the platform itself created.
         *
         * @param claimRef sys_id or GlideRecord of the claim
         * @return array of the stage fields corrected
         */
        tidyUnreachedStages: function (claimRef) {
            var CLAIMS = 'x_2180676_claime_0_claim'
            var FINISHED = { approved: 1, rejected: 1, cancelled: 1, duplicate: 1 }

            var claim = claimRef
            if (!claimRef || typeof claimRef.getUniqueValue !== 'function') {
                claim = new GlideRecord(CLAIMS)
                if (!claim.get(_sysId(claimRef))) { return [] }
            }
            // draft is not "finished": a claim returned to draft has its
            // stages reset to not_requested by the receipt rule, and
            // not_required written over that would be wrong.
            if (!FINISHED[claim.getValue('approval_status') + '']) { return [] }

            var managerRef = claim.getValue('manager') + ''
            var outstanding = { manager_approval: false, finance_approval: false }
            var seen = { manager_approval: false, finance_approval: false }

            var rows = new GlideRecord('sysapproval_approver')
            rows.addQuery('source_table', CLAIMS)
            rows.addQuery('document_id', claim.getUniqueValue())
            rows.query()
            while (rows.next()) {
                var who = rows.getValue('approver') + ''
                var field = managerRef && who === managerRef ? 'manager_approval' : 'finance_approval'
                seen[field] = true
                var st = rows.getValue('state') + ''
                if (st === 'requested' || st === 'not requested') { outstanding[field] = true }
            }

            var corrected = []
            for (var f in outstanding) {
                if (!outstanding.hasOwnProperty(f)) { continue }
                if (!seen[f] || outstanding[f]) { continue }
                if ((claim.getValue(f) + '') !== 'requested') { continue }
                claim.setValue(f, 'not_required')
                corrected.push(f)
            }
            if (!corrected.length) { return [] }

            claim.setWorkflow(false)
            claim.update()
            gs.info(
                '[ClaimEase] ' + claim.getValue('number') + ' finished as ' +
                    claim.getValue('approval_status') + '; ' + corrected.join(' and ') +
                    ' marked not required - nothing was left waiting on that stage.'
            )
            return corrected
        },

        type: 'ClaimEaseApprovalDecision',
    }
})()
