var ClaimEaseEventGuard = Class.create();

/**
 * ClaimEaseEventGuard  (global, callable from the ClaimEase scope)
 *
 * Answers one question: has this event already been raised for this record?
 *
 * WHY IT IS GLOBAL
 *
 * The event log is the only record of what ClaimEase has already said that
 * nothing else rewrites. A flag on the claim is not: the approval flow holds
 * a copy of the claim from the moment it started, so when it saves that copy
 * the flag is rolled back to false and the employee is thanked for the same
 * claim twice. That was observed, not assumed - twice, on CLM0001142 and
 * again on CLM0001143.
 *
 * The log cannot be read from inside the application scope. A scoped query
 * against sysevent returns zero rows with canRead() true - no error, just
 * nothing - which makes it look as though the event was never raised. From
 * the global scope the same query returns the rows. Hence this shim, which
 * exists only to cross that boundary.
 *
 * It must stay in the global scope and keep "Accessible from: All
 * application scopes", or the scoped caller falls back to the claim flag and
 * the duplicate returns.
 */
ClaimEaseEventGuard.prototype = {
    initialize: function () {},

    /**
     * @param eventName {string} e.g. 'x_2180676_claime_0.claim.submitted'
     * @param instance  {string} sys_id of the record the event is fired against
     * @return {boolean} true when that event has already been raised for it
     */
    alreadyRaised: function (eventName, instance) {
        if (!eventName || !instance) {
            return false;
        }
        var log = new GlideRecord('sysevent');
        log.addQuery('name', eventName);
        log.addQuery('instance', instance);
        log.setLimit(1);
        log.query();
        return log.hasNext();
    },

    type: 'ClaimEaseEventGuard'
};
