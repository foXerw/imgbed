#!/bin/sh
# Build the input directory from reviewed commits. No API tokens or npm install.
set -eu
cd "$(dirname "$0")"
if [ ! -f ../server/internal/api/web/admin/index.html ]; then
  echo "Run fetch.sh from an ImgBed checkout. The standalone bundle already includes its clients." >&2
  exit 1
fi
life=3029ad50f7c34ffda7394f6f83c75ccd531f4803
post=004d9e3e8f2e4164a2a5db4f8204b937e814b164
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
echo "Clients ready: LifeFolio $life / OnePost $post / local ImgBed"
