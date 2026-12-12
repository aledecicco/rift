# Build from the repository root: docker build -f apps/server/Dockerfile .
FROM rust:1.100.1-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY . .
RUN cargo build --release --locked -p crit-server

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3t64 && rm -rf /var/lib/apt/lists/* \
    && useradd --system --home /data crit && mkdir /data && chown crit /data
COPY --from=build /src/target/release/crit-server /usr/local/bin/crit-server
USER crit
WORKDIR /data
ENV CRIT_BIND=0.0.0.0:8787 CRIT_DB=/data/crit.db
EXPOSE 8787
VOLUME /data
CMD ["crit-server"]
