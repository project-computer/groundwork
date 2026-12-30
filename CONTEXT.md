# VetCare Clinic Management System

VetCare is the first application built on the Groundwork foundation — free, local-first business software (see `README.md`). The second application, the **hotel back office** (rooms, guests, bookings), has its own domain language in [`apps/hotel/CONTEXT.md`](apps/hotel/CONTEXT.md).

A veterinary clinic management system covering patient medical records, clinical visits, appointments, and patient photos. Each Clinic is a tenant in the hosted tier; the app works offline and cloud sync is an optional hosted layer, not a dependency.

**Scope (P0 validation build):** Patients (search, profile: overview / visit history / documents & photos), Visits (clinical encounter: CC, Hx, PE, Assessment, TX, RX, Plan), Appointments (calendar, waiting queue, walk-ins), Pharmacy (catalog, shared stock ledger, POS, dispensing, billing, reports, compliance workspace), Settings (clinic profile, preferences, sync, export). Vaccinations, RBAC and the cloud tier beyond document sync return after validation — see the bottom of this file.

## Software vocabulary

**Outbox**:
The local, append-only queue of idempotent Mutations waiting to reach the API.
A local commit writes the entity and its outbox row in one transaction.

**Mutation**:
One client-generated change (`visit_section`, `visit_treatment`,
`visit_prescription`) with a UUID `mutation_id`. Retrying the same id is safe.

**Save state**:
What the status pill may truthfully say: `Saving…` → `Saved on device` (with a
`Waiting to sync` badge) → `Synced to clinic`, or `Needs review` / `Sync failed`.

**Amendment**:
An append-only correction recorded after a Visit is finalized. A finalized
Visit is never edited in place.

**Outbox row**:
A client-generated mutation queued locally until the API acknowledges it.
Browser persistence uses IndexedDB for documents and localStorage for the sync
outbox; the mobile companion uses expo-sqlite for its media upload queue. (The
PostgreSQL table `clients` is the historic persistence name for Owners; the
product language is Owner.)

## Language

### People & Animals

**Patient**:
An animal receiving care at a clinic. Identified by a unique Medical Record Number (MRN).
_Avoid_: Pet, animal.

**Owner**:
The person responsible for one or more Patients. Primary recipient of reminders and the contact for clinical communication. An Owner may carry an optional secondary contact (e.g. a partner) for joint-custody cases without becoming a many-to-many relationship.
_Avoid_: Client, customer, guardian, pet parent.

**Veterinarian**:
A clinical staff User licensed to diagnose, prescribe, and administer treatments.
_Avoid_: Vet (informal), doctor.

**User**:
Any authenticated clinic staff account (admin, veterinarian, receptionist, pharmacist).
_Avoid_: Account (overloaded).

### Clinical Records

**Visit**:
A single clinical encounter with a Patient. The atomic unit of medical history. One page, seven labelled sections: CC (chief complaint), Hx (history), PE (physical examination — structured vitals + findings), Assessment (diagnoses + notes), TX (treatment performed), RX (prescriptions), Plan (next steps + follow-up date). The encounter saves continuously while a draft. Finalizing locks the Visit: it is never edited in place, and later corrections are append-only Amendments (ADR-0046, ADR-0051).
_Avoid_: Medical record, encounter, consultation, appointment.

**Medical Record**:
The derived, ordered set of all Visits for one Patient. Not a table — a read model surfaced as the patient profile's "Visit history".
_Avoid_: Patient file, chart, history (ambiguous).

**Medical Record Number (MRN)**:
A unique human-readable identifier assigned to each Patient (e.g. `PT-2026-0042`). Sequenced per year by the reducer; used for search.
_Avoid_: Patient ID, record number.

**Attachment**:
A photo or document attached to a Patient (optionally linked to the one Visit where it was captured). Metadata is part of the clinic's records; locally the bytes live beside the clinic document (the desktop's `photos/` directory or browser IndexedDB), and in the hosted tier they live in object storage. The content hash keeps a retried upload from duplicating a row.
_Avoid_: Photo record, upload, media.

### Scheduling & Workflow

**Appointment**:
A scheduled future encounter between a Patient and a veterinarian. Statuses: booked → checked_in → in_consult → completed, with cancelled / no_show exits. Starting the encounter opens a Visit linked to the appointment; the day board's Complete action closes it.
_Avoid_: Booking, reservation, slot.

**Waiting queue**:
The checked-in Appointments of the selected day, plus walk-ins — a checked-in appointment with no slot in the calendar.

### Operations

**Clinic**:
A tenant in the system. Every operational record (Patient, Visit, Appointment) belongs to exactly one Clinic. A local database holds exactly one Clinic, created on first run and edited in Settings; the hosted API serves many Clinics and isolates them per enrolled device (ADR-0049).

**Backup**:
One file holding the clinic document and every Attachment file, restorable on any device. Local backups and restores are free; the planned cloud tier uploads the same file.
_Avoid_: export (that is the one-way JSON download), dump.

**Snapshot**:
An automatic local Backup taken once a day at startup, the last seven kept. Restored exactly like a Backup.
_Avoid_: autosave, checkpoint.

**Import**:
Bringing records from a spreadsheet or another VetCare file into this clinic. One file is one audited change; existing records are never overwritten.
_Avoid_: upload, merge (the user-facing word is import).

### Pharmacy & Billing

**Product**:
A catalog item the pharmacy stocks: medicine, veterinary or pet food, accessory or medical supply. Identified by a unique SKU and classified by what it legally is (a Regulatory Classification).
_Avoid_: InventoryItem, item.

**Batch**:
One received lot of a Product (a supplier lot number and, when tracked, one expiry month). Its remaining quantity is always the sum of its Stock Movements, never an editable balance.
_Avoid_: InventoryLot, lot.

**Stock Movement**:
One append-only change to a Batch's quantity: purchase received, retail sale, clinical dispensing, customer return, supplier return, expiry write-off, damage, stock count or internal use. Every movement names the transaction that caused it.
_Avoid_: adjustment (that is one kind of movement), transaction.

**Supplier**:
The business a Purchase is received from.
_Avoid_: vendor, distributor.

**Purchase**:
A received supplier invoice: one or more lines, each creating a Batch and a Stock Movement together.

**Regulatory Classification**:
What a Product legally is, recorded per Product (veterinary medicine, veterinary food, general retail, medical supply, controlled, unclassified). It is an operator record, not proof of ข.ย.3 eligibility or of compliance.

**License profile**:
The ข.ย.3 license recorded on the Clinic: number, premises, responsible practitioner, validity and conditions. Recording it does not make the pharmacy compliant.

**Dispensing**:
What was actually supplied from stock for a Visit's prescription, with the batches consumed. A Dispensing is not the prescription and not a bill.
_Avoid_: prescription (what was written), dispense order.

**Sale**:
A financial transaction: a retail sale at the counter or a clinical bill from a dispensing. The user-facing word is bill. An open Sale is a held bill that reserves no stock.
_Avoid_: order, invoice (that is the supplier's).

**Payment**:
Money received for a Sale, with its method, amount and time. A QR code on screen is not a Payment.
_Avoid_: transaction.

**Refund**:
Money returned against a paid Sale. Returning the stock is a separate decision; the original Sale is never deleted.
_Avoid_: reversal (the payment status word), return (the stock decision).

**Retired vocabulary (validate-first scope reset)**:
The concepts below existed in earlier builds and are expected to return as validated layers — the words are reserved, don't repurpose them:
`Vaccination`, `Vaccine Protocol`, `CaseTransfer`, `NotificationLog`, `StaffUser`/roles. The veterinarian is currently recorded as a free-text name on Appointments until accounts return.
