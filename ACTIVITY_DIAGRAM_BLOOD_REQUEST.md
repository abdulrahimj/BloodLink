# BloodLink — Activity Diagram: Blood Request Lifecycle

Instructions for drawing the activity diagram of a blood request, from the moment hospital staff raise it to the moment it
closes as Fulfilled, Rejected or Cancelled. Written so a person or an AI tool can draw it: give this file to the tool and
ask it to draw the activity diagram, or paste the [Mermaid code](#diagram-mermaid) into any Mermaid renderer (GitHub,
mermaid.live, draw.io's Mermaid import). It follows the system as it is (Business Rules 11, 20, 24, 35 and 36 in
`CLAUDE.md`).

## The statuses a request passes through

| Status | Meaning | Open or closed |
|---|---|---|
| PENDING | raised, no units received yet | open |
| PARTIALLY_FULFILLED | some units received, some still needed | open |
| FULFILLED | every unit requested has been supplied | closed |
| REJECTED | every blood bank declined it before any units were given | closed |
| CANCELLED | the hospital withdrew it while it was open | closed |

The status is **worked out by the system** after every contribution or decline; nobody sets it by hand, except CANCELLED,
which is the hospital's own decision.

## Swimlanes (partitions)

Draw three vertical lanes, left to right:

1. **Hospital Staff**
2. **BloodLink System** (the server and database)
3. **Blood Bank Staff** (any blood bank; every bank sees every open request)

## Activities, in order

### Start

- **●** Initial node, in the Hospital Staff lane.

### 1. Raise the request (Hospital Staff)

1. Fill in the request: blood group, units (1–500), urgency (Routine, Urgent, Emergency), optional ward or patient
   reference.
2. Submit the request.

### 2. Record and announce it (System)

3. Check the request (decision **◇ Valid?**).
   - **[no]** → show the problem on the form → back to activity 1.
   - **[yes]** → continue.
4. Stamp it with the staff member's own hospital and save it as **PENDING**.
5. Find each bank's usable units of the group (expired units do not count).
6. **Fork** (two parallel actions):
   - Send **NEW_REQUEST** to the active staff of every bank holding at least 1 unit ("can supply all of it" or "can
     contribute part"), or to every bank if none holds any.
   - Show the request on the hospital's Open requests list and on every bank's Requests & Visits list.
7. **Join**.

### 3. A blood bank answers (Blood Bank Staff)

8. Review the request (how many units the bank holds, how many it can give).
9. Decision **◇ Contribute or decline?**

**Branch A — Contribute**

10. Enter the units to give and press Contribute.
11. *(System)* Lock the request, so two banks cannot both fill the same gap.
12. *(System)* Decision **◇ Request still open?**
    - **[no — just fulfilled or cancelled]** → refuse (409, "just cancelled" or "already supplied") → **end of this branch**.
    - **[yes]** → continue.
13. *(System)* Decision **◇ Has this bank already declined it?** **[yes]** → refuse (409) → end of this branch.
14. *(System)* Cap the units at what is still needed.
15. *(System)* Decision **◇ Does the bank hold that many usable units?**
    - **[no]** → refuse (409, naming the usable and expired units) → back to activity 10.
    - **[yes]** → continue.
16. *(System)* Take the units from the bank's batches, **earliest expiry first**, and record which batches they came from.
17. *(System)* Record the contribution.
18. *(System)* Decision **◇ All units supplied?**
    - **[yes]** → set **FULFILLED**, stamp the closing time.
    - **[no]** → set **PARTIALLY_FULFILLED**.
19. *(System)* **Fork** (parallel):
    - Send **REQUEST_STATUS_CHANGE** to the hospital ("2 of 5 units received, 3 still needed", or fulfilled).
    - Send **REQUEST_PROGRESS** to every other bank still working on it.
    - Decision **◇ Did the bank's stock of the group fall into Low (under 40) or Critical (under 15)?** **[yes]** → send
      **LOW_STOCK_ALERT** to that bank's staff; **[no]** → nothing.
20. *(System)* **Join**.

**Branch B — Decline**

21. Press Decline and confirm.
22. *(System)* Decision **◇ Has this bank already given units to it?** **[yes]** → refuse (409) → end of this branch.
23. *(System)* Decision **◇ Already declined by this bank?** **[yes]** → refuse (409) → end of this branch.
24. *(System)* Record the decline; the request leaves this bank's list.
25. *(System)* Decision **◇ Every blood bank has declined, and no units were ever given (still PENDING)?**
    - **[yes]** → set **REJECTED**, stamp the closing time, send **REQUEST_STATUS_CHANGE** to the hospital.
    - **[no]** → the request stays open for the other banks (a partly filled request never closes by decline).

### 4. The hospital may cancel (Hospital Staff, at any time while open)

Draw this as an **interruptible region** around the open part of the flow (activities 8–25), with an interrupting edge
leaving it:

26. Press Cancel request, choose a reason (No longer needed, Patient transferred, Obtained elsewhere, Entered by mistake,
    Other) and an optional note (required for Other).
27. *(System)* Lock the request; decision **◇ Still open (PENDING or PARTIALLY_FULFILLED)?**
    - **[no]** → refuse (409: "just fully supplied", "already closed" or "already cancelled") → end.
    - **[yes]** → set **CANCELLED**, record who, when and why, stamp the closing time. Units already supplied stay supplied
      (no stock is returned).
28. *(System)* Send **REQUEST_CANCELLED** to the staff of every bank that had not declined it, and record it in the
    Audit Log.

### 5. Loop and close

29. Decision (merge) **◇ Request still open?**
    - **[yes — PENDING or PARTIALLY_FULFILLED]** → loop back to activity 8 (another bank, or the same bank later, answers).
    - **[no — FULFILLED, REJECTED or CANCELLED]** → continue.
30. *(System)* Remove it from the open lists and show it on **Request history** (the hospital's, and each bank that gave
    or declined).
31. **◉** Final node.

## Notes to put on the diagram

- **Many banks can contribute to one request**, each as many times as it likes, until it is covered.
- **A bank that contributes cannot then decline, and a bank that declines cannot then contribute.**
- **Every notification is saved first, then pushed to the screen.** Banks also re-read their list every 30 seconds, so a
  missed push loses nothing.
- **Steps 11–20 happen in one database transaction**: the units leave stock in the same moment as the contribution is
  recorded, or neither happens.

## Diagram (Mermaid)

Mermaid has no true activity-diagram type, so this uses a flowchart with one subgraph per swimlane: rounded boxes are
activities, diamonds are decisions, bars are forks and joins, circles are the start and end.

```mermaid
flowchart TB
    start((●)):::terminal

    subgraph H["Hospital Staff"]
        h1([Fill in request: group, units, urgency, ward ref])
        h2([Submit request])
        h3([Cancel request: reason + note])
    end

    subgraph S["BloodLink System"]
        s1{Valid?}
        s1no([Show problem on the form])
        s2([Save as PENDING, stamped with own hospital])
        s3([Find each bank's usable units of the group])
        fork1[" "]:::bar
        s4([Send NEW_REQUEST to banks holding the group, or to all if none])
        s5([Show on hospital and bank request lists])
        join1[" "]:::bar

        c1([Lock the request])
        c2{Still open?}
        c3{Bank already declined?}
        c4([Cap units at what is still needed])
        c5{Bank holds enough usable units?}
        c6([Take units earliest expiry first, record batches])
        c7([Record the contribution])
        c8{All units supplied?}
        c9([Set FULFILLED, stamp closed time])
        c10([Set PARTIALLY_FULFILLED])
        fork2[" "]:::bar
        n1([REQUEST_STATUS_CHANGE to hospital])
        n2([REQUEST_PROGRESS to other banks])
        n3{Stock fell into Low or Critical?}
        n4([LOW_STOCK_ALERT to bank staff])
        join2[" "]:::bar

        d1{Bank already gave units?}
        d2{Already declined?}
        d3([Record decline, remove from this bank's list])
        d4{Every bank declined and still PENDING?}
        d5([Set REJECTED, stamp closed time, tell hospital])

        x1([Lock the request])
        x2{Still open?}
        x3([Set CANCELLED, record who, when, why])
        x4([REQUEST_CANCELLED to banks that had not declined; Audit Log])

        r409([Refuse with 409 and the reason])
        open{Request still open?}
        hist([Move to Request history])
    end

    subgraph B["Blood Bank Staff"]
        b1([Review request])
        b2{Contribute or decline?}
        b3([Enter units, press Contribute])
        b4([Press Decline, confirm])
    end

    finish((◉)):::terminal

    start --> h1 --> h2 --> s1
    s1 -- no --> s1no --> h1
    s1 -- yes --> s2 --> s3 --> fork1
    fork1 --> s4 --> join1
    fork1 --> s5 --> join1
    join1 --> b1 --> b2

    b2 -- contribute --> b3 --> c1 --> c2
    c2 -- no --> r409
    c2 -- yes --> c3
    c3 -- yes --> r409
    c3 -- no --> c4 --> c5
    c5 -- no --> b3
    c5 -- yes --> c6 --> c7 --> c8
    c8 -- yes --> c9 --> fork2
    c8 -- no --> c10 --> fork2
    fork2 --> n1 --> join2
    fork2 --> n2 --> join2
    fork2 --> n3
    n3 -- yes --> n4 --> join2
    n3 -- no --> join2
    join2 --> open

    b2 -- decline --> b4 --> d1
    d1 -- yes --> r409
    d1 -- no --> d2
    d2 -- yes --> r409
    d2 -- no --> d3 --> d4
    d4 -- yes --> d5 --> open
    d4 -- no --> open

    h3 --> x1 --> x2
    x2 -- no --> r409
    x2 -- yes --> x3 --> x4 --> open

    r409 --> open
    open -- "yes: PENDING / PARTIALLY_FULFILLED" --> b1
    open -- "no: FULFILLED / REJECTED / CANCELLED" --> hist --> finish

    classDef terminal fill:#111,color:#fff,stroke:#111
    classDef bar fill:#111,stroke:#111,color:#111
```

## Drawing tips

- **Swimlanes:** the three lanes are the main structure. Every activity sits in the lane of whoever does it; the System
  lane holds most of them.
- **Fork and join bars** (thick black lines) mark the parallel notifications after a request is saved and after a
  contribution.
- **The hospital's Cancel** is best drawn as an interruptible region (a dashed rounded rectangle around the waiting and
  answering activities) with a lightning-bolt edge to "Cancel request". If the tool cannot draw one, a plain arrow from the
  Hospital lane into "Lock the request" (cancel branch) works.
- **The 409 refusals** can be one shared "Refuse" activity, as in the Mermaid code, to keep the diagram readable.
- **Colour the three closed statuses** (FULFILLED green, REJECTED red, CANCELLED grey) to match BloodLink's badges.
- **For a smaller figure,** leave out the notification fork (activities 19–20) and show only the status changes.
