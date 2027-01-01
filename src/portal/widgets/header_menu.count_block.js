/**
 * ClaimEase - how many approvals are waiting on whoever is looking at the nav.
 *
 * Appended to a copy of the stock "Header Menu" widget. Counts the approvals
 * they hold themselves plus any belonging to somebody who has delegated
 * approvals to them inside an active window: the same set the My approvals
 * page works from, so the badge and the page cannot disagree. An approval
 * whose claim has gone is skipped - a badge promising work that is not there
 * is worse than no badge.
 *
 * The number is attached to the My approvals item itself, so there is one tab,
 * not two. The template draws it only when it is above zero, which leaves the
 * tab an ordinary link with nothing to do.
 */
(function () {
    var CLAIMS = 'x_2180676_claime_0_claim';
    var APPROVALS_PAGE = 'x_2180676_claime_0_claimease_approvals';
    try {
        if (!data.isLoggedIn || !data.menu || !data.menu.items) {
            return;
        }
        // sp_page on a menu item holds the page's sys_id, not its id, so the
        // id has to be resolved before anything can be matched against it.
        var page = new GlideRecord('sp_page');
        page.addQuery('id', APPROVALS_PAGE);
        page.setLimit(1);
        page.query();
        if (!page.next()) {
            return;
        }
        var pageId = page.getUniqueValue() + '';

        var target = null;
        for (var i = 0; i < data.menu.items.length; i++) {
            if ((data.menu.items[i].sp_page + '') === pageId) {
                target = data.menu.items[i];
                break;
            }
        }
        if (!target) {
            return;
        }

        var me = gs.getUserID() + '';
        var allowed = {};
        allowed[me] = true;

        var now = new GlideDateTime();
        var del = new GlideRecord('sys_user_delegate');
        del.addQuery('delegate', me);
        del.addQuery('approvals', true);
        del.query();
        while (del.next()) {
            var starts = del.getValue('starts');
            var ends = del.getValue('ends');
            if (starts && new GlideDateTime(starts).after(now)) { continue; }
            if (ends && new GlideDateTime(ends).before(now)) { continue; }
            allowed[del.getValue('user') + ''] = true;
        }

        var waiting = 0;
        var ap = new GlideRecord('sysapproval_approver');
        ap.addQuery('source_table', CLAIMS);
        ap.addQuery('state', 'requested');
        ap.addQuery('approver', 'IN', Object.keys(allowed).join(','));
        ap.query();
        while (ap.next()) {
            var claim = new GlideRecord(CLAIMS);
            if (claim.get(ap.getValue('document_id'))) { waiting++; }
        }
        if (waiting) {
            target.ceWaiting = waiting;
        }
    } catch (e) {
        gs.error('[ClaimEase] Could not count the approvals waiting for the nav badge: ' + e);
    }
})();

/*
 * Template change, made in the same cloned widget.
 *
 * The stock widget draws each top-level item with ng-include="'menuTemplate'".
 * Template ids are unique instance-wide, so a second menuTemplate cannot be
 * created and the stock one is shared with every other portal on the instance.
 * The stock markup is inlined into this widget's own template instead, and the
 * plain-link branch gains two spans:
 *
 *   <span ng-if="item.ceWaiting > 0"
 *         class="label label-as-badge label-primary sp-navbar-badge-count"
 *         aria-hidden="true">{{item.ceWaiting}}</span>
 *   <span ng-if="item.ceWaiting > 0" class="sr-only">
 *     {{item.ceWaiting}} ${waiting for your decision}</span>
 *
 * Sub-items still use the stock include. The scripted-item branch is left
 * alone: a scripted menu item disappears from the navigation entirely when its
 * count is zero, which is why the badge is not built that way - the tab has to
 * stay reachable when there is nothing waiting.
 */
