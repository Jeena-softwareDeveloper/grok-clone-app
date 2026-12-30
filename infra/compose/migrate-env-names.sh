#!/usr/bin/env bash
# compat-shim(after v0.30.0): settings used to be named RAKAZO_*. Rename them to JEENORA_* in a
# .env file so Docker Compose passes them on. A name that already exists in the new form is left
# alone, and the old file is kept beside it as <file>.before-jeenora.
# Usage: migrate-env-names.sh [path/to/.env]
set -euo pipefail

file="${1:-.env}"
[[ -f "$file" ]] || exit 0
grep -Eq '^[[:space:]]*(export[[:space:]]+)?RAKAZO_' "$file" || exit 0

temporary="$(mktemp "${file}.tmp.XXXXXX")"
trap 'rm -f -- "$temporary"' EXIT
awk '
  { lines[NR] = $0 }
  match($0, /^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*[[:space:]]*=/) {
    key = $0
    sub(/^[[:space:]]*(export[[:space:]]+)?/, "", key)
    sub(/[[:space:]]*=.*/, "", key)
    defined[key] = 1
  }
  END {
    for (i = 1; i <= NR; i++) {
      line = lines[i]
      if (match(line, /^[[:space:]]*(export[[:space:]]+)?RAKAZO_[A-Za-z0-9_]*/)) {
        key = substr(line, RSTART, RLENGTH)
        sub(/^[[:space:]]*(export[[:space:]]+)?/, "", key)
        renamed = "JEENORA_" substr(key, 8)
        if (renamed in defined) { print "# (old name, replaced by " renamed ") " line; continue }
        sub(/RAKAZO_/, "JEENORA_", line)
      }
      print line
    }
  }
' "$file" >"$temporary"

cp -p -- "$file" "${file}.before-jeenora"
chmod --reference="$file" "$temporary" 2>/dev/null || true
mv -- "$temporary" "$file"
trap - EXIT
echo "Renamed RAKAZO_* settings to JEENORA_* in ${file} (old copy: ${file}.before-jeenora)."
