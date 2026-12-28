#!/usr/bin/env bash
set -euo pipefail

# Use the same Callgrind and client headers on every runner without a system install.
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL --retry 2 --max-time 90 https://deb.debian.org/debian/pool/main/v/valgrind/valgrind_3.24.0-3_amd64.deb -o "$work/valgrind.deb"
echo "0359e30820ccee7ee5c8d4c951ca276e3978b18f157d71bd77981de05b344907  $work/valgrind.deb" | sha256sum -c -
dpkg-deb -x "$work/valgrind.deb" "$work"
export VALGRIND_LIB="$work/usr/libexec/valgrind"
export PATH="$work/usr/bin:$PATH"
export CALLGRIND_MARKER="$work/marker.node"
gcc -O2 -shared -fPIC -I"$(dirname "$(command -v node)")/../include/node" -I"$work/usr/include" \
  -o "$CALLGRIND_MARKER" lib/instructions/marker.c
node --version
valgrind --version
node bin/instructions.js
