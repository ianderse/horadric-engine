#!/bin/sh
# Downloads only the mod's source/ tables (about 70 MB), not the 4 GB of art. Run again to update.
set -e
cd "$(dirname "$0")/.."
if [ -d data/.git ]; then git -C data pull --depth 1 --ff-only || { git -C data fetch --depth 1 origin && git -C data reset --hard FETCH_HEAD; }
else
  git clone --depth 1 --filter=blob:none --sparse https://github.com/D2R-Reimagined/d2r-reimagined-mod data
  git -C data sparse-checkout set source
fi
git -C data log -1 --format='Mod data at %h, %ad'
