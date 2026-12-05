#!/bin/bash
# kanban_db_backup.sh — cron shim for platform-ontology-curator profile scheduler
# canonical: ~/.hermes/bin/kanban_db_backup.py (<gap-id> / <card-id>)
exec python3 "$HOME/.hermes/bin/kanban_db_backup.py" "$@"
