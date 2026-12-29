# Hotel Back Office — Domain Language

The hotel application built on the Groundwork foundation (`apps/hotel` UI,
`apps/hotel-api` API). The root [`CONTEXT.md`](../../CONTEXT.md) describes
Groundwork and VetCare; this file is the vocabulary for the hotel domain.

Single hotel per database. No staff accounts or roles yet — the back office
is trusted-operator software for now.

## Operations

**Hotel**:
The single property a database describes: name, address, phone, email,
currency and the local check-in / check-out times. Held as one seeded settings
row and edited in Settings.
_Avoid_: property, branch, tenant.

**Room type**:
A category of room (e.g. Deluxe) with its capacity (1–20 guests), nightly base
rate and amenities. A room type can be archived once no active room uses it.
_Avoid_: room category, room class.

**Room**:
A rentable unit identified by its number and floor, belonging to exactly one
room type. A room is archived (never deleted) and has one of four statuses:
`available`, `occupied`, `cleaning`, `out_of_order`.
_Avoid_: unit, bedroom, inventory item.

**Room status**:
- `occupied` — a guest is checked in. Owned by the booking lifecycle: check-in
  sets it, check-out clears it. Never set by hand.
- `available` — free to sell and ready for check-in.
- `cleaning` — needs housekeeping after a check-out; not ready for check-in.
- `out_of_order` — cannot be sold or checked into until staff clear it.

Staff move a room between `available`, `cleaning` and `out_of_order` from the
room board; the API refuses `occupied` and refuses any change while occupied.

**Guest**:
A person who books and stays. Needs a full name and at least one of phone or
email; nationality and notes are optional. A guest's profile shows contact
details and stay history.

## Bookings

**Booking**:
A stay of a guest in a room for a date range `[check_in_date, check_out_date)`
with a party (adults + children), a nightly rate and a derived total
(`nights × nightly_rate`, integer minor units). Nights are calendar dates;
the total is never stored.
_Avoid_: reservation record, order, invoice.

**Booking status**:
- `reserved` — booked, not yet arrived. Editable; can be cancelled or marked
  `no_show`.
- `checked_in` — the guest is in the room (the room is `occupied`). Only exit
  is `checked_out`.
- `checked_out` — the stay is finished (the room moved to `cleaning` /
  stays `out_of_order`).
- `cancelled` — called off before arrival. Releases the room's dates.
- `no_show` — the guest never arrived. Releases the room's dates.

Only `reserved` and `checked_in` bookings hold a room's dates.

**Check-in**:
`reserved → checked_in`. Requires the room to be `available`; the room becomes
`occupied` in the same transaction.

**Check-out**:
`checked_in → checked_out`. The room becomes `cleaning` (or stays
`out_of_order`).

**Overlap**:
Two active (`reserved` or `checked_in`) bookings in the same room whose date
ranges intersect: `a.check_in < b.check_out && a.check_out > b.check_in`.
Back-to-back stays do not overlap. The API refuses overlaps with
`ROOM_UNAVAILABLE`.

**Availability**:
The active, non-`out_of_order` rooms with no overlapping active booking for a
requested date range — the choice offered when booking.

## Money & time

**Minor units**:
All money crosses the API as integer minor units (satang for THB); THB, USD,
EUR and GBP each have two decimals. The UI parses typed amounts with
`parseMoney` and renders them with `formatMoney`.

**Dates**:
`check_in_date` / `check_out_date` are plain calendar dates (`YYYY-MM-DD`),
not instants. Lifecycle timestamps (`booked_at`, `checked_in_at`,
`checked_out_at`, `cancelled_at`) are UTC instants.

## Archived records

**Archive / restore**:
The only retirement mechanism. Archived rooms and room types stay in lists
with `include_archived=true`, cannot be booked or changed, cannot collide with
active names/numbers, and can be restored. A room with an occupied status or
active bookings, and a room type with active rooms, cannot be archived.
