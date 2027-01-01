/**
 * ClaimEase - My approvals (client script)
 *
 * The button only collects the decision. Whether the person is entitled to
 * make it is settled on the server, every time, and is not asked here.
 */
api.controller = function () {
    var c = this;

    c.decide = function (row, action) {
        if (row.busy) {
            return;
        }
        if (action === 'reject' && !(row.comment || '').trim()) {
            row.error = 'Tell them why before rejecting.';
            return;
        }

        row.error = '';
        row.busy = true;
        c.data.flash = '';
        c.data.error = '';

        c.server.get({
            action: action,
            sysId: row.sysId,
            comment: row.comment || ''
        }).then(function (response) {
            // The server sends back the list as it now stands, so a claim
            // somebody else decided while this page was open simply goes.
            c.data.rows = response.data.rows;
            c.data.flash = response.data.flash;
            c.data.error = response.data.error;
        }, function () {
            row.busy = false;
            row.error = 'That did not go through. Try again.';
        });
    };
};
