set -euo pipefail
export SHA
SHA="$(node bin/backfill-counts.js plan)"
if [[ -z "$SHA" ]]; then echo "Already measured $DAY"; exit 0; fi
echo "Rebuilding $DAY at $SHA"
timeout 35m node bin/cli.js build --ref "$SHA"
dir="$(realpath "${RSPACK_DIR:-.rspack}")"
test "$(git -C "$dir" rev-parse HEAD)" = "$SHA"
stat -c "%s %n" "$dir/crates/node_binding/rspack.linux-x64-gnu.node"
mkdir -p node_modules/@rspack
ln -nsf "$dir/packages/rspack" node_modules/@rspack/core
ln -nsf "$dir/packages/rspack-cli" node_modules/@rspack/cli
bash bin/instructions.sh
for attempt in 1 2 3 4 5; do
  git -C .data fetch --depth=1 origin data
  git -C .data checkout --detach FETCH_HEAD
  node bin/backfill-counts.js publish
  if git -C .data diff --cached --quiet; then exit 0; fi
  git -C .data commit -m "Backfill build instructions for $DAY ($SHA)" -m "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"
  if git -C .data push origin HEAD:data; then exit 0; fi
done
exit 1
