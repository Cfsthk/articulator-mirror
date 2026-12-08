#!/bin/zsh
# Double-click this file on a Mac. It serves only the sibling app/ directory.
set -u

mirror_directory="${0:A:h}"
cd -- "$mirror_directory" || exit 1

mirror_python=""
mirror_path_python="$(command -v python3 2>/dev/null || true)"
for mirror_candidate in "$mirror_path_python" /opt/homebrew/bin/python3 /usr/local/bin/python3 /usr/bin/python3; do
  [[ -n "$mirror_candidate" && -x "$mirror_candidate" ]] || continue
  # A bare Apple shim can trigger a developer-tools installation dialog.
  if [[ "$mirror_candidate" == /usr/bin/python3 ]] && ! /usr/bin/xcode-select -p >/dev/null 2>&1; then
    continue
  fi
  if "$mirror_candidate" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 9) else 1)' >/dev/null 2>&1; then
    mirror_python="$mirror_candidate"
    break
  fi
done

if [[ -z "$mirror_python" ]]; then
  print -r -- "Articulator Mirror needs Python 3.9 or newer to run its small local server."
  print -r -- "Python is not included in this package and may not be installed on your Mac."
  print -r -- "Install Python 3 from https://www.python.org/downloads/macos/ or ask your IT colleague."
  print -r -- "Then double-click this launcher again. No Python packages are required."
  print -r -- "See README.md for details."
  print -r -- ""
  read -r "mirror_reply?Press Return to close. "
  exit 1
fi

"$mirror_python" "$mirror_directory/server.py"
mirror_exit=$?
if [[ $mirror_exit -ne 0 ]]; then
  print -r -- ""
  print -r -- "The mirror could not start. Read the message above and README.md."
  read -r "mirror_reply?Press Return to close. "
fi
exit "$mirror_exit"
