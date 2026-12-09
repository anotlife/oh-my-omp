/** Shared, runtime-free logic for the oh-my-omp ultrawork hook. */

export const CUSTOM_TYPE = "oh-my-omp.ultrawork";
export const POLICY_TYPE = "oh-my-omp.ultrawork.policy";

/** Copied from omo `keyword-detector/constants.ts`; `ulw-plan` and `ulw-research` are skill names, not triggers. */
export const ULTRAWORK_PATTERN = /\b(?:ultrawork|ulw(?!-\w))\b/i;

const CODE_BLOCK_PATTERN = /```[\s\S]*?```/g;
const INLINE_CODE_PATTERN = /`[^`]+`/g;
const SLASH_COMMAND_PATTERN = /^\s*\/[a-zA-Z][\w-]*(?:\s|$)/;

export type UltraworkState = {
	active: boolean;
	enteredPlan: boolean;
	injected: boolean;
};

export type UltraworkCommand =
	| { kind: "status" }
	| { kind: "on" }
	| { kind: "off" }
	| { kind: "run"; task: string };

export type EntryLike = {
	type?: string;
	customType?: string;
	data?: unknown;
};

export const INACTIVE: UltraworkState = { active: false, enteredPlan: false, injected: false };

export function stripCode(text: string): string {
	return text.replace(CODE_BLOCK_PATTERN, "").replace(INLINE_CODE_PATTERN, "");
}

export function isSlashCommand(text: string): boolean {
	return SLASH_COMMAND_PATTERN.test(text);
}

/** True only for real prompt text, matching omo's detector exclusions. */
export function detectUltrawork(text: string): boolean {
	if (isSlashCommand(text)) return false;
	return ULTRAWORK_PATTERN.test(stripCode(text));
}

/** Remove the first keyword occurrence and trim the remaining task text. */
export function stripKeyword(text: string): string {
	return text.replace(ULTRAWORK_PATTERN, "").replace(/\s+/g, " ").trim();
}

export function parseCommand(raw: string): UltraworkCommand {
	const args = raw.trim();
	if (!args) return { kind: "status" };
	const [head, ...rest] = args.split(/\s+/);
	switch (head.toLowerCase()) {
		case "on":
		case "enable":
			return { kind: "on" };
		case "off":
		case "disable":
			return { kind: "off" };
		case "status":
		case "state":
			return { kind: "status" };
		case "run":
			return rest.length ? { kind: "run", task: rest.join(" ") } : { kind: "on" };
		default:
			return { kind: "run", task: args };
	}
}

function isState(value: unknown): value is UltraworkState {
	return (
		typeof value === "object" &&
		value !== null &&
		typeof (value as UltraworkState).active === "boolean" &&
		typeof (value as UltraworkState).enteredPlan === "boolean" &&
		(typeof (value as UltraworkState).injected === "boolean" ||
			(value as UltraworkState).injected === undefined)
	);
}

/** Scan persisted session entries newest-first and rebuild the hook state. */
export function restoreState(entries: readonly EntryLike[] | undefined): UltraworkState {
	if (!entries?.length) return { ...INACTIVE };
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if (entry?.type === "custom" && entry.customType === CUSTOM_TYPE && isState(entry.data)) {
			return {
				active: entry.data.active,
				enteredPlan: entry.data.enteredPlan,
				injected: entry.data.injected ?? entry.data.active,
			};
		}
	}
	return { ...INACTIVE };
}

export function isSubagentContext(ctx: unknown): boolean {
	const kind = (ctx as { agent?: { kind?: string } } | undefined)?.agent?.kind;
	return kind === "sub";
}
