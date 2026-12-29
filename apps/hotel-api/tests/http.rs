//! End-to-end API test against a real PostgreSQL database.
//!
//! Run with a disposable database:
//!   TEST_DATABASE_URL=postgres://hotel:hotel@localhost:5432/hotel_test cargo test -p groundwork-hotel-api
//!
//! It walks the whole back-office flow through the HTTP surface: settings,
//! room types, rooms, guests, bookings, check-in, check-out and the rules
//! that protect a room's occupancy and dates.

use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Method, Request, StatusCode, header},
};
use hotel_api::{AppState, app};
use serde_json::{Value, json};
use sqlx::postgres::PgPoolOptions;
use tower::ServiceExt;
use uuid::Uuid;

async fn send(
    target: &Router,
    method: Method,
    uri: &str,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    let request_body = match body {
        Some(value) => {
            builder = builder.header(header::CONTENT_TYPE, "application/json");
            Body::from(value.to_string())
        }
        None => Body::empty(),
    };
    let response = target
        .clone()
        .oneshot(builder.body(request_body).expect("request should build"))
        .await
        .expect("router should respond");
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("response body should be readable");
    let payload = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, payload)
}

async fn get(target: &Router, uri: &str) -> (StatusCode, Value) {
    send(target, Method::GET, uri, None).await
}

async fn post(target: &Router, uri: &str, body: Option<Value>) -> (StatusCode, Value) {
    send(target, Method::POST, uri, body).await
}

async fn put(target: &Router, uri: &str, body: Value) -> (StatusCode, Value) {
    send(target, Method::PUT, uri, Some(body)).await
}

fn expect_status(actual: (StatusCode, Value), expected: StatusCode, context: &str) -> Value {
    assert_eq!(
        actual.0, expected,
        "{context}: unexpected response {}",
        actual.1
    );
    actual.1
}

#[tokio::test]
async fn full_hotel_flow_over_real_postgres() {
    let database_url = std::env::var("TEST_DATABASE_URL").expect(
        "set TEST_DATABASE_URL to a disposable PostgreSQL database to run the hotel API integration test",
    );
    let pool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&database_url)
        .await
        .expect("test database should be reachable");
    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .expect("migrations should apply");

    // Start from an empty hotel so the test can assert exact contents.
    sqlx::query("TRUNCATE bookings, guests, rooms, room_types CASCADE")
        .execute(&pool)
        .await
        .expect("tables should be truncated");
    sqlx::query(
        "UPDATE hotel_settings
         SET name = '', address = '', phone = '', email = '', currency = 'THB',
             check_in_time = '14:00', check_out_time = '12:00', updated_at = NOW()
         WHERE id = 1",
    )
    .execute(&pool)
    .await
    .expect("settings should reset");

    let api = app(AppState {
        db: pool.clone(),
        cors_allowed_origins: Vec::new(),
    });

    // --- health and settings ---
    let health = expect_status(get(&api, "/health").await, StatusCode::OK, "health");
    assert_eq!(health["status"], "ok");

    let settings = expect_status(
        get(&api, "/v1/settings").await,
        StatusCode::OK,
        "read settings",
    );
    assert_eq!(settings["currency"], "THB");

    let invalid_settings = put(
        &api,
        "/v1/settings",
        json!({
            "name": "Baan Sukhumvit",
            "address": "1 Sukhumvit Rd",
            "phone": "021234567",
            "email": "stay@example.com",
            "currency": "baht",
            "check_in_time": "14:00",
            "check_out_time": "12:00"
        }),
    )
    .await;
    let error = expect_status(
        invalid_settings,
        StatusCode::UNPROCESSABLE_ENTITY,
        "bad currency",
    );
    assert_eq!(error["code"], "VALIDATION");

    let saved_settings = put(
        &api,
        "/v1/settings",
        json!({
            "name": "Baan Sukhumvit",
            "address": "1 Sukhumvit Rd",
            "phone": "021234567",
            "email": "stay@example.com",
            "currency": "thb",
            "check_in_time": "14:00",
            "check_out_time": "12:00"
        }),
    )
    .await;
    let saved_settings = expect_status(saved_settings, StatusCode::OK, "save settings");
    assert_eq!(saved_settings["name"], "Baan Sukhumvit");
    assert_eq!(
        saved_settings["currency"], "THB",
        "currency is normalised to upper case"
    );

    // --- room types ---
    let deluxe = expect_status(
        post(
            &api,
            "/v1/room-types",
            Some(json!({
                "name": "Deluxe",
                "description": "Garden wing",
                "capacity": 2,
                "base_rate": 150000,
                "amenities": ["Wi-Fi", "  ", "Breakfast"]
            })),
        )
        .await,
        StatusCode::OK,
        "create room type",
    );
    let deluxe_id = deluxe["id"].as_str().expect("room type id").to_owned();
    assert_eq!(deluxe["amenities"], json!(["Wi-Fi", "Breakfast"]));

    let duplicate_type = post(
        &api,
        "/v1/room-types",
        Some(json!({ "name": "deluxe", "capacity": 2, "base_rate": 100000 })),
    )
    .await;
    let error = expect_status(
        duplicate_type,
        StatusCode::CONFLICT,
        "duplicate room type name",
    );
    assert_eq!(error["code"], "DUPLICATE");

    let too_small = post(
        &api,
        "/v1/room-types",
        Some(json!({ "name": "Capsule", "capacity": 0, "base_rate": 50000 })),
    )
    .await;
    assert_eq!(too_small.0, StatusCode::UNPROCESSABLE_ENTITY);

    // --- rooms ---
    let room_101 = expect_status(
        post(
            &api,
            "/v1/rooms",
            Some(json!({ "room_type_id": deluxe_id, "number": "101", "floor": 1 })),
        )
        .await,
        StatusCode::OK,
        "create room 101",
    );
    let room_101_id = room_101["id"].as_str().expect("room id").to_owned();
    assert_eq!(room_101["status"], "available");
    assert_eq!(room_101["room_type_name"], "Deluxe");
    assert_eq!(room_101["current_guest_name"], Value::Null);

    let room_102 = expect_status(
        post(
            &api,
            "/v1/rooms",
            Some(json!({ "room_type_id": deluxe_id, "number": "102", "floor": 1 })),
        )
        .await,
        StatusCode::OK,
        "create room 102",
    );
    let room_102_id = room_102["id"].as_str().expect("room id").to_owned();

    let duplicate_room = post(
        &api,
        "/v1/rooms",
        Some(json!({ "room_type_id": deluxe_id, "number": "101", "floor": 2 })),
    )
    .await;
    let error = expect_status(
        duplicate_room,
        StatusCode::CONFLICT,
        "duplicate room number",
    );
    assert_eq!(error["code"], "DUPLICATE");

    // A room type with active rooms cannot be archived.
    let archive_busy_type = post(&api, &format!("/v1/room-types/{deluxe_id}/archive"), None).await;
    let error = expect_status(
        archive_busy_type,
        StatusCode::CONFLICT,
        "archive room type with rooms",
    );
    assert_eq!(error["code"], "CONFLICT");

    // --- guests ---
    let guest = expect_status(
        post(
            &api,
            "/v1/guests",
            Some(json!({ "full_name": "Somchai Jaidee", "phone": "0812345678" })),
        )
        .await,
        StatusCode::OK,
        "create guest",
    );
    let guest_id = guest["id"].as_str().expect("guest id").to_owned();

    let no_contact = post(
        &api,
        "/v1/guests",
        Some(json!({ "full_name": "No Contact" })),
    )
    .await;
    let error = expect_status(
        no_contact,
        StatusCode::UNPROCESSABLE_ENTITY,
        "guest without contact",
    );
    assert_eq!(error["code"], "VALIDATION");

    let searched = expect_status(
        get(&api, "/v1/guests?query=somchai").await,
        StatusCode::OK,
        "search guests",
    );
    assert_eq!(searched.as_array().expect("guest list").len(), 1);

    // --- bookings ---
    let booking = expect_status(
        post(
            &api,
            "/v1/bookings",
            Some(json!({
                "room_id": room_101_id,
                "guest_id": guest_id,
                "check_in_date": "2026-12-30",
                "check_out_date": "2027-01-02",
                "adults": 2,
                "children": 0,
                "notes": "Late arrival"
            })),
        )
        .await,
        StatusCode::OK,
        "create booking",
    );
    let booking_id = booking["id"].as_str().expect("booking id").to_owned();
    assert_eq!(booking["status"], "reserved");
    assert_eq!(booking["nights"], 3);
    assert_eq!(
        booking["nightly_rate"], 150000,
        "rate defaults to the room type base rate"
    );
    assert_eq!(booking["total_amount"], 450000);

    // Overlapping stay in the same room is refused.
    let overlap = post(
        &api,
        "/v1/bookings",
        Some(json!({
            "room_id": room_101_id,
            "guest_id": guest_id,
            "check_in_date": "2027-01-01",
            "check_out_date": "2027-01-03",
            "adults": 1,
            "children": 0
        })),
    )
    .await;
    let error = expect_status(overlap, StatusCode::CONFLICT, "overlapping booking");
    assert_eq!(error["code"], "ROOM_UNAVAILABLE");

    // A stay that starts the day the previous one checks out is allowed.
    let adjoining = expect_status(
        post(
            &api,
            "/v1/bookings",
            Some(json!({
                "room_id": room_101_id,
                "guest_id": guest_id,
                "check_in_date": "2026-12-28",
                "check_out_date": "2026-12-30",
                "adults": 1,
                "children": 0
            })),
        )
        .await,
        StatusCode::OK,
        "adjoining booking",
    );
    let adjoining_id = adjoining["id"].as_str().expect("booking id").to_owned();

    // Party larger than the room sleeps is refused.
    let too_many = post(
        &api,
        "/v1/bookings",
        Some(json!({
            "room_id": room_102_id,
            "guest_id": guest_id,
            "check_in_date": "2027-02-01",
            "check_out_date": "2027-02-03",
            "adults": 3,
            "children": 0
        })),
    )
    .await;
    let error = expect_status(too_many, StatusCode::UNPROCESSABLE_ENTITY, "over capacity");
    assert_eq!(error["code"], "VALIDATION");

    // Check-out before check-in is refused.
    let backwards = post(
        &api,
        "/v1/bookings",
        Some(json!({
            "room_id": room_102_id,
            "guest_id": guest_id,
            "check_in_date": "2027-02-03",
            "check_out_date": "2027-02-03",
            "adults": 1,
            "children": 0
        })),
    )
    .await;
    assert_eq!(backwards.0, StatusCode::UNPROCESSABLE_ENTITY);

    // A client-generated id makes a retried create idempotent.
    let retry_id = Uuid::new_v4().to_string();
    let retry_body = json!({
        "id": retry_id,
        "room_id": room_102_id,
        "guest_id": guest_id,
        "check_in_date": "2027-02-01",
        "check_out_date": "2027-02-03",
        "adults": 2,
        "children": 0
    });
    let first = expect_status(
        post(&api, "/v1/bookings", Some(retry_body.clone())).await,
        StatusCode::OK,
        "idempotent create",
    );
    let second = expect_status(
        post(&api, "/v1/bookings", Some(retry_body)).await,
        StatusCode::OK,
        "idempotent retry",
    );
    assert_eq!(first["id"], retry_id);
    assert_eq!(second["id"], retry_id);
    let retry_booking_id = retry_id.clone();

    // Editing a reserved stay recalculates its total, and moving it onto
    // another active booking's dates is refused.
    let edited = expect_status(
        put(
            &api,
            &format!("/v1/bookings/{adjoining_id}"),
            json!({
                "room_id": room_101_id,
                "guest_id": guest_id,
                "check_in_date": "2026-12-28",
                "check_out_date": "2026-12-30",
                "adults": 1,
                "children": 1,
                "nightly_rate": 140000,
                "notes": "Extra bed"
            }),
        )
        .await,
        StatusCode::OK,
        "edit reserved booking",
    );
    assert_eq!(edited["nightly_rate"], 140000);
    assert_eq!(edited["total_amount"], 280000);
    assert_eq!(edited["children"], 1);

    let moved_onto_overlap = put(
        &api,
        &format!("/v1/bookings/{adjoining_id}"),
        json!({
            "room_id": room_101_id,
            "guest_id": guest_id,
            "check_in_date": "2027-01-01",
            "check_out_date": "2027-01-03",
            "adults": 1,
            "children": 0,
            "nightly_rate": 150000,
            "notes": ""
        }),
    )
    .await;
    let error = expect_status(
        moved_onto_overlap,
        StatusCode::CONFLICT,
        "move onto overlap",
    );
    assert_eq!(error["code"], "ROOM_UNAVAILABLE");

    // Availability for 30 Dec - 2 Jan: room 101 is taken, room 102 is free.
    let available = expect_status(
        get(
            &api,
            "/v1/rooms/available?check_in=2026-12-30&check_out=2027-01-02",
        )
        .await,
        StatusCode::OK,
        "available rooms",
    );
    let available_ids: Vec<&str> = available
        .as_array()
        .expect("room list")
        .iter()
        .filter_map(|room| room["id"].as_str())
        .collect();
    assert_eq!(available_ids, vec![room_102_id.as_str()]);

    // --- check-in ---
    let checked_in = expect_status(
        post(&api, &format!("/v1/bookings/{booking_id}/check-in"), None).await,
        StatusCode::OK,
        "check in",
    );
    assert_eq!(checked_in["status"], "checked_in");
    assert!(checked_in["checked_in_at"].is_string());

    let occupied_room = expect_status(
        get(&api, &format!("/v1/rooms/{room_101_id}")).await,
        StatusCode::OK,
        "read occupied room",
    );
    assert_eq!(occupied_room["status"], "occupied");
    assert_eq!(occupied_room["current_guest_name"], "Somchai Jaidee");
    assert_eq!(occupied_room["current_check_out_date"], "2027-01-02");

    // Checking in twice is an invalid transition, not a crash.
    let again = post(&api, &format!("/v1/bookings/{booking_id}/check-in"), None).await;
    let error = expect_status(again, StatusCode::CONFLICT, "double check-in");
    assert_eq!(error["code"], "INVALID_TRANSITION");

    // Occupied is never set by hand.
    let manual_occupied = post(
        &api,
        &format!("/v1/rooms/{room_102_id}/status"),
        Some(json!({ "status": "occupied" })),
    )
    .await;
    let error = expect_status(manual_occupied, StatusCode::CONFLICT, "manual occupied");
    assert_eq!(error["code"], "INVALID_TRANSITION");

    // A checked-in booking cannot be edited, cancelled or marked no-show.
    let edit_checked_in = put(
        &api,
        &format!("/v1/bookings/{booking_id}"),
        json!({
            "room_id": room_101_id,
            "guest_id": guest_id,
            "check_in_date": "2026-12-30",
            "check_out_date": "2027-01-03",
            "adults": 2,
            "children": 0,
            "nightly_rate": 150000,
            "notes": ""
        }),
    )
    .await;
    let error = expect_status(
        edit_checked_in,
        StatusCode::CONFLICT,
        "edit checked-in booking",
    );
    assert_eq!(error["code"], "INVALID_TRANSITION");

    let cancel_checked_in = post(&api, &format!("/v1/bookings/{booking_id}/cancel"), None).await;
    let error = expect_status(
        cancel_checked_in,
        StatusCode::CONFLICT,
        "cancel checked-in booking",
    );
    assert_eq!(error["code"], "INVALID_TRANSITION");

    // An occupied room cannot be archived, and its status cannot be changed until check-out.
    let archive_occupied = post(&api, &format!("/v1/rooms/{room_101_id}/archive"), None).await;
    let error = expect_status(
        archive_occupied,
        StatusCode::CONFLICT,
        "archive occupied room",
    );
    assert_eq!(error["code"], "CONFLICT");

    let change_status_occupied = post(
        &api,
        &format!("/v1/rooms/{room_101_id}/status"),
        Some(json!({ "status": "cleaning" })),
    )
    .await;
    let error = expect_status(
        change_status_occupied,
        StatusCode::CONFLICT,
        "status of occupied room",
    );
    assert_eq!(error["code"], "INVALID_TRANSITION");

    // Check-in needs the room to be available: a room that is cleaning is refused.
    let cleaning = expect_status(
        post(
            &api,
            &format!("/v1/rooms/{room_102_id}/status"),
            Some(json!({ "status": "cleaning" })),
        )
        .await,
        StatusCode::OK,
        "mark room 102 cleaning",
    );
    assert_eq!(cleaning["status"], "cleaning");

    let check_in_unready = post(
        &api,
        &format!("/v1/bookings/{retry_booking_id}/check-in"),
        None,
    )
    .await;
    let error = expect_status(
        check_in_unready,
        StatusCode::CONFLICT,
        "check-in to cleaning room",
    );
    assert_eq!(error["code"], "INVALID_TRANSITION");
    assert!(
        error["message"]
            .as_str()
            .unwrap_or("")
            .contains("must be available"),
        "the refusal should say the room must be available: {error}"
    );

    // --- check-out ---
    let checked_out = expect_status(
        post(&api, &format!("/v1/bookings/{booking_id}/check-out"), None).await,
        StatusCode::OK,
        "check out",
    );
    assert_eq!(checked_out["status"], "checked_out");
    assert!(checked_out["checked_out_at"].is_string());

    let room_after_checkout = expect_status(
        get(&api, &format!("/v1/rooms/{room_101_id}")).await,
        StatusCode::OK,
        "read room after check-out",
    );
    assert_eq!(
        room_after_checkout["status"], "cleaning",
        "check-out hands the room to housekeeping"
    );
    assert_eq!(room_after_checkout["current_guest_name"], Value::Null);

    // Housekeeping marks it available again.
    let available_again = expect_status(
        post(
            &api,
            &format!("/v1/rooms/{room_101_id}/status"),
            Some(json!({ "status": "available" })),
        )
        .await,
        StatusCode::OK,
        "mark available",
    );
    assert_eq!(available_again["status"], "available");

    // A finished booking cannot be cancelled or checked out again.
    let cancel_finished = post(&api, &format!("/v1/bookings/{booking_id}/cancel"), None).await;
    let error = expect_status(
        cancel_finished,
        StatusCode::CONFLICT,
        "cancel checked-out booking",
    );
    assert_eq!(error["code"], "INVALID_TRANSITION");
    let check_out_again = post(&api, &format!("/v1/bookings/{booking_id}/check-out"), None).await;
    assert_eq!(check_out_again.0, StatusCode::CONFLICT);

    // --- cancel and no-show while reserved ---
    let cancelled = expect_status(
        post(&api, &format!("/v1/bookings/{adjoining_id}/cancel"), None).await,
        StatusCode::OK,
        "cancel reserved booking",
    );
    assert_eq!(cancelled["status"], "cancelled");
    assert!(cancelled["cancelled_at"].is_string());

    let no_show = expect_status(
        post(
            &api,
            &format!("/v1/bookings/{retry_booking_id}/no-show"),
            None,
        )
        .await,
        StatusCode::OK,
        "mark no-show",
    );
    assert_eq!(no_show["status"], "no_show");

    // The cancelled stay released its dates: they can be booked again.
    let rebooked = post(
        &api,
        "/v1/bookings",
        Some(json!({
            "room_id": room_101_id,
            "guest_id": guest_id,
            "check_in_date": "2026-12-28",
            "check_out_date": "2026-12-30",
            "adults": 1,
            "children": 0
        })),
    )
    .await;
    expect_status(rebooked, StatusCode::OK, "rebook released dates");

    // --- archive and restore a room ---
    let archived = expect_status(
        post(&api, &format!("/v1/rooms/{room_102_id}/archive"), None).await,
        StatusCode::OK,
        "archive free room",
    );
    assert!(archived["archived_at"].is_string());

    let active_rooms = expect_status(get(&api, "/v1/rooms").await, StatusCode::OK, "active rooms");
    let active_ids: Vec<&str> = active_rooms
        .as_array()
        .expect("room list")
        .iter()
        .filter_map(|room| room["id"].as_str())
        .collect();
    assert_eq!(active_ids, vec![room_101_id.as_str()]);

    let all_rooms = expect_status(
        get(&api, "/v1/rooms?include_archived=true").await,
        StatusCode::OK,
        "all rooms",
    );
    assert_eq!(all_rooms.as_array().expect("room list").len(), 2);

    let restored = expect_status(
        post(&api, &format!("/v1/rooms/{room_102_id}/restore"), None).await,
        StatusCode::OK,
        "restore room",
    );
    assert_eq!(restored["archived_at"], Value::Null);

    // A room type without active rooms can be archived and restored.
    let suite = expect_status(
        post(
            &api,
            "/v1/room-types",
            Some(json!({ "name": "Suite", "capacity": 4, "base_rate": 300000 })),
        )
        .await,
        StatusCode::OK,
        "create suite type",
    );
    let suite_id = suite["id"].as_str().expect("room type id").to_owned();
    let archived_type = expect_status(
        post(&api, &format!("/v1/room-types/{suite_id}/archive"), None).await,
        StatusCode::OK,
        "archive empty room type",
    );
    assert!(archived_type["archived_at"].is_string());
    let restored_type = expect_status(
        post(&api, &format!("/v1/room-types/{suite_id}/restore"), None).await,
        StatusCode::OK,
        "restore room type",
    );
    assert_eq!(restored_type["archived_at"], Value::Null);

    // --- listing, detail and export ---
    let checked_out_list = expect_status(
        get(&api, "/v1/bookings?status=checked_out").await,
        StatusCode::OK,
        "list checked-out bookings",
    );
    let checked_out_rows = checked_out_list.as_array().expect("booking list");
    assert_eq!(checked_out_rows.len(), 1);
    assert_eq!(checked_out_rows[0]["id"], booking_id);

    let by_guest = expect_status(
        get(&api, &format!("/v1/bookings?guest_id={guest_id}")).await,
        StatusCode::OK,
        "list guest bookings",
    );
    assert_eq!(by_guest.as_array().expect("booking list").len(), 4);

    let exported = expect_status(get(&api, "/v1/export").await, StatusCode::OK, "export");
    assert_eq!(exported["settings"]["name"], "Baan Sukhumvit");
    assert_eq!(
        exported["room_types"].as_array().expect("room types").len(),
        2
    );
    assert_eq!(exported["rooms"].as_array().expect("rooms").len(), 2);
    assert_eq!(exported["guests"].as_array().expect("guests").len(), 1);
    // Ordered by check-in date: the cancelled adjoining stay (28 Dec) comes first.
    assert_eq!(exported["bookings"].as_array().expect("bookings").len(), 4);
    assert_eq!(exported["bookings"][0]["status"], "cancelled");

    // --- envelopes for broken requests ---
    let malformed = api
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/v1/guests")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from("{"))
                .expect("request should build"),
        )
        .await
        .expect("router should respond");
    assert_eq!(malformed.status(), StatusCode::BAD_REQUEST);

    let missing = expect_status(
        get(&api, "/v1/nope").await,
        StatusCode::NOT_FOUND,
        "unknown route",
    );
    assert_eq!(missing["code"], "NOT_FOUND");

    let missing_room = expect_status(
        get(&api, &format!("/v1/rooms/{}", Uuid::new_v4())).await,
        StatusCode::NOT_FOUND,
        "unknown room",
    );
    assert_eq!(missing_room["code"], "NOT_FOUND");
}
