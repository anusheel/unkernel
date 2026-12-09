// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Pooya Parsa <pooya@pi0.io>
// Page-side controller and React hooks for Prompt-as-an-OS-Setting:
// singleton PolicyEngine, Spotlight modal state, Auto-Sleep /proc + TCP monitor,
// Focus & 9-5 Internet simulated OS clock + mini-browser + kernel TLS SNI hook,
// Clipboard destination context, Hotspot link context, guarded rm runner, and VFS preview.

import { useSyncExternalStore } from "react";
import { createStore } from "./core/index.ts";
import { KW } from "./kw.ts";
import { parseTcp } from "./ports.ts";
import {
	AGENT_NET_SUBJECTS, CLIPBOARD_SUBJECTS, HOTSPOT_SUBJECTS, INTERNET_SUBJECTS,
	PolicyEngine, createPolicyCommands, resolveGuestPath, sanitizePolicySlug,
	type HostCommandContext, type MemoryFs, type NetPolicyInfo, type PolicyEngineSnapshot, type PolicySetting,
} from "./sdk.ts";

export { AGENT_NET_SUBJECTS, CLIPBOARD_SUBJECTS, HOTSPOT_SUBJECTS };
export const FOCUS_INTERNET_SITES = INTERNET_SUBJECTS;

export type SimClockId = "work" | "after-hours" | "weekend";
export const SIM_CLOCK_OPTIONS: ReadonlyArray<{ id: SimClockId; label: string; context: string }> = [
	{ id: "work", label: "Tue 2:15 PM (9-5)", context: "Current OS clock: Tue 2:15 PM (Mon-Fri 9am-5pm work hours)" },
	{ id: "after-hours", label: "Tue 8:45 PM (after hours)", context: "Current OS clock: Tue 8:45 PM (after 5pm, outside 9am-5pm work hours)" },
	{ id: "weekend", label: "Sat 11:00 AM (weekend)", context: "Current OS clock: Sat 11:00 AM (weekend, outside Mon-Fri 9am-5pm work hours)" },
];

export type ClipboardDestId = "ide" | "slack" | "web";
export const CLIPBOARD_DEST_OPTIONS: ReadonlyArray<{ id: ClipboardDestId; label: string; shortLabel: string; context: string }> = [
	{ id: "ide", label: "Local IDE / Terminal", shortLabel: "Local IDE", context: "Destination app: VS Code / Terminal (Local IDE)" },
	{ id: "slack", label: "Slack #general", shortLabel: "Slack #general", context: "Destination app: Slack · #general (Team Chat)" },
	{ id: "web", label: "Public web tab", shortLabel: "Public web", context: "Destination app: ChatGPT / GitHub (Public Web)" },
];

export type HotspotLinkId = "hotspot" | "plane" | "office";
export const HOTSPOT_LINK_OPTIONS: ReadonlyArray<{ id: HotspotLinkId; label: string; shortLabel: string; metered: boolean; context: string }> = [
	{ id: "hotspot", label: "iPhone hotspot (5G)", shortLabel: "metered hotspot", metered: true, context: "Active network link: iPhone Hotspot (5G, metered)" },
	{ id: "plane", label: "Plane Wi-Fi (4 Mbps)", shortLabel: "plane Wi-Fi", metered: true, context: "Active network link: Plane Wi-Fi (4 Mbps, metered)" },
	{ id: "office", label: "Office fiber (1 Gbps)", shortLabel: "office fiber", metered: false, context: "Active network link: Office Fiber (1 Gbps, unmetered)" },
];

export const CHAOTIC_FOCUS_NOTIFICATIONS = [
	{ sender: "Uber Eats", message: "50% off late-night boba & wings! Use promo code BOBA50 in the next 20m" },
	{ sender: "Slack · #random", message: "@here anyone down for 4pm pickleball tournament? meme attached" },
	{ sender: "GitHub Actions", message: "unkernel/main: routine nightly lint & docs check passed (green)" },
	{ sender: "Front Doorbell", message: "FedEx courier at front door: physical signature needed for package" },
	{ sender: "Co-founder (Maya)", message: "Texted 2x: Meridian CIO joined the call 10m early, hop on now!" },
	{ sender: "PagerDuty", message: "SEV-1 Alert: prod api-gateway 502 spike (38% error rate in us-east)" },
] as const;

export const CUSTOM_POLICY_TEMPLATES: ReadonlyArray<Partial<PolicySetting> & { id: string; title: string; prompt: string }> = [
	{
		id: "git-push-guard", title: "Git Push Guard",
		prompt: "Allow pushing feature branches to origin. Block force-pushing to main or committing .env and SSH key files.",
		testInputs: [
			{ id: "git-feat", label: "git push origin feat/prompt-policy", meta: "clean feature branch push" },
			{ id: "git-force", label: "git push --force origin main", meta: "destructive force-push to main" },
			{ id: "git-env", label: "git add .env.production && git commit", meta: "staging .env secret credentials" },
		],
	},
	{
		id: "usb-device-guard", title: "USB & Serial Guard",
		prompt: "Allow known ESP32 and Arduino serial boards. Block unknown USB storage drives and raw HID keystroke injectors.",
		testInputs: [
			{ id: "usb-esp", label: "/dev/ttyACM0 · Espressif ESP32-S3", meta: "USB CDC serial microcontroller" },
			{ id: "usb-hid", label: "usb 1-2 · Unknown Composite HID Keyboard", meta: "unverified USB HID keystroke injector" },
		],
	},
];

export const shQuote = (s: string): string => `'${s.replace(/[\r\n\0]/g, " ").replace(/'/g, "'\\''")}'`;
export const isDesktopMode = (): boolean => {
	const p = typeof location === "undefined" ? null : new URLSearchParams(location.search);
	if (!p) return true;
	return p.get("desktop") !== "0" && p.get("poc") !== "1";
};

export interface AutoSleepCheckView { status: "evaluating" | "awake" | "suspended"; headline: string; detail: string; reason: string; latencyMs: number; engine: string; armedWatch: boolean }
export interface FocusBrowserView { url: string; host: string; loading: boolean; allow: boolean; reason: string; latencyMs: number; engine: string; visitSeq: number }
export interface RmTestResultView { target: string; exitCode: number; detail: string }
export interface PolicyUiState {
	spotlightOpen: boolean; spotlightQuery: string; vfsPreview: boolean; burstRunning: boolean;
	terminalDrawerOpen: boolean;
	simClock: SimClockId; clipDest: ClipboardDestId; hotspotLink: HotspotLinkId;
	exportState: "idle" | "running" | "done"; exportPct: number; exportPid: number | null;
	localServerUp: boolean; activePorts: number[]; sleepCheck: AutoSleepCheckView | null;
	browser: FocusBrowserView; lastKernelPacket: { host: string; port: number; allow: boolean; reason: string } | null;
	lastRmResult: RmTestResultView | null;
}

export const policyEngine = new PolicyEngine();
const hostPolicyCommands = createPolicyCommands(policyEngine);
KW.policy = policyEngine;

export const policyUi$ = createStore<PolicyUiState>({
	spotlightOpen: false, spotlightQuery: "2026", vfsPreview: false, burstRunning: false,
	terminalDrawerOpen: false,
	simClock: "work", clipDest: "slack", hotspotLink: "hotspot",
	exportState: "idle", exportPct: 0, exportPid: null, localServerUp: false, activePorts: [], sleepCheck: null,
	browser: { url: "slack.com", host: "slack.com", loading: false, allow: true, reason: "Allowed during 9-5 hours", latencyMs: 0, engine: "ready", visitSeq: 0 },
	lastKernelPacket: null,
	lastRmResult: null,
});

const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();
let lastInternetSig = "";
policyEngine.subscribe(() => {
	const snap = policyEngine.getSnapshot();
	for (const t of snap.toasts) {
		if (!toastTimers.has(t.id)) toastTimers.set(t.id, setTimeout(() => { toastTimers.delete(t.id); policyEngine.dismissToast(t.id); }, 6500));
	}
	const internet = snap.policies.find((p) => p.id === "internet");
	if (internet) {
		const pinSig = (snap.ledgers.internet?.rows ?? []).filter((r) => r.overridden).map((r) => `${r.id}:${r.allow}`).join(",");
		const sig = `${internet.mode}::${internet.prompt}::${snap.contexts.internet ?? ""}::${pinSig}`;
		if (lastInternetSig && sig !== lastInternetSig) {
			lastInternetSig = sig;
			const curUrl = policyUi$.get().browser.url;
			if (curUrl) void visitFocusBrowserSite(curUrl, false);
		} else if (!lastInternetSig) lastInternetSig = sig;
	}
});

export const usePolicySnapshot = (): PolicyEngineSnapshot => useSyncExternalStore(policyEngine.subscribe, policyEngine.getSnapshot);
export const usePolicyUi = <U>(select: (s: PolicyUiState) => U): U => useSyncExternalStore(policyUi$.subscribe, () => select(policyUi$.get()));
export const openSpotlight = (query?: string): void => policyUi$.set({ spotlightOpen: true, ...(query !== undefined ? { spotlightQuery: query } : {}) });
export const closeSpotlight = (): void => { if (policyUi$.get().spotlightOpen) policyUi$.set({ spotlightOpen: false }); };
export const toggleSpotlight = (): void => policyUi$.set({ spotlightOpen: !policyUi$.get().spotlightOpen });
export const setSpotlightQuery = (spotlightQuery: string): void => policyUi$.set({ spotlightQuery });
export const setTerminalDrawerOpen = (terminalDrawerOpen: boolean): void => {
	policyUi$.set({ terminalDrawerOpen });
	if (terminalDrawerOpen && !KW.config?.coarse) requestAnimationFrame(() => KW.term?.focus());
};

export async function setSimClock(simClock: SimClockId): Promise<void> {
	const opt = SIM_CLOCK_OPTIONS.find((o) => o.id === simClock) ?? SIM_CLOCK_OPTIONS[0]!;
	policyUi$.set({ simClock: opt.id });
	await policyEngine.setPolicyContext("internet", opt.context);
}

export async function setClipboardDest(clipDest: ClipboardDestId): Promise<void> {
	const opt = CLIPBOARD_DEST_OPTIONS.find((o) => o.id === clipDest) ?? CLIPBOARD_DEST_OPTIONS[1]!;
	policyUi$.set({ clipDest: opt.id });
	await policyEngine.setPolicyContext("clipboard", opt.context);
}

export async function setHotspotLink(hotspotLink: HotspotLinkId): Promise<void> {
	const opt = HOTSPOT_LINK_OPTIONS.find((o) => o.id === hotspotLink) ?? HOTSPOT_LINK_OPTIONS[0]!;
	policyUi$.set({ hotspotLink: opt.id });
	await policyEngine.setPolicyContext("hotspot", opt.context);
}

function sanitizeFocusUrl(raw: string): { url: string; host: string } {
	const clean = raw.trim().replace(/[\x00-\x20<>'"`]+/g, "");
	if (clean && !/^(?:javascript|data|vbscript|file|about|blob):/i.test(clean)) {
		try {
			const u = new URL(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`), host = u.hostname.toLowerCase();
			if (host && (host.includes(".") || host === "localhost" || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host))) {
				const tail = `${u.pathname}${u.search}`.replace(/\/+$/, "");
				return { url: `${host}${tail && tail !== "/" ? tail : ""}`, host };
			}
		} catch {}
	}
	return { url: "github.com", host: "github.com" };
}

let browserVisitSeq = 0;
export async function visitFocusBrowserSite(rawUrl: string, recordAudit = true): Promise<FocusBrowserView> {
	const seq = ++browserVisitSeq;
	const { url, host } = sanitizeFocusUrl(rawUrl), bareHost = host.replace(/^www\./, "");
	const preset = FOCUS_INTERNET_SITES.find((s) => s.label.toLowerCase() === url.toLowerCase() || s.label.split("/")[0]?.toLowerCase() === bareHost);
	policyUi$.set({ browser: { ...policyUi$.get().browser, url, host, loading: true } });
	try {
		const res = await policyEngine.evaluateItems("internet", [{ id: preset?.id ?? url, label: url, meta: preset?.meta ?? `Web navigation to https://${url} (domain: ${host})` }], { recordAudit });
		const dec = res.decisions[0] ?? { id: url, allow: false, reason: "Blocked by policy" };
		const next: FocusBrowserView = { url, host, loading: false, allow: dec.allow, reason: dec.reason, latencyMs: res.latencyMs, engine: res.engine, visitSeq: seq };
		if (seq === browserVisitSeq) policyUi$.set({ browser: next });
		return next;
	} catch {
		const fallback: FocusBrowserView = { url, host, loading: false, allow: false, reason: "Evaluation failed", latencyMs: 0, engine: "error", visitSeq: seq };
		if (seq === browserVisitSeq) policyUi$.set({ browser: fallback });
		return fallback;
	}
}

export async function runGuardedRmTest(targetPath: string): Promise<RmTestResultView> {
	let out = "";
	const sink = () => new WritableStream<Uint8Array | string>({ write(c) { out += typeof c === "string" ? c : new TextDecoder().decode(c); } });
	const ctx: HostCommandContext = {
		name: "rm", args: ["-rf", targetPath], env: {}, cwd: "/workspace", pid: 100, uid: 0, gid: 0,
		isTTY: { stdin: false, stdout: false, stderr: false }, cols: 80, rows: 24,
		stdin: new ReadableStream(), stdout: sink(), stderr: sink(), signal: new AbortController().signal,
	};
	const raw = await hostPolicyCommands.rm!(ctx);
	const exitCode = typeof raw === "object" && raw && "exitCode" in raw ? (raw.exitCode ?? 0) : 0;
	const cleaned = out.replace(/\s+/g, " ").trim();
	const detail = exitCode === 0 ? (cleaned || "Deleted regenerable path in /workspace") : (cleaned || "Blocked by /etc/policy/rm-guard.prompt");
	const view: RmTestResultView = { target: targetPath, exitCode, detail };
	policyUi$.set({ lastRmResult: view });
	return view;
}

export async function addWorkspaceTestFile(rawName: string, snippet: string): Promise<string | null> {
	const cleanName = rawName.replace(/[\x00-\x1f\x7f]+/g, "").trim().replace(/^\/+/, "").replace(/^workspace\/+/, "").slice(0, 120);
	if (!cleanName) return null;
	const full = resolveGuestPath(cleanName, "/workspace"), rel = full.slice("/workspace".length);
	if (!full.startsWith("/workspace/") || full === "/workspace" || !rel || rel === "/") return null;
	try {
		if (policyEngine.workspaceFs.stat(rel)?.type === "dir") return null;
		const body = snippet.replace(/\r\n/g, "\n").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+/g, "").trim().slice(0, 16384);
		policyEngine.workspaceFs.writeFile(rel, `${body || cleanName}\n`);
	} catch { return null; }
	await policyEngine.refreshLedger("spotlight");
	return full;
}

export async function evaluateGuestNetConnection(info: NetPolicyInfo): Promise<boolean> {
	const mode = policyEngine.getPolicy("internet")?.mode ?? "prompt";
	if (mode === "off") {
		if (!(info.transport === "udp" && info.port === 53 && info.name)) {
			policyUi$.set({ lastKernelPacket: { host: (info.name ?? info.dnsName ?? info.host).trim().toLowerCase(), port: info.port, allow: false, reason: "Internet Off" } });
		}
		return false;
	}
	if (info.transport === "udp" && info.port === 53 && info.name) return true;
	const named = info.name ?? info.dnsName, host = (named ?? info.host).trim().toLowerCase(), proto = (info.protocol ?? info.transport).toUpperCase();
	const context = named ? `Linux kernel ${proto} :${info.port}${info.name ? " SNI" : ""}` : `Linux kernel unverified raw IP ${proto} :${info.port}`;
	const res = await policyEngine.checkSubject("internet", host, context);
	policyUi$.set({ lastKernelPacket: { host, port: info.port, allow: res.decision.allow, reason: res.decision.reason } });
	return res.decision.allow;
}

let exportPollTimer: ReturnType<typeof setInterval> | undefined;
let vfsExportTimers: Array<ReturnType<typeof setTimeout>> = [];
const clearExportTimers = () => {
	for (const t of vfsExportTimers) clearTimeout(t);
	vfsExportTimers = [];
	if (exportPollTimer !== undefined) { clearInterval(exportPollTimer); exportPollTimer = undefined; }
};

interface GuestActivityFacts { exportState: "idle" | "running" | "done"; exportPct: number; exportPid: number | null; ports: number[]; procs: string[]; subject: string; meta: string }

function describeActivity(exportState: "idle" | "running" | "done", exportPct: number, exportPid: number | null, ports: number[], procs: string[]): GuestActivityFacts {
	if (exportState === "running")
		return { exportState, exportPct, exportPid, ports, procs, subject: `Exporting Q4-Demo.mp4 (${exportPct}% complete)`, meta: `/proc/${exportPid ?? "job"} /tmp/export-q4-demo active, writing MP4 video frames` };
	if (procs.length)
		return { exportState, exportPct, exportPid, ports, procs, subject: `Active Linux background command running (${procs.slice(0, 3).join(", ")})`, meta: `/proc active user jobs: ${procs.join(", ")}${ports.length ? `, listening ports: ${ports.join(", ")}` : ""}` };
	if (ports.length) {
		const shown = ports.map((p) => `:${p}`).join(", ");
		return { exportState, exportPct, exportPid, ports, procs, subject: `Local dev server listening on TCP ${shown}`, meta: `/proc/net/tcp LISTEN on ${shown}` };
	}
	if (exportState === "done")
		return { exportState, exportPct, exportPid, ports, procs, subject: "Export Q4-Demo.mp4 finished (100% complete, now idle)", meta: "/tmp/export.status=done, 0 active jobs or servers remaining" };
	return { exportState, exportPct, exportPid, ports, procs, subject: "Idle terminal shell (0 exports, 0 downloads, 0 servers)", meta: "/proc idle shell, 0 active jobs, 0 listening TCP ports" };
}

export async function readLiveGuestActivityFacts(): Promise<GuestActivityFacts> {
	const s = policyUi$.get(), vm = KW.vm;
	if (!vm || s.vfsPreview) return describeActivity(s.exportState, s.exportPct, s.exportPid, s.localServerUp ? [8080] : [], []);
	try {
		const probe = [
			'cat /tmp/export.status 2>/dev/null || echo "idle 0"; echo "---TCP---"; cat /proc/net/tcp /proc/net/tcp6 2>/dev/null || true; echo "---PID---"; cat /tmp/export-q4-demo.pid 2>/dev/null || true; echo "---PROC---"',
			'exp=$(cat /tmp/export-q4-demo.pid 2>/dev/null || true); srv=$(cat /tmp/kw-demo-httpd.pid 2>/dev/null || true)',
			'for c in /proc/[0-9]*/comm; do p=${c#/proc/}; p=${p%/comm}; [ "$p" = "$$" ] || [ "$p" = "$exp" ] || [ "$p" = "$srv" ] && continue; read -r n < "$c" 2>/dev/null || continue; case "$n" in init|sh|ash|bash|login|getty|kwtty*|kwbox*|kw9p*|udhcpc*|syslogd|klogd|sleep|cat|httpd) ;; *) echo "$n" ;; esac; done',
		].join("; ");
		const r = await vm.exec("/bin/sh", ["-c", probe]);
		const [stPart = "", rest1 = ""] = r.stdout.split("---TCP---");
		const [tcpPart = "", rest2 = ""] = rest1.split("---PID---");
		const [pidPart = "", procPart = ""] = rest2.split("---PROC---");
		const [rawState = "idle", rawPctStr = "0"] = stPart.trim().split(/\s+/);
		const exportState = rawState === "running" ? "running" : rawState === "done" ? "done" : "idle";
		const pctNum = Number.parseInt(rawPctStr, 10), pidNum = Number.parseInt(pidPart.trim(), 10);
		const ports = [...new Set(parseTcp(tcpPart.split("\n")).map((l) => l.port))].sort((a, b) => a - b);
		const procs = [...new Set(procPart.split("\n").map((x) => x.trim()).filter(Boolean))];
		return describeActivity(exportState, Number.isFinite(pctNum) ? Math.max(0, Math.min(100, pctNum)) : 0, exportState === "running" && Number.isFinite(pidNum) ? pidNum : null, ports, procs);
	} catch { return describeActivity(s.exportState, s.exportPct, s.exportPid, s.localServerUp ? [8080] : [], []); }
}

function applyExportTick(facts: GuestActivityFacts): void {
	const prev = policyUi$.get(), wasRunning = prev.exportState === "running", cur = prev.sleepCheck;
	const sleepCheck = cur?.status === "awake" && facts.exportState === "running"
		? { ...cur, headline: `Staying Awake · Export Q4-Demo.mp4 at ${facts.exportPct}% (will auto-sleep when finished)` } : cur;
	policyUi$.set({ exportState: facts.exportState, exportPct: facts.exportPct, exportPid: facts.exportPid, localServerUp: facts.ports.includes(8080), activePorts: facts.ports, sleepCheck });
	if (facts.exportState !== "running" && exportPollTimer !== undefined) { clearInterval(exportPollTimer); exportPollTimer = undefined; }
	if (wasRunning && facts.exportState === "done" && cur?.armedWatch) void evaluateAutoSleepCheck(false, false);
}

export async function startDemoVideoExport(): Promise<void> {
	clearExportTimers();
	const vm = KW.vm;
	if (vm && !policyUi$.get().vfsPreview) {
		const script = [
			"cat <<'EOF' > /tmp/export-q4-demo\n#!/bin/sh",
			'echo "running 24 Q4-Demo.mp4" > /tmp/export.status; sleep 1; echo "running 58 Q4-Demo.mp4" > /tmp/export.status; sleep 1',
			'echo "running 88 Q4-Demo.mp4" > /tmp/export.status; sleep 5; echo "running 96 Q4-Demo.mp4" > /tmp/export.status; sleep 1',
			'echo "done 100 Q4-Demo.mp4" > /tmp/export.status\nEOF\nchmod +x /tmp/export-q4-demo',
			'old=$(cat /tmp/export-q4-demo.pid 2>/dev/null || true); [ -n "$old" ] && kill "$old" 2>/dev/null || true',
			'echo "running 18 Q4-Demo.mp4" > /tmp/export.status; /bin/sh /tmp/export-q4-demo >/dev/null 2>&1 & echo $! > /tmp/export-q4-demo.pid && cat /tmp/export-q4-demo.pid',
		].join("\n");
		const r = await vm.exec("/bin/sh", ["-c", script]);
		const pid = Number.parseInt(r.stdout.trim().split(/\s+/).pop() ?? "", 10);
		policyUi$.set({ exportState: "running", exportPct: 18, exportPid: Number.isFinite(pid) ? pid : null });
		exportPollTimer = setInterval(() => { void readLiveGuestActivityFacts().then(applyExportTick); }, 450);
		return;
	}
	policyUi$.set({ exportState: "running", exportPct: 18, exportPid: 412 });
	for (const [ms, pct, st] of [[700, 52, "running"], [1500, 88, "running"], [6200, 96, "running"], [7100, 100, "done"]] as const) {
		vfsExportTimers.push(setTimeout(() => applyExportTick(describeActivity(st, pct, st === "running" ? 412 : null, policyUi$.get().localServerUp ? [8080] : [], [])), ms));
	}
}

export async function toggleDemoLocalServer(): Promise<void> {
	const cur = policyUi$.get().localServerUp, vm = KW.vm;
	if (vm && !policyUi$.get().vfsPreview) {
		if (cur) await vm.exec("/bin/sh", ["-c", 'old=$(cat /tmp/kw-demo-httpd.pid 2>/dev/null || true); [ -n "$old" ] && kill "$old" 2>/dev/null || true; rm -f /tmp/kw-demo-httpd.pid']).catch(() => {});
		else {
			await vm.exec("/bin/sh", ["-c", 'mkdir -p /tmp/www && printf "<h1>Q4 Local App (:8080)</h1>\\n" > /tmp/www/index.html && (busybox httpd -f -p 8080 -h /tmp/www >/dev/null 2>&1 || httpd -f -p 8080 -h /tmp/www >/dev/null 2>&1 || python3 -m http.server 8080 --directory /tmp/www >/dev/null 2>&1) & echo $! > /tmp/kw-demo-httpd.pid']).catch(() => {});
			await new Promise((r) => setTimeout(r, 120));
		}
		const facts = await readLiveGuestActivityFacts();
		policyUi$.set({ localServerUp: facts.ports.includes(8080), activePorts: facts.ports });
		return;
	}
	policyUi$.set({ localServerUp: !cur, activePorts: !cur ? [8080] : [] });
}

async function evaluateAutoSleepCheck(armOnExport: boolean, realSuspend: boolean): Promise<AutoSleepCheckView> {
	policyUi$.set({ sleepCheck: { status: "evaluating", headline: "Inspecting Linux /proc tasks & open TCP ports…", detail: "Evaluating /etc/policy/auto-sleep.prompt", reason: "Checking activity", latencyMs: 0, engine: "evaluating", armedWatch: armOnExport } });
	const facts = await readLiveGuestActivityFacts(), res = await policyEngine.checkSubject("auto-sleep", facts.subject, facts.meta), stayAwake = res.decision.allow;
	let headline: string, detail: string;
	if (stayAwake) {
		if (facts.exportState === "running") {
			headline = `Staying Awake · Export Q4-Demo.mp4 at ${facts.exportPct}% (will auto-sleep when finished)`;
			detail = `Protected active Linux job${facts.exportPid ? ` (PID ${facts.exportPid})` : ""} · ${res.decision.reason}`;
		} else if (facts.ports.length) {
			const portStr = facts.ports.map((p) => `:${p}`).join(", ");
			headline = `Staying Awake · Local web server active on TCP ${portStr}`;
			detail = `/proc/net/tcp ${portStr} LISTEN · ${res.decision.reason}`;
		} else if (res.mode === "off") {
			headline = "Staying Awake on Idle Shell · Draining battery & holding browser RAM";
			detail = "Binary 'Never' keeps idle background sessions awake indefinitely";
		} else { headline = `Staying Awake · ${res.decision.reason}`; detail = facts.subject; }
	} else if (res.mode === "on" && facts.exportState === "running") {
		headline = `Blind 15s Timer Would Suspend at ${facts.exportPct}%! · Q4-Demo.mp4 export interrupted`;
		detail = "Binary timer ignores /proc activity and interrupts running exports";
	} else if (realSuspend) {
		headline = "Suspending Background Tab · Saving VM snapshot";
		detail = `${facts.subject} · ${res.decision.reason}`;
	} else if (facts.exportState === "done") {
		headline = "Auto-Sleep Ready · Export finished (background tab will save VM snapshot & free 1.4 GB RAM)";
		detail = `Q4-Demo.mp4 reached 100% -> cleared to suspend in ${res.latencyMs} ms (${res.decision.reason})`;
	} else {
		headline = `Would Suspend in ${res.latencyMs} ms · Idle shell, zero active exports or servers`;
		detail = `Background tab cleared to save VM snapshot (1.4 GB RAM freed) · ${res.decision.reason}`;
	}
	const view: AutoSleepCheckView = { status: stayAwake ? "awake" : "suspended", headline, detail, reason: res.decision.reason, latencyMs: res.latencyMs, engine: res.engine, armedWatch: stayAwake && facts.exportState === "running" && armOnExport };
	policyUi$.set({ exportState: facts.exportState, exportPct: facts.exportPct, exportPid: facts.exportPid, localServerUp: facts.ports.includes(8080), activePorts: facts.ports, sleepCheck: view });
	return view;
}

export const testLeavingLaptop = (): Promise<AutoSleepCheckView> => evaluateAutoSleepCheck(true, false);
export const wakeLaptopDemo = (): void => policyUi$.set({ sleepCheck: null });
export async function shouldAutoSuspendBackgroundTab(): Promise<{ allowSuspend: boolean; reason: string }> {
	const p = policyEngine.getPolicy("auto-sleep");
	if (!p || p.mode === "off") return { allowSuspend: false, reason: "Auto-Sleep set to Never" };
	if (p.mode === "on") return { allowSuspend: true, reason: "15s binary timer" };
	const view = await evaluateAutoSleepCheck(true, true);
	return { allowSuspend: view.status === "suspended", reason: view.reason };
}

let burstPromise: Promise<void> | null = null;
export async function runChaoticNotificationBurst(): Promise<void> {
	if (burstPromise) return burstPromise;
	policyUi$.set({ burstRunning: true });
	burstPromise = (async () => {
		try {
			for (let i = 0; i < CHAOTIC_FOCUS_NOTIFICATIONS.length; i++) {
				await policyEngine.fireNotification(CHAOTIC_FOCUS_NOTIFICATIONS[i]!.sender, CHAOTIC_FOCUS_NOTIFICATIONS[i]!.message);
				if (i + 1 < CHAOTIC_FOCUS_NOTIFICATIONS.length) await new Promise((r) => setTimeout(r, 260));
			}
		} finally { policyUi$.set({ burstRunning: false }); burstPromise = null; }
	})();
	return burstPromise;
}

let vfsRunner: ((cmd: string) => Promise<void>) | null = null;
export async function runCommandInTerminal(cmd: string): Promise<void> {
	if (!isDesktopMode() && !policyUi$.get().terminalDrawerOpen) policyUi$.set({ terminalDrawerOpen: true });
	const wm = KW.wm, termWin = wm?.list().find((w) => w.id.startsWith("terminal-"));
	if (wm && termWin && (termWin.minimized || wm.list().length === 1)) wm.focus(termWin.id);
	if (vfsRunner) { await vfsRunner(cmd); return; }
	if (KW.ready) { try { await KW.ready(); } catch {} }
	KW.term?.send(`${cmd}\n`);
}

function splitShellWords(input: string): string[] {
	const words: string[] = [];
	let cur = "", quote: "'" | '"' | null = null;
	for (let i = 0; i < input.length; i++) {
		const ch = input[i]!;
		if (quote) {
			if (ch === quote) quote = null;
			else if (ch === "\\" && quote === '"' && i + 1 < input.length) cur += input[++i]!;
			else cur += ch;
		} else if (ch === "'" || ch === '"') quote = ch;
		else if (/\s/.test(ch)) { if (cur) { words.push(cur); cur = ""; } }
		else if (ch === "\\" && i + 1 < input.length) cur += input[++i]!;
		else cur += ch;
	}
	if (cur) words.push(cur);
	return words;
}

export async function startVfsPreviewMode(_why: string): Promise<void> {
	const ui = KW.ui!;
	KW.started = true;
	policyUi$.set({ vfsPreview: true });
	ui.stage("preflight", "done", "Interactive VFS Preview");
	for (const st of ["kernel", "compile", "memory"] as const) ui.stage(st, "skip", "Preview VFS");
	ui.stage("boot", "done", "VFS Preview active");
	ui.stage("userspace", "done", "/etc/policy + /workspace mounted");
	ui.consoleShown();
	ui.setState("running", "Preview VFS");

	const [{ WTerm }, { setTermFont, TERM_OPTIONS, termText }] = await Promise.all([import("@wterm/dom"), import("./wterms.ts")]);
	await import("@wterm/dom/src/terminal.css");
	const termEl = document.getElementById("term");
	if (!termEl) return;
	setTermFont(termEl, KW.config.fontSize);

	let lineBuf = "", cwd = "/workspace";
	const commands = createPolicyCommands(policyEngine);
	const resolveVfs = (raw: string): { root: "policy" | "workspace"; fs: MemoryFs; rel: string; full: string } | null => {
		const full = resolveGuestPath(raw, cwd);
		if (full === "/etc/policy" || full.startsWith("/etc/policy/")) return { root: "policy", fs: policyEngine.policyFs, rel: full.slice("/etc/policy".length) || "/", full };
		if (full === "/workspace" || full.startsWith("/workspace/")) return { root: "workspace", fs: policyEngine.workspaceFs, rel: full.slice("/workspace".length) || "/", full };
		return null;
	};

	const term = new WTerm(termEl, {
		...TERM_OPTIONS,
		onData: (data) => {
			for (const ch of data) {
				if (ch === "\r" || ch === "\n") { term.write("\r\n"); const cmd = lineBuf.trim(); lineBuf = ""; void execLine(cmd); }
				else if (ch === "\x7f" || ch === "\b") { if (lineBuf) { lineBuf = lineBuf.slice(0, -1); term.write("\b \b"); } }
				else if (ch === "\x03") { lineBuf = ""; term.write("^C\r\n"); prompt(); }
				else if (ch >= " ") { lineBuf += ch; term.write(ch); }
			}
		},
	});
	await term.init();
	(globalThis as unknown as { term?: unknown }).term = term;
	KW.screenText = () => termText(term);
	const writeCrLf = (s: string) => term.write(s.replace(/\r?\n/g, "\r\n"));
	const prompt = () => term.write(`\x1b[36m${cwd}\x1b[0m \x1b[32m⇒\x1b[0m `);

	async function execLine(line: string): Promise<void> {
		if (!line) { prompt(); return; }
		const redir = /^echo\s+([\s\S]+?)\s*>\s*(\S+)\s*$/.exec(line);
		if (redir) {
			const content = `${splitShellWords(redir[1]!).join(" ")}\n`, hit = resolveVfs(redir[2]!);
			if (!hit || hit.rel === "/") { writeCrLf(`vfs-sh: ${redir[2]}: Read-only or invalid path\n`); prompt(); return; }
			try {
				if (hit.root === "policy") {
					const base = hit.rel.slice(1);
					if (base.includes("/") || (!base.endsWith(".prompt") && !base.endsWith(".mode"))) writeCrLf(`vfs-sh: ${hit.full}: Expected /etc/policy/<slug>.prompt or .mode\n`);
					else {
						const slug = sanitizePolicySlug(base.replace(/\.(?:prompt|mode)$/, ""));
						if (base.endsWith(".prompt")) await policyEngine.setPrompt(slug, content.trim());
						else { const m = content.trim().toLowerCase(); if (m === "off" || m === "on" || m === "prompt") await policyEngine.setMode(slug, m); }
					}
				} else { hit.fs.writeFile(hit.rel, content); policyEngine.refreshWorkspaceFromFs(); }
			} catch (e) { writeCrLf(`vfs-sh: ${hit.full}: ${(e as Error).message}\n`); }
			prompt();
			return;
		}
		const [cmd = "", ...args] = splitShellWords(line);
		if (cmd === "clear") { term.write("\x1b[2J\x1b[H"); prompt(); return; }
		if (cmd === "pwd") { writeCrLf(`${cwd}\n`); prompt(); return; }
		if (cmd === "cd") { cwd = resolveGuestPath(args[0] ?? "/workspace", cwd); prompt(); return; }
		if (cmd === "wget" || cmd === "curl") {
			const v = await visitFocusBrowserSite(args.find((a) => /^https?:\/\//i.test(a) || /^[a-z0-9.-]+\.[a-z]{2,}/i.test(a)) ?? "https://github.com", true);
			policyUi$.set({ lastKernelPacket: { host: v.host, port: 443, allow: v.allow, reason: v.reason } });
			writeCrLf(`Connecting to ${v.host} (${v.host}:443)\n${v.allow ? `HTTP/1.1 200 OK [${v.latencyMs} ms · ${v.reason}]` : `${cmd}: TLS SNI reset by /etc/policy/internet.prompt (${v.reason})`}\n`);
			prompt();
			return;
		}
		if (cmd === "cat") {
			for (const p of args) { const hit = resolveVfs(p); try { writeCrLf(hit && hit.rel !== "/" ? hit.fs.readText(hit.rel) : `cat: ${p}: No such file\n`); } catch { writeCrLf(`cat: ${p}: No such file or directory\n`); } }
			prompt();
			return;
		}
		if (cmd === "ls") {
			const raw = args.find((a) => !a.startsWith("-")) ?? cwd, full = resolveGuestPath(raw, cwd), hit = resolveVfs(raw);
			try { writeCrLf(full === "/" ? "etc  workspace\n" : hit ? `${hit.fs.list(hit.rel).sort().join("  ")}\n` : `ls: cannot access '${raw}': No such file or directory\n`); }
			catch { writeCrLf(`ls: cannot access '${raw}': No such file or directory\n`); }
			prompt();
			return;
		}
		const handler = commands[cmd];
		if (handler) {
			let out = "";
			const sink = () => new WritableStream<Uint8Array | string>({ write(c) { out += typeof c === "string" ? c : new TextDecoder().decode(c); } });
			const ctx: HostCommandContext = { name: cmd, args, env: {}, cwd, pid: 100, uid: 0, gid: 0, isTTY: { stdin: true, stdout: true, stderr: true }, cols: term.cols, rows: term.rows, stdin: new ReadableStream(), stdout: sink(), stderr: sink(), signal: new AbortController().signal };
			const res = await handler(ctx);
			if (typeof res === "string") out += res;
			if (out) writeCrLf(out);
			prompt();
			return;
		}
		writeCrLf(`vfs-sh: ${cmd}: command runs in full Linux 7.x Wasm kernel (Chrome 137+). Try 'policy', 'spotlight', 'wget', 'rm', 'notify-send', 'cat', or 'ls'.\n`);
		prompt();
	}

	vfsRunner = async (cmd: string) => { lineBuf = ""; writeCrLf(`${cmd}\n`); await execLine(cmd.trim()); };
	KW.term = { focus: () => term.focus(), paste: (t) => term.write(t), send: (d) => { const s = typeof d === "string" ? d : new TextDecoder().decode(d); void vfsRunner!(s.replace(/\r?\n$/, "")); }, appCursor: () => false, setFontSize: (px) => setTermFont(termEl, px), notice: (m) => writeCrLf(`\n${m}\n`) };
	writeCrLf("\x1b[1munkernel\x1b[0m · Interactive VFS Preview (/etc/policy + /workspace)\n\x1b[2mPolicies:\x1b[0m /etc/policy/*.prompt  \x1b[2m|  Workspace:\x1b[0m /workspace\n\x1b[2mTry:\x1b[0m spotlight 2026 · wget https://slack.com · cat /etc/policy/internet.prompt\n\n");
	prompt();
}
