#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
agent_dir="${AGENT_DIR:-$HOME/.omp/agent}"
hook_dir="$agent_dir/hooks/pre"
module_dir="$hook_dir/oh-my-omp"

mkdir -p "$module_dir" "$agent_dir/agents"

cp "$root/src/oh-my-omp.ts" "$hook_dir/oh-my-omp.ts"
cp "$root"/src/oh-my-omp/*.ts "$module_dir/"
cp "$root/prompts/ultrawork.md" "$module_dir/ultrawork.md"
cp "$root/agents/planner.md" "$agent_dir/agents/planner.md"

echo "installed oh-my-omp into $agent_dir"
echo "restart OMP, then run: /ulw status"
