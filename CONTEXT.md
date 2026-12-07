# VetCare Clinic Management System

VetCare is the first application built on the Groundwork foundation — free, local-first business software (see `README.md`).

A veterinary clinic management system covering patient medical records, clinical visits, appointments, and patient photos. Single-clinic at launch; cloud sync is a planned future layer, not a dependency.

**Scope (P0 validation build):** Patients (search, profile: overview / visit history / documents & photos), Visits (clinical encounter: CC, Hx, PE, Assessment, TX, RX, Plan), Appointments (calendar, waiting queue, walk-ins), Settings (clinic profile, preferences, export). Inventory, billing, vaccinations, RBAC and sync return after validation — see the bottom of this file.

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
A single clinical encounter with a Patient. The atomic unit of medical history. One page, seven labelled sections: CC (chief complaint), Hx (history), PE (physical examination — structured vitals + findings), Assessment (diagnoses + notes), TX (treatment performed), RX (prescriptions), Plan (next steps + follow-up date). The encounter saves continuously and stays editable — corrections happen in place; completion is tracked on the Appointment, never by locking the record.
_Avoid_: Medical record, encounter, consultation, appointment.

**Medical Record**:
The derived, ordered set of all Visits for one Patient. Not a table — a read model surfaced as the patient profile's "Visit history".
_Avoid_: Patient file, chart, history (ambiguous).

**Medical Record Number (MRN)**:
A unique human-readable identifier assigned to each Patient (e.g. `PT-2026-0042`). Sequenced per year by the reducer; used for search.
_Avoid_: Patient ID, record number.

**Attachment**:
A photo or document attached to a Patient (optionally linked to the one Visit where it was captured). Metadata lives in the clinic document; the bytes live beside it — the desktop's `photos/` directory or browser IndexedDB. The content hash keeps a retried upload from duplicating a row.
_Avoid_: Photo record, upload, media.

### Scheduling & Workflow

**Appointment**:
A scheduled future encounter between a Patient and a veterinarian. Statuses: booked → checked_in → in_consult → completed, with cancelled / no_show exits. Starting the encounter opens a Visit linked to the appointment; the day board's Complete action closes it.
_Avoid_: Booking, reservation, slot.

**Waiting queue**:
The checked-in Appointments of the selected day, plus walk-ins — a checked-in appointment with no slot in the calendar.

### Operations

**Clinic**:
A tenant in the system. Every operational record (Patient, Visit, Appointment) belongs to exactly one Clinic. In the P0 build there is exactly one clinic per device, created on first run and edited in Settings.

**Retired vocabulary (validate-first scope reset)**:
The concepts below existed in earlier builds and are expected to return as validated layers — the words are reserved, don't repurpose them:
`Vaccination`, `Vaccine Protocol`, `InventoryItem`, `InventoryLot`, `StockMovement`, `Supplier`, invoice/payment terms, `CaseTransfer`, `NotificationLog`, `StaffUser`/roles. The veterinarian is currently recorded as a free-text name on Appointments until accounts return.
