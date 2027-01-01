/**
 * ClaimEase - Portal hero server script
 *
 * Reads ONLY the signed-in person's own claims (requested_for = the caller) and
 * the approvals addressed to them. It never reads anybody else's claim, and the
 * one name it exposes is the approver currently holding the caller's own claim,
 * which that person is already told about when they submit.
 */
(function () {
    var CLAIMS = 'x_2180676_claime_0_claim';
    var OPEN = 'submitted,pending_manager,pending_finance';
    var me = gs.getUserID();
    var user = gs.getUser();

    data.firstName = (user.getFirstName() || user.getName() || '').toString().trim();

    var hour = parseInt(new GlideDateTime().getLocalTime().getByFormat('HH'), 10);
    data.greeting = hour < 12 ? gs.getMessage('Good morning') : (hour < 18 ? gs.getMessage('Good afternoon') : gs.getMessage('Good evening'));

    data.myClaimsUrl = '?id=x_2180676_claime_0_claimease_my_claims';
    data.detailPageId = 'x_2180676_claime_0_claimease_claim';
    data.submitUrl = '';
    try {
        var producer = new GlideRecord('sc_cat_item_producer');
        producer.addQuery('name', options.producer_name || 'Submit a Reimbursement Claim');
        producer.addQuery('active', true);
        producer.setLimit(1);
        producer.query();
        if (producer.next()) {
            data.submitUrl = '?id=sc_cat_item&sys_id=' + producer.getUniqueValue();
        } else {
            gs.error('[ClaimEase] Portal hero could not find the active record producer.');
        }
    } catch (e) {
        gs.error('[ClaimEase] Portal hero could not read the record producer: ' + e);
    }

    var currency = gs.getProperty('x_2180676_claime_0.base_currency', 'USD');
    var SYMBOL = { USD: '$', EUR: '\u20AC', GBP: '\u00A3', INR: '\u20B9', JPY: '\u00A5' };
    function money(value) {
        var n = parseFloat(value) || 0;
        var whole = Math.floor(Math.abs(n)).toString();
        var grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        var decimals = Math.abs(n).toFixed(2).split('.')[1];
        return (SYMBOL[currency] || currency + ' ') + grouped + '.' + decimals;
    }

    var STATUS_CLASS = {
        approved: 'label-success',
        rejected: 'label-danger',
        duplicate: 'label-danger',
        pending_manager: 'label-warning',
        pending_finance: 'label-warning',
        submitted: 'label-info',
        draft: 'label-default',
        cancelled: 'label-default'
    };

    // GlideAggregate SUM on amount_usd returns the first row's value on this
    // table rather than the total - 42.50 where the real sum was 222.50 - so
    // the total is accumulated in one explicit pass instead. The same pass
    // picks up the oldest open claim, which the headline names.
    var openCount = 0, openTotal = 0, holder = '', oldestNumber = '';
    var open = new GlideRecord(CLAIMS);
    open.addQuery('requested_for', me);
    open.addQuery('approval_status', 'IN', OPEN);
    open.orderBy('submitted_on');
    open.query();
    while (open.next()) {
        openCount++;
        openTotal += parseFloat(open.getValue('amount_usd')) || 0;
        if (openCount === 1) {
            oldestNumber = open.getValue('number') + '';
            holder = open.getValue('approval_status') === 'pending_finance'
                ? gs.getMessage('Finance')
                : (open.manager.getDisplayValue() ? open.manager.getDisplayValue() + '' : '');
        }
    }
    data.openCount = openCount;

    if (openCount === 1) {
        data.headline = gs.getMessage('{0} is on its way back to you.', [money(openTotal)]);
    } else if (openCount > 1) {
        data.headline = gs.getMessage('{0} across {1} claims is on its way back to you.', [money(openTotal), '' + openCount]);
    } else {
        data.headline = gs.getMessage('Nothing of yours is waiting on anyone.');
    }

    if (openCount && holder && oldestNumber) {
        data.subline = gs.getMessage('{0} is with {1}.', [oldestNumber, holder]);
    } else if (!openCount) {
        data.subline = gs.getMessage('Paid for something yourself? Claim it back and it goes for approval straight away.');
    } else {
        data.subline = '';
    }

    // Same story as the open total: accumulate rather than trust SUM. The
    // whole block is wrapped because a missing reassurance line must never
    // cost the page - an earlier version threw here and silently took the
    // recent claims list down with it.
    var settledCount = 0, settledTotal = 0;
    try {
        // getByFormat belongs to GlideTime, not GlideDateTime: calling it here threw
        // on every page load and quietly cost the page its year-to-date line.
        var yearStart = new GlideDateTime(new GlideDateTime().getYearLocalTime() + '-01-01 00:00:00');
        var paid = new GlideRecord(CLAIMS);
        paid.addQuery('requested_for', me);
        paid.addQuery('approval_status', 'approved');
        paid.addQuery('sys_updated_on', '>=', yearStart.getValue());
        paid.query();
        while (paid.next()) {
            settledCount++;
            settledTotal += parseFloat(paid.getValue('amount_usd')) || 0;
        }
    } catch (e) {
        gs.warn('[ClaimEase] Portal hero could not total approved claims for this year: ' + e);
    }
    data.settledCount = settledCount;
    data.settledNote = settledCount
        ? gs.getMessage('{0} approved for you so far this year, across {1} claims.', [money(settledTotal), '' + settledCount])
        : '';

    data.approvalsWaiting = 0;
    try {
        var mine = new GlideAggregate('sysapproval_approver');
        mine.addQuery('approver', me);
        mine.addQuery('state', 'requested');
        mine.addQuery('source_table', CLAIMS);
        mine.addAggregate('COUNT');
        mine.query();
        if (mine.next()) { data.approvalsWaiting = parseInt(mine.getAggregate('COUNT'), 10) || 0; }
    } catch (e) {
        gs.warn('[ClaimEase] Portal hero could not read approvals for the current user: ' + e);
    }
    data.approvalsUrl = '/nav_to.do?uri=' + encodeURIComponent('sysapproval_approver_list.do?sysparm_query=approver=' + me + '^state=requested^source_table=' + CLAIMS);
    data.approvalsNote = data.approvalsWaiting === 1
        ? gs.getMessage('claim is waiting for your decision.')
        : gs.getMessage('claims are waiting for your decision.');

    data.recent = [];
    var recent = new GlideRecord(CLAIMS);
    recent.addQuery('requested_for', me);
    recent.orderByDesc('sys_created_on');
    recent.setLimit(parseInt(options.recent_count, 10) || 5);
    recent.query();
    while (recent.next()) {
        var status = recent.getValue('approval_status') + '';
        data.recent.push({
            sys_id: recent.getUniqueValue() + '',
            number: recent.getValue('number') + '',
            summary: (recent.getValue('short_description') || '') + '',
            amount: recent.getDisplayValue('amount') + '',
            status: recent.getDisplayValue('approval_status') + '',
            statusClass: STATUS_CLASS[status] || 'label-default',
            date: recent.getDisplayValue('expense_date') + '',
            url: '?id=' + data.detailPageId + '&sys_id=' + recent.getUniqueValue()
        });
    }
})();
