# Build from the repository root: docker build -f apps/server/Dockerfile .
FROM rust:1.100.1-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY . .
RUN cargo build --release --locked -p rift-server

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3t64 && rm -rf /var/lib/apt/lists/* \
    && useradd --system --home /data rift && mkdir /data && chown rift /data
COPY --from=build /src/target/release/rift-server /usr/local/bin/rift-server
USER rift
WORKDIR /data
ENV RIFT_BIND=0.0.0.0:8787 RIFT_DB=/data/rift.db
EXPOSE 8787
VOLUME /data
CMD ["rift-server"]
