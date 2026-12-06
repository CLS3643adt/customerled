# Sarah · SMS contact centre

Sarah queues and sends short appointment texts for call centre agents and schedulers. This folder is a local prototype. It does not connect to a Salesforce org, and it does not need an SMS provider account. A mock sender records every message on this machine.

The demo clock is fixed at **Tuesday 8 December 2026, 9:00 am Adelaide (ACDT)**, so the story stays the same each time you open it.

When a visit is scheduled, Sarah queues a confirmation for 48 hours before the start. If the visit is sooner than 48 hours but at least 2 hours away, she sends a shorter-lead confirmation immediately. If it starts in under 2 hours, has already started, or the client has not opted in to SMS, she skips it and records the reason.

## Run the demo

Requires Node.js 22.13 or newer. No install step.

```bash
cd customer-led-strategy/sarah-sms
node --test
node cli.js
node server.js
```

Then open http://127.0.0.1:8788

`node --test` checks the rule, the replies, and the mock sender. `node cli.js` plays the same story in the terminal: the queued 48-hour send, a YES, a NO, a missed visit, and a job-complete text. `node server.js` is the clickable board. Set `PORT` if 8788 is taken.

On the board:

1. Margaret Chen is more than 48 hours out. Her booking text is already recorded. The YES/NO confirmation shows as queued, with the time it will send.
2. David Okonkwo is inside 48 hours, so the shorter-lead confirmation is already in his thread. Reply YES or NO on his visit without moving the clock.
3. Helen Brooks starts in under 2 hours. Chris Walsh has not opted in. Both cards say why nothing was sent.
4. Press **Send 48-hour confirmation to Margaret Chen**. The clock moves to that send time and the mock sender records the text. Then press **Reply YES**.
5. Press the button again for Priya Nair, then **Reply NO**. A scheduler task appears.
6. Open Tom Nguyen and send **Missed appointment**, then reply YES. Open Aisha Rahman and send **Technician on the way**, then **Job complete**.

**Reset demo** puts the clock and the log back to the start. Cancel Margaret's visit before the jump if you want to see the queued text dropped.

`node cli.js templates` prints the catalogue. `node cli.js help` lists the commands.

## Templates

Placeholders are `{clientName}`, `{appointmentWindow}`, `{address}`, and `{jobType}`. The window is written in Adelaide time, for example `Fri 11 Dec, 9:00 am to 12:00 pm`.

| Template | When it is used |
| --- | --- |
| Appointment booked | Immediately, when the visit is more than 48 hours away. An agent can also send it by hand. |
| 48-hour confirmation | 48 hours before the start. Asks for YES or NO. |
| Shorter-lead confirmation | Immediately, when the visit starts in under 48 hours but at least 2 hours from now. |
| Confirmation received | After the client replies YES. |
| Reschedule | After NO, after a missed visit they want rebooked, or when a scheduler starts a reschedule. |
| Technician on the way | When the technician is travelling. Agent sends this. |
| Job complete | When the job is marked complete. Agent sends this. |
| Missed appointment | After a missed visit. YES asks for a new time. |
| Reply not understood | When a reply is not a clear YES or NO. |

Appointment booked

```text
Hi {clientName}, your {jobType} is booked for {appointmentWindow} at {address}. We'll text again to confirm.
```

48-hour confirmation

```text
Hi {clientName}, please confirm your {jobType} on {appointmentWindow} at {address}. Reply YES to confirm or NO to reschedule.
```

Shorter-lead confirmation

```text
Hi {clientName}, your {jobType} is coming up on {appointmentWindow} at {address}. Reply YES to confirm or NO to reschedule.
```

Confirmation received

```text
Thanks {clientName}. Your {jobType} on {appointmentWindow} at {address} is confirmed.
```

Reschedule

```text
Hi {clientName}, we'll reschedule your {jobType} at {address}. It was booked for {appointmentWindow}. A scheduler will contact you with new times.
```

Technician on the way

```text
Hi {clientName}, your technician is on the way for your {jobType} at {address}. Arrival window: {appointmentWindow}.
```

Job complete

```text
Hi {clientName}, your {jobType} at {address} is complete. The visit was {appointmentWindow}. Thank you. Reply if you need anything else.
```

Missed appointment

```text
Hi {clientName}, we missed you for your {jobType} on {appointmentWindow} at {address}. Reply YES to arrange a new time.
```

Reply not understood

```text
Hi {clientName}, please reply YES or NO about your {jobType} on {appointmentWindow} at {address}.
```

The board shows the character count for the selected client. These examples are one or two SMS segments. The mock sender stores the whole text and does not split it.

## The 48-hour rule

Sarah runs this when a visit is scheduled.

| Time until the start | What Sarah does |
| --- | --- |
| More than 48 hours | Records the appointment-booked text now. Queues the 48-hour confirmation for the start time minus 48 hours. |
| Exactly 48 hours | Records the 48-hour confirmation now. Does not also send the booking text. |
| At least 2 hours, and under 48 | Records the shorter-lead confirmation now. Does not also send the booking text. |
| Under 2 hours | Skips the confirmation. A YES/NO reply would not land in time. The reason is `too_soon`. |
| Start time has passed | Skips the confirmation. The reason is `already_started`. |
| Client has not opted in | Skips the confirmation and blocks manual texts. The reason is `opted_out`. |

Cancelling a visit before the send time drops the queued confirmation. A text that was already recorded is not recalled.

### Replies

Sarah reads the reply only when a confirmation, or a missed-appointment follow-up, is waiting for an answer.

| Reply | Result |
| --- | --- |
| YES, Y, yeah, yep, ok, confirm | The visit is confirmed, and the acknowledgement is recorded. |
| NO, N, nope, or a sentence that asks to reschedule | The visit is marked reschedule requested, the reschedule text is recorded, and a scheduler task is opened. |
| YES after a missed-appointment text | Same reschedule path, with a task that says they want a new time. |
| NO after a missed-appointment text | Sarah leaves the visit missed and does not send another text. |
| Anything else | Sarah sends the "reply not understood" text and waits for YES or NO. |
| A reply when nothing is waiting | Nothing is sent. The board says there is no open confirmation. |

## How this would attach to Service Cloud and Field Service

This prototype does not call Salesforce. The appointment board stands in for the records below, and the mock sender stands in for the messaging channel.

1. **Source record.** Field Service `ServiceAppointment` holds the start (`SchedStartTime`), the end (`SchedEndTime`), the status, the address, and the work type. The mobile number comes from the related Contact. Opt-in is a field or consent record on that Contact.
2. **Wake-up.** A record-triggered Flow, on create and when the start time changes, publishes a platform event such as `AppointmentScheduled__e`, or sends an outbound message to the worker that hosts Sarah. Cancelled visits are events too. Sarah runs the 48-hour rule from that payload. She does not need a live org for this demo.
3. **Queue.** The pending send can sit on a custom object such as `SMS_Message__c`, or in the worker. A scheduled path delivers when the send time is reached. Until then the message is queued, which is what Margaret's card shows.
4. **Send and reply.** Outbound uses the org's existing channel: Salesforce Messaging, Marketing Cloud, or an approved SMS provider. Inbound YES and NO come back on that channel as a Messaging session or a platform event. Sarah updates the Service Appointment to confirmed, or opens a scheduler task to reschedule, and writes the SMS onto the Contact timeline.

Agents keep working in Service Cloud. Sarah only queues, sends, and classifies the short replies.

## Files

- `src/templates.js` — template copy
- `src/schedule-rule.js` — the 48-hour decision
- `src/replies.js` — YES / NO classification
- `src/engine.js` — queue, mock send, replies, and the seeded board
- `src/sender.js` — in-memory provider log
- `server.js` and `public/` — the board
- `cli.js` — the terminal walkthrough
- `test/` — rule, engine, and demo checks
