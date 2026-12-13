//! Spreadsheet/VetCare import (port of `shared/domain/import.ts` +
//! the store's `importRows` handler, ADR-0034 parity work): one row
//! becomes an Owner (matched by phone), a Patient, and — when the row
//! has a date and a note — one Visit. One audited transition per file.

use chrono::NaiveDate;
use serde_json::{Map, Value, json};

/// Free text from a clinic's spreadsheet → the domain species. Unknown
/// species are kept as `Other` rather than rejected.
pub fn normalize_species(raw: &str) -> &'static str {
    match raw.trim().to_lowercase().as_str() {
        "dog" | "canine" | "สุนัข" | "หมา" => "Dog",
        "cat" | "feline" | "แมว" => "Cat",
        "rabbit" | "กระต่าย" => "Rabbit",
        "bird" | "avian" | "นก" => "Bird",
        _ => "Other",
    }
}

/// Free text → the domain sex. Unknown values become `Unknown`.
pub fn normalize_sex(raw: &str) -> &'static str {
    match raw.trim().to_lowercase().as_str() {
        "m" | "male" | "ผู้" | "เพศผู้" => "Male",
        "f" | "female" | "เมีย" | "เพศเมีย" => "Female",
        "male (neutered)" | "neutered" => "Male (neutered)",
        "female (spayed)" | "spayed" => "Female (spayed)",
        _ => "Unknown",
    }
}

/// A date typed by a clinic: `YYYY-MM-DD`, `DD/MM/YYYY` (Thai convention)
/// with `/`, `.` or `-` separators, and Buddhist-era years (>2400 → −543).
/// Returns a UTC-midnight RFC 3339 timestamp, or `None` if not a real date.
pub fn normalize_date(raw: &str) -> Option<String> {
    let text = raw.trim();
    let parse_parts = |a: &str, b: &str, c: &str| -> Option<(i32, u32, u32)> {
        let (mut year, month, day) = (
            a.parse::<i32>().ok()?,
            b.parse::<u32>().ok()?,
            c.parse::<u32>().ok()?,
        );
        if year > 2400 {
            year -= 543;
        }
        if !(1900..=2999).contains(&year) || !(1..=12).contains(&month) || !(1..=31).contains(&day)
        {
            return None;
        }
        NaiveDate::from_ymd_opt(year, month, day)?;
        Some((year, month, day))
    };
    let iso_date = if let Some((y, m, d)) = split3(text, '-') {
        parse_parts(&y, &m, &d)
    } else {
        None
    };
    let parsed = iso_date.or_else(|| {
        for sep in ['/', '.', '-'] {
            if let Some((d, m, y)) = split3(text, sep)
                && let Some(value) = parse_parts(&y, &m, &d)
            {
                return Some(value);
            }
        }
        None
    })?;
    let (year, month, day) = parsed;
    Some(format!("{year:04}-{month:02}-{day:02}T00:00:00.000Z"))
}

fn split3(text: &str, sep: char) -> Option<(String, String, String)> {
    let mut parts = text.split(sep);
    let a = parts.next()?.to_string();
    let b = parts.next()?.to_string();
    let c = parts.next()?.to_string();
    if parts.next().is_some() {
        return None;
    }
    Some((a, b, c))
}

/// Minimal CSV reader matching the web importer's dialect: quoted fields
/// with `""` escapes, commas inside quotes, CRLF/LF, blank lines skipped.
fn parse_csv_records(text: &str) -> Vec<(usize, Vec<String>)> {
    let mut records: Vec<(usize, Vec<String>)> = Vec::new();
    let mut cells: Vec<String> = Vec::new();
    let mut cell = String::new();
    let mut quoted = false;
    let mut line = 1usize;
    let mut record_line = 1usize;
    let mut touched = false;
    let chars: Vec<char> = text.chars().collect();
    let mut index = 0;
    while index < chars.len() {
        let ch = chars[index];
        if quoted {
            if ch == '"' {
                if chars.get(index + 1) == Some(&'"') {
                    cell.push('"');
                    index += 1;
                } else {
                    quoted = false;
                }
            } else {
                if ch == '\n' {
                    line += 1;
                }
                cell.push(ch);
            }
            touched = true;
            index += 1;
            continue;
        }
        match ch {
            '"' => {
                quoted = true;
                touched = true;
            }
            ',' => {
                cells.push(std::mem::take(&mut cell));
                touched = true;
            }
            '\n' | '\r' => {
                if ch == '\r' && chars.get(index + 1) == Some(&'\n') {
                    index += 1;
                }
                cells.push(std::mem::take(&mut cell));
                if touched || cells.iter().any(|value| !value.trim().is_empty()) {
                    records.push((record_line, std::mem::take(&mut cells)));
                } else {
                    cells.clear();
                }
                touched = false;
                record_line = line + 1;
                line += 1;
            }
            _ => {
                cell.push(ch);
                touched = true;
            }
        }
        index += 1;
    }
    if touched || !cell.is_empty() || !cells.is_empty() {
        cells.push(cell);
        if cells.iter().any(|value| !value.trim().is_empty()) {
            records.push((record_line, cells));
        }
    }
    records
}

fn header_key(header: &str) -> &'static str {
    match header.trim().to_lowercase().as_str() {
        "ownername" | "owner_name" | "owner name" | "owner" | "เจ้าของ" => {
            "ownerName"
        }
        "ownerphone"
        | "owner_phone"
        | "owner phone"
        | "phone"
        | "tel"
        | "telephone"
        | "โทรศัพท์"
        | "เบอร์โทร" => "ownerPhone",
        "owneremail" | "owner_email" | "owner email" | "email" | "อีเมล" => "ownerEmail",
        "owneraddress" | "owner_address" | "owner address" | "address" | "ที่อยู่" => {
            "ownerAddress"
        }
        "patientname"
        | "patient_name"
        | "patient name"
        | "petname"
        | "pet name"
        | "animal name"
        | "animalname"
        | "ชื่อสัตว์"
        | "name" => "patientName",
        "species" | "ชนิด" => "species",
        "breed" | "สายพันธุ์" => "breed",
        "sex" | "gender" | "เพศ" => "sex",
        "birthdate" | "birth_date" | "date of birth" | "dob" | "วันเกิด" => {
            "birthDate"
        }
        "weightkg" | "weight_kg" | "weight" | "น้ำหนัก" => "weightKg",
        "microchip" | "ไมโครชิป" => "microchip",
        "visitat" | "visit_at" | "visit date" | "visitdate" | "วันที่รักษา" => {
            "visitAt"
        }
        "visitnote" | "visit_note" | "note" | "notes" | "chief complaint" | "cc" => "visitNote",
        _ => "",
    }
}

/// Parses CSV text into import rows (JSON objects keyed like `ImportRow`,
/// plus the 1-based `line`). The header row must name owner + patient.
pub fn parse_csv_rows(text: &str) -> crate::DomainResult<Vec<Value>> {
    let records = parse_csv_records(text);
    let mut iter = records.iter();
    let (_, headers) = iter
        .next()
        .ok_or_else(|| crate::DomainError::InvalidRequest("the file is empty".to_string()))?;
    let keys: Vec<&'static str> = headers.iter().map(|h| header_key(h)).collect();
    if !keys.contains(&"ownerName") || !keys.contains(&"patientName") {
        return Err(crate::DomainError::InvalidRequest(
            "the CSV needs ownerName and patientName columns".to_string(),
        ));
    }
    let mut rows = Vec::new();
    for (line, cells) in iter {
        let mut row = Map::new();
        row.insert("line".to_string(), json!(*line));
        for (key, cell) in keys.iter().zip(cells.iter()) {
            if !key.is_empty() {
                row.insert((*key).to_string(), json!(cell.trim()));
            }
        }
        rows.push(Value::Object(row));
    }
    Ok(rows)
}

fn field<'a>(row: &'a Value, key: &str) -> &'a str {
    row.get(key).and_then(Value::as_str).unwrap_or("")
}

/// Applies import rows to a clinic document in one audited transition,
/// returning `{document, report}` with the web importer's report shape.
pub fn apply_import_rows(
    document: &Value,
    rows: &[Value],
    year: i32,
    source: &str,
) -> crate::DomainResult<Value> {
    crate::validate_clinic_document(document).map_err(crate::DomainError::InvalidDocument)?;
    let mut doc = document.clone();
    let mut owners: Vec<Value> = doc["owners"].as_array().cloned().unwrap_or_default();
    let mut patients: Vec<Value> = doc["patients"].as_array().cloned().unwrap_or_default();
    let mut visits: Vec<Value> = doc["visits"].as_array().cloned().unwrap_or_default();
    let mut sequence = crate::max_mrn_sequence(
        patients
            .iter()
            .filter_map(|p| p.get("mrn").and_then(Value::as_str)),
        year,
    );
    let mut added_owners = 0;
    let mut added_patients = 0;
    let mut skipped_patients = 0;
    let mut added_visits = 0;
    let mut skipped_visits = 0;
    let mut skipped: Vec<Value> = Vec::new();

    for row in rows {
        let owner_name = field(row, "ownerName").trim();
        let phone = field(row, "ownerPhone").trim();
        let owner = owners.iter().find(|candidate| {
            if !phone.is_empty() {
                candidate.get("phone").and_then(Value::as_str) == Some(phone)
            } else {
                candidate
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_lowercase()
                    == owner_name.to_lowercase()
            }
        });
        let owner_id = match owner {
            Some(existing) => existing["id"].as_str().unwrap_or_default().to_string(),
            None => {
                let id = uuid::Uuid::new_v4().to_string();
                let mut created = json!({
                    "id": id,
                    "name": owner_name,
                    "phone": phone,
                    "version": 1,
                });
                if !field(row, "ownerEmail").is_empty() {
                    created["email"] = json!(field(row, "ownerEmail"));
                }
                if !field(row, "ownerAddress").is_empty() {
                    created["address"] = json!(field(row, "ownerAddress"));
                }
                owners.push(created);
                added_owners += 1;
                id
            }
        };
        let name = field(row, "patientName").trim();
        let microchip = field(row, "microchip").trim();
        let existing = patients.iter().find(|patient| {
            if !microchip.is_empty() {
                patient.get("microchip").and_then(Value::as_str) == Some(microchip)
            } else {
                patient.get("ownerId").and_then(Value::as_str) == Some(owner_id.as_str())
                    && patient
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_lowercase()
                        == name.to_lowercase()
            }
        });
        let patient_id = match existing {
            Some(found) => {
                skipped_patients += 1;
                found["id"].as_str().unwrap_or_default().to_string()
            }
            None => {
                let id = uuid::Uuid::new_v4().to_string();
                sequence += 1;
                let mut created = json!({
                    "id": id,
                    "ownerId": owner_id,
                    "mrn": crate::format_mrn(sequence, year),
                    "name": name,
                    "species": normalize_species(field(row, "species")),
                    "breed": field(row, "breed").trim(),
                    "sex": normalize_sex(field(row, "sex")),
                    "birthDate": normalize_date(field(row, "birthDate"))
                        .map(|iso| iso[..10].to_string())
                        .unwrap_or_default(),
                    "allergies": [],
                    "medicalAlerts": [],
                    "version": 1,
                });
                if !field(row, "weightKg").is_empty() {
                    created["weightKg"] = json!(field(row, "weightKg"));
                }
                if !microchip.is_empty() {
                    created["microchip"] = json!(microchip);
                }
                patients.push(created);
                added_patients += 1;
                id
            }
        };
        let note = field(row, "visitNote").trim();
        if !note.is_empty() {
            match normalize_date(field(row, "visitAt")) {
                Some(opened_at) => {
                    // Re-importing the identical row adds nothing: a visit
                    // for the same patient on the same date with the same
                    // chief complaint already exists (including visits
                    // added earlier in this same import).
                    let opened_date = opened_at.get(..10).unwrap_or(&opened_at);
                    let duplicate = visits.iter().any(|visit| {
                        visit.get("patientId").and_then(Value::as_str) == Some(patient_id.as_str())
                            && visit.get("openedAt").and_then(Value::as_str).is_some_and(
                                |existing| existing.get(..10).unwrap_or(existing) == opened_date,
                            )
                            && visit.get("cc").and_then(Value::as_str) == Some(note)
                    });
                    if duplicate {
                        skipped_visits += 1;
                    } else {
                        let mut visit = crate::blank_visit(
                            &uuid::Uuid::new_v4().to_string(),
                            &patient_id,
                            &opened_at,
                        );
                        visit["cc"] = json!(note);
                        visits.push(visit);
                        added_visits += 1;
                    }
                }
                None => {
                    let mut skipped_row = json!({ "reason": "visit.date_invalid" });
                    if let Some(line) = row.get("line") {
                        skipped_row["line"] = line.clone();
                    }
                    skipped.push(skipped_row);
                }
            }
        }
    }

    let clinic_id = doc["clinic"]["id"].as_str().unwrap_or_default().to_string();
    let mut audit = doc["audit"].as_array().cloned().unwrap_or_default();
    audit.insert(
        0,
        json!({
            "id": uuid::Uuid::new_v4().to_string(),
            "action": "clinic.import",
            "entityType": "clinic",
            "entityId": clinic_id,
            "summary": format!("Imported {added_patients} patients and {added_visits} visits from {source}."),
            "occurredAt": chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            "version": 1,
        }),
    );
    doc["owners"] = json!(owners);
    doc["patients"] = json!(patients);
    doc["visits"] = json!(visits);
    doc["audit"] = json!(audit);

    Ok(json!({
        "document": doc,
        "report": {
            "ownersAdded": added_owners,
            "patientsAdded": added_patients,
            "patientsSkipped": skipped_patients,
            "visitsAdded": added_visits,
            "visitsSkipped": skipped_visits,
            "recordsKept": 0,
            "skipped": skipped,
        },
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_thai_species_sex_and_buddhist_dates() {
        assert_eq!(normalize_species("สุนัข"), "Dog");
        assert_eq!(normalize_species("แมว"), "Cat");
        assert_eq!(normalize_species("iguana"), "Other");
        assert_eq!(normalize_sex("เพศผู้"), "Male");
        assert_eq!(normalize_sex("spayed"), "Female (spayed)");
        assert_eq!(normalize_sex("???"), "Unknown");
        assert_eq!(
            normalize_date("15/01/2569").as_deref(),
            Some("2026-01-15T00:00:00.000Z")
        );
        assert_eq!(
            normalize_date("2026-02-29"),
            None,
            "2026 is not a leap year"
        );
        assert_eq!(
            normalize_date("2024-02-29").as_deref(),
            Some("2024-02-29T00:00:00.000Z")
        );
        assert_eq!(normalize_date("not a date"), None);
        assert_eq!(normalize_date("2026-13-40"), None);
    }

    #[test]
    fn csv_parses_quoted_cells_and_headers() {
        let csv = "ownerName,ownerPhone,patientName,species\n\"Smith, Jane\",081,Mocha,dog\n";
        let rows = parse_csv_rows(csv).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["ownerName"], "Smith, Jane");
        assert_eq!(rows[0]["line"], 2);
    }

    #[test]
    fn import_matches_owners_dedupes_patients_and_adds_visits() {
        let mut document = crate::new_clinic_document("clinic-01", "Baan Sathorn", "Asia/Bangkok");
        document["clinic"]["setupComplete"] = json!(true);
        document["owners"] = json!([{
            "id": "o-1", "name": "Kanya", "phone": "081", "version": 1
        }]);
        document["patients"] = json!([{
            "id": "p-1", "ownerId": "o-1", "mrn": "PT-2026-0007", "name": "Mocha",
            "species": "Dog", "breed": "", "sex": "Male", "birthDate": "",
            "allergies": [], "medicalAlerts": [], "version": 1
        }]);
        let rows = vec![
            // Same owner by phone, same patient name → skipped patient.
            json!({ "line": 2, "ownerName": "Kanya T", "ownerPhone": "081", "patientName": "mocha" }),
            // New owner (Thai species), new patient, dated visit.
            json!({
                "line": 3, "ownerName": "Somchai", "ownerPhone": "082",
                "patientName": "Milo", "species": "แมว", "sex": "เมีย",
                "visitAt": "01/12/2026", "visitNote": "Vaccine booster",
            }),
            // New patient, visit note with an invalid date → skipped visit.
            json!({
                "line": 4, "ownerName": "Somchai", "ownerPhone": "082",
                "patientName": "Nori", "visitAt": "bogus", "visitNote": "Check-up",
            }),
        ];
        let result = apply_import_rows(&document, &rows, 2026, "clinic.csv").unwrap();
        let report = &result["report"];
        assert_eq!(report["ownersAdded"], 1);
        assert_eq!(report["patientsSkipped"], 1);
        assert_eq!(report["patientsAdded"], 2);
        assert_eq!(report["visitsAdded"], 1);
        assert_eq!(report["skipped"][0]["reason"], "visit.date_invalid");
        assert_eq!(report["skipped"][0]["line"], 4);
        let new_doc = &result["document"];
        assert_eq!(new_doc["patients"].as_array().unwrap().len(), 3);
        // MRN sequencing continued from the existing PT-2026-0007.
        let milo = new_doc["patients"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["name"] == "Milo")
            .unwrap();
        assert_eq!(milo["mrn"], "PT-2026-0008");
        assert_eq!(milo["species"], "Cat");
        assert_eq!(milo["sex"], "Female");
        let visit = &new_doc["visits"][0];
        assert_eq!(visit["cc"], "Vaccine booster");
        assert_eq!(visit["openedAt"], "2026-12-01T00:00:00.000Z");
        assert_eq!(new_doc["audit"][0]["action"], "clinic.import");
    }

    #[test]
    fn reimporting_the_identical_row_adds_no_visit() {
        let mut document = crate::new_clinic_document("clinic-01", "Baan Sathorn", "Asia/Bangkok");
        document["clinic"]["setupComplete"] = json!(true);
        let row = json!({
            "line": 2, "ownerName": "Kanya", "ownerPhone": "081",
            "patientName": "Mocha", "species": "Dog",
            "visitAt": "05/01/2026", "visitNote": "Check-up",
        });
        let first =
            apply_import_rows(&document, std::slice::from_ref(&row), 2026, "records.csv").unwrap();
        assert_eq!(first["report"]["visitsAdded"], 1);
        assert_eq!(first["report"]["visitsSkipped"], 0);
        assert_eq!(first["document"]["visits"].as_array().unwrap().len(), 1);
        // The identical row a second time: 0 patients, 0 visits, 1 skipped visit.
        let second = apply_import_rows(
            &first["document"],
            std::slice::from_ref(&row),
            2026,
            "records.csv",
        )
        .unwrap();
        assert_eq!(second["report"]["patientsAdded"], 0);
        assert_eq!(second["report"]["visitsAdded"], 0);
        assert_eq!(second["report"]["visitsSkipped"], 1);
        assert_eq!(second["document"]["visits"].as_array().unwrap().len(), 1);
        // A different note on the same date is a genuinely new visit.
        let changed = json!({
            "line": 2, "ownerName": "Kanya", "ownerPhone": "081",
            "patientName": "Mocha", "species": "Dog",
            "visitAt": "05/01/2026", "visitNote": "Recheck",
        });
        let third = apply_import_rows(
            &second["document"],
            std::slice::from_ref(&changed),
            2026,
            "records.csv",
        )
        .unwrap();
        assert_eq!(third["report"]["visitsAdded"], 1);
        assert_eq!(third["document"]["visits"].as_array().unwrap().len(), 2);
    }
}
