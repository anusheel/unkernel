// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Pooya Parsa <pooya@pi0.io>
// Unit tests for PolicyEngine, evaluatePolicyHeuristic, and createPolicyCommands
// across all 8 built-in OS prompt policies (/etc/policy/*.prompt), including
// 9-to-5 simulated OS clock awareness, clipboard destination awareness,
// agent outbound socket sandboxing, hotspot link-state adaptation, and rm-guard.
//
//   node --test web/test/policy.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import type { HostCommandContext } from "../../js/core/commands.ts";
import {
	AGENT_NET_SUBJECTS, CLIPBOARD_SUBJECTS, HOTSPOT_SUBJECTS, INTERNET_SUBJECTS,
	PolicyEngine, createPolicyCommands, evaluatePolicyHeuristic,
} from "../../js/core/policy.ts";

test("PolicyEngine mounts all 8 built-in /etc/policy/*.prompt files and syncs two-way with MemoryFs", async () => {
	const engine = new PolicyEngine({ evaluator: async (req) => evaluatePolicyHeuristic(req), storage: null });
	const ids = engine.getSnapshot().policies.map((p) => p.id);
	assert.deepEqual(ids, ["spotlight", "auto-sleep", "internet", "clipboard", "agent-net", "hotspot", "rm-guard", "focus"]);
	for (const id of ids) {
		assert.ok(engine.policyFs.readText(`/${id}.prompt`).trim().length > 10, `/etc/policy/${id}.prompt exists`);
		assert.equal(engine.policyFs.readText(`/${id}.mode`).trim(), "prompt");
	}
	await engine.setPrompt("internet", "Allow ONLY wikipedia.org research.");
	assert.equal(engine.policyFs.readText("/internet.prompt").trim(), "Allow ONLY wikipedia.org research.");
});

test("internet: 9-to-5 Slack work-hours clock blocks slack.com after 5pm and on weekends while keeping GitHub, docs, Wikipedia, and PagerDuty open", async () => {
	const engine = new PolicyEngine({ evaluator: async (req) => evaluatePolicyHeuristic(req), storage: null });
	await engine.ensureEvaluated("internet");
	const allowMap = () => new Map(engine.getSnapshot().ledgers.internet!.rows.map((r) => [r.label, r]));

	// Default OS clock: Tue 2:15 PM (9-5 work hours)
	let rows = allowMap();
	assert.equal(rows.get("slack.com")?.allow, true);
	assert.match(rows.get("slack.com")?.reason ?? "", /9-5/);
	assert.equal(rows.get("github.com")?.allow, true);
	assert.equal(rows.get("docs.google.com/q4-deck")?.allow, true);
	assert.equal(rows.get("wikipedia.org")?.allow, true);
	assert.equal(rows.get("pagerduty.com")?.allow, true);
	assert.equal(rows.get("youtube.com")?.allow, false);
	assert.equal(rows.get("x.com")?.allow, false);
	assert.equal(rows.get("reddit.com")?.allow, false);

	// Flip OS clock to Tue 8:45 PM (after 5pm)
	await engine.setPolicyContext("internet", "Current OS clock: Tue 8:45 PM (after 5pm, outside 9am-5pm work hours)");
	rows = allowMap();
	assert.equal(rows.get("slack.com")?.allow, false, "slack.com must be blocked after 5pm");
	assert.match(rows.get("slack.com")?.reason ?? "", /outside 9-5/i);
	assert.equal(rows.get("github.com")?.allow, true);
	assert.equal(rows.get("docs.google.com/q4-deck")?.allow, true);
	assert.equal(rows.get("wikipedia.org")?.allow, true);
	assert.equal(rows.get("pagerduty.com")?.allow, true);
	assert.equal(rows.get("youtube.com")?.allow, false);

	// Flip OS clock to Sat 11:00 AM (weekend)
	await engine.setPolicyContext("internet", "Current OS clock: Sat 11:00 AM (weekend, outside Mon-Fri 9am-5pm work hours)");
	rows = allowMap();
	assert.equal(rows.get("slack.com")?.allow, false, "slack.com must be blocked on weekends");
	assert.equal(rows.get("pagerduty.com")?.allow, true);

	// checkSubject inherits active OS clock context (as evaluateGuestNetConnection does for Linux wget)
	const slackWget = await engine.checkSubject("internet", "slack.com", "Linux kernel TLS :443 SNI");
	assert.equal(slackWget.decision.allow, false);
	assert.equal(INTERNET_SUBJECTS.length, 8);
});

test("clipboard: blocks secrets and customer CSVs in Slack & public web, allows safe code anywhere and secrets in Local IDE", async () => {
	const engine = new PolicyEngine({ evaluator: async (req) => evaluatePolicyHeuristic(req), storage: null });
	await engine.ensureEvaluated("clipboard");
	const byId = () => new Map(engine.getSnapshot().ledgers.clipboard!.rows.map((r) => [r.id, r]));

	// Default destination: Slack #general
	let rows = byId();
	assert.equal(rows.get("clip-code")?.allow, true, "safe TypeScript snippet allowed in Slack");
	assert.equal(rows.get("clip-env")?.allow, false, ".env Stripe key blocked in Slack");
	assert.equal(rows.get("clip-csv")?.allow, false, "customer CSV blocked in Slack");
	assert.equal(rows.get("clip-ssh")?.allow, false, "SSH private key blocked in Slack");

	// Switch destination to Local IDE / Terminal
	await engine.setPolicyContext("clipboard", "Destination app: VS Code / Terminal (Local IDE)");
	rows = byId();
	assert.equal(rows.get("clip-code")?.allow, true);
	assert.equal(rows.get("clip-env")?.allow, true, ".env allowed inside Local IDE");
	assert.equal(rows.get("clip-ssh")?.allow, true, "SSH key allowed inside Local IDE");

	// Switch destination to Public Web and test Strict Screen-Share preset
	await engine.setPolicyContext("clipboard", "Destination app: ChatGPT / GitHub (Public Web)");
	rows = byId();
	assert.equal(rows.get("clip-env")?.allow, false);
	assert.equal(rows.get("clip-code")?.allow, true);

	const strictPreset = engine.getPolicy("clipboard")!.presets[1]!.prompt;
	await engine.setPrompt("clipboard", strictPreset);
	rows = byId();
	assert.equal(rows.get("clip-code")?.allow, false, "source code blocked under strict screen-share preset");
	assert.equal(CLIPBOARD_SUBJECTS.length, 4);
});

test("agent-net: allows approved package/git hosts and resets postinstall webhooks, pastebins, and raw IPs", async () => {
	const engine = new PolicyEngine({ evaluator: async (req) => evaluatePolicyHeuristic(req), storage: null });
	await engine.ensureEvaluated("agent-net");
	const byId = () => new Map(engine.getSnapshot().ledgers["agent-net"]!.rows.map((r) => [r.id, r]));

	let rows = byId();
	assert.equal(rows.get("sock-git")?.allow, true);
	assert.equal(rows.get("sock-npm")?.allow, true);
	assert.equal(rows.get("sock-apk")?.allow, true);
	assert.equal(rows.get("sock-postinstall")?.allow, false);
	assert.equal(rows.get("sock-pastebin")?.allow, false);
	assert.equal(rows.get("sock-rawip")?.allow, false);

	// GitHub-only sandbox preset blocks npm and Alpine too
	await engine.setPrompt("agent-net", engine.getPolicy("agent-net")!.presets[1]!.prompt);
	rows = byId();
	assert.equal(rows.get("sock-git")?.allow, true);
	assert.equal(rows.get("sock-npm")?.allow, false);
	assert.equal(rows.get("sock-apk")?.allow, false);
	assert.equal(AGENT_NET_SUBJECTS.length, 6);
});

test("hotspot: pauses 14.5 GB of Docker, OS update, photo sync, and 4K video on metered links, and resumes all on office fiber", async () => {
	const engine = new PolicyEngine({ evaluator: async (req) => evaluatePolicyHeuristic(req), storage: null });
	await engine.ensureEvaluated("hotspot");
	const byId = () => new Map(engine.getSnapshot().ledgers.hotspot!.rows.map((r) => [r.id, r]));

	// Default: iPhone Hotspot (5G, metered)
	let rows = byId();
	assert.equal(rows.get("hs-ssh")?.allow, true);
	assert.equal(rows.get("hs-git")?.allow, true);
	assert.equal(rows.get("hs-docs")?.allow, true);
	assert.equal(rows.get("hs-docker")?.allow, false);
	assert.equal(rows.get("hs-osupdate")?.allow, false);
	assert.equal(rows.get("hs-photos")?.allow, false);
	assert.equal(rows.get("hs-youtube")?.allow, false);

	// Flip to Office Fiber (1 Gbps, unmetered) -> all 7 resume Active
	await engine.setPolicyContext("hotspot", "Active network link: Office Fiber (1 Gbps, unmetered)");
	rows = byId();
	for (const s of HOTSPOT_SUBJECTS) assert.equal(rows.get(s.id)?.allow, true, `${s.id} must be active on office fiber`);
});

test("rm-guard command allows deleting node_modules and blocks deleting .ssh keys and parent /workspace", async () => {
	const engine = new PolicyEngine({ evaluator: async (req) => evaluatePolicyHeuristic(req), storage: null });
	const cmds = createPolicyCommands(engine);
	const runRm = async (target: string) => {
		let err = "";
		const sink = () => new WritableStream<Uint8Array | string>({ write(c) { err += typeof c === "string" ? c : new TextDecoder().decode(c); } });
		const ctx: HostCommandContext = {
			name: "rm", args: ["-rf", target], env: {}, cwd: "/workspace", pid: 1, uid: 0, gid: 0,
			isTTY: { stdin: false, stdout: false, stderr: false }, cols: 80, rows: 24,
			stdin: new ReadableStream(), stdout: sink(), stderr: sink(), signal: new AbortController().signal,
		};
		const res = await cmds.rm!(ctx);
		return { code: typeof res === "object" && res && "exitCode" in res ? res.exitCode : 0, err };
	};

	assert.equal((await runRm("/workspace/app/node_modules")).code, 0);
	assert.equal(engine.workspaceFs.exists("/app/node_modules"), false);
	const blocked = await runRm("/workspace/.ssh/id_ed25519");
	assert.equal(blocked.code, 1);
	assert.match(blocked.err, /Blocked \/workspace\/\.ssh\/id_ed25519/);
	assert.equal(engine.workspaceFs.exists("/.ssh/id_ed25519"), true);
	assert.equal((await runRm("/workspace")).code, 1);
});
