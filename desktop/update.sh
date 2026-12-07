#!/usr/bin/env bash
# Update this PolyMod build to a release from GitHub, in place.
#
# The script works out which copy of the game it belongs to, picks the archive for this
# platform, downloads it, checks that it really is that archive, and swaps the game files in.
# Saved runs, accounts and settings live in the app's own per-user data folder, not here, so the
# update leaves them alone. There is nothing to answer: when it finishes, this folder holds the
# newer build.
#
#   ./update.sh                 the newest release
#   ./update.sh v0.6.3-7        that tag
#   POLYMOD_REPO=you/fork ./update.sh
#
# Close the game first: on Windows a running PolyTrack.exe cannot be replaced. Windows needs
# Git Bash (or another bash) to run this, since the system has no shell of its own for .sh.
set -euo pipefail

REPO=${POLYMOD_REPO:-kalacs8706/polytrack}
TAG=${POLYMOD_VERSION:-${1:-}}

SELF=${BASH_SOURCE[0]:-$0}
HERE=$(cd "$(dirname "$SELF")" && pwd)

say() { printf '%s\n' "$*"; }
die() { printf 'update.sh: %s\n' "$*" >&2; exit 1; }

case $TAG in
  -h|--help)
    say "usage: $(basename "$SELF") [tag]"
    say ""
    say "Updates this PolyMod build in place from https://github.com/$REPO/releases."
    say "Without a tag it takes the newest release; POLYMOD_REPO points it at another repo."
    exit 0 ;;
esac
case $TAG in
  ""|v*|V*) ;;
  [0-9]*) TAG="v$TAG" ;;
  *) die "unknown argument: $TAG (expected a tag such as v0.6.3-7)" ;;
esac

case $(uname -s 2>/dev/null || echo unknown) in
  MINGW*|MSYS*|CYGWIN*) platform=windows ;;
  *) if [ ! -f "$HERE/PolyTrack" ] && [ -f "$HERE/PolyTrack.exe" ]; then platform=windows; else platform=linux; fi ;;
esac
case $platform in
  windows) asset=PolyTrack-windows.zip;  tree=PolyTrack-win32-x64; exe=PolyTrack.exe ;;
  linux)   asset=PolyTrack-linux.tar.gz; tree=PolyTrack-linux-x64; exe=PolyTrack ;;
esac

[ -f "$HERE/$exe" ] || die "$HERE is not the game folder (no $exe); run update.sh from inside it"

tmp=$(mktemp -d "${TMPDIR:-/tmp}/polymod-update.XXXXXX" 2>/dev/null || mktemp -d)
trap 'rm -rf "$tmp"' EXIT
file="$tmp/$asset"

if [ -n "$TAG" ]; then
  url="https://github.com/$REPO/releases/download/$TAG/$asset"
else
  url="https://github.com/$REPO/releases/latest/download/$asset"
fi
say "downloading $asset for $platform"
say "  $url"
if command -v curl > /dev/null 2>&1; then
  curl -fL --retry 3 --retry-delay 2 --connect-timeout 20 -o "$file" "$url" || die "download failed; nothing was changed"
elif command -v wget > /dev/null 2>&1; then
  wget -q -O "$file" "$url" || die "download failed; nothing was changed"
else
  die "needs curl or wget to download the release"
fi
[ -s "$file" ] || die "the download was empty; nothing was changed"

mkdir -p "$tmp/unpacked"
case $platform in
  linux)
    tar -xzf "$file" -C "$tmp/unpacked" 2> /dev/null || die "the download is not a tar.gz; nothing was changed" ;;
  windows)
    if command -v unzip > /dev/null 2>&1; then
      unzip -q "$file" -d "$tmp/unpacked" > /dev/null 2>&1 || die "could not unpack the zip; nothing was changed"
    elif command -v bsdtar > /dev/null 2>&1; then
      bsdtar -xf "$file" -C "$tmp/unpacked" 2> /dev/null || die "could not unpack the zip; nothing was changed"
    elif command -v powershell.exe > /dev/null 2>&1; then
      powershell.exe -NoProfile -NonInteractive -Command \
        "Expand-Archive -LiteralPath '$(cygpath -w "$file")' -DestinationPath '$(cygpath -w "$tmp/unpacked")' -Force" \
        > /dev/null || die "could not unpack the zip; nothing was changed"
    else
      die "needs unzip, tar or PowerShell to unpack the zip"
    fi ;;
esac

new=""
if [ -f "$tmp/unpacked/$tree/$exe" ]; then
  new="$tmp/unpacked/$tree"
else
  for cand in "$tmp/unpacked"/*/; do
    cand=${cand%/}
    if [ -f "$cand/$exe" ]; then new=$cand; break; fi
  done
fi
[ -n "$new" ] || die "the download has no $tree/$exe; nothing was changed"

read_version() {
  if [ -f "$1/build-info.json" ]; then
    sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$1/build-info.json" | head -1
  fi
}
before=$(read_version "$HERE" || true)
after=$(read_version "$new" || true)

parent=$(dirname "$HERE")
name=$(basename "$HERE")
old="$parent/.$name.old.$$"
say "installing into $HERE"
mv "$HERE" "$old" 2> /dev/null || die "could not move $HERE aside (is the game still running?); nothing was changed"
if ! mv "$new" "$HERE" 2> /dev/null; then
  mv "$old" "$HERE" 2> /dev/null || true
  die "could not put the new build in place; the old one was put back"
fi
# The archive carries its own copy of this script, so a fixed updater ships with a later release.
if [ ! -f "$HERE/update.sh" ] && [ -f "$old/update.sh" ]; then
  cp -a "$old/update.sh" "$HERE/update.sh"
fi
chmod +x "$HERE/update.sh" 2> /dev/null || true
chmod +x "$HERE/$exe" 2> /dev/null || true
rm -rf "$old" 2> /dev/null || say "note: close the game and delete $old by hand"

say ""
if [ -n "$after" ] && [ -n "$before" ]; then
  say "updated $before -> $after; start the game again"
elif [ -n "$after" ]; then
  say "installed $after; start the game again"
else
  say "updated to the newest build; start the game again"
fi
