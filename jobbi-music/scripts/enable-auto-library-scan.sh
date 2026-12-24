#!/bin/sh
# Run once on the NAS; never reads credentials or touches media/database files.
set -eu
container="${1:-navidrome}"
if ! docker inspect "$container" >/dev/null 2>&1; then
    echo "Cannot find Navidrome container: $container" >&2
    exit 1
fi
label() { docker inspect --format "{{ index .Config.Labels \"$1\" }}" "$container"; }
project=$(label com.docker.compose.project)
service=$(label com.docker.compose.service)
workdir=$(label com.docker.compose.project.working_dir)
files=$(label com.docker.compose.project.config_files)
case "$project:$service:$workdir:$files" in *'<no value>'*|::*|*::*) echo 'Navidrome must be managed by Docker Compose; enable its scanner in the existing deployment.' >&2; exit 1;; esac
[ -n "$project" ] && [ -n "$service" ] && [ -d "$workdir" ] && [ -n "$files" ] || exit 1
case "$service" in *[!a-zA-Z0-9_.-]*) echo 'Invalid service name' >&2; exit 1;; esac
cd "$workdir"
# Preserve the exact existing Compose project, including custom overlays.
oldIFS=$IFS
IFS=,
set -f
set -- docker compose -p "$project"
for file in $files; do
    [ -f "$file" ] || { echo "Missing compose configuration: $file" >&2; exit 1; }
    set -- "$@" -f "$file"
done
IFS=$oldIFS
set +f
# A dedicated overlay is idempotent and never replaces an existing user file.
# When using the normal default compose file, use the default override name so
# future ordinary docker compose commands retain the scanner settings.
override="$workdir/compose.jobbi-scan.yaml"
first=${files%%,*}
case "$first" in
  "$workdir/compose.yaml"|"$workdir/compose.yml")
    preferred="$workdir/compose.override.yaml"; alternative="$workdir/compose.override.yml";;
  "$workdir/docker-compose.yaml"|"$workdir/docker-compose.yml")
    preferred="$workdir/docker-compose.override.yml"; alternative="$workdir/docker-compose.override.yaml";;
  *) preferred=""; alternative="";;
esac
# Reuse our existing default overlay even when an old container label does
# not yet list it (e.g. an interrupted first run).
if [ -n "$preferred" ]; then
    if [ -f "$preferred" ] && grep -qx '# Jobbi Music automatic library scanning' "$preferred"; then
        override="$preferred"
    elif [ -f "$alternative" ] && grep -qx '# Jobbi Music automatic library scanning' "$alternative"; then
        override="$alternative"
    elif [ ! -e "$preferred" ] && [ ! -e "$alternative" ]; then
        override="$preferred"
    fi
fi
if [ -e "$override" ]; then
    grep -qx '# Jobbi Music automatic library scanning' "$override" || {
        echo "Refusing to replace an existing configuration: $override" >&2; exit 1;
    }
else
    (umask 022; set -C; cat > "$override" <<EOF
# Jobbi Music automatic library scanning
services:
  $service:
    environment:
      ND_SCANNER_ENABLED: "true"
      ND_SCANNER_WATCHERWAIT: "10s"
      ND_SCANNER_SCHEDULE: "@every 5m"
EOF
    )
fi
case ",$files," in *,"$override",*) ;; *) set -- "$@" -f "$override";; esac
"$@" config --quiet
# Recreate only Navidrome. Music volumes, DB, other services and passwords stay.
"$@" up -d --no-deps "$service"
echo "Automatic Navidrome scanning configured (10 second watcher, 5 minute fallback)."
echo "Keep $override included in future Compose updates."
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container" | grep '^ND_SCANNER_'
