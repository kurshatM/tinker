#!/usr/bin/env bash
# Builds the FP4 submission zip from a committed branch with `git archive` (so
# only tracked files go in: never .env, node_modules or build output) and checks it.
#   scripts/package-submission.sh [branch=fp4] [out=tinker-checker-fp4.zip]
# Exits non-zero if a required file is missing or anything looks like a secret.
set -euo pipefail

branch="${1:-fp4}"
out="${2:-tinker-checker-fp4.zip}"
root="$(git rev-parse --show-toplevel)"
cd "$root"

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "note: uncommitted changes are NOT included (git archive uses the committed $branch)"
fi

sha="$(git rev-parse --short "$branch")"
git archive --format=zip --prefix="tinker-checker-fp4/" -o "$out" "$branch"
echo "built $out from $branch @ $sha"

list="$(unzip -Z1 "$out")"
fail=0
need() { # need <description> <grep -E pattern>
  if grep -qE "$2" <<<"$list"; then echo "  ok      $1"; else echo "  MISSING $1"; fail=1; fi
}
echo "required contents:"
need "policy (fp2/policy.md)"              '^tinker-checker-fp4/fp2/policy\.md$'
need "corpus (fp2/corpus.jsonl)"           '^tinker-checker-fp4/fp2/corpus\.jsonl$'
need "golden set (fp2/golden.csv)"         '^tinker-checker-fp4/fp2/golden\.csv$'
need "README.md"                           '^tinker-checker-fp4/README\.md$'
need ".env.example"                        '^tinker-checker-fp4/\.env\.example$'
need "evaluation scripts (scripts/eval/)"  '^tinker-checker-fp4/packages/checker/scripts/eval/[^/]+\.ts$'
need "scoring script (score.ts)"           '^tinker-checker-fp4/packages/checker/scripts/eval/score\.ts$'
need "saved evaluation results"            '^tinker-checker-fp4/packages/checker/scripts/eval/results/.+'
need "FP3 saved run (docs/fp3/full-120.json)" '^tinker-checker-fp4/docs/fp3/full-120\.json$'

echo "must not contain:"
if grep -E '(^|/)\.env(\.[^e][^/]*)?$' <<<"$list" | grep -vE '\.env\.example$'; then
  echo "  FOUND   a .env file (above)"; fail=1
else echo "  ok      no .env files"; fi
if grep -E '/node_modules/|/\.output/|/dist/|/\.cache/' <<<"$list" | head -3 | grep -q .; then
  echo "  FOUND   build output or node_modules"; fail=1
else echo "  ok      no node_modules or build output"; fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
unzip -q "$out" -d "$tmp"
if grep -rIlE 'sk-ant-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----' "$tmp"; then
  echo "  FOUND   something that looks like a key (files above)"; fail=1
else echo "  ok      no API keys or private keys"; fi
if grep -rIhoE 'postgres(ql)?://[^:[:space:]/"'"'"']+:[^@[:space:]"'"'"']+@[^[:space:]"'"'"']+' "$tmp" \
  | grep -vE 'tinker:tinker@localhost|postgres:test@localhost|USER:PASSWORD@' | grep -q .; then
  echo "  FOUND   a database URL with a password that isn't a known placeholder"; fail=1
else echo "  ok      no real database passwords"; fi

echo "files: $(wc -l <<<"$list" | tr -d ' ')   size: $(du -h "$out" | cut -f1)"
if [ "$fail" -ne 0 ]; then echo "CHECK FAILED"; exit 1; fi
echo "CHECK PASSED"
