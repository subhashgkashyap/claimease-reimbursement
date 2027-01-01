# The ClaimEase email design, as built

Ten directions were drawn as samples (see `README.md` and `template-01.png` …
`template-10.png`). **Direction 05, Progress rail, was chosen** and is now what
every ClaimEase notification sends.

The samples were mock-ups with invented figures. What goes out is driven by the
claim's own fields.

![Manager approval requested](applied/01-manager-approval-requested.jpg)
![Manager approved](applied/02-manager-approved.jpg)
![Finance rejected](applied/03-finance-rejected.jpg)

Those three are real emails from `sys_email` on dev395175, rendered as the
recipient would see them, not drawings.

## Where the design lives

| Piece | Where |
|---|---|
| The rail and the facts | `src/mail_scripts/ClaimEase_Claim_Details.js` |
| The shell: header, headline, lead, button, footer | the 12 bodies in `src/notifications/` |

The rail is **not** drawn in the notifications. A rail written into each of the
twelve would be a picture of what the author assumed, and it would be wrong the
moment routing differed — on the parallel path, below the threshold, the manager
and Finance are asked at the same time, which no fixed rail can show. Drawn once
in the mail script from `approval_status`, `manager_approval` and
`finance_approval`, it is the same component everywhere and it cannot contradict
the record it describes.

## What the rail shows

| Marker | Meaning |
|---|---|
| Filled teal | reached |
| Large teal | happening now — the step the reader is being asked about |
| Dark red | stopped here |
| Grey | not reached |

Steps: **Submitted → Manager approval → Finance review → Approved**, with the
stage notes read from the record ("Gale Nolau approved", "waiting now",
"not required" where a stage was cancelled). A duplicate or a cancelled claim
gets a two-step rail instead, because its approval stages never happen.

### There is deliberately no "Reimbursed" step

Sample 05 ended at *Reimbursed*. The application does not track payment —
`approval_status` stops at `approved` — so a Reimbursed step could never tick,
and every employee would sit waiting for an email that does not exist. The rail
ends where the application's knowledge ends.

## Colours and type

| | |
|---|---|
| Accent | `#0F6E6E` teal — headers, reached markers, the button |
| Stopped | `#A4342B` |
| Text | `#14181D` ink, `#525960` body, `#8A9099` muted |
| Rules | `#E4E7EA`, card border `#DFE3E6`, page `#EDEFF1` |
| Type | `-apple-system, 'Segoe UI', Roboto, Arial, Helvetica, sans-serif` |

## Writing for Outlook, which renders HTML through Word

Tables and inline styles only. No `<style>` block, no flexbox, no background
images, no web fonts.

The markers carry `border-radius` so they are circles where it is supported and
squares in Word — a clean degradation rather than a broken layout. Every marker
cell also carries `width`/`height` **attributes**, which Word honours where it
ignores the CSS.

## Two things testing caught that reading would not

**The same sentence printed twice.** A rejection reason is copied from the
approver's own comment, so "Rejection reason" and "Finance comments" came out
word for word identical on CLM0001145. The mail script now prints each distinct
comment once; the first heading wins.

**The employee was thanked twice for one claim.** Saving a claim and arming its
approval are two updates milliseconds apart. Each queues the async rule, and
neither can see the other's event row yet, so the event log alone could not
settle it — both events were logged in the same second on CLM0001143 and again
on CLM0001144. The fix pairs the log with the application's own mutex, taking a
per-run owner token. See the header of
`src/business_rules_scoped/ClaimEase_Raise_Claim_Events.js`.
