set -eu
mkdir -p output
gcc -O2 -Wall -o output/count probe/count.c
if output/count pmu node -e 'console.log("PMU smoke")'; then echo "PMU=yes" >> "$GITHUB_ENV"; fi
VG="$RUNNER_TEMP/ir-$GITHUB_RUN_ID"
mkdir -p "$VG"
if (cd "$VG" &&
  curl -fsSL --retry 2 --max-time 60 https://deb.debian.org/debian/pool/main/v/valgrind/valgrind_3.24.0-3_amd64.deb -o vg.deb &&
  echo "0359e30820ccee7ee5c8d4c951ca276e3978b18f157d71bd77981de05b344907  vg.deb" | sha256sum -c - &&
  dpkg-deb -x vg.deb . &&
  VALGRIND_LIB="$VG/usr/libexec/valgrind" "$VG/usr/bin/valgrind" --tool=callgrind /bin/true); then
  echo "VALGRIND_LIB=$VG/usr/libexec/valgrind" >> "$GITHUB_ENV"
  echo "VG_BIN=$VG/usr/bin/valgrind" >> "$GITHUB_ENV"
  vgflags="-DVG -I$VG/usr/include"
elif command -v valgrind && test -f /usr/include/valgrind/callgrind.h; then
  echo "VG_BIN=$(command -v valgrind)" >> "$GITHUB_ENV"
  vgflags=-DVG
fi
gcc -O2 -Wall -pthread -shared -fPIC -I"$(dirname "$(command -v node)")/../include/node" ${vgflags:-} -o output/mark.node probe/mark.c
sha256sum node_modules/.pnpm/@rspack+binding-linux-x64-gnu@*/node_modules/@rspack/binding-linux-x64-gnu/*.node
