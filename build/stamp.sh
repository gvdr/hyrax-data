#!/bin/sh
# Writes the files for language models (llm.mjs), then stamps the release id on the site's files; run before every push.
set -e
node "$(dirname "$0")/llm.mjs" "$@"
exec node "$(dirname "$0")/stamp.mjs" "$@"
