# Email templates

Ten design directions for the twelve ClaimEase notifications, rendered as
images for a choice to be made before any of them is wired in.

## What is here

| File | What it is |
|---|---|
| `t01.html` ... `t10.html` | One template each, table-based and inline-styled |
| `preview.html` | All ten on one page, for side-by-side comparison |
| `template-01.png` ... `-10.png` | Each one rendered, for choosing from |
| `_head.html` | Page chrome for the preview only - not part of any template |

## The ten

| # | Direction | Why it might suit |
|---|---|---|
| 01 | Ledger | Ruled rows, monospaced figures, ink blue. Reads as book-keeping. |
| 02 | Docket | A till receipt. Narrow, monospaced, dashed rules, torn edge. |
| 03 | Status band | The top band's colour is the status. Scans fast in a full inbox. |
| 04 | Stamp | An inked approval chop. The status is a mark, not a label. |
| 05 | Progress rail | Shows where the claim is: submitted, manager, Finance, paid. |
| 06 | Letter | No chrome at all. Renders identically in every client. |
| 07 | Window envelope | Internal post, claim showing through a window in a kraft wrapper. |
| 08 | Data grid | Every fact in one table. For approvers who read in rows. |
| 09 | Night | Built dark, not inverted. Holds up on a phone at night. |
| 10 | Memo | To/From/Re block, typed and filed. Institutional register. |

All ten render the same message - the manager approval request - so the
comparison is of design, not content.

## Every template covers the same content contract

This is what the twelve notifications share today, so whichever is chosen
fits all of them without rework:

- a greeting to the recipient
- the message itself, one or two sentences
- the claim details block, today `${mail_script:ClaimEase Claim Details}`
- one action, today `${mail_script:ClaimEase Claim Portal Link}`
- a footer line

## Wiring the chosen one in

Three things, not one:

1. `message_html` on each of the twelve `sysevent_email_action` records.
2. The **ClaimEase Claim Details** mail script, which emits the details block.
   Its markup has to match the chosen direction or the email will be two
   designs stitched together.
3. The **ClaimEase Claim Portal Link** mail script, which emits the action URL.

## Constraints these were built to

- Tables and inline styles only. Outlook ignores `<style>` blocks and most
  modern CSS.
- 600px wide, the safe maximum; 02 is deliberately narrower.
- System fonts only. Web fonts are unreliable and fail to a default that may
  be nothing like the design.
- No background images for anything load-bearing: many clients block them.
- The rendering here is Chrome. **Outlook on Windows uses Word to render
  HTML**, so the chosen template should be checked there before it ships -
  `transform: rotate()` in 04 and the `repeating-linear-gradient` edge in 02
  are the two things most likely to degrade, and both are decorative.
