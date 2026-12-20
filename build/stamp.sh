#!/bin/sh
# Stamps the release id on the site's files; run before every push (see stamp.mjs).
exec node "$(dirname "$0")/stamp.mjs" "$@"
