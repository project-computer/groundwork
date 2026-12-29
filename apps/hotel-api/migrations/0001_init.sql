-- Hotel back-office schema: settings, room types, rooms, guests and bookings.
-- Applied once by `sqlx::migrate!` on API startup. Append-only from here on.

-- One hotel per database: the singleton row (id = 1) is seeded here.
CREATE TABLE hotel_settings (
    id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    name TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    currency TEXT NOT NULL DEFAULT 'THB' CHECK (char_length(currency) = 3),
    check_in_time TEXT NOT NULL DEFAULT '14:00' CHECK (check_in_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    check_out_time TEXT NOT NULL DEFAULT '12:00' CHECK (check_out_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO hotel_settings (id) VALUES (1);

-- Money is integer minor units (satang for THB); never a float.
CREATE TABLE room_types (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    capacity INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 20),
    base_rate INTEGER NOT NULL CHECK (base_rate >= 0),
    amenities TEXT[] NOT NULL DEFAULT '{}',
    archived_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- A name can be reused once the older room type is archived.
CREATE UNIQUE INDEX room_types_active_name_idx ON room_types (lower(name)) WHERE archived_at IS NULL;

CREATE TABLE rooms (
    id UUID PRIMARY KEY,
    room_type_id UUID NOT NULL REFERENCES room_types(id),
    number TEXT NOT NULL,
    floor INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'available'
        CHECK (status IN ('available', 'occupied', 'cleaning', 'out_of_order')),
    notes TEXT NOT NULL DEFAULT '',
    archived_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- A room number is unique among active rooms.
CREATE UNIQUE INDEX rooms_active_number_idx ON rooms (lower(number)) WHERE archived_at IS NULL;
CREATE INDEX rooms_room_type_idx ON rooms (room_type_id);

CREATE TABLE guests (
    id UUID PRIMARY KEY,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    nationality TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Lifecycle: reserved -> checked_in -> checked_out, with cancelled / no_show
-- exits from reserved. `occupied` on a room is owned by check-in/check-out.
CREATE TABLE bookings (
    id UUID PRIMARY KEY,
    room_id UUID NOT NULL REFERENCES rooms(id),
    guest_id UUID NOT NULL REFERENCES guests(id),
    status TEXT NOT NULL DEFAULT 'reserved'
        CHECK (status IN ('reserved', 'checked_in', 'checked_out', 'cancelled', 'no_show')),
    check_in_date DATE NOT NULL,
    check_out_date DATE NOT NULL,
    adults INTEGER NOT NULL DEFAULT 1 CHECK (adults >= 0),
    children INTEGER NOT NULL DEFAULT 0 CHECK (children >= 0),
    nightly_rate INTEGER NOT NULL CHECK (nightly_rate >= 0),
    notes TEXT NOT NULL DEFAULT '',
    booked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    checked_in_at TIMESTAMPTZ,
    checked_out_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (check_out_date > check_in_date),
    CHECK (adults + children > 0)
);

-- A room can only be occupied by one checked-in booking at a time.
CREATE UNIQUE INDEX bookings_one_checked_in_per_room_idx ON bookings (room_id) WHERE status = 'checked_in';
CREATE INDEX bookings_room_dates_idx ON bookings (room_id, check_in_date, check_out_date);
CREATE INDEX bookings_status_idx ON bookings (status);
CREATE INDEX bookings_guest_idx ON bookings (guest_id);
CREATE INDEX bookings_check_in_date_idx ON bookings (check_in_date);
