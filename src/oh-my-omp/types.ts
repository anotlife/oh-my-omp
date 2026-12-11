import type { EntryLike } from "./lib.ts";

export type ModeName = "plan" | "vibe" | "goal" | "loop";

export type ModeStatus = "inactive" | "active" | "paused";

export type ModeState = {
	plan?: { status: ModeStatus };
	vibe?: { status: ModeStatus };
	goal?: { status: ModeStatus };
	loop?: { status: ModeStatus };
	planFile?: string;
};

export type SessionModeState = {
	plan?: { status: ModeStatus; planFilePath?: string };
	vibe?: { status: ModeStatus };
	goal?: { status: ModeStatus; objective?: string; tokenBudget?: number };
	loop?: { status: ModeStatus };
};

export type ModeChangedEvent = {
	type: "mode_changed";
	previous: SessionModeState;
	state: SessionModeState;
};

export type ModeRequest =
	| { mode: "plan" | "vibe"; action: "enter" | "exit" }
	| { mode: "goal"; action: "enter"; objective: string; tokenBudget?: number }
	| { mode: "goal"; action: "pause" | "resume" | "drop" }
	| { mode: "loop"; action: "enter"; prompt?: string; limit?: number; condition?: string }
	| { mode: "loop"; action: "exit" };

export type ModeResult = { ok?: boolean; message?: string };

export interface SessionModes {
	getState?(): ModeState;
	set?(request: ModeRequest): ModeResult | Promise<ModeResult>;
}

export interface SessionManagerLike {
	getSessionId?(): string;
	getEntries?(): readonly EntryLike[];
}

export interface UiApi {
	notify?(message: string, level?: "info" | "warning" | "error" | string): void;
}

export interface HookContext {
	agent?: { kind?: string };
	sessionManager?: SessionManagerLike;
	sessionModes?: SessionModes;
	ui?: UiApi;
}

export type InputEvent = { text: string };

export type BeforeAgentStartEvent = { prompt: string; systemPrompt: string[] };

export type CustomMessage = {
	customType: string;
	content: string;
	display: boolean;
	attribution?: string;
	excludeFromContext?: boolean;
};

export type CommandResult = Promise<void> | void;
export type InputResult = { text: string } | undefined;
export type BeforeAgentStartResult = { message?: CustomMessage; systemPrompt?: string[] } | undefined;

export interface HookApi {
	registerCommand(
		name: string,
		definition: { description?: string; handler: (args: string, ctx: HookContext) => CommandResult },
	): void;
	on(event: "input", handler: (event: InputEvent, ctx: HookContext) => Promise<InputResult> | InputResult): void;
	on(
		event: "before_agent_start",
		handler: (
			event: BeforeAgentStartEvent,
			ctx: HookContext,
		) => Promise<BeforeAgentStartResult> | BeforeAgentStartResult,
	): void;
	on(
		event: "session_start" | "session_clear" | "session_shutdown",
		handler: (event: unknown, ctx: HookContext) => CommandResult,
	): void;
	on(event: "mode_changed", handler: (event: ModeChangedEvent, ctx: HookContext) => CommandResult): void;
	on(event: "session_compact", handler: (event: unknown, ctx: HookContext) => CommandResult): void;
	appendEntry(type: string, data?: unknown): void;
	sendUserMessage(content: string, options?: unknown): Promise<void>;
}
