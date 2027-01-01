var ClaimEaseApprovalRouting = (function () {
    /**
     * Resolve everything the main approval flow needs to route one claim.
     *
     * Flow Designer on this instance has no Script step, so a flow cannot read
     * ClaimEaseConfig or ClaimEaseValidator itself. This script include is the
     * single place that answers "who approves this claim, and in which shape?",
     * and a custom action exposes it to the flow.
     *
     * It RESOLVES ONLY. It writes nothing to the claim: the approval subflows
     * create the approvals and ClaimEaseApprovalDecision records the outcome.
     */
    return {
        resolve: function (claimId) {
            var out = {
                eligible: false,
                parallel: false,
                amountUsd: '0',
                managerUsers: '',
                financeGroup: '',
                financePolicy: 'anyone',
                reason: '',
            }

            var claim = new GlideRecord('x_2180676_claime_0_claim')
            if (!claimId || !claim.get(claimId)) {
                out.reason = 'The claim could not be read.'
                gs.error('[ClaimEase] Approval routing could not read claim ' + claimId)
                return out
            }

            // The flow's own eligibility guard, mirroring Start Approval Process:
            // still submitted, not a duplicate, and neither stage yet requested.
            if (claim.getValue('approval_status') !== 'submitted') {
                out.reason = 'The claim is no longer submitted.'
                return out
            }
            if (claim.getValue('duplicate_of')) {
                out.reason = 'The claim is blocked as a duplicate.'
                return out
            }
            if (
                claim.getValue('manager_approval') !== 'not_requested' ||
                claim.getValue('finance_approval') !== 'not_requested'
            ) {
                out.reason = 'Approvals have already been requested for this claim.'
                return out
            }

            var config = new ClaimEaseConfig()
            var validator = new ClaimEaseValidator()

            var amountUsd = parseFloat(claim.getValue('amount_usd') || '0')
            out.amountUsd = '' + amountUsd
            out.parallel = !!config.isParallelPath(amountUsd)

            // The manager already stamped on the claim is authoritative: it is
            // what Protect Approval Fields checks against. Only when the claim
            // carries none do we re-resolve from the employee record.
            out.managerUsers = claim.getValue('manager') || ''
            var manager = { fallbackGroupSysId: '' }
            if (!out.managerUsers) {
                manager = validator.resolveManager(claim.getValue('requested_for'))
                out.managerUsers = manager.managerSysId || ''
            }
            if (!out.managerUsers) {
                // No manager: the fallback approver group stands in for both the
                // manager stage and, where Finance is unresolved, for Finance too.
                out.managerUsers = ''
                out.financeGroup = manager.fallbackGroupSysId || ''
                gs.info(
                    '[ClaimEase] ' + claim.getValue('number') +
                        ': no manager resolved, routing to the fallback approver group.'
                )
            }

            if (!out.financeGroup) {
                out.financeGroup = config.getFinanceGroupSysId() || ''
            }
            out.financePolicy = config.getFinanceGroupPolicy()

            if (!out.managerUsers && !out.financeGroup) {
                out.reason = 'Neither a manager nor any approver group could be resolved.'
                gs.error('[ClaimEase] ' + claim.getValue('number') + ': ' + out.reason)
                return out
            }

            out.eligible = true
            gs.info(
                '[ClaimEase] ' + claim.getValue('number') + ': routing ' +
                    (out.parallel ? 'in PARALLEL' : 'SEQUENTIALLY') +
                    ' at ' + out.amountUsd + ' USD (finance policy: ' + out.financePolicy + ').'
            )
            return out
        },
        type: 'ClaimEaseApprovalRouting',
    }
})()
