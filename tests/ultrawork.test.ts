import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import ultrawork from "../src/oh-my-omp.ts";
import {
	CUSTOM_TYPE,
	POLICY_TYPE,
	detectUltrawork,
	parseCommand,
	restoreState,
	stripKeyword,
} from "../src/oh-my-omp/lib.ts";
import type { HookApi, HookContext, InputEvent, ModeRequest } from "../src/oh-my-omp/types.ts";

type Handler = (event: unknown, ctx: HookContext) => unknown;

class FakePi {
	commands = new Map<string, { description?: string; handler: (args: string, ctx: HookContext) => unknown }>();
	handlers = new Map<string, Handler[]>();
	entries: Array<{ type: string; data?: unknown }> = [];
	userMessages: string[] = [];

	registerCommand(name: string, definition: { description?: string; handler: (args: string, ctx: HookContext) => unknown }) {
		this.commands.set(name, definition);
	}

	on(event: string, handler: Handler) {
		const list = this.handlers.get(event) ?? [];
		list.push(handler);
		this.handlers.set(event, list);
	}

	appendEntry(type: string, data?: unknown) {
		this.entries.push({ type, data });
	}

	async sendUserMessage(content: string) {
		this.userMessages.push(content);
	}

	async emit(event: string, payload: unknown, ctx: HookContext) {
		const results = [];
		for (const handler of this.handlers.get(event) ?? []) results.push(await handler(payload, ctx));
		return results;
	}
}

function fakeContext(
	overrides: Partial<HookContext> = {},
	livePlan: "active" | "inactive" = "inactive",
): HookContext & { modeCalls: ModeRequest[]; setLivePlan: (next: "active" | "inactive") => void } {
	const modeCalls: ModeRequest[] = [];
	let plan: "active" | "inactive" = livePlan;
	const ctx = {
		agent: { kind: "main" },
		sessionManager: {
			getSessionId: () => "s1",
			getEntries: () => [],
		},
		sessionModes: {
			getState: () => ({ plan: { status: plan }, goal: { status: "inactive" as const }, loop: { status: "inactive" as const } }),
			set: async (request: ModeRequest) => {
				modeCalls.push(request);
				if (request.mode === "plan") plan = request.action === "enter" ? "active" : "inactive";
				return { ok: true };
			},
		},
		ui: { notify: () => {} },
		...overrides,
	};
	return Object.assign(ctx, { modeCalls, setLivePlan: (next: "active" | "inactive") => { plan = next; } });
}

describe("detector", () => {
	test("matches only a leading keyword", () => {
		expect(detectUltrawork("ultrawork fix the bug")).toBe(true);
		expect(detectUltrawork("ULW: ship it")).toBe(true);
		expect(detectUltrawork("  ulw fix it")).toBe(true);
		expect(detectUltrawork("please ulw this")).toBe(false);
		expect(detectUltrawork("这个 session 的 ultrawork 触发有问题")).toBe(false);
		expect(detectUltrawork("ultrawork-mode-reconcile-plan.md")).toBe(false);
	});

	test("ignores code, slash commands, and skill names", () => {
		expect(detectUltrawork("`ulw`")).toBe(false);
		expect(detectUltrawork("```\nulw\n```")).toBe(false);
		expect(detectUltrawork("/ulw on")).toBe(false);
		expect(detectUltrawork("ulw-plan")).toBe(false);
	});

	test("strips only the trigger", () => {
		expect(stripKeyword("ultrawork fix the bug")).toBe("fix the bug");
		expect(stripKeyword("ulw")).toBe("");
	});
});

describe("command parsing", () => {
	test("parses status by default", () => {
		expect(parseCommand("")).toEqual({ kind: "status" });
		expect(parseCommand("status")).toEqual({ kind: "status" });
	});

	test("parses on/off/run", () => {
		expect(parseCommand("on")).toEqual({ kind: "on" });
		expect(parseCommand("off")).toEqual({ kind: "off" });
		expect(parseCommand("run fix tests")).toEqual({ kind: "run", task: "fix tests" });
		expect(parseCommand("fix tests")).toEqual({ kind: "run", task: "fix tests" });
	});
});

describe("state restore", () => {
	test("uses the newest matching entry", () => {
		const entries = [
			{ type: "custom", customType: CUSTOM_TYPE, data: { active: true, enteredPlan: true, injected: true } },
			{ type: "message" },
			{ type: "custom", customType: CUSTOM_TYPE, data: { active: false, enteredPlan: false, injected: false } },
		];
		expect(restoreState(entries)).toEqual({ active: false, enteredPlan: false, injected: false });
	});

	test("defaults to inactive", () => {
		expect(restoreState(undefined)).toEqual({ active: false, enteredPlan: false, injected: false });
	});
});

describe("hook", () => {
	test("keyword activates plan mode, injects policy once, and strips the trigger", async () => {
		const pi = new FakePi();
		ultrawork(pi as unknown as HookApi);
		const ctx = fakeContext();

		const [result] = await pi.emit("input", { text: "ultrawork fix the bug" } satisfies InputEvent, ctx);
		expect(result).toEqual({ text: "fix the bug" });
		expect(ctx.modeCalls).toEqual([{ mode: "plan", action: "enter" }]);
		expect(pi.entries.at(-1)?.data).toEqual({ active: true, enteredPlan: true, injected: false });

		const [policy] = await pi.emit("before_agent_start", { prompt: "fix the bug", systemPrompt: [] }, ctx);
		expect(policy).toMatchObject({ message: { customType: POLICY_TYPE } });
		expect(policy).toMatchObject({
			systemPrompt: expect.arrayContaining([expect.stringContaining("ULTRAWORK MODE ENABLED")]),
		});
		expect(pi.entries.at(-1)?.data).toEqual({ active: true, enteredPlan: true, injected: true });

		await pi.emit("input", { text: "ulw fix it again" } satisfies InputEvent, ctx);
		const [duplicate] = await pi.emit("before_agent_start", { prompt: "fix it again", systemPrompt: [] }, ctx);
		expect(duplicate).toMatchObject({
			systemPrompt: expect.arrayContaining([expect.stringContaining("ULTRAWORK MODE ENABLED")]),
		});
		expect(duplicate).not.toHaveProperty("message");
	});

	test("activates from the assembled prompt in print mode", async () => {
		const pi = new FakePi();
		ultrawork(pi as unknown as HookApi);
		const ctx = fakeContext({ sessionModes: undefined });
		const [result] = await pi.emit(
			"before_agent_start",
			{ prompt: "ultrawork fix the bug", systemPrompt: [] },
			ctx,
		);
		expect(result).toMatchObject({ message: { customType: POLICY_TYPE } });
		expect(pi.entries.at(-1)?.data).toEqual({ active: true, enteredPlan: false, injected: true });
	});

	test("ignores subagents", async () => {
		const pi = new FakePi();
		ultrawork(pi as unknown as HookApi);
		const ctx = fakeContext({ agent: { kind: "sub" } });
		expect(await pi.emit("input", { text: "ultrawork fix" } satisfies InputEvent, ctx)).toEqual([undefined]);
		expect(ctx.modeCalls).toHaveLength(0);
	});

	test("status, off, and run commands", async () => {
		const pi = new FakePi();
		ultrawork(pi as unknown as HookApi);
		const ctx = fakeContext();
		const command = pi.commands.get("ulw");
		expect(command).toBeDefined();

		await command?.handler("on", ctx);
		expect(ctx.modeCalls).toEqual([{ mode: "plan", action: "enter" }]);

		await command?.handler("run fix tests", ctx);
		expect(pi.userMessages).toEqual(["fix tests"]);

		await command?.handler("off", ctx);
		expect(ctx.modeCalls.at(-1)).toEqual({ mode: "plan", action: "exit" });
	});

	test("re-enters plan when stored ownership is stale", async () => {
		const pi = new FakePi();
		ultrawork(pi as unknown as HookApi);
		const entries = [
			{ type: "custom", customType: CUSTOM_TYPE, data: { active: true, enteredPlan: true, injected: true } },
		];
		const ctx = fakeContext({ sessionManager: { getSessionId: () => "stale", getEntries: () => entries } });
		await pi.emit("session_start", {}, ctx);
		await pi.emit("input", { text: "ulw continue" } satisfies InputEvent, ctx);
		expect(ctx.modeCalls).toEqual([{ mode: "plan", action: "enter" }]);
		expect(pi.entries.at(-1)?.data).toMatchObject({ active: true, enteredPlan: true });
	});

	test("adopts an already-active plan and off exits it", async () => {
		const pi = new FakePi();
		ultrawork(pi as unknown as HookApi);
		const ctx = fakeContext({}, "active");
		await pi.emit("input", { text: "ulw fix it" } satisfies InputEvent, ctx);
		expect(ctx.modeCalls).toHaveLength(0);
		expect(pi.entries.at(-1)?.data).toMatchObject({ active: true, enteredPlan: true });
		await pi.commands.get("ulw")?.handler("off", ctx);
		expect(ctx.modeCalls).toEqual([{ mode: "plan", action: "exit" }]);
	});

	test("lazily restores entries when session_start never ran", async () => {
		const pi = new FakePi();
		ultrawork(pi as unknown as HookApi);
		const entries = [
			{ type: "custom", customType: CUSTOM_TYPE, data: { active: true, enteredPlan: true, injected: true } },
		];
		const notices: string[] = [];
		const ctx = fakeContext(
			{
				sessionManager: { getSessionId: () => "lazy", getEntries: () => entries },
				ui: { notify: (message) => notices.push(message) },
			},
			"active",
		);
		await pi.commands.get("ulw")?.handler("status", ctx);
		expect(notices.at(-1)).toContain("ultrawork=on");
		await pi.emit("input", { text: "ulw fix it" } satisfies InputEvent, ctx);
		expect(ctx.modeCalls).toHaveLength(0);
	});

	test("mode_changed clears plan ownership", async () => {
		const pi = new FakePi();
		ultrawork(pi as unknown as HookApi);
		const ctx = fakeContext();
		await pi.emit("input", { text: "ulw fix it" } satisfies InputEvent, ctx);
		expect(pi.entries.at(-1)?.data).toMatchObject({ enteredPlan: true });
		ctx.setLivePlan("inactive");
		await pi.emit("mode_changed", { type: "mode_changed", previous: {}, state: { plan: { status: "inactive" } } }, ctx);
		expect(pi.entries.at(-1)?.data).toMatchObject({ enteredPlan: false });
		await pi.emit("input", { text: "ulw fix it again" } satisfies InputEvent, ctx);
		expect(ctx.modeCalls).toHaveLength(2);
	});

	test("re-injects the policy message after compaction", async () => {
		const pi = new FakePi();
		ultrawork(pi as unknown as HookApi);
		const ctx = fakeContext();
		await pi.emit("input", { text: "ulw fix it" } satisfies InputEvent, ctx);
		const [first] = await pi.emit("before_agent_start", { prompt: "fix it", systemPrompt: [] }, ctx);
		expect(first).toMatchObject({ message: { customType: POLICY_TYPE } });
		await pi.emit("session_compact", {}, ctx);
		const [after] = await pi.emit("before_agent_start", { prompt: "fix it", systemPrompt: [] }, ctx);
		expect(after).toMatchObject({ message: { customType: POLICY_TYPE } });
	});

	test("session_start resets injected so the policy message is re-sent", async () => {
		const pi = new FakePi();
		ultrawork(pi as unknown as HookApi);
		const entries = [
			{ type: "custom", customType: CUSTOM_TYPE, data: { active: true, enteredPlan: true, injected: true } },
		];
		const ctx = fakeContext({ sessionManager: { getSessionId: () => "restart", getEntries: () => entries } });
		await pi.emit("session_start", {}, ctx);
		const [result] = await pi.emit("before_agent_start", { prompt: "next", systemPrompt: [] }, ctx);
		expect(result).toMatchObject({ message: { customType: POLICY_TYPE } });
	});

	test("restores active state from session entries", async () => {
		const pi = new FakePi();
		ultrawork(pi as unknown as HookApi);
		const entries = [
			{ type: "custom", customType: CUSTOM_TYPE, data: { active: true, enteredPlan: true, injected: true } },
		];
		const ctx = fakeContext({ sessionManager: { getSessionId: () => "s2", getEntries: () => entries } });
		await pi.emit("session_start", {}, ctx);
		await pi.commands.get("ulw")?.handler("status", ctx);
		expect(pi.entries).toHaveLength(0);
	});
});

describe("shipped prompt", () => {
	const prompt = readFileSync(new URL("../prompts/ultrawork.md", import.meta.url), "utf8");
	const planner = readFileSync(new URL("../agents/planner.md", import.meta.url), "utf8");

	test("keeps the omo banner and size", () => {
		expect(prompt).toContain("ULTRAWORK MODE ENABLED!");
		expect(prompt).toContain("<ultrawork-mode>");
		expect(prompt.length).toBeGreaterThan(20_000);
	});

	test("contains no omo-only tool syntax", () => {
		const forbidden = /\b(subagent_type|load_skills|run_in_background|task_id|category=|create_goal|get_goal|omowright|lsp_diagnostics|tmux)\b/;
		expect(prompt.match(forbidden)).toBeNull();
	});

	test("uses OMP delegation syntax", () => {
		expect(prompt).toContain('agent: "scout"');
		expect(prompt).toContain('agent: "planner"');
		expect(prompt).toContain("goal({ op: \"create\", objective })");
	});

	test("planner agent is read-only and discoverable", () => {
		expect(planner.startsWith("---\nname: planner\n")).toBe(true);
		expect(planner).toContain("tools: read, grep, glob, lsp, bash");
		expect(planner).toContain("You do not implement");
	});
});
