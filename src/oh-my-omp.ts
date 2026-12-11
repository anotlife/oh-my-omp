import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
	CUSTOM_TYPE,
	INACTIVE,
	POLICY_TYPE,
	detectUltrawork,
	isSubagentContext,
	parseCommand,
	restoreState,
	stripKeyword,
	type UltraworkState,
} from "./oh-my-omp/lib.ts";
import type { HookApi, HookContext, ModeResult } from "./oh-my-omp/types.ts";

const POLICY_PATH = fileURLToPath(new URL("./oh-my-omp/ultrawork.md", import.meta.url));

const FALLBACK_POLICY = `<ultrawork-mode>
**MANDATORY**: You MUST say "ULTRAWORK MODE ENABLED!" to the user as your first response when this mode activates. This is non-negotiable.

Plan before acting. Explore with scout/researcher subagents, resolve ambiguity, then write a precise plan with acceptance criteria and evidence. Delegate implementation in one task batch; verify every scenario on its real surface; run a reviewer gate before declaring done. Never deliver partial work, placeholders, or unverified claims.
</ultrawork-mode>`;

function loadPolicy(): string {
	try {
		return readFileSync(POLICY_PATH, "utf8");
	} catch {
		return FALLBACK_POLICY;
	}
}

export default function ultrawork(pi: HookApi) {
	const policy = loadPolicy();
	const debug = process.env.OH_MY_OMP_DEBUG === "1";
	const states = new Map<string, UltraworkState>();
	if (debug) console.error(`[oh-my-omp] loaded policy=${policy.length} path=${POLICY_PATH}`);

	function sessionId(ctx: HookContext): string {
		return ctx.sessionManager?.getSessionId?.() ?? "default";
	}

	function readState(ctx: HookContext): UltraworkState {
		const id = sessionId(ctx);
		const cached = states.get(id);
		if (cached) return cached;
		const restored = restoreState(ctx.sessionManager?.getEntries?.());
		if (restored.active || restored.enteredPlan) states.set(id, restored);
		return restored;
	}

	function saveState(ctx: HookContext, state: UltraworkState): void {
		states.set(sessionId(ctx), state);
		try {
			pi.appendEntry(CUSTOM_TYPE, state);
		} catch {
			// Persistence is best-effort; the in-memory state still drives this process.
		}
	}

	async function enterPlan(ctx: HookContext): Promise<ModeResult & { entered: boolean }> {
		const modes = ctx.sessionModes;
		if (!modes?.set) {
			return { ok: false, entered: false, message: "Plan mode needs the interactive TUI; ultrawork policy still applies." };
		}
		if (modes.getState?.()?.plan?.status === "active") return { ok: true, entered: false };
		const result = await modes.set({ mode: "plan", action: "enter" });
		return { ...result, entered: result.ok === true };
	}

	async function activate(ctx: HookContext): Promise<void> {
		const current = readState(ctx);
		const liveActive = ctx.sessionModes?.getState?.()?.plan?.status === "active";
		const plan = liveActive ? { ok: true, entered: true } : await enterPlan(ctx);
		const enteredPlan = liveActive || plan.entered;
		saveState(ctx, { active: true, enteredPlan, injected: current.active ? current.injected : false });
		if (plan.message) ctx.ui?.notify?.(plan.message, "warning");
	}

	function claimInjection(ctx: HookContext): boolean {
		const state = readState(ctx);
		if (!state.active || state.injected) return false;
		saveState(ctx, { ...state, injected: true });
		return true;
	}

	pi.registerCommand("ulw", {
		description: "Ultrawork mode: plan-first orchestration (on|off|status|run <task>)",
		handler: async (args, ctx) => {
			if (debug) console.error(`[oh-my-omp] command args=${JSON.stringify(args)}`);
			const command = parseCommand(args);

			if (command.kind === "status") {
				const state = readState(ctx);
				const modes = ctx.sessionModes?.getState?.();
				ctx.ui?.notify?.(
					`ultrawork=${state.active ? "on" : "off"} plan=${modes?.plan?.status ?? "n/a"} goal=${modes?.goal?.status ?? "n/a"} loop=${modes?.loop?.status ?? "n/a"}`,
					"info",
				);
				return;
			}

			if (command.kind === "off") {
				const state = readState(ctx);
				const livePlan = ctx.sessionModes?.getState?.()?.plan?.status === "active";
				if (state.active && livePlan && ctx.sessionModes?.set) {
					await ctx.sessionModes.set({ mode: "plan", action: "exit" });
				}
				saveState(ctx, { active: false, enteredPlan: false, injected: false });
				ctx.ui?.notify?.("ultrawork off", "info");
				return;
			}

			await activate(ctx);
			if (command.kind === "run") await pi.sendUserMessage(command.task);
		},
	});

	pi.on("input", async (event, ctx) => {
		if (isSubagentContext(ctx)) return;
		if (!detectUltrawork(event.text)) return;
		await activate(ctx);
		const task = stripKeyword(event.text);
		return { text: task || "Begin ultrawork planning for the current request." };
	});

	// `input` covers the TUI; print/RPC sessions only see the assembled prompt.
	pi.on("before_agent_start", async (event, ctx) => {
		if (debug) console.error(`[oh-my-omp] before_agent_start sub=${isSubagentContext(ctx)} hit=${detectUltrawork(event.prompt)} active=${readState(ctx).active} prompt=${JSON.stringify(event.prompt.slice(0, 60))}`);
		if (isSubagentContext(ctx)) return;
		const state = readState(ctx);
		if (!state.active) {
			if (!detectUltrawork(event.prompt)) return;
			await activate(ctx);
		}
		const first = claimInjection(ctx);
		return {
			systemPrompt: [...event.systemPrompt, policy],
			...(first
				? {
						message: {
							customType: POLICY_TYPE,
							content: policy,
							display: false,
							attribution: "oh-my-omp",
							excludeFromContext: false,
						},
					}
				: {}),
		};
	});

	pi.on("session_start", async (_event, ctx) => {
		const restored = restoreState(ctx.sessionManager?.getEntries?.());
		states.set(sessionId(ctx), { ...restored, injected: false });
	});

	pi.on("mode_changed", async (event, ctx) => {
		const state = readState(ctx);
		if (!state.active) return;
		const live = event.state?.plan?.status === "active";
		if (state.enteredPlan !== live) saveState(ctx, { ...state, enteredPlan: live });
	});

	pi.on("session_compact", async (_event, ctx) => {
		const state = readState(ctx);
		if (state.active && state.injected) saveState(ctx, { ...state, injected: false });
	});

	pi.on("session_clear", async (_event, ctx) => {
		states.set(sessionId(ctx), { ...INACTIVE });
	});

	pi.on("session_shutdown", async (_event, ctx) => {
		states.delete(sessionId(ctx));
	});
}
