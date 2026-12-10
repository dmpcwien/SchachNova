#!/usr/bin/env bash
# Installs the pinned official Fairy-Stockfish JavaScript rules bindings for local play.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
target="$root/app/src/main/assets/advanced-variants-engine"
version=0.7.10
source_commit=43b66c8abfebfcab893a3a4c349aa790d18df148
expected=o1FaxecGP4KWfSQbN6HYBYo0KeTpdJgCILFiaeoE1da3nGhBz80S1lA3z1ul+kG0lPjNQYP6gOdZcaNVP7LHlw==
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --retry 3 "https://registry.npmjs.org/ffish/-/ffish-$version.tgz" -o "$tmp/ffish.tgz"
actual="$(openssl dgst -sha512 -binary "$tmp/ffish.tgz" | openssl base64 -A)"
[[ "$actual" == "$expected" ]] || { echo 'Invalid ffish distribution checksum' >&2; exit 1; }
tar -xzf "$tmp/ffish.tgz" -C "$tmp" package/ffish.js package/ffish.wasm
curl -fsSL --retry 3 "https://raw.githubusercontent.com/fairy-stockfish/Fairy-Stockfish/$source_commit/Copying.txt" -o "$tmp/COPYING"
printf '%s  %s\n' '0b383d5a63da644f628d99c33976ea6487ed89aaa59f0b3257992deac1171e6b' "$tmp/COPYING" | sha256sum -c
mkdir -p "$target"
# Wrap the pinned classic Emscripten output without JavaScript eval; ship the
# unchanged upstream JS below as well for local/Node tests and GPL provenance.
node "$root/scripts/wrap-advanced-variants.cjs" "$tmp/package/ffish.js" "$target/ffish-browser.js"
cp "$tmp/package/ffish.wasm" "$target/"
cp "$tmp/package/ffish.js" "$target/"
cp "$tmp/COPYING" "$target/"
cat > "$target/SOURCE.txt" <<INFO
Fairy-Stockfish ffish $version · GPL-3.0
Corresponding source: https://github.com/fairy-stockfish/Fairy-Stockfish/archive/$source_commit.tar.gz
Unmodified upstream JS and WASM from https://registry.npmjs.org/ffish/-/ffish-$version.tgz
ffish-browser.js scopes the binding and replaces three runtime code factories with CSP-safe equivalent closures. The transformation source is scripts/wrap-advanced-variants.cjs.
See COPYING for the license.
INFO
