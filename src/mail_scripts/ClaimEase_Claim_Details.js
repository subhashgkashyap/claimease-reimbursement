/**
 * ClaimEase Claim Details  (mail script, shared by every ClaimEase notification)
 *
 * Prints the body of every ClaimEase email: a progress rail showing where the
 * claim has actually reached, the facts of the claim, and any comment an
 * approver left.
 *
 * Referenced inline from a notification body as
 *     ${mail_script:ClaimEase Claim Details}
 *
 * WHY THE RAIL LIVES HERE AND NOT IN THE TWELVE NOTIFICATIONS
 *
 * A rail that is drawn per notification is a picture of what the sender
 * assumed, and it goes out of date the moment routing differs - on the
 * parallel path, for instance, the manager and Finance are asked at the same
 * time, which no fixed rail can show. Drawn here, once, from the claim's own
 * fields, it is the same component on all twelve emails and it cannot
 * contradict the record it describes.
 *
 * THE RAIL STOPS AT APPROVED
 *
 * There is deliberately no "Reimbursed" or "Paid" step. ClaimEase does not
 * track payment - 'approval_status' ends at 'approved' - and a step the
 * application can never tick would leave every employee waiting for an email
 * that does not exist.
 *
 * WRITTEN FOR OUTLOOK, WHICH RENDERS HTML THROUGH WORD
 *
 * Tables and inline styles only; no flexbox, no background images, no web
 * fonts. The markers carry 'border-radius' so they are circles in clients
 * that support it and squares in Word, which is a clean degradation rather
 * than a broken layout. Every marker cell also carries width/height
 * attributes, which Word honours where it ignores the CSS.
 *
 * 'current' is the claim record for both the record-driven notifications and
 * the event-driven ones (every event is fired against the claim).
 */
;(function runMailScript(
    /* GlideRecord */ current,
    /* TemplatePrinter */ template,
    /* Optional EmailOutbound */ email,
    /* Optional GlideRecord */ email_action,
    /* Optional GlideRecord */ event
) {
    var config = new ClaimEaseConfig()

    var TEAL = '#0F6E6E'      // reached, or happening now
    var STOP = '#A4342B'      // stopped here
    var DIM = '#DDE2E5'       // not reached
    var RULE = '#E4E7EA'
    var INK = '#14181D'
    var SOFT = '#525960'
    var MUTED = '#8A9099'
    var SANS = "-apple-system,'Segoe UI',Roboto,Arial,Helvetica,sans-serif"

    function esc(value) {
        return ('' + (value || ''))
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
    }

    var status = '' + (current.getValue('approval_status') || 'draft')
    var managerApproval = '' + (current.getValue('manager_approval') || 'not_requested')
    var financeApproval = '' + (current.getValue('finance_approval') || 'not_requested')

    /* ---------------------------------------------------------------
     * The steps, read from the claim rather than assumed
     * ------------------------------------------------------------- */

    function step(state, label, note) {
        return { state: state, label: label, note: note || '' }
    }

    function stageStep(label, value, whoLabel) {
        if (value === 'approved') {
            return step('done', label, whoLabel ? whoLabel + ' approved' : 'approved')
        }
        if (value === 'rejected') {
            return step('stopped', label, whoLabel ? whoLabel + ' rejected this' : 'rejected')
        }
        if (value === 'requested') {
            return step('now', label, 'waiting now')
        }
        if (value === 'not_required') {
            return step('skipped', label, 'not required')
        }
        return step('waiting', label, '')
    }

    var submittedNote = ''
    var employee = '' + (current.getDisplayValue('requested_for') || '')
    var submittedOn = '' + (current.getDisplayValue('submitted_on') || '')
    if (submittedOn) {
        submittedNote = submittedOn.split(' ')[0]
    }
    if (employee) {
        submittedNote = submittedNote ? submittedNote + ' · ' + employee : employee
    }

    var steps = []
    if (status === 'duplicate') {
        steps.push(step('done', 'Submitted', submittedNote))
        steps.push(step('stopped', 'Recorded as a duplicate', 'no approval was requested'))
    } else if (status === 'cancelled') {
        steps.push(step('done', 'Submitted', submittedNote))
        steps.push(step('stopped', 'Cancelled', 'this claim will not be reimbursed'))
    } else if (status === 'draft') {
        steps.push(step('now', 'Draft', 'not submitted yet'))
        steps.push(step('waiting', 'Manager approval', ''))
        steps.push(step('waiting', 'Finance review', ''))
        steps.push(step('waiting', 'Approved', ''))
    } else {
        steps.push(step('done', 'Submitted', submittedNote))
        steps.push(stageStep('Manager approval', managerApproval,
            '' + (current.getDisplayValue('manager') || '')))
        steps.push(stageStep('Finance review', financeApproval, 'Finance'))

        if (status === 'approved') {
            steps.push(step('done', 'Approved', 'every approval granted'))
        } else if (status === 'rejected') {
            steps.push(step('stopped', 'Rejected', 'this claim will not be reimbursed'))
        } else {
            steps.push(step('waiting', 'Approved', ''))
        }
    }

    /* ---------------------------------------------------------------
     * Drawing
     * ------------------------------------------------------------- */

    function marker(state) {
        var fill = DIM
        var size = 9
        var pad = 2
        if (state === 'done' || state === 'now') {
            fill = TEAL
        } else if (state === 'stopped') {
            fill = STOP
        }
        if (state === 'now') {
            size = 13
            pad = 0
        }
        return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" ' +
            'style="border-collapse:collapse;margin:' + (5 + pad) + 'px 0 0;">' +
            '<tr><td width="' + size + '" height="' + size + '" bgcolor="' + fill + '" ' +
            'style="width:' + size + 'px;height:' + size + 'px;background-color:' + fill +
            ';border-radius:50%;font-size:0;line-height:0;">&nbsp;</td></tr></table>'
    }

    function railHtml() {
        var out = ['<table role="presentation" cellpadding="0" cellspacing="0" border="0" ' +
            'style="border-collapse:collapse;">']
        for (var i = 0; i < steps.length; i++) {
            var s = steps[i]
            var last = i === steps.length - 1

            var strong = s.state === 'now' || s.state === 'stopped'
            var colour = INK
            if (s.state === 'now') {
                colour = TEAL
            } else if (s.state === 'stopped') {
                colour = STOP
            } else if (s.state === 'waiting' || s.state === 'skipped') {
                colour = '#9AA1A8'
            }

            out.push('<tr>')
            out.push('<td width="22" valign="top" style="width:22px;padding:0;">' + marker(s.state) + '</td>')
            out.push('<td style="padding:0 0 ' + (last ? '0' : '6px') + ';font-family:' + SANS +
                ';font-size:14px;line-height:1.4;color:' + colour +
                (strong ? ';font-weight:600' : '') + ';">' + esc(s.label) +
                (s.note ? '<span style="font-weight:400;color:' + MUTED + ';"> · ' +
                    esc(s.note) + '</span>' : '') + '</td>')
            out.push('</tr>')

            if (!last) {
                out.push('<tr><td width="22" style="width:22px;padding:0;">' +
                    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" ' +
                    'style="border-collapse:collapse;margin-left:' +
                    (s.state === 'now' ? 6 : 4) + 'px;">' +
                    '<tr><td width="1" height="16" bgcolor="' + DIM +
                    '" style="width:1px;height:16px;background-color:' + DIM +
                    ';font-size:0;line-height:0;">&nbsp;</td></tr></table></td>' +
                    '<td style="padding:0;font-size:0;line-height:0;">&nbsp;</td></tr>')
            }
        }
        out.push('</table>')
        return out.join('')
    }

    /* ---------------------------------------------------------------
     * The facts
     * ------------------------------------------------------------- */

    /* Amount, always WITH a currency. The base currency label comes from
     * ClaimEaseConfig - "USD" is never hardcoded. */
    var amount = '' + (current.getDisplayValue('amount') || '')
    var normalised = '' + (current.getValue('amount_usd') || '')
    if (!amount && normalised) {
        amount = normalised + ' ' + config.getBaseCurrency()
    }
    if (normalised && amount.indexOf(normalised) === -1) {
        amount = amount + ' (' + normalised + ' ' + config.getBaseCurrency() + ')'
    }

    var facts = []
    function fact(label, value) {
        if (!value) {
            return
        }
        facts.push('<tr>' +
            '<td style="padding:7px 16px 7px 0;font-family:' + SANS +
            ';font-size:13px;line-height:1.4;color:' + MUTED +
            ';vertical-align:top;white-space:nowrap;">' + esc(label) + '</td>' +
            '<td align="right" style="padding:7px 0;font-family:' + SANS +
            ';font-size:13px;line-height:1.4;color:' + INK + ';">' + esc(value) + '</td>' +
            '</tr>')
    }

    fact('Claim', current.getValue('number'))
    fact('Summary', current.getValue('short_description'))
    fact('Employee', employee)
    fact('Category', current.getDisplayValue('category'))
    fact('Expense date', current.getDisplayValue('expense_date'))
    fact('Amount', amount)

    /* ---------------------------------------------------------------
     * What an approver said, where they said anything
     * ------------------------------------------------------------- */

    var notes = []
    var alreadySaid = {}
    function note(label, value, accent) {
        if (!value) {
            return
        }
        /* A rejection reason is copied from the approver's own comment, so
         * printing both repeats the same sentence back at the employee under
         * two headings. Seen on CLM0001145: "Rejection reason" and "Finance
         * comments" were word for word identical. First heading wins. */
        var seen = ('' + value).trim()
        if (alreadySaid[seen]) {
            return
        }
        alreadySaid[seen] = true
        notes.push('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" ' +
            'border="0" style="width:100%;border-collapse:collapse;margin-top:14px;">' +
            '<tr><td style="padding:10px 0 10px 14px;border-left:3px solid ' + accent +
            ';font-family:' + SANS + ';font-size:13px;line-height:1.55;color:' + SOFT + ';">' +
            '<span style="color:' + MUTED + ';">' + esc(label) + '</span><br>' +
            esc(value) + '</td></tr></table>')
    }

    note('Rejection reason', current.getValue('rejection_reason'), STOP)
    note('Manager comments', current.getValue('manager_comments'), TEAL)
    note('Finance comments', current.getValue('finance_comments'), TEAL)
    note('Exception recorded', current.getValue('exception_reason'), STOP)

    /* ---------------------------------------------------------------
     * Print
     * ------------------------------------------------------------- */

    template.print(
        railHtml() +
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" ' +
            'style="width:100%;border-collapse:collapse;margin-top:20px;border-top:1px solid ' +
            RULE + ';border-bottom:1px solid ' + RULE + ';">' +
            facts.join('') +
        '</table>' +
        notes.join('')
    )
})(current, template, email, email_action, event)
