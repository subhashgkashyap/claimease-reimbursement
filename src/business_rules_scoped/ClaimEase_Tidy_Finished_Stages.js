/**
 * ClaimEase - Tidy Finished Stages
 * ============================================================================
 * WHY THIS EXISTS
 *
 * A claim can finish before every stage has been asked. On the parallel path
 * the manager and Finance are asked at the same time, so a manager rejection
 * ends the claim while two Finance approvals are still outstanding. The flow
 * withdraws those approvals correctly - they end up not_required - but the
 * claim's own finance_approval field was left reading "requested" for ever.
 * CLM0001146 and CLM0001148 both sat at Rejected while the portal drew
 * "Finance review - waiting now" beneath them, and the email rail agreed.
 *
 * WHY THERE ARE TWO CALLERS
 *
 * The withdrawal and the claim's rejection land in either order. Measured on
 * CLM0001148: the Finance rows went to not_required in the same second as the
 * rejection, while the claim was still pending - so Reflect Approval Stage,
 * which fires on the approval, saw a live claim and correctly did nothing,
 * and no approval was ever touched again. This rule is the other half: it
 * fires on the claim instead, so whichever of the two happens LAST does the
 * work. Neither is redundant. Removing one reopens the defect in one of the
 * two orderings, which is exactly the kind of bug that only shows up in
 * production.
 *
 * It runs async deliberately. The approval flow withdraws the other stage's
 * approvals in its own transaction, and the tidy-up refuses to act while any
 * approval is still outstanding; running after the dust settles is what gives
 * it something true to read.
 *
 * All the judgement lives in ClaimEaseApprovalDecision.tidyUnreachedStages -
 * read that before changing this.
 *
 * Note the call style. ClaimEaseApprovalDecision is an object returned by an
 * IIFE, not a Class.create prototype, so it is called directly. Writing
 * "new ClaimEaseApprovalDecision()" throws "[object Object] is not a
 * function" - and because this rule is async, that failure is silent at the
 * point of the decision and only shows up in the error log.
 */
(function executeRule(current, previous /*null when async*/) {
    ClaimEaseApprovalDecision.tidyUnreachedStages(current.getUniqueValue())
})(current, previous)
