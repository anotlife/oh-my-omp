/** Shared, runtime-free logic for the oh-my-omp ultrawork hook. */

export const CUSTOM_TYPE = "oh-my-omp.ultrawork";
export const POLICY_TYPE = "oh-my-omp.ultrawork.policy";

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
