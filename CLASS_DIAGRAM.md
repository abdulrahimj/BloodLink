# BloodLink — Class Diagram (domain model)

The classes of BloodLink's domain model, read from the backend code (`backend/src/main/java/com/bloodlink/domain`, as of
December 2026): **16 entity classes** and **17 enumerations**, with their attributes, methods and associations. Written so a
person or an AI tool can draw the class diagram from it: the [Mermaid diagram](#diagram-mermaid) can be pasted into any
Mermaid renderer (GitHub, mermaid.live, draw.io's Mermaid import), and the [class list](#every-class-plain-list) gives the same
facts as plain text. The database tables behind these classes are in [`LOGICAL_SCHEMA.md`](LOGICAL_SCHEMA.md).

## Notation

| Symbol | Meaning |
|---|---|
| `-` | private attribute |
| `+` | public method |
| `$` after a method (Mermaid) / *static* (list) | static method: called on the class, not on an object (a factory such as `BloodInventoryBatch.manual(...)`) |
| `<<entity>>` | a class stored as a database table (JPA entity) |
| `<<immutable entity>>` | an entity whose rows are never changed or deleted once written (append-only) |
| `<<enumeration>>` | a fixed list of values |
| solid arrow `-->` | association: the class at the tail holds a reference to the class at the head |
| dotted arrow `..>` | dependency: the class uses the enumeration as an attribute type |
| `1`, `0..1`, `0..*` | multiplicity at each end |

**Getters and setters are not drawn.** Every entity has a getter for each attribute (`getFullName()`, …). Setters exist on
every entity **except** the three immutable ones (`AuditLog`, `BatchWriteOff`, `ContributionAllocation`) and the two whose
changes go only through their own methods (`BloodInventoryBatch`, `UserAvatar`).

## Diagram (Mermaid)

```mermaid
classDiagram
    direction LR

    %% ================= Entities =================
    class User {
        <<entity>>
        -UUID id
        -String fullName
        -String email
        -String passwordHash
        -Role role
        -String phone
        -Instant createdAt
        -AccountStatus status
        -boolean mustChangePassword
        -Instant passwordChangedAt
        -Instant avatarUpdatedAt
        -BloodBank bloodBank
        -Hospital hospital
        -String recoveryKeyHash
        -Instant recoveryKeyCreatedAt
        +replacePassword(String newPasswordHash, Instant changedAt) void
        +replaceRecoveryKey(String newKeyHash, Instant createdAt) void
        +avatarVersion() Long
    }
    class Donor {
        <<entity>>
        -UUID id
        -User user
        -BloodType bloodType
        -LocalDate dateOfBirth
        -Gender gender
        -LocalDate lastDonationDate
        -String address
        -LocalDate termsAcceptedOn
        +getEligibilityStatus() EligibilityStatus
        +isEligibleToDonate() boolean
        +eligibleFrom() LocalDate
        +eligibilityCutoff(LocalDate today)$ LocalDate
    }
    class UserAvatar {
        <<entity>>
        -UUID userId
        -byte[] image
        -String contentType
        -int byteSize
        -Instant updatedAt
        +UserAvatar(UUID userId, byte[] jpeg, Instant at)
        +replace(byte[] jpeg, Instant at) void
    }
    class BloodBank {
        <<entity>>
        -UUID id
        -String name
        -String location
        -String contactPhone
    }
    class Hospital {
        <<entity>>
        -UUID id
        -String name
        -String location
        -String contactPhone
    }
    class BloodInventoryBatch {
        <<entity>>
        -UUID id
        -BloodBank bloodBank
        -BloodType bloodType
        -int unitsReceived
        -int unitsRemaining
        -LocalDate expiryDate
        -Instant receivedAt
        -Instant lastUpdated
        -Donation donation
        -BatchSource source
        -Instant expiryNoticedAt
        +fromDonation(Donation donation, LocalDate expiryDate)$ BloodInventoryBatch
        +manual(BloodBank bank, BloodType bloodType, int units, LocalDate expiryDate)$ BloodInventoryBatch
        +deductUnits(int units) void
        +deductUnits(int units, Instant at) void
    }
    class BatchWriteOff {
        <<immutable entity>>
        -UUID id
        -BloodInventoryBatch batch
        -int units
        -WriteOffReason reason
        -String note
        -User writtenOffBy
        -Instant writtenOffAt
        +record(BloodInventoryBatch batch, int units, WriteOffReason reason, String note, User writtenOffBy, Instant writtenOffAt)$ BatchWriteOff
        +cleanNote(String note)$ String
        +problemWithNote(WriteOffReason reason, String note)$ Optional~String~
    }
    class ContributionAllocation {
        <<immutable entity>>
        -UUID id
        -BloodRequestContribution contribution
        -BloodInventoryBatch batch
        -int unitsAllocated
        +of(BloodRequestContribution contribution, BloodInventoryBatch batch, int units)$ ContributionAllocation
    }
    class Donation {
        <<entity>>
        -UUID id
        -Donor donor
        -BloodBank bloodBank
        -LocalDate donationDate
        -int unitsDonated
        -BloodType bloodType
    }
    class DonationBooking {
        <<entity>>
        -UUID id
        -Donor donor
        -BloodBank bloodBank
        -LocalDate bookingDate
        -LocalTime visitTime
        -BookingStatus status
        -Donation donation
        -Instant createdAt
        -Instant closedAt
        -Instant reminderSentAt
        +close(BookingStatus finalStatus, Instant at) void
        +attend(Donation attendedBy, Instant at) void
    }
    class AppealCooldown {
        <<entity>>
        -UUID id
        -BloodBank bloodBank
        -BloodType bloodType
        -Instant lastSentAt
        -AppealTier triggeredTier
    }
    class BloodRequest {
        <<entity>>
        -UUID id
        -Hospital hospital
        -BloodType bloodType
        -int unitsRequested
        -UrgencyLevel urgencyLevel
        -RequestStatus status
        -String patientReference
        -BloodBank lastContributedByBloodBank
        -Instant createdAt
        -RequestCancellationReason cancellationReason
        -String cancellationNote
        -User cancelledBy
        -Instant cancelledAt
        -Instant closedAt
        +close(RequestStatus finalStatus, Instant at) void
        +cancel(RequestCancellationReason reason, String note, User by, Instant at) void
        +getReference() String
    }
    class BloodRequestContribution {
        <<entity>>
        -UUID id
        -BloodRequest bloodRequest
        -BloodBank bloodBank
        -int unitsContributed
        -Instant contributedAt
    }
    class BloodRequestDecline {
        <<entity>>
        -UUID id
        -BloodRequest bloodRequest
        -BloodBank bloodBank
        -Instant declinedAt
    }
    class Notification {
        <<entity>>
        -UUID id
        -User recipient
        -BloodBank sourceBloodBank
        -BloodType bloodType
        -String message
        -NotificationType type
        -boolean read
        -boolean accepted
        -String appealResponse
        -String appealResponseReason
        -boolean acceptanceAlertSent
        -Instant createdAt
    }
    class AuditLog {
        <<immutable entity>>
        -UUID id
        -User actor
        -AuditAction action
        -User target
        -BloodBank targetBloodBank
        -Hospital targetHospital
        -BloodInventoryBatch targetBatch
        -BloodRequest targetBloodRequest
        -String details
        -Instant createdAt
        +record(User actor, AuditAction action, User target, String details)$ AuditLog
        +recordBloodBankCreated(User actor, BloodBank bank, String details)$ AuditLog
        +recordBloodBankEdited(User actor, BloodBank bank, String details)$ AuditLog
        +recordHospitalCreated(User actor, Hospital hospital, String details)$ AuditLog
        +recordHospitalEdited(User actor, Hospital hospital, String details)$ AuditLog
        +recordStockWrittenOff(User actor, BloodInventoryBatch batch, String details, Instant createdAt)$ AuditLog
        +recordRequestCancelled(User actor, BloodRequest request, String details, Instant createdAt)$ AuditLog
        +recordSignInLocked(User account, String details, Instant createdAt)$ AuditLog
    }

    %% ================= Enumerations =================
    class Role {
        <<enumeration>>
        DONOR
        HOSPITAL_STAFF
        BLOOD_BANK_STAFF
        ADMIN
    }
    class AccountStatus {
        <<enumeration>>
        ACTIVE
        SUSPENDED
    }
    class BloodType {
        <<enumeration>>
        A_POSITIVE
        A_NEGATIVE
        B_POSITIVE
        B_NEGATIVE
        O_POSITIVE
        O_NEGATIVE
        AB_POSITIVE
        AB_NEGATIVE
        +getLabel() String
        +fromLabel(String label)$ BloodType
    }
    class Gender {
        <<enumeration>>
        MALE
        FEMALE
        PREFER_NOT_TO_SAY
    }
    class EligibilityStatus {
        <<enumeration>>
        ELIGIBLE
        INELIGIBLE
    }
    class BatchSource {
        <<enumeration>>
        DONATION
        MANUAL
        MIGRATED
    }
    class WriteOffReason {
        <<enumeration>>
        EXPIRED
        DAMAGED
        FAILED_TESTING
        DATA_ENTRY_ERROR
        OTHER
        +getLabel() String
        +requiresNote() boolean
        +fromName(String name)$ WriteOffReason
    }
    class BookingStatus {
        <<enumeration>>
        BOOKED
        CANCELLED
        ATTENDED
        MISSED
    }
    class AppealTier {
        <<enumeration>>
        CRITICAL
        LOW
        +forUnits(int unitsAvailable)$ AppealTier
        +isShortage(int unitsAvailable)$ boolean
        +hasRecoveredAt(int unitsAvailable) boolean
        +hasExpiredBy(Instant lastSentAt, Instant now) boolean
        +getCooldownWindow() Duration
        +getRecoveryThreshold() int
    }
    class UrgencyLevel {
        <<enumeration>>
        ROUTINE
        URGENT
        EMERGENCY
    }
    class RequestStatus {
        <<enumeration>>
        PENDING
        PARTIALLY_FULFILLED
        FULFILLED
        REJECTED
        CANCELLED
        +isOpen() boolean
    }
    class RequestCancellationReason {
        <<enumeration>>
        NO_LONGER_NEEDED
        PATIENT_TRANSFERRED
        OBTAINED_ELSEWHERE
        ENTERED_BY_MISTAKE
        OTHER
        +getLabel() String
        +requiresNote() boolean
        +fromName(String name)$ RequestCancellationReason
    }
    class NotificationType {
        <<enumeration>>
        LOW_STOCK_ALERT
        DONATION_APPEAL
        DONATION_APPEAL_ACCEPTED
        NEW_REQUEST
        REQUEST_STATUS_CHANGE
        REQUEST_PROGRESS
        BATCH_EXPIRY_REMINDER
        BATCH_EXPIRED
        DONATION_BOOKED
        DONATION_BOOKING_CANCELLED
        DONATION_BOOKING_REMINDER
        PASSWORD_RESET_BY_ADMIN
        PASSWORD_RESET_REQUESTED
        REQUEST_CANCELLED
        AVATAR_REMOVED_BY_ADMIN
    }
    class AuditAction {
        <<enumeration>>
        ACCOUNT_CREATED
        ACCOUNT_EDITED
        ACCOUNT_SUSPENDED
        ACCOUNT_REACTIVATED
        BLOOD_BANK_CREATED
        BLOOD_BANK_EDITED
        HOSPITAL_CREATED
        HOSPITAL_EDITED
        STOCK_WRITTEN_OFF
        DONOR_BLOOD_GROUP_UPDATED
        ADMIN_PASSWORD_RESET
        PASSWORD_REQUEST_CLOSED
        SIGN_IN_LOCKED
        REQUEST_CANCELLED
        AVATAR_REMOVED_BY_ADMIN
        PASSWORD_RESET_WITH_RECOVERY_KEY
        +isAccountAction() boolean
    }
    class StockStatus {
        <<enumeration>>
        SUFFICIENT
        LOW
        CRITICAL
        +fromUnits(int unitsAvailable)$ StockStatus
        +isWorseThan(StockStatus other) boolean
    }

    %% ================= Associations (entity to entity) =================
    User "0..*" --> "0..1" BloodBank : works at
    User "0..*" --> "0..1" Hospital : works at
    Donor "0..1" --> "1" User : profile of
    UserAvatar "0..1" ..> "1" User : photo of (shares its id)
    Donation "0..*" --> "1" Donor : given by
    Donation "0..*" --> "1" BloodBank : given at
    DonationBooking "0..*" --> "1" Donor : booked by
    DonationBooking "0..*" --> "1" BloodBank : booked at
    DonationBooking "0..1" --> "0..1" Donation : fulfilled by
    AppealCooldown "0..*" --> "1" BloodBank : limits appeals of
    BloodInventoryBatch "0..*" --> "1" BloodBank : held by
    BloodInventoryBatch "0..1" --> "0..1" Donation : created from
    BatchWriteOff "0..*" --> "1" BloodInventoryBatch : discards units of
    BatchWriteOff "0..*" --> "1" User : written off by
    ContributionAllocation "1..*" --> "1" BloodRequestContribution : part of
    ContributionAllocation "0..*" --> "1" BloodInventoryBatch : drawn from
    BloodRequest "0..*" --> "1" Hospital : raised by
    BloodRequest "0..*" --> "0..1" BloodBank : last contributed by
    BloodRequest "0..*" --> "0..1" User : cancelled by
    BloodRequestContribution "0..*" --> "1" BloodRequest : towards
    BloodRequestContribution "0..*" --> "1" BloodBank : given by
    BloodRequestDecline "0..*" --> "1" BloodRequest : of
    BloodRequestDecline "0..*" --> "1" BloodBank : by
    Notification "0..*" --> "1" User : sent to
    Notification "0..*" --> "0..1" BloodBank : from
    AuditLog "0..*" --> "0..1" User : actor
    AuditLog "0..*" --> "0..1" User : target
    AuditLog "0..*" --> "0..1" BloodBank : target bank
    AuditLog "0..*" --> "0..1" Hospital : target hospital
    AuditLog "0..*" --> "0..1" BloodInventoryBatch : target batch
    AuditLog "0..*" --> "0..1" BloodRequest : target request

    %% ================= Dependencies (entity uses enumeration) =================
    User ..> Role
    User ..> AccountStatus
    Donor ..> BloodType
    Donor ..> Gender
    Donor ..> EligibilityStatus
    Donation ..> BloodType
    BloodInventoryBatch ..> BloodType
    BloodInventoryBatch ..> BatchSource
    BatchWriteOff ..> WriteOffReason
    DonationBooking ..> BookingStatus
    AppealCooldown ..> BloodType
    AppealCooldown ..> AppealTier
    BloodRequest ..> BloodType
    BloodRequest ..> UrgencyLevel
    BloodRequest ..> RequestStatus
    BloodRequest ..> RequestCancellationReason
    Notification ..> NotificationType
    Notification ..> BloodType
    AuditLog ..> AuditAction
```

`StockStatus` is not an attribute of any entity: it is worked out from a group's usable units whenever stock is shown or
judged (Critical under 15, Low under 40, otherwise Sufficient), so it has no line to an entity. Draw it beside
`BloodInventoryBatch`, or with a dotted line labelled "judges usable units of".

## Every class (plain list)

### Entities

| Class | Attributes | Methods | Associations |
|---|---|---|---|
| **User** | id: UUID, fullName: String, email: String, passwordHash: String, role: Role, phone: String, createdAt: Instant, status: AccountStatus, mustChangePassword: boolean, passwordChangedAt: Instant, avatarUpdatedAt: Instant, bloodBank: BloodBank, hospital: Hospital, recoveryKeyHash: String, recoveryKeyCreatedAt: Instant | replacePassword(newPasswordHash, changedAt): void; replaceRecoveryKey(newKeyHash, createdAt): void; avatarVersion(): Long | works at 0..1 BloodBank; works at 0..1 Hospital |
| **Donor** | id: UUID, user: User, bloodType: BloodType, dateOfBirth: LocalDate, gender: Gender, lastDonationDate: LocalDate, address: String, termsAcceptedOn: LocalDate | getEligibilityStatus(): EligibilityStatus; isEligibleToDonate(): boolean; eligibleFrom(): LocalDate; *static* eligibilityCutoff(today): LocalDate | profile of 1 User |
| **UserAvatar** | userId: UUID, image: byte[], contentType: String, byteSize: int, updatedAt: Instant | UserAvatar(userId, jpeg, at) *constructor*; replace(jpeg, at): void | photo of 1 User (shares the user's id) |
| **BloodBank** | id: UUID, name: String, location: String, contactPhone: String | — | — (others point to it) |
| **Hospital** | id: UUID, name: String, location: String, contactPhone: String | — | — (others point to it) |
| **BloodInventoryBatch** | id: UUID, bloodBank: BloodBank, bloodType: BloodType, unitsReceived: int, unitsRemaining: int, expiryDate: LocalDate, receivedAt: Instant, lastUpdated: Instant, donation: Donation, source: BatchSource, expiryNoticedAt: Instant | *static* fromDonation(donation, expiryDate): BloodInventoryBatch; *static* manual(bank, bloodType, units, expiryDate): BloodInventoryBatch; deductUnits(units): void; deductUnits(units, at): void | held by 1 BloodBank; created from 0..1 Donation |
| **BatchWriteOff** «immutable» | id: UUID, batch: BloodInventoryBatch, units: int, reason: WriteOffReason, note: String, writtenOffBy: User, writtenOffAt: Instant | *static* record(batch, units, reason, note, writtenOffBy, writtenOffAt): BatchWriteOff; *static* cleanNote(note): String; *static* problemWithNote(reason, note): Optional&lt;String&gt; | discards units of 1 BloodInventoryBatch; written off by 1 User |
| **ContributionAllocation** «immutable» | id: UUID, contribution: BloodRequestContribution, batch: BloodInventoryBatch, unitsAllocated: int | *static* of(contribution, batch, units): ContributionAllocation | part of 1 BloodRequestContribution; drawn from 1 BloodInventoryBatch |
| **Donation** | id: UUID, donor: Donor, bloodBank: BloodBank, donationDate: LocalDate, unitsDonated: int, bloodType: BloodType | — | given by 1 Donor; given at 1 BloodBank |
| **DonationBooking** | id: UUID, donor: Donor, bloodBank: BloodBank, bookingDate: LocalDate, visitTime: LocalTime, status: BookingStatus, donation: Donation, createdAt: Instant, closedAt: Instant, reminderSentAt: Instant | close(finalStatus, at): void; attend(attendedBy, at): void | booked by 1 Donor; booked at 1 BloodBank; fulfilled by 0..1 Donation |
| **AppealCooldown** | id: UUID, bloodBank: BloodBank, bloodType: BloodType, lastSentAt: Instant, triggeredTier: AppealTier | — | limits appeals of 1 BloodBank |
| **BloodRequest** | id: UUID, hospital: Hospital, bloodType: BloodType, unitsRequested: int, urgencyLevel: UrgencyLevel, status: RequestStatus, patientReference: String, lastContributedByBloodBank: BloodBank, createdAt: Instant, cancellationReason: RequestCancellationReason, cancellationNote: String, cancelledBy: User, cancelledAt: Instant, closedAt: Instant | close(finalStatus, at): void; cancel(reason, note, by, at): void; getReference(): String | raised by 1 Hospital; last contributed by 0..1 BloodBank; cancelled by 0..1 User |
| **BloodRequestContribution** | id: UUID, bloodRequest: BloodRequest, bloodBank: BloodBank, unitsContributed: int, contributedAt: Instant | — | towards 1 BloodRequest; given by 1 BloodBank |
| **BloodRequestDecline** | id: UUID, bloodRequest: BloodRequest, bloodBank: BloodBank, declinedAt: Instant | — | of 1 BloodRequest; by 1 BloodBank |
| **Notification** | id: UUID, recipient: User, sourceBloodBank: BloodBank, bloodType: BloodType, message: String, type: NotificationType, read: boolean, accepted: boolean, appealResponse: String, appealResponseReason: String, acceptanceAlertSent: boolean, createdAt: Instant | — | sent to 1 User; from 0..1 BloodBank |
| **AuditLog** «immutable» | id: UUID, actor: User, action: AuditAction, target: User, targetBloodBank: BloodBank, targetHospital: Hospital, targetBatch: BloodInventoryBatch, targetBloodRequest: BloodRequest, details: String, createdAt: Instant | *static* record(actor, action, target, details); *static* recordBloodBankCreated / recordBloodBankEdited(actor, bank, details); *static* recordHospitalCreated / recordHospitalEdited(actor, hospital, details); *static* recordStockWrittenOff(actor, batch, details, createdAt); *static* recordRequestCancelled(actor, request, details, createdAt); *static* recordSignInLocked(account, details, createdAt) — each returns AuditLog | actor 0..1 User; target 0..1 User; target 0..1 BloodBank, Hospital, BloodInventoryBatch or BloodRequest (exactly one target per entry) |

### Enumerations

| Enumeration | Values | Methods |
|---|---|---|
| **Role** | DONOR, HOSPITAL_STAFF, BLOOD_BANK_STAFF, ADMIN | — |
| **AccountStatus** | ACTIVE, SUSPENDED | — |
| **BloodType** | A_POSITIVE, A_NEGATIVE, B_POSITIVE, B_NEGATIVE, O_POSITIVE, O_NEGATIVE, AB_POSITIVE, AB_NEGATIVE (shown as A+, A-, …) | getLabel(): String; *static* fromLabel(label): BloodType |
| **Gender** | MALE, FEMALE, PREFER_NOT_TO_SAY | — |
| **EligibilityStatus** | ELIGIBLE, INELIGIBLE | — |
| **BatchSource** | DONATION, MANUAL, MIGRATED | — |
| **WriteOffReason** | EXPIRED, DAMAGED, FAILED_TESTING, DATA_ENTRY_ERROR, OTHER | getLabel(); requiresNote(); *static* fromName(name); *static* allNames() |
| **BookingStatus** | BOOKED, CANCELLED, ATTENDED, MISSED | — |
| **BookingCancellation** | BY_DONOR, DONATED_ELSEWHERE, ACCOUNT_SUSPENDED | — (why a booking was cancelled; used by the booking service, not stored) |
| **AppealTier** | CRITICAL (under 15 units, 5-hour cooldown), LOW (15–29 units, 24-hour cooldown) | *static* forUnits(units); *static* isShortage(units); hasRecoveredAt(units); hasExpiredBy(lastSentAt, now); getCooldownWindow(); getRecoveryThreshold() |
| **AppealAvailability** | AVAILABLE, NO_SHORTAGE, COOLING_DOWN | — (the Send Appeal button's state; worked out, not stored) |
| **UrgencyLevel** | ROUTINE, URGENT, EMERGENCY | — |
| **RequestStatus** | PENDING, PARTIALLY_FULFILLED, FULFILLED, REJECTED, CANCELLED | isOpen(): boolean |
| **RequestCancellationReason** | NO_LONGER_NEEDED, PATIENT_TRANSFERRED, OBTAINED_ELSEWHERE, ENTERED_BY_MISTAKE, OTHER | getLabel(); requiresNote(); *static* fromName(name); *static* allNames() |
| **NotificationType** | the 15 types: LOW_STOCK_ALERT, DONATION_APPEAL, DONATION_APPEAL_ACCEPTED, NEW_REQUEST, REQUEST_STATUS_CHANGE, REQUEST_PROGRESS, BATCH_EXPIRY_REMINDER, BATCH_EXPIRED, DONATION_BOOKED, DONATION_BOOKING_CANCELLED, DONATION_BOOKING_REMINDER, PASSWORD_RESET_BY_ADMIN, PASSWORD_RESET_REQUESTED, REQUEST_CANCELLED, AVATAR_REMOVED_BY_ADMIN | — |
| **AuditAction** | the 16 actions: ACCOUNT_CREATED, ACCOUNT_EDITED, ACCOUNT_SUSPENDED, ACCOUNT_REACTIVATED, BLOOD_BANK_CREATED, BLOOD_BANK_EDITED, HOSPITAL_CREATED, HOSPITAL_EDITED, STOCK_WRITTEN_OFF, DONOR_BLOOD_GROUP_UPDATED, ADMIN_PASSWORD_RESET, PASSWORD_REQUEST_CLOSED, SIGN_IN_LOCKED, REQUEST_CANCELLED, AVATAR_REMOVED_BY_ADMIN, PASSWORD_RESET_WITH_RECOVERY_KEY | isAccountAction(): boolean |
| **StockStatus** | SUFFICIENT, LOW, CRITICAL (Critical under 15, Low under 40) | *static* fromUnits(units): StockStatus; isWorseThan(other): boolean |

`BookingCancellation` and `AppealAvailability` are left out of the Mermaid diagram because no entity holds them; add them
beside `DonationBooking` and `AppealCooldown` if the diagram should show every enumeration.

## Drawing notes

- **Put `User` and `BloodBank` in the middle**: most classes point to one or both.
- **Group the classes as the database is grouped:** people (`User`, `Donor`, `UserAvatar`), facilities (`BloodBank`,
  `Hospital`), donations (`Donation`, `DonationBooking`, `AppealCooldown`), stock (`BloodInventoryBatch`, `BatchWriteOff`,
  `ContributionAllocation`), requests (`BloodRequest`, `BloodRequestContribution`, `BloodRequestDecline`) and records
  (`Notification`, `AuditLog`), with the enumerations along one edge.
- **Arrows point from the class holding the reference to the class it refers to** (a `Donation` holds its `Donor`), which is
  how the code navigates them; the database's foreign keys run the same way.
- **The `password_reset_requests` table has no class**: its code was removed when the feature was retired, and the table is
  kept only as history.
- **A smaller diagram for one page:** leave out the enumerations' values (keep their names) and the methods, or show only
  the entities and associations, then give the enumerations as a second figure.
- **Not domain classes, so not drawn:** `BloodTypeConverter` (stores `BloodType` as "A+", "O-" in the database), and the
  services, controllers and repositories, which act on these classes.
