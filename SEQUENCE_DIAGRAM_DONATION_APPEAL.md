# BloodLink — Sequence Diagram: Donation Appeal Workflow

Instructions for drawing the sequence diagram of a donation appeal, from a blood bank running short of a blood group to a
donor answering and the bank being told. Written so a person or an AI tool can draw it: give this file to the tool and ask
it to draw the sequence diagram, or paste the [Mermaid code](#diagram-mermaid) into any Mermaid renderer (GitHub,
mermaid.live, draw.io's Mermaid import). It follows the code as it is (Business Rules 2, 12, 25 and 40 in `CLAUDE.md`).

## What the diagram shows

1. Blood bank staff open Send Appeal for a short blood group and see how many donors it would reach.
2. They confirm; the server checks the stock and the cooldown, then notifies every **eligible** donor of that group.
3. A donor sees the appeal at once (or later, if offline) and answers "I can donate" or "I can't this time", with a note.
4. The bank's staff are told of the answer at once, and the Inventory page shows "Donor Responded".

## Participants (left to right)

| # | Participant | Kind | What it is in BloodLink |
|---|---|---|---|
| 1 | Blood Bank Staff | actor | the staff member sending the appeal |
| 2 | Blood Bank Portal | boundary | the React page (Blood Inventory's Send Appeal dialog) |
| 3 | AppealController | control | REST endpoints `GET /api/appeals/reach` and `POST /api/appeals` |
| 4 | AppealService | control | checks and sends the appeal in one transaction |
| 5 | AppealCooldownPolicy | control | decides whether an appeal may be sent now (Business Rule 12) |
| 6 | NotificationService | control | finds eligible donors, writes the notification rows, records answers |
| 7 | Database | entity | PostgreSQL: `blood_inventory_batches`, `appeal_cooldowns`, `donors`, `notifications` |
| 8 | WebSocket (STOMP) | boundary | pushes each notification to the person's open page, after the transaction commits |
| 9 | Donor Portal | boundary | the React page (Donation Appeals) |
| 10 | Donor | actor | an eligible donor of the group |

Draw actors as stick figures, the rest as boxes with dashed lifelines. Use solid arrows for calls and dashed arrows for
replies.

## Steps (numbered messages)

### Part 1 — Preview the reach

1. Blood Bank Staff → Blood Bank Portal: click **Send Appeal** on a group (the button is active only when the group has
   fewer than 30 usable units and no appeal is cooling down).
2. Blood Bank Portal → AppealController: `GET /api/appeals/reach?bloodType=O+`
3. AppealController → AppealService: `previewReach("O+")`
4. AppealService → NotificationService: `previewAppealReach(O+)`
5. NotificationService → Database: count active donors of O+, split into eligible (last donation over 90 days ago, or never)
   and in recovery
6. Database ⇢ NotificationService: counts
7. AppealService ⇢ Blood Bank Portal (via the controller): `{ eligibleDonors, donorsInRecovery }`, counts only, never a name
8. Blood Bank Portal ⇢ Blood Bank Staff: "This appeal will reach 42 eligible donors (8 are in their recovery period)."

### Part 2 — Send the appeal (one database transaction)

9. Blood Bank Staff → Blood Bank Portal: confirm, with an optional note
10. Blood Bank Portal → AppealController: `POST /api/appeals { bloodType, note }`
11. AppealController → AppealService: `sendAppeal(payload, staff)`, which resolves the staff member's own blood bank
12. AppealService → Database: sum the bank's **usable** units of O+ (expired batches do not count)
13. AppealService → AppealCooldownPolicy: `evaluate(bank, O+, units, now)`

**alt** frame, three outcomes:

- **[30 units or more] NO_SHORTAGE:** AppealService ⇢ Blood Bank Portal: **409** "O+ is not short enough to appeal for…".
  Nothing is written. End.
- **[cooldown still running] COOLING_DOWN** (5 hours after an appeal sent while Critical, 24 hours while Low):
  AppealService ⇢ Blood Bank Portal: **409** "An appeal for O+ was already sent from this blood bank recently…". Nothing is
  written. End.
- **[AVAILABLE]** continue:

14. AppealService → NotificationService: `sendDonationAppeal(bank, O+, note)`
15. NotificationService → Database: select **active, eligible** donors whose blood group is O+ (the same calculation as the
    preview, so the number shown is the number notified)
16. **loop** [for each eligible donor]: NotificationService → Database: insert a `DONATION_APPEAL` notification row (with the
    bank and the group)
17. AppealService → AppealCooldownPolicy: `recordSent(bank, O+, units, now)` → Database: write or overwrite the
    `appeal_cooldowns` row (written only after the send succeeded)
18. *Transaction commits.*
19. **loop** [for each notified donor, after commit]: WebSocket → Donor Portal: push the appeal to
    `/user/queue/notifications`
20. AppealService ⇢ Blood Bank Portal: **201** `{ eligibleDonors, donorsInRecovery }`
21. Blood Bank Portal ⇢ Blood Bank Staff: "Appeal sent to 42 donors"; the button now reads "Appeal Sent."

**opt** frame, [donor offline]: the push is missed; the Donor Portal reads the saved row with
`GET /api/notifications/appeals` (and the 30-second check) the next time the donor opens BloodLink.

### Part 3 — The donor answers

22. Donor Portal ⇢ Donor: the appeal appears in Donation Appeals under "Waiting for your answer", and the sidebar badge goes
    up by one
23. Donor → Donor Portal: choose **I can donate** or **I can't this time**, and type a note (5–500 characters)
24. Donor Portal → NotificationService (through its REST controller, NotificationController):
    `POST /api/notifications/{id}/respond { decision, reason }`
25. NotificationService: `respondToAppeal(id, donor, payload)`
26. NotificationService → Database: lock the appeal row (it must be the donor's own DONATION_APPEAL)

**alt** frame:

- **[decision = ACCEPTED and donor not eligible]:** ⇢ Donor Portal: **409**, nothing written; the page re-reads the profile and
  hides the button. End.
- **[already answered]:** ⇢ Donor Portal: the appeal unchanged, nothing sent again (a double click is harmless). End.
- **[first answer]** continue:

27. NotificationService → Database: save the answer (`appeal_response`, `appeal_response_reason`, `accepted` = yes or no) and
    mark the row read
28. NotificationService → Database: insert a `DONATION_APPEAL_ACCEPTED` notification for each **active** staff member of the
    bank that sent the appeal ("Aminata Kamara accepted your appeal for O+. Reason: …", or "… declined …")
29. *Transaction commits.*
30. NotificationService ⇢ Donor Portal: 200, the answered appeal; Donor Portal ⇢ Donor: "You said yes" (or "You said no")
31. **loop** [for each active staff member, after commit]: WebSocket → Blood Bank Portal: push the answer
32. Blood Bank Portal ⇢ Blood Bank Staff: the bell shows the answer; on a yes, the Inventory row for O+ shows
    **"Donor Responded"**

## Notes to put on the diagram

- **Only eligible donors are ever notified** (Business Rule 2): 90 days or more since their last donation, and an active
  account. This is a safety rule, not targeting.
- **Every notification is saved before it is pushed.** The push is only for speed; the saved row is the record.
- **Saying yes is a statement of intent.** It books no visit and changes no stock. The donor may then book a visit
  separately, and the donation is recorded by bank staff when they arrive.
- **An administrator can also send an appeal on a named bank's behalf**; the flow is the same.

## Diagram (Mermaid)

```mermaid
sequenceDiagram
    autonumber
    actor Staff as Blood Bank Staff
    participant BP as Blood Bank Portal
    participant AC as AppealController
    participant AS as AppealService
    participant CP as AppealCooldownPolicy
    participant NS as NotificationService
    participant DB as Database
    participant WS as WebSocket (STOMP)
    participant DP as Donor Portal
    actor Donor

    Note over Staff,DB: Part 1 — Preview the reach
    Staff->>BP: Click "Send Appeal" for O+
    BP->>AC: GET /api/appeals/reach?bloodType=O+
    AC->>AS: previewReach("O+")
    AS->>NS: previewAppealReach(O+)
    NS->>DB: Count active O+ donors: eligible / in recovery
    DB-->>NS: counts
    NS-->>AS: AppealReach(eligible, inRecovery)
    AS-->>BP: { eligibleDonors, donorsInRecovery }
    BP-->>Staff: "Will reach 42 eligible donors (8 in recovery)"

    Note over Staff,DB: Part 2 — Send the appeal (one transaction)
    Staff->>BP: Confirm (optional note)
    BP->>AC: POST /api/appeals { bloodType, note }
    AC->>AS: sendAppeal(payload, staff)
    AS->>DB: Sum usable O+ units at this bank
    DB-->>AS: units
    AS->>CP: evaluate(bank, O+, units, now)
    CP->>DB: Read appeal_cooldowns row
    DB-->>CP: cooldown (or none)
    CP-->>AS: AppealAvailability

    alt NO_SHORTAGE (30 units or more)
        AS-->>BP: 409 "Not short enough to appeal for"
        BP-->>Staff: Show refusal
    else COOLING_DOWN (5 h Critical / 24 h Low)
        AS-->>BP: 409 "An appeal was already sent recently"
        BP-->>Staff: Show refusal
    else AVAILABLE
        AS->>NS: sendDonationAppeal(bank, O+, note)
        NS->>DB: Select active, eligible O+ donors
        DB-->>NS: donors
        loop each eligible donor
            NS->>DB: Insert DONATION_APPEAL notification
        end
        NS-->>AS: AppealReach
        AS->>CP: recordSent(bank, O+, units, now)
        CP->>DB: Write appeal_cooldowns row
        Note over AS,DB: Transaction commits
        loop each notified donor (after commit)
            WS-)DP: Push DONATION_APPEAL
        end
        AS-->>BP: 201 { eligibleDonors, donorsInRecovery }
        BP-->>Staff: "Appeal sent to 42 donors" (button: "Appeal Sent.")
    end

    opt Donor offline
        DP->>NS: GET /api/notifications/appeals (next visit, or 30-second check)
        NS-->>DP: saved appeals
    end

    Note over DP,Donor: Part 3 — The donor answers
    DP-->>Donor: Appeal under "Waiting for your answer"
    Donor->>DP: "I can donate" / "I can't this time" + note
    DP->>NS: POST /api/notifications/{id}/respond { decision, reason }
    NS->>DB: Lock the donor's own appeal row
    DB-->>NS: appeal

    alt ACCEPTED but donor not eligible
        NS-->>DP: 409 (nothing written)
        DP-->>Donor: Re-read profile, hide "I can donate"
    else Already answered
        NS-->>DP: Appeal unchanged (nothing sent again)
    else First answer
        NS->>DB: Save answer, reason, accepted; mark read
        NS->>DB: Insert DONATION_APPEAL_ACCEPTED for each active staff member of the sending bank
        Note over NS,DB: Transaction commits
        NS-->>DP: 200 answered appeal
        DP-->>Donor: "You said yes" / "You said no"
        loop each active staff member (after commit)
            WS-)BP: Push DONATION_APPEAL_ACCEPTED
        end
        BP-->>Staff: Bell shows the answer; on a yes, O+ row shows "Donor Responded"
    end
```

## Drawing tips

- **Three parts, three frames or shaded bands:** Preview, Send, Answer. For a one-page figure, Part 1 can be left out (it
  sends nothing).
- **Use UML combined fragments:** `alt` for the alternative outcomes, `loop` for "each donor" and "each staff member",
  `opt` for the offline case.
- **Mark the transaction:** a box around steps 11–18 (send) and 26–29 (answer), labelled "one database transaction". The
  pushes come after it.
- **Asynchronous arrows** (open arrowhead) for the WebSocket pushes, since the server does not wait for an answer.
- **Keep the database as one participant**; the tables touched are named on the arrows.
