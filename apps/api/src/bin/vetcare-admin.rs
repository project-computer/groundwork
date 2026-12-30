use std::{env, process::ExitCode};

use sqlx::postgres::PgPoolOptions;
use uuid::Uuid;
use vetcare_api::admin;

const USAGE: &str = "Usage:
  vetcare-admin migrate
  vetcare-admin create-clinic <name>
  vetcare-admin rotate-enrolment-token <clinic-id>
  vetcare-admin list-devices <clinic-id>
  vetcare-admin sweep-pending-media [older-than-hours]";

#[tokio::main]
async fn main() -> ExitCode {
    dotenvy::dotenv().ok();
    // nosemgrep: rust.lang.security.args-os.args-os -- operator CLI input, never used for a security decision
    let args: Vec<String> = match env::args_os()
        .skip(1)
        .map(|arg| arg.into_string())
        .collect()
    {
        Ok(args) => args,
        Err(_) => {
            eprintln!("error: arguments must be valid UTF-8");
            return ExitCode::FAILURE;
        }
    };
    match run(&args).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("error: {message}");
            ExitCode::FAILURE
        }
    }
}

async fn run(args: &[String]) -> Result<(), String> {
    let Some(command) = args.first().map(String::as_str) else {
        return Err(USAGE.to_owned());
    };

    let database_url = env::var("DATABASE_URL")
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "DATABASE_URL must be set".to_owned())?;

    let pool = PgPoolOptions::new()
        .max_connections(3)
        .connect(&database_url)
        .await
        .map_err(|error| format!("cannot connect to database: {error}"))?;

    match command {
        "migrate" => {
            require_len(args, 1, USAGE)?;
            admin::migrate(&pool)
                .await
                .map_err(|error| error.to_string())?;
            println!("migrations applied");
        }
        "create-clinic" => {
            require_len(args, 2, USAGE)?;
            let created = admin::create_clinic(&pool, &args[1])
                .await
                .map_err(|error| error.to_string())?;
            println!("clinic_id={}", created.clinic_id);
            println!("enrolment_token={}", created.enrolment_token);
            println!("Store the enrolment token now; it is not shown again.");
        }
        "rotate-enrolment-token" => {
            require_len(args, 2, USAGE)?;
            let clinic_id = parse_uuid(&args[1])?;
            let token = admin::rotate_enrolment_token(&pool, clinic_id)
                .await
                .map_err(|error| error.to_string())?;
            println!("enrolment_token={token}");
            println!("The previous enrolment token no longer works.");
        }
        "list-devices" => {
            require_len(args, 2, USAGE)?;
            let clinic_id = parse_uuid(&args[1])?;
            let devices = admin::list_devices(&pool, clinic_id)
                .await
                .map_err(|error| error.to_string())?;
            if devices.is_empty() {
                println!("no devices enrolled");
            }
            for device in devices {
                let revoked = device
                    .revoked_at
                    .map(|at| at.to_rfc3339())
                    .unwrap_or_else(|| "-".to_owned());
                println!(
                    "{}\t{}\tenrolled={}\tlast_seen={}\trevoked={}",
                    device.id,
                    device.name,
                    device.enrolled_at.to_rfc3339(),
                    device.last_seen_at.to_rfc3339(),
                    revoked
                );
            }
        }
        "sweep-pending-media" => {
            if args.len() > 2 {
                return Err(USAGE.to_owned());
            }
            let hours = match args.get(1) {
                Some(value) => value
                    .parse::<i64>()
                    .map_err(|_| "older-than-hours must be an integer".to_owned())?,
                None => 24,
            };
            let keys = admin::sweep_pending_media(&pool, hours)
                .await
                .map_err(|error| error.to_string())?;
            println!("removed {} pending attachment row(s)", keys.len());
            for key in keys {
                println!("{key}");
            }
        }
        other => return Err(format!("unknown command: {other}\n{USAGE}")),
    }
    Ok(())
}

fn require_len(args: &[String], expected: usize, usage: &str) -> Result<(), String> {
    if args.len() == expected {
        Ok(())
    } else {
        Err(usage.to_owned())
    }
}

fn parse_uuid(value: &str) -> Result<Uuid, String> {
    Uuid::parse_str(value).map_err(|_| format!("invalid uuid: {value}"))
}
