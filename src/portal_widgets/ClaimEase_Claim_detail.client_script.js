/* ClaimEase - portal_widgets
 * name: ClaimEase - Claim detail
 * id: x_2180676_claime_0_claim_detail
 * field: client_script
 */

/**
 * ClaimEase - Claim detail widget client controller
 *
 * Read-only view: there is no client-side state to manage and nothing is sent
 * back to the server. The controller exists so the template has an explicit `c`
 * and so a refresh helper is available if the page ever needs one.
 */
api.controller = function ($timeout) {
    var c = this;

    /** Re-reads the claim. Ownership is re-verified server-side every time. */
    c.reload = function () {
        c.server.update();
    };

    // Straight after submission the approval flow has not run yet, so the
    // first render shows the stage as being arranged. Re-read a few times so
    // the page settles on the truth without the person reloading it. Stops as
    // soon as the approvals exist, and gives up rather than polling forever.
    var tries = 0;
    function settle() {
        if (!c.data.routingPending || tries >= 5) {
            return;
        }
        tries++;
        $timeout(function () {
            c.server.update().then(settle);
        }, 3000);
    }
    settle();
};
