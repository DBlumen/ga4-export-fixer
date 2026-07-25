#!/usr/bin/env bash
#
# release-googleads.sh — cut a new Google Ads fork release for use in GCP Dataform.
#
# GCP Dataform installs packages from a .tar.gz URL (not git+ / npm). This helper:
#   1. commits any pending changes (with the message you pass),
#   2. creates the next v0.9.0-googleads.N tag (auto-incremented),
#   3. pushes the branch + tag to your fork remote,
#   4. prints the exact tarball URL to paste into your Dataform repo's package.json.
#
# A fresh tag per change sidesteps Dataform caching a stale branch tarball.
#
# Usage:
#   ./scripts/release-googleads.sh "commit message describing the change"
#   ./scripts/release-googleads.sh          # nothing to commit; just tag current HEAD
#
set -euo pipefail

REMOTE="fork"                 # the git remote pointing at your DBlumen repo
BRANCH="google-ads-support"   # the working branch
TAG_BASE="v0.9.0-googleads"   # tags become ${TAG_BASE}.1, .2, .3, ...

cd "$(git rev-parse --show-toplevel)"

# 1. sanity checks: correct branch and a valid remote
current="$(git rev-parse --abbrev-ref HEAD)"
if [ "$current" != "$BRANCH" ]; then
  echo "✗ On branch '$current', expected '$BRANCH'. Run: git checkout $BRANCH" >&2
  exit 1
fi
if ! git remote get-url "$REMOTE" >/dev/null 2>&1; then
  echo "✗ Remote '$REMOTE' not found. Add it: git remote add $REMOTE <your repo git url>" >&2
  exit 1
fi

# 2. commit pending changes (modified + untracked, excluding gitignored files) if any
if [ -n "$(git status --porcelain)" ]; then
  msg="${1:-}"
  if [ -z "$msg" ]; then
    echo "✗ You have uncommitted changes but passed no commit message." >&2
    echo "  Usage: ./scripts/release-googleads.sh \"your commit message\"" >&2
    exit 1
  fi
  git add -A
  git commit -m "$msg"
  echo "✓ Committed pending changes."
else
  echo "• No pending changes — tagging current HEAD."
fi

# 3. compute the next tag number (highest existing N + 1)
last="$(git tag --list "${TAG_BASE}.*" | sed -E "s/.*\.([0-9]+)$/\1/" | sort -n | tail -1)"
next=$(( ${last:-0} + 1 ))
TAG="${TAG_BASE}.${next}"

# 4. tag + push branch and tag
git tag -a "$TAG" -m "Google Ads fork release $TAG"
git push "$REMOTE" "$BRANCH" "$TAG"
echo "✓ Pushed '$BRANCH' and tag '$TAG' to '$REMOTE'."

# 5. print the Dataform dependency URL (owner/repo derived from the remote)
slug="$(git remote get-url "$REMOTE" | sed -E 's#(git@github.com:|https://github.com/)##; s#\.git$##')"
URL="https://github.com/${slug}/archive/refs/tags/${TAG}.tar.gz"
echo
echo "Point your Dataform repo's package.json dependency at:"
echo "  \"ga4-export-fixer\": \"${URL}\""
echo
echo "Then run 'Install packages' in your Dataform workspace."
