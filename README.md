# oh-my-omp

Ultrawork mode for [oh-my-pi](https://github.com/can1357/oh-my-pi) (OMP).
It ports the ultrawork workflow from
[oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent) to OMP's
tools, plan/goal modes, and extension API.

Included:

- `/ulw on|off|status|run <task>`
- automatic entry into OMP plan mode (interactive TUI)
- session-persistent state across resume, branch, and compaction
- a 22 KB plan-first policy prompt adapted from omo's `default.md`
- a read-only `planner` subagent

Not included (no OMP primitive): omo category model chains, `load_skills`
per call, true team mode, and boulder multi-plan state.

## Install

```powershell
./install.ps1
```

or:

```bash
./install.sh
```

Then restart OMP and run `/ulw status`.

Manual install target:

```
~/.omp/agent/hooks/pre/oh-my-omp.ts
~/.omp/agent/hooks/pre/oh-my-omp/lib.ts
~/.omp/agent/hooks/pre/oh-my-omp/types.ts
~/.omp/agent/hooks/pre/oh-my-omp/ultrawork.md
~/.omp/agent/agents/planner.md
```

## Usage

| Input | Effect |
|---|---|
| `/ulw on` | Activates without a task |
| `/ulw run <task>` | Activates and sends the task |
| `/ulw status` | Shows ultrawork/plan/goal/loop state |
| `/ulw off` | Deactivates and exits the live plan mode |

Activation is command-only; prompt text is never scanned, so mentioning
"ultrawork" or "ulw" cannot activate anything. `/ulw` needs the interactive
TUI (print/RPC sessions have no command surface and stay inactive).

While active, the policy is appended to the system prompt on every request, so
compaction and restarts cannot silently drop it. A hidden custom message is
written once per process as the durable record. State is persisted as a
`custom` session entry (`oh-my-omp.ultrawork`) and restored lazily from session
history if the process starts before the entry is visible.

Plan mode is read-only by design. After the plan is approved, the policy asks
the agent to register/continue the goal with OMP's `goal` tool and execute in
waves.

## Requirements

- OMP with extension hooks (`hooks/pre/*.ts`)
- interactive TUI for automatic plan-mode entry; print/RPC sessions get the
  policy without the mode switch
- Bun for tests and typecheck (development only)

## Development

```bash
bun install
bun test
bun run typecheck
```

The prompt tests enforce the upstream banner, the OMP delegation syntax, and
the absence of omo-only tool tokens.

## License and attribution

Prompts are adapted from oh-my-openagent's ultrawork prompts, licensed under the
Sustainable Use License 1.0. See `LICENSE.md` and `NOTICE`.

This project is free of charge and non-commercial. It is not affiliated with or
endorsed by the oh-my-openagent authors.
