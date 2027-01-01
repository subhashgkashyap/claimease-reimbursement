/**
 * ClaimEase - the claims waiting on whoever is looking at the navigation bar.
 *
 * This is the "Record script" of the "Waiting on you" menu item
 * (sp_rectangle_menu_item, type Scripted List) on the ClaimEase navigation
 * menu, order 410 - immediately after the permanent My approvals tab.
 *
 * Counts the approvals they hold themselves plus any belonging to somebody who
 * has delegated approvals to them inside an active window: the same set the My
 * approvals page works from, so the badge and the page cannot disagree.
 *
 * The count is taken from the same pass that builds the list, and both skip an
 * approval whose claim has gone. An aggregate would have been cheaper but it
 * cannot check that, and a badge promising work that is not there is worse
 * than no badge at all.
 *
 * A scripted menu item draws nothing when its count is zero, which is what is
 * wanted here: the permanent My approvals tab sits next to this one, so the
 * bar stays quiet when there is nothing to decide and grows a counted badge
 * the moment something arrives.
 */
(function () {
    var CLAIMS = 'x_2180676_claime_0_claim';
    var PAGE = 'x_2180676_claime_0_claimease_approvals';
    var LISTED = 20;

    data.items = [];
    data.count = 0;
    data.omitBadge = false;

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

    var ap = new GlideRecord('sysapproval_approver');
    ap.addQuery('source_table', CLAIMS);
    ap.addQuery('state', 'requested');
    ap.addQuery('approver', 'IN', Object.keys(allowed).join(','));
    ap.orderByDesc('sys_created_on');
    ap.query();
    while (ap.next()) {
        var claim = new GlideRecord(CLAIMS);
        if (!claim.get(ap.getValue('document_id'))) { continue; }
        data.count++;
        if (data.items.length >= LISTED) { continue; }
        var forWhom = (ap.getValue('approver') + '') === me
            ? ''
            : '  (for ' + ap.getDisplayValue('approver') + ')';
        data.items.push({
            type: 'link',
            title: claim.getValue('number') + '  ' + claim.getDisplayValue('amount') + forWhom,
            href: '?id=' + PAGE
        });
    }

    // Keeps the badge honest while the page is open.
    data.record_watchers = [{ table: 'sysapproval_approver', filter: 'source_table=' + CLAIMS }];
})();
