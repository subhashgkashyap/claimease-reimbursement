var ClaimEaseApprovalDecision = (function () {
    var STAGES = { manager: true, finance: true }

    /**
     * Find the finished approval for one stage of a claim.
     * Matches on the candidate approvers the flow asked, so the manager stage
     * never picks up a Finance decision and vice versa. Falls back to any
     * finished approval on the claim when neither filter was supplied.
     */
    function _finishedApproval(claimId, approverUsers, approverGroup) {
        var gr = new GlideRecord('sysapproval_approver')
        gr.addQuery('sysapproval', claimId)
        gr.addQuery('state', 'IN', 'approved,rejected')
        if (approverUsers) {
            gr.addQuery('approver', 'IN', approverUsers)
        } else if (approverGroup) {
            gr.addQuery('group', approverGroup)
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

            var claim = new GlideRecord('x_2180676_claime_0_claim')
            if (!p.claim || !claim.get(p.claim)) {
                gs.error('[ClaimEase] Approval decision could not read claim ' + p.claim)
                return result
            }

            var approval = _finishedApproval(p.claim, p.approverUsers, p.approverGroup)
            var state = approval ? '' + approval.getValue('state') : ''
            var comments = approval ? '' + (approval.getValue('comments') || '') : ''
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

        type: 'ClaimEaseApprovalDecision',
    }
})()
