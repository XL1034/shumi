#!/usr/bin/env bash
set -euo pipefail

case "$GITHUB_EVENT_NAME/$GITHUB_REF" in
  pull_request/*) version="pr-${GITHUB_SHA:0:12}"; tags=() ;;
  push/refs/heads/ci) version=dev; tags=(dev) ;;
  push/refs/heads/main) version=edge; tags=(edge) ;;
  push/refs/tags/*)
    version=${GITHUB_REF#refs/tags/v}
    number='(0|[1-9][0-9]*)'
    if [[ ! $GITHUB_REF =~ ^refs/tags/v${number}\.${number}\.${number}(-rc\.${number})?$ ]]; then
      echo "Invalid release tag: $GITHUB_REF" >&2
      exit 1
    fi
    tags=("$version")
    if [[ $version != *-rc.* ]]; then tags+=(latest); fi ;;
  *) exit 1 ;;
esac
echo "version=$version" >> "$GITHUB_OUTPUT"
echo "tags=${tags[*]}" >> "$GITHUB_OUTPUT"
