# syntax=docker/dockerfile:1

# Builds both the API server and the operator CLI into one image.
FROM rust:1.101.0-bookworm AS build

WORKDIR /src

# Compile dependencies first so code-only changes reuse the cached layer.
COPY Cargo.toml Cargo.lock ./
COPY crates/api-common/Cargo.toml crates/api-common/Cargo.toml
COPY apps/api/Cargo.toml apps/api/Cargo.toml
COPY apps/hotel-api/Cargo.toml apps/hotel-api/Cargo.toml
RUN mkdir -p crates/api-common/src apps/api/src/bin apps/hotel-api/src \
    && echo '' > crates/api-common/src/lib.rs \
    && echo '' > apps/api/src/lib.rs \
    && echo 'fn main() {}' > apps/api/src/main.rs \
    && echo 'fn main() {}' > apps/api/src/bin/vetcare-admin.rs \
    && echo '' > apps/hotel-api/src/lib.rs \
    && echo 'fn main() {}' > apps/hotel-api/src/main.rs \
    && cargo build --release --locked -p vetcare-api --bins

COPY crates/api-common/src crates/api-common/src
COPY apps/api/src apps/api/src
COPY apps/api/migrations apps/api/migrations
RUN touch crates/api-common/src/lib.rs apps/api/src/lib.rs apps/api/src/main.rs \
        apps/api/src/bin/vetcare-admin.rs \
    && cargo build --release --locked -p vetcare-api --bins

FROM debian:bookworm-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --user-group --no-create-home --shell /usr/sbin/nologin vetcare

COPY --from=build /src/target/release/vetcare-api /usr/local/bin/vetcare-api
COPY --from=build /src/target/release/vetcare-admin /usr/local/bin/vetcare-admin

ENV RUST_LOG=info
USER vetcare
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8787/healthz || exit 1

CMD ["vetcare-api"]
