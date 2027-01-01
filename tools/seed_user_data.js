/**
 * ClaimEase - seed the user data the application needs (INSTALL.md step 7).
 *
 * ClaimEase resolves an approver from sys_user.manager and notifies by sys_user.email.
 * A fresh instance has demo users with neither, so claims route to the fallback group and
 * notifications go nowhere. This script fills the gaps.
 *
 * WHERE TO RUN IT
 *   System Definition > Scripts - Background, with the application scope set to *Global*.
 *   Scoped execution cannot write sys_user_has_role or use gs.print.
 *   Paste the whole file, including this comment, and press Run script.
 *
 * WHAT IT DOES, in order
 *   1. builds a manager pool from the users who already act as managers
 *   2. fills every empty email on an active user as <user_name>@<EMAIL_DOMAIN>
 *   3. gives every active user without a manager one from the pool, round-robin, never itself
 *   4. grants ROLE to every active user that now has both an email and a manager
 *   5. re-reads the instance and prints the same counts an auditor would check
 *
 * It is idempotent: a second run grants nothing and changes nothing. Start with DRY_RUN = true,
 * read the plan, then set it to false. A dry run reports what it intends to do, so an account
 * that will refuse the write still counts as a planned success - only the real run finds those.
 *
 * A note on what it deliberately does NOT do: an active user whose email cannot be set does not
 * get the role. An employee the application can never notify is worse than one employee short,
 * so the email rule wins. Such users are listed under SKIPPED in the output.
 */

var DRY_RUN = true                                // set false to apply
var EMAIL_DOMAIN = 'example.com'                  // matches the stock demo data
var ROLE = 'x_2180676_claime_0.employee'
var MIN_POOL = 5                                  // top the pool up to at least this many managers
var MAX_LIST = 25                                 // cap the names printed per category

// ---------------------------------------------------------------------------

function emailFor(userName) {
    var local = ('' + userName).toLowerCase().replace(/[^a-z0-9._+-]/g, '.')
    return local ? local + '@' + EMAIL_DOMAIN : ''
}

function some(list) {
    var shown = list.slice(0, MAX_LIST)
    return JSON.stringify(shown) + (list.length > MAX_LIST ? ' (+' + (list.length - MAX_LIST) + ' more)' : '')
}

function countOf(table, encodedQuery) {
    var a = new GlideAggregate(table)
    if (encodedQuery) { a.addEncodedQuery(encodedQuery) }
    a.addAggregate('COUNT')
    a.query()
    return a.next() ? parseInt(a.getAggregate('COUNT'), 10) : 0
}

/** Users who already manage somebody, and are themselves usable as an approver. */
function buildManagerPool() {
    var seen = {}, ids = [], names = []

    // Walk the users and collect their managers. GlideAggregate.groupBy('manager') looks like
    // the tidier way to do this, but getValue() on the grouped reference comes back unusable in
    // a background script, which silently produced an empty pool and sent the MIN_POOL top-up
    // below picking users alphabetically - 'admin' among them. Read the rows instead.
    var candidates = {}
    var rows = new GlideRecord('sys_user')
    rows.addQuery('active', true)
    rows.addNotNullQuery('manager')
    rows.query()
    while (rows.next()) { candidates['' + rows.getValue('manager')] = true }

    for (var managerId in candidates) {
        if (!managerId || seen[managerId]) { continue }
        // Check "is active" with a query, not getValue('active') == 'true'. Server-side
        // getValue returns '1' for a true boolean, while the REST API serializes the same
        // field as the string 'true' - comparing against 'true' here rejected every real
        // manager and left the pool empty.
        var m = new GlideRecord('sys_user')
        m.addQuery('sys_id', managerId)
        m.addQuery('active', true)
        m.addNotNullQuery('email')
        m.query()
        if (m.next()) {
            seen[managerId] = true
            ids.push(managerId)
            names.push('' + m.getValue('user_name'))
        }
    }
    ids.sort(function (a, b) { return names[ids.indexOf(a)] < names[ids.indexOf(b)] ? -1 : 1 })
    names.sort()

    // A brand new instance may have no manager hierarchy at all. Top the pool up from active
    // users that already have an email, so there is always somebody to route to.
    if (ids.length < MIN_POOL) {
        var top = new GlideRecord('sys_user')
        top.addQuery('active', true)
        top.addNotNullQuery('email')
        top.orderBy('user_name')
        top.setLimit(MIN_POOL * 4)
        top.query()
        while (top.next() && ids.length < MIN_POOL) {
            var tid = top.getUniqueValue()
            if (seen[tid]) { continue }
            seen[tid] = true
            ids.push(tid)
            names.push('' + top.getValue('user_name'))
        }
    }

    return { ids: ids, names: names }
}

function fillEmails() {
    var filled = 0, refused = []
    var gr = new GlideRecord('sys_user')
    gr.addQuery('active', true)
    gr.addNullQuery('email')
    gr.query()
    while (gr.next()) {
        var userName = '' + gr.getValue('user_name')
        var address = emailFor(userName)
        if (!address) { refused.push('(blank user_name) ' + gr.getUniqueValue()); continue }
        if (DRY_RUN) { filled++; continue }

        var id = gr.getUniqueValue()
        gr.setValue('email', address)
        gr.update()

        // Some protected accounts abort the update in a business rule, and at least one table
        // discards the write and still answers success. Re-read rather than trust the return.
        var check = new GlideRecord('sys_user')
        if (check.get(id) && check.getValue('email')) { filled++ }
        else { refused.push(userName) }
    }
    return { filled: filled, refused: refused }
}

function assignManagers(pool) {
    var assigned = 0, refused = [], perManager = {}, cursor = 0

    if (!pool.ids.length) {
        return { assigned: 0, refused: ['no usable manager in the pool'], perManager: perManager }
    }

    var gr = new GlideRecord('sys_user')
    gr.addQuery('active', true)
    gr.addNullQuery('manager')
    gr.query()
    while (gr.next()) {
        var id = gr.getUniqueValue()
        var userName = '' + gr.getValue('user_name')

        // Round-robin, skipping the user itself so nobody becomes their own approver.
        var pick = -1
        for (var step = 0; step < pool.ids.length; step++) {
            var candidate = (cursor + step) % pool.ids.length
            if (pool.ids[candidate] != id) { pick = candidate; break }
        }
        if (pick < 0) { refused.push(userName + ' (only candidate is itself)'); continue }
        cursor = (pick + 1) % pool.ids.length

        if (!DRY_RUN) {
            gr.setValue('manager', pool.ids[pick])
            gr.update()
            var check = new GlideRecord('sys_user')
            if (!(check.get(id) && check.getValue('manager') == pool.ids[pick])) {
                refused.push(userName)
                continue
            }
        }
        assigned++
        perManager[pool.names[pick]] = (perManager[pool.names[pick]] || 0) + 1
    }
    return { assigned: assigned, refused: refused, perManager: perManager }
}

function grantRole() {
    var role = new GlideRecord('sys_user_role')
    role.addQuery('name', ROLE)
    role.query()
    if (!role.next()) { return { error: 'role ' + ROLE + ' does not exist - install the app first' } }
    var roleId = role.getUniqueValue()

    var granted = 0, already = 0, failed = [], skipped = []
    var gr = new GlideRecord('sys_user')
    gr.addQuery('active', true)
    gr.query()
    while (gr.next()) {
        var id = gr.getUniqueValue()
        var userName = '' + gr.getValue('user_name')

        // The email rule wins: an employee nobody can notify is not an employee.
        if (!gr.getValue('email') || !gr.getValue('manager')) { skipped.push(userName); continue }

        var have = new GlideRecord('sys_user_has_role')
        have.addQuery('user', id)
        have.addQuery('role', roleId)
        have.query()
        if (have.hasNext()) { already++; continue }

        if (DRY_RUN) { granted++; continue }

        var ins = new GlideRecord('sys_user_has_role')
        ins.initialize()
        ins.setValue('user', id)
        ins.setValue('role', roleId)
        if (ins.insert()) { granted++ } else { failed.push(userName) }
    }
    return { granted: granted, already: already, failed: failed, skipped: skipped }
}

/**
 * Makes sure each active user can actually be sent an email.
 *
 * Two things have to be true, and on a fresh instance neither reliably is.
 *
 * sys_user.notification must be 2 (Email). When it is not, the engine drops
 * the recipient and logs "excluded recipients because user's Notification
 * setting is disabled" - no error anywhere else.
 *
 * The user must also own an active Email device in cmn_notif_device. Without
 * one the log reads "excluded recipients because user has no usable devices".
 * On the instance this was written against, 638 of 694 active users had no
 * device at all: every notification to them was silently dropped. That is not
 * a ClaimEase fault, but ClaimEase is unusable without it, so it is seeded
 * here with everything else.
 */
function enableMail() {
    var out = { devices: 0, already: 0, prefs: 0, noEmail: [] }
    var u = new GlideRecord('sys_user')
    u.addQuery('active', true)
    u.query()
    while (u.next()) {
        var email = u.getValue('email')
        if (!email) {
            out.noEmail.push(u.getValue('user_name'))
            continue
        }
        if ((u.getValue('notification') + '') !== '2') {
            if (!DRY_RUN) {
                u.setValue('notification', '2')
                u.setWorkflow(false)
                u.update()
            }
            out.prefs++
        }
        var device = new GlideRecord('cmn_notif_device')
        device.addQuery('user', u.getUniqueValue())
        device.addQuery('type', 'Email')
        device.addQuery('active', true)
        device.setLimit(1)
        device.query()
        if (device.hasNext()) {
            out.already++
            continue
        }
        if (!DRY_RUN) {
            var made = new GlideRecord('cmn_notif_device')
            made.initialize()
            made.setValue('user', u.getUniqueValue())
            made.setValue('name', 'Primary email')
            made.setValue('type', 'Email')
            made.setValue('email_address', email)
            made.setValue('primary_email', true)
            made.setValue('active', true)
            made.insert()
        }
        out.devices++
    }
    return out
}

function audit() {
    var lines = []
    lines.push('  active users                     ' + countOf('sys_user', 'active=true'))
    lines.push('  ... without an email             ' + countOf('sys_user', 'active=true^emailISEMPTY'))
    lines.push('  ... without a manager            ' + countOf('sys_user', 'active=true^managerISEMPTY'))
    lines.push('  ... manager is inactive          ' + countOf('sys_user', 'active=true^managerISNOTEMPTY^manager.active=false'))
    lines.push('  ... manager has no email         ' + countOf('sys_user', 'active=true^managerISNOTEMPTY^manager.emailISEMPTY'))
    // 'manager=javascript:current.sys_id' throws "current is not defined" in a background
    // script and then reports 0, which reads as a pass. Compare the values directly.
    var selfManaged = []
    var sm = new GlideRecord('sys_user')
    sm.addQuery('active', true)
    sm.addNotNullQuery('manager')
    sm.query()
    while (sm.next()) {
        if (sm.getValue('manager') == sm.getUniqueValue()) { selfManaged.push('' + sm.getValue('user_name')) }
    }
    lines.push('  ... is its own manager           ' + selfManaged.length + ' ' + (selfManaged.length ? some(selfManaged) : ''))
    lines.push('  role rows                        ' + countOf('sys_user_has_role', 'role.name=' + ROLE))

    var a = new GlideAggregate('sys_user_has_role')
    a.addEncodedQuery('role.name=' + ROLE)
    a.groupBy('user')
    a.query()
    var distinct = 0, duplicated = []
    while (a.next()) {
        distinct++
        if (parseInt(a.getAggregate('COUNT'), 10) > 1) { duplicated.push('' + a.user.getDisplayValue()) }
    }
    lines.push('  ... distinct users               ' + distinct)
    lines.push('  ... users holding it twice       ' + duplicated.length + ' ' + (duplicated.length ? some(duplicated) : ''))

    // The one that actually matters: a role holder the application cannot notify.
    lines.push('  holders breaking the email rule  ' + countOf('sys_user_has_role',
        'role.name=' + ROLE + '^user.emailISEMPTY^ORuser.managerISEMPTY^ORuser.manager.emailISEMPTY'))
    return lines
}

// ---------------------------------------------------------------------------

gs.print('=== ClaimEase user data seed ' + (DRY_RUN ? '(DRY RUN - nothing is written)' : '(APPLYING)') + ' ===')

var pool = buildManagerPool()
gs.print('manager pool: ' + pool.ids.length + ' ' + some(pool.names))

if (!pool.ids.length) {
    gs.print('ABORTED: no active user with an email to act as a manager. Give one user an email first.')
} else {
    var emails = fillEmails()
    gs.print('emails filled: ' + emails.filled + (emails.refused.length ? '   REFUSED ' + emails.refused.length + ' ' + some(emails.refused) : ''))

    var managers = assignManagers(pool)
    gs.print('managers assigned: ' + managers.assigned + (managers.refused.length ? '   REFUSED ' + managers.refused.length + ' ' + some(managers.refused) : ''))
    gs.print('reports per manager: ' + JSON.stringify(managers.perManager))

    var roles = grantRole()
    if (roles.error) {
        gs.print('role: ' + roles.error)
    } else {
        gs.print('role granted: ' + roles.granted + '   already held: ' + roles.already +
            (roles.failed.length ? '   FAILED ' + roles.failed.length + ' ' + some(roles.failed) : '') +
            (roles.skipped.length ? '   SKIPPED (no email or no manager) ' + roles.skipped.length + ' ' + some(roles.skipped) : ''))
    }

    var mail = enableMail()
    gs.print('email devices created: ' + mail.devices + '   already had one: ' + mail.already +
        '   notification preference set: ' + mail.prefs +
        (mail.noEmail.length ? '   NO EMAIL, skipped ' + mail.noEmail.length + ' ' + some(mail.noEmail) : ''))

    gs.print(DRY_RUN ? 'state now (unchanged - this was a dry run):' : 'state now:')
    var report = audit()
    for (var i = 0; i < report.length; i++) { gs.print(report[i]) }
    gs.print(DRY_RUN ? 'Set DRY_RUN = false and run again to apply.'
        : 'Done. Every count above except the first and "role rows" should read 0 or match the user count.')
}
