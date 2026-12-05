#!/usr/bin/env bash
set -euo pipefail

container=$(docker run -d -p 127.0.0.1::1034 "$1")
trap 'docker rm -fv "$container" >/dev/null' EXIT
url="http://$(docker port "$container" 1034/tcp)"
curl --fail --silent --show-error --retry 20 --retry-all-errors --retry-delay 1 --max-time 3 "$url/api/health" >/dev/null
curl -fsS "$url/" | grep 'id=q-app' >/dev/null
curl -fsS "$url/THIRD-PARTY-NOTICES.txt" | cmp - apps/web/public/THIRD-PARTY-NOTICES.txt
credentials=$(printf '{"username":"smoke","password":"%s"}' "$(openssl rand -hex 16)")
curl -fsS --json "$credentials" "$url/api/auth/bootstrap" >/dev/null
curl -fsS --json "$credentials" "$url/api/auth/login" >/dev/null
docker stop "$container" >/dev/null
test "$(docker inspect --format '{{.State.ExitCode}}' "$container")" = 0
