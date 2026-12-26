#!/bin/sh
# Build the input directory from reviewed commits. No API tokens or npm install.
set -eu
cd "$(dirname "$0")"
if [ ! -f ../server/internal/api/web/admin/index.html ]; then
  echo "Run fetch.sh from a PicMoor checkout. The standalone bundle already includes its clients." >&2
  exit 1
fi
life=94e3d7be8f8a04bd84ac0246ae267696e56b2f71
post=350be2b3e9e9f3fa0d2804c98601a25fe500d3d4
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
git init -q "$stage/repo"
mkdir -p "$stage/life" "$stage/post"
get_client() {
  git -C "$stage/repo" fetch -q --depth=1 --no-tags "https://github.com/foXerw/$1.git" "$2"
  git -C "$stage/repo" show "$2:$3" > "$stage/$4/index.html"
  git -C "$stage/repo" show "$2:LICENSE" > "$stage/$4/LICENSE"
  grep -q SuiteAuth "$stage/$4/index.html"
}
get_client lifefolio "$life" index.html life
get_client onepost "$post" OnePost.html post
git -C "$stage/repo" show "$post:NOTICES.txt" > "$stage/post/NOTICES.txt"
mkdir -p clients/images
cp -R "$stage/life" "$stage/post" clients/
cp -R ../server/internal/api/web/admin/. clients/images/
cp ../LICENSE clients/images/LICENSE
echo "Clients ready: LifeFolio $life / OnePost $post / local PicMoor"
