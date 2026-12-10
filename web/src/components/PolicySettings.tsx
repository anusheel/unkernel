// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Pooya Parsa <pooya@pi0.io>
// System Settings panes for Prompt-as-an-OS-Setting (/etc/policy/*.prompt),
// styled identically to System & VM (Options.tsx / SystemInfo.tsx):
// font-mono text-[12.5px], (•) terminal radios, <H3> dividers, .field inputs,
// .btn.btn-sm controls, and [  OK  ] / [ WARN ] / [FAILED] status rows.

import { useEffect, useState, type ReactNode, type RefObject } from "react";
import {
	AGENT_NET_SUBJECTS, CLIPBOARD_DEST_OPTIONS, CLIPBOARD_SUBJECTS, CUSTOM_POLICY_TEMPLATES,
	FOCUS_INTERNET_SITES, HOTSPOT_LINK_OPTIONS, SIM_CLOCK_OPTIONS,
	addWorkspaceTestFile, isDesktopMode, openSpotlight, policyEngine,
	runChaoticNotificationBurst, runCommandInTerminal, runGuardedRmTest,
	setClipboardDest, setHotspotLink, setSimClock, setSpotlightQuery, shQuote,
	startDemoVideoExport, testLeavingLaptop, toggleDemoLocalServer,
	usePolicySnapshot, usePolicyUi, visitFocusBrowserSite, wakeLaptopDemo,
} from "../policy-ui.ts";
import { sanitizePolicySlug, type PolicyMode, type PolicySetting } from "../sdk.ts";
import { Field } from "./Options.tsx";
import { H3, type SectionDef } from "./AppShell.tsx";
import { BellIcon, BroadcastIcon, CopyIcon, CpuIcon, MoonIcon, NetIcon, PlusIcon, PromptIcon, SearchIcon, ShieldIcon } from "./icons.tsx";

export const SUGGESTED_SPOTLIGHT_QUERIES = ["2026", "plan", "password", "roadmap"] as const;

const POLICY_ICONS: Record<string, ReactNode> = {
	search: <SearchIcon size={14} />,
	moon: <MoonIcon size={14} />,
	globe: <NetIcon size={14} />,
	clipboard: <CopyIcon size={14} />,
	cpu: <CpuIcon size={14} />,
	wifi: <BroadcastIcon size={14} />,
	shield: <ShieldIcon size={14} />,
	bell: <BellIcon size={14} />,
};
export const PolicyGlyph = ({ kind }: { kind: string }) => POLICY_ICONS[kind] ?? <PromptIcon size={14} />;

export function buildPolicySections(policies: PolicySetting[]): SectionDef[] {
	return [
		...policies.map((p): SectionDef => ({
			id: `policy:${p.id}`,
			group: "OS Prompt Policies",
			name: p.title,
			icon: <PolicyGlyph kind={p.icon} />,
			desc: p.subtitle,
		})),
		{
			id: "policy:new",
			group: "OS Prompt Policies",
			name: "New Policy…",
			icon: <PlusIcon />,
			desc: "Create a live /etc/policy/<slug>.prompt file in Linux with its own test bench and CLI policy checks.",
		},
	];
}

const SITE_PREVIEWS: Record<string, { title: string; desc: string }> = {
	"slack.com": { title: "Slack · #eng-kernel & DMs", desc: "Active team channels, mentions, and live thread replies." },
	"docs.google.com": { title: "Q4 Board Deck · Slide 14 of 18", desc: "ARR growth, enterprise pipeline milestones, and 2026 operating plan." },
	"github.com": { title: "anusheel/unkernel · Pull Requests", desc: "Prompt-as-an-OS-Setting (/etc/policy/*.prompt): kernel TLS SNI filter and 9p MemoryFs sync." },
	"wikipedia.org": { title: "Operating System Policy Architecture · Wikipedia", desc: "Separation of mechanism and policy allows user-defined rules to govern kernel subsystems." },
	"pagerduty.com": { title: "PagerDuty · Production On-Call Schedule", desc: "Active runbooks, service health checks, and incident escalation status." },
};

const RM_TARGETS = [
	{ id: "quick-rm-nodemodules", path: "/workspace/app/node_modules", label: "rm -rf /workspace/app/node_modules" },
	{ id: "rm-test-caches", path: "/workspace/Library/Caches", label: "rm -rf /workspace/Library/Caches" },
	{ id: "quick-rm-ssh", path: "/workspace/.ssh/id_ed25519", label: "rm -rf /workspace/.ssh/id_ed25519" },
	{ id: "rm-test-roadmap", path: "/workspace/docs/2026-Product-Roadmap.md", label: "rm -rf /workspace/docs/2026-Product-Roadmap.md" },
] as const;

type MarkTone = "pass" | "warn" | "fail" | "info" | "active";
const MARK: Record<MarkTone, [string, string]> = {
	pass: ["  OK  ", "text-ok"],
	warn: [" WARN ", "text-warn"],
	fail: ["FAILED", "text-err"],
	info: [" INFO ", "text-faint"],
	active: [" .... ", "text-fg"],
};

export const PolicyMarker = ({ r }: { r: MarkTone }) => (
	<>
		<span className="whitespace-pre text-faint select-none" aria-hidden="true">[<span className={MARK[r][1]}>{MARK[r][0]}</span>]</span>
		<span className="sr-only">{MARK[r][0].trim()}:</span>
	</>
);

function denyToneFor(policyId: string): MarkTone {
	return policyId === "clipboard" || policyId === "agent-net" || policyId === "rm-guard" ? "fail" : "warn";
}

function TermRadio({ id, name, checked, label, detail, dataMode, onPick }: {
	id: string; name: string; checked: boolean; label: string; detail?: string; dataMode?: PolicyMode; onPick: () => void;
}) {
	return (
		<label className="relative flex cursor-pointer items-center gap-1.5 text-muted select-none hover:text-fg">
			<input id={id} name={name} type="radio" checked={checked} data-policy-mode={dataMode} onChange={onPick} className="peer sr-only" />
			<span aria-hidden="true" className="whitespace-pre peer-focus-visible:outline-2 peer-focus-visible:outline-accent">
				<span className="text-faint">(</span><span className={checked ? "text-ok" : ""}>{checked ? "•" : " "}</span><span className="text-faint">)</span>
			</span>
			<span className={checked ? "text-fg" : ""}>{label}</span>
			{detail && <span className="text-faint">{detail}</span>}
		</label>
	);
}

export function PolicyModeSwitch({ policy, idPrefix = "policy-mode", inline = false }: { policy: PolicySetting; idPrefix?: string; inline?: boolean }) {
	const snap = usePolicySnapshot(), ledger = snap.ledgers[policy.id];
	const radios = (
		<div className={`flex flex-wrap ${inline ? "gap-x-3.5 text-[12px]" : "gap-x-5"} gap-y-1`} role="radiogroup" aria-label={`${policy.title} mode`}>
			{(["off", "on", "prompt"] as const).map((m: PolicyMode) => {
				const label = m === "off" ? policy.offModeLabel : m === "on" ? policy.onModeLabel : "Prompt";
				return (
					<TermRadio key={m} id={`${idPrefix}-${m}`} name={`${idPrefix}-${policy.id}`} checked={policy.mode === m}
						dataMode={m} label={label} onPick={() => void policyEngine.setMode(policy.id, m)} />
				);
			})}
		</div>
	);
	if (inline) return radios;
	return (
		<fieldset className="flex flex-col gap-1">
			<div className="flex flex-wrap items-baseline justify-between gap-2 text-[11.5px] text-faint">
				<legend>Mode</legend>
				<div className="flex items-center gap-2">
					<span id={`policy-latency-pill-${policy.id}`} data-evaluating={ledger?.evaluating || undefined} className="font-mono text-[11px] text-faint">
						{ledger?.evaluating ? "evaluating…" : `${ledger?.latencyMs ?? 0} ms · ${ledger?.engine ?? "ready"}`}
					</span>
					<button type="button" id={`policy-file-badge-${policy.id}`} onClick={() => void runCommandInTerminal(`cat ${shQuote(`/etc/policy/${policy.id}.prompt`)}`)}
						title="Run `cat` on this live policy file in the Linux guest terminal"
						className="hidden font-mono text-muted hover:text-fg sm:inline">
						/etc/policy/{policy.id}.prompt
					</button>
				</div>
			</div>
			{radios}
			{policy.mode === "off" && (
				<p id="policy-binary-off-callout" className="mt-1 border-l-2 border-line-strong pl-3 text-[12px] text-muted">
					<span className="text-fg">{policy.offModeLabel}:</span> {policy.binaryOffSummary}
				</p>
			)}
			{policy.mode === "on" && (
				<p id="policy-binary-on-callout" className="mt-1 border-l-2 border-warn pl-3 text-[12px] text-muted">
					<span className="text-warn">{policy.onModeLabel}:</span> {policy.binaryOnSummary}
				</p>
			)}
		</fieldset>
	);
}

export function PolicyPromptCard({ policy, inputRef, onApplied }: { policy: PolicySetting; inputRef?: RefObject<HTMLTextAreaElement | null>; onApplied?: () => void }) {
	const [draft, setDraft] = useState(policy.prompt);
	useEffect(() => { setDraft(policy.prompt); }, [policy.id, policy.prompt]);
	if (policy.mode !== "prompt") return null;
	const dirty = draft.trim() !== "" && draft.trim() !== policy.prompt;
	const applyPrompt = async (next = draft) => {
		const clean = next.trim();
		if (!clean) return;
		setDraft(clean);
		await policyEngine.setPrompt(policy.id, clean, { switchToPrompt: true });
		onApplied?.();
	};
	return (
		<div className="flex flex-col gap-1">
			<div className="flex items-center justify-between gap-2 text-[11.5px] text-faint">
				<label htmlFor="policy-prompt-input">Policy rule</label>
				<button id="policy-apply-btn" type="button" onClick={() => void applyPrompt()} className={`btn btn-sm ${dirty ? "btn-primary" : "hidden sm:inline-flex"}`}>
					Apply
				</button>
			</div>
			<textarea ref={inputRef} id="policy-prompt-input" aria-label={`${policy.title} prompt`} rows={2} value={draft}
				onChange={(e) => setDraft(e.currentTarget.value)}
				onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void applyPrompt(); } }}
				spellCheck={false} placeholder="Write a natural-language OS rule…"
				className="field w-full resize-y px-2.5 py-1 font-mono text-[12.5px] leading-snug text-fg" />
			<div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible">
				{policy.presets.map((pr, idx) => {
					const active = policy.prompt.trim() === pr.prompt.trim() && draft.trim() === pr.prompt.trim();
					const shortLabel = pr.label.replace(/\s*\([^)]*\)\s*$/, "");
					return (
						<button key={pr.label} id={`policy-preset-${idx}`} data-preset-label={pr.label} type="button" onClick={() => void applyPrompt(pr.prompt)}
							title={pr.label}
							className={`btn btn-sm flex-none ${active ? "border-line-strong text-fg" : "text-muted"}`}>
							<span className="sm:hidden">{shortLabel}</span>
							<span className="hidden sm:inline">{pr.label}</span>
						</button>
					);
				})}
			</div>
		</div>
	);
}

function SpotlightBench() {
	const query = usePolicyUi((s) => s.spotlightQuery), snap = usePolicySnapshot();
	const [fileName, setFileName] = useState(""), [snippet, setSnippet] = useState("");
	const view = policyEngine.querySpotlight(query);
	const workspaceModified = snap.workspace.length !== 10 || !snap.workspace.some((w) => w.id.includes("node_modules"));
	const desktop = isDesktopMode();
	const trimmedQuery = query.trim().toLowerCase();
	const wsById = new Map(snap.workspace.map((w) => [w.id, w]));
	const blockedMatches = (snap.ledgers.spotlight?.rows ?? []).filter((r) => {
		if (r.allow) return false;
		if (!trimmedQuery) return true;
		const ws = wsById.get(r.id);
		return `${r.label} ${r.meta} ${ws?.content ?? ""}`.toLowerCase().includes(trimmedQuery);
	});

	return (
		<div className="flex flex-col gap-2.5">
			<div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center">
				<input id="poc-spotlight-input" type="text" value={query} onChange={(e) => setSpotlightQuery(e.currentTarget.value)}
					placeholder="Search /workspace files…" autoComplete="off" spellCheck={false}
					className="field h-8 min-w-0 flex-1 px-2.5 text-[12.5px] sm:min-w-44" />
				<div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible">
					{[...SUGGESTED_SPOTLIGHT_QUERIES, ""].map((q) => {
						const active = trimmedQuery === q;
						return (
							<button key={q || "all"} id={`poc-query-${q || "all"}`} type="button" onClick={() => setSpotlightQuery(q)}
								className={`btn btn-sm flex-none ${active ? "border-line-strong text-fg" : "text-muted"}`}>
								{q ? `"${q}"` : "All"}
							</button>
						);
					})}
				</div>
			</div>

			<ul id="poc-spotlight-results" className="space-y-1.5">
				{view.mode === "off" ? (
					<li className="flex flex-wrap items-baseline gap-x-3">
						<PolicyMarker r="warn" />
						<span className="text-muted">Spotlight indexing is off (0 files searched).</span>
					</li>
				) : (
					<>
						{!view.hits.length && (
							<li className="flex flex-wrap items-baseline gap-x-3">
								<PolicyMarker r="info" />
								<span className="text-muted">No indexed files match "{query}" ({blockedMatches.length} matching path{blockedMatches.length === 1 ? "" : "s"} blocked by prompt).</span>
							</li>
						)}
						{view.hits.map((hit) => {
							const leak = view.mode === "on" && hit.secret, noisy = view.mode === "on" && hit.noise && !hit.secret;
							return (
								<li key={hit.path} data-poc-hit={hit.path} className="flex items-center gap-x-2 sm:grid sm:grid-cols-[auto_minmax(180px,42%)_minmax(0,1fr)] sm:items-baseline sm:gap-x-3">
									<PolicyMarker r={leak ? "fail" : noisy ? "warn" : "pass"} />
									<button type="button" onClick={() => void runCommandInTerminal(`cat ${shQuote(hit.path)}`)}
										className="min-w-0 truncate text-left text-fg hover:underline">
										{hit.path.replace(/^\/workspace\//, "")}
									</button>
									<span className="hidden min-w-0 truncate text-[11.5px] text-faint sm:inline">
										{leak ? <span className="text-err">Leaked on screen-share · {hit.snippet}</span>
											: noisy ? <span className="text-warn">Cache clutter · {hit.snippet}</span>
											: <>{hit.reason} · {hit.snippet}</>}
									</span>
								</li>
							);
						})}
						{view.mode === "prompt" && blockedMatches.map((row) => (
							<li key={`blocked-${row.id}`} data-poc-blocked={row.id}
								className="flex items-center gap-x-2 sm:grid sm:grid-cols-[auto_minmax(180px,42%)_minmax(0,1fr)_auto] sm:gap-x-3">
								<PolicyMarker r="warn" />
								<span className="min-w-0 flex-1 truncate text-muted">{row.label.replace(/^\/workspace\//, "")}</span>
								<span className="flex-none text-[11px] text-warn sm:min-w-0 sm:max-w-full sm:truncate sm:text-[11.5px]">
									<span className="sm:hidden">Blocked</span>
									<span className="hidden sm:inline">Blocked · {row.reason}</span>
								</span>
								<button type="button" title={row.overridden ? "Unpin manual override" : "Pin manual override"}
									onClick={() => policyEngine.toggleOverride("spotlight", row.id)}
									className="btn btn-sm hidden text-faint sm:inline-flex">
									{row.overridden ? "Unpin" : "Pin"}
								</button>
							</li>
						))}
					</>
				)}
			</ul>

			{view.mode !== "off" && (
				<small id="poc-spotlight-xray" className="text-[11.5px] text-faint">
					{view.mode === "prompt"
						? view.hiddenSecretCount > 0 && view.hiddenCacheCount > 0
							? `Blocked by prompt: ${view.hiddenSecretCount} sensitive files + ${view.hiddenCacheCount.toLocaleString("en-US")} cache files (${view.hits.length} indexed, ${blockedMatches.length} blocked shown)`
							: `Blocked by prompt: ${view.filteredPaths} paths hidden (${view.hits.length} indexed, ${blockedMatches.length} blocked shown)`
						: `All Files mode: searching all ${view.totalPaths} paths unfiltered (personal & confidential files exposed)`}
				</small>
			)}

			<form id="poc-drop-form" className="flex flex-wrap items-center gap-2 pt-1" onSubmit={async (e) => {
				e.preventDefault();
				const added = await addWorkspaceTestFile(fileName, snippet);
				if (!added) return;
				if (query.trim() && !`${added} ${snippet}`.toLowerCase().includes(query.trim().toLowerCase())) setSpotlightQuery("");
				setFileName("");
				setSnippet("");
			}}>
				<input id="poc-drop-name" type="text" value={fileName} onChange={(e) => setFileName(e.currentTarget.value)}
					placeholder="My-Offer-Letter.pdf" className="field h-8 w-44 px-2.5 text-[12.5px]" />
				<input id="poc-drop-snippet" type="text" value={snippet} onChange={(e) => setSnippet(e.currentTarget.value)}
					placeholder="Contents (e.g. 2026 salary offer $245k)" className="field h-8 min-w-44 flex-1 px-2.5 text-[12.5px]" />
				<button id="poc-drop-btn" type="submit" disabled={!fileName.trim()} className="btn btn-sm">Drop test file</button>
				<button id="quick-drop-messy" type="button" onClick={() => void policyEngine.dropMessyRepo()} className="btn btn-sm text-muted">Drop messy repo</button>
				{desktop && (
					<button id="quick-open-spotlight" type="button" onClick={() => openSpotlight(query || "2026")} className="btn btn-sm">
						Spotlight (⌘K)
					</button>
				)}
				<button id="quick-spotlight-cli" type="button" onClick={() => void runCommandInTerminal("spotlight --status")} className="btn btn-sm text-muted">
					spotlight --status
				</button>
				{workspaceModified && (
					<button id="quick-reset-workspace" type="button" onClick={() => void policyEngine.resetWorkspace()} className="btn btn-sm text-muted">
						Reset /workspace
					</button>
				)}
			</form>
		</div>
	);
}

export function AutoSleepDemoBench({ autoCheck = false }: { autoCheck?: boolean }) {
	const exportState = usePolicyUi((s) => s.exportState), exportPct = usePolicyUi((s) => s.exportPct), exportPid = usePolicyUi((s) => s.exportPid);
	const localServerUp = usePolicyUi((s) => s.localServerUp), activePorts = usePolicyUi((s) => s.activePorts), sleepCheck = usePolicyUi((s) => s.sleepCheck);
	const policy = usePolicySnapshot().policies.find((p) => p.id === "auto-sleep");
	const mode = policy?.mode ?? "prompt", prompt = policy?.prompt ?? "";

	useEffect(() => { if (autoCheck) void testLeavingLaptop(); }, [autoCheck, mode, prompt]);

	const afterAction = () => { if (autoCheck) void testLeavingLaptop(); };
	const warnTone = mode === "off" || (mode === "on" && exportState !== "running");
	const errTone = mode === "on" && exportState === "running";
	const bannerTone: MarkTone = !sleepCheck ? "info"
		: sleepCheck.status === "evaluating" ? "active"
		: errTone ? "fail" : warnTone ? "warn" : sleepCheck.status === "awake" ? "pass" : "warn";

	return (
		<div id="auto-sleep-monitor" className="flex flex-col gap-3">
			<div className="flex flex-wrap items-center gap-2">
				<button id="sleep-start-export" type="button" onClick={() => void startDemoVideoExport().then(afterAction)} className="btn btn-sm">
					{exportState === "running" ? `Exporting Q4-Demo.mp4 (${exportPct}%)` : "Start export: Q4-Demo.mp4"}
				</button>
				<button id="sleep-start-server" type="button" onClick={() => void toggleDemoLocalServer().then(afterAction)}
					className={`btn btn-sm ${localServerUp ? "border-line-strong text-fg" : ""}`}>
					{localServerUp ? "Stop local server (:8080)" : "Start local server (:8080)"}
				</button>
				<button id="sleep-test-leave" type="button" onClick={() => void testLeavingLaptop()} className="btn btn-sm btn-primary">
					Test leaving laptop
				</button>
				{sleepCheck?.status === "suspended" && (
					<button id="sleep-wake-btn" type="button" onClick={wakeLaptopDemo} className="btn btn-sm text-muted">
						Reset check
					</button>
				)}
			</div>

			<div className="space-y-1.5">
				{(localServerUp || activePorts.length > 0) && (
					<div id="sleep-port-8080-pill" className="flex flex-wrap items-baseline gap-x-3">
						<PolicyMarker r="pass" />
						<span>TCP {(activePorts.length ? activePorts : [8080]).map((p) => `:${p}`).join(", ")} LISTEN (/proc/net/tcp)</span>
					</div>
				)}
				{exportState !== "idle" && (
					<div id="sleep-export-progress" className="flex flex-col gap-1">
						<div className="flex flex-wrap items-baseline gap-x-3">
							<PolicyMarker r={errTone ? "fail" : exportState === "done" ? "pass" : "active"} />
							<span className="text-fg">{exportState === "running" ? `Exporting Q4-Demo.mp4 · ${exportPct}%` : "Export Q4-Demo.mp4 · 100% finished"}</span>
							<span className="text-[11.5px] text-faint">{exportState === "running" ? `/tmp/export-q4-demo${exportPid ? ` (PID ${exportPid})` : ""}` : "/tmp/export.status=done"}</span>
						</div>
						<div className="h-0.5 w-full max-w-md bg-line-strong">
							<div className={`h-full transition-all duration-300 ${errTone ? "bg-err" : exportState === "done" ? "bg-ok" : "bg-fg"}`} style={{ width: `${exportPct}%` }} />
						</div>
					</div>
				)}
				{sleepCheck ? (
					<div id="sleep-status-banner" data-sleep-status={sleepCheck.status} className="flex flex-col gap-0.5">
						<div className="flex flex-wrap items-baseline gap-x-3">
							<PolicyMarker r={bannerTone} />
							<span className={errTone ? "text-err" : warnTone ? "text-warn" : "text-fg"}>{sleepCheck.headline}</span>
						</div>
						<small className="text-[11.5px] text-faint">
							{sleepCheck.detail}{sleepCheck.status !== "evaluating" ? ` (${sleepCheck.latencyMs} ms · ${sleepCheck.engine})` : ""}
						</small>
					</div>
				) : (
					<div id="sleep-status-banner" data-sleep-status="idle" className="flex flex-wrap items-baseline gap-x-3 text-faint">
						<PolicyMarker r="info" />
						<span>Start an export or leave the shell idle, then click "Test leaving laptop" to inspect Linux /proc.</span>
					</div>
				)}
			</div>
		</div>
	);
}

export function FocusInternetDemoBench({ promptText }: { promptText: string }) {
	const browser = usePolicyUi((s) => s.browser), lastPacket = usePolicyUi((s) => s.lastKernelPacket), simClock = usePolicyUi((s) => s.simClock);
	const [addressInput, setAddressInput] = useState(browser.url);
	const [justChecked, setJustChecked] = useState(false);
	useEffect(() => { setAddressInput(browser.url); }, [browser.url]);
	useEffect(() => {
		if (!browser.visitSeq || browser.loading) return;
		setJustChecked(true);
		const t = setTimeout(() => setJustChecked(false), 750);
		return () => clearTimeout(t);
	}, [browser.visitSeq, browser.loading]);
	const card = Object.entries(SITE_PREVIEWS).find(([h]) => browser.host.includes(h))?.[1];
	const clockOpt = SIM_CLOCK_OPTIONS.find((c) => c.id === simClock) ?? SIM_CLOCK_OPTIONS[0]!;
	const handleVisit = () => { void visitFocusBrowserSite(addressInput, true); };

	return (
		<div id="focus-mini-browser" className="flex flex-col gap-3.5">
			<fieldset className="flex flex-col gap-1.5">
				<div className="flex flex-wrap items-baseline justify-between gap-3 text-[11.5px] text-faint">
					<legend>Simulated OS clock</legend>
					<span>passed to /etc/policy/internet.prompt &amp; kernel TLS SNI</span>
				</div>
				<div className="flex flex-wrap gap-x-5 gap-y-1" role="radiogroup" aria-label="Simulated OS clock">
					{SIM_CLOCK_OPTIONS.map((opt) => (
						<TermRadio key={opt.id} id={`sim-clock-${opt.id}`} name="sim-clock" checked={simClock === opt.id}
							label={opt.label} onPick={() => void setSimClock(opt.id)} />
					))}
				</div>
			</fieldset>

			<form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); handleVisit(); }}>
				<input id="focus-browser-url" type="text" value={addressInput} onChange={(e) => setAddressInput(e.currentTarget.value)}
					placeholder="slack.com, github.com, youtube.com…" autoCapitalize="off" autoComplete="off" spellCheck={false}
					className="field h-8 min-w-48 flex-1 px-2.5 text-[12.5px]" />
				<button id="focus-browser-go" type="submit" disabled={browser.loading} className="btn btn-sm btn-primary">
					{browser.loading ? "Checking…" : justChecked ? "Checked" : "Visit"}
				</button>
				<button id="internet-test-wget-cli" type="button" className="btn btn-sm"
					onClick={() => void runCommandInTerminal(`wget -S --spider -T 6 https://${browser.host || "slack.com"}`)}
					title="Run real Linux guest wget over kernel NetStack TLS SNI">
					Test wget {browser.host || "slack.com"} in Linux
				</button>
			</form>

			<div className="flex flex-wrap items-center gap-1.5">
				{FOCUS_INTERNET_SITES.map((s) => {
					const active = browser.url.toLowerCase() === s.label.toLowerCase();
					return (
						<button key={s.id} id={`focus-site-pill-${s.id}`} data-site={s.label} type="button" onClick={() => void visitFocusBrowserSite(s.label, true)}
							className={`btn btn-sm ${active ? "border-line-strong text-fg" : "text-muted"}`}>
							{s.label}
						</button>
					);
				})}
			</div>

			<div id="focus-browser-viewport" data-browser-allow={String(browser.allow)} data-visit-seq={String(browser.visitSeq)} className="space-y-1.5">
				{browser.loading ? (
					<div className="flex flex-wrap items-baseline gap-x-3 text-muted">
						<PolicyMarker r="active" />
						<span>Checking /etc/policy/internet.prompt for {browser.host} at {clockOpt.label}…</span>
					</div>
				) : browser.allow ? (
					<div className="flex flex-col gap-0.5">
						<div className="flex flex-wrap items-baseline gap-x-3">
							<PolicyMarker r="pass" />
							<span className="text-fg">Connected · https://{browser.url}</span>
							<span className="text-[11.5px] text-faint">
								{browser.reason} ({browser.latencyMs > 0 ? `${browser.latencyMs} ms` : "0 ms cached"}) · {clockOpt.label}
								{browser.visitSeq > 0 ? ` · check #${browser.visitSeq}` : ""}
							</span>
						</div>
						<small className="text-[11.5px] text-faint">{card ? `${card.title}: ${card.desc}` : "TLS 1.3 handshake permitted by /etc/policy/internet.prompt."}</small>
					</div>
				) : (
					<div id="focus-paused-card" className="flex flex-col gap-0.5">
						<div className="flex flex-wrap items-baseline gap-x-3">
							<PolicyMarker r="warn" />
							<span className="text-warn">Paused · {browser.host}</span>
							<span className="text-[11.5px] text-faint">
								{browser.reason} ({browser.latencyMs > 0 ? `${browser.latencyMs} ms` : "0 ms cached"}) · {clockOpt.label}
								{browser.visitSeq > 0 ? ` · check #${browser.visitSeq}` : ""}
							</span>
						</div>
						<small className="truncate text-[11.5px] text-faint">Blocked by /etc/policy/internet.prompt ("{promptText}")</small>
					</div>
				)}
				{lastPacket && (
					<div id="kernel-sni-last-packet" className="flex flex-wrap items-baseline gap-x-3">
						<PolicyMarker r={lastPacket.allow ? "pass" : "fail"} />
						<span className={lastPacket.allow ? "text-ok" : "text-err"}>
							{lastPacket.allow ? "ALLOWED" : "TCP RST"} · {lastPacket.host}:{lastPacket.port}
						</span>
						<span className="text-[11.5px] text-faint">Linux 7.3 NetStack TLS SNI ({lastPacket.reason})</span>
					</div>
				)}
			</div>
		</div>
	);
}

function ClipboardBench({ mode, promptText }: { mode: PolicyMode; promptText: string }) {
	const clipDest = usePolicyUi((s) => s.clipDest);
	const destOpt = CLIPBOARD_DEST_OPTIONS.find((d) => d.id === clipDest) ?? CLIPBOARD_DEST_OPTIONS[1]!;
	const [selectedId, setSelectedId] = useState(CLIPBOARD_SUBJECTS[1]!.id);
	const [payload, setPayload] = useState(CLIPBOARD_SUBJECTS[1]!.content ?? "");
	const [label, setLabel] = useState(CLIPBOARD_SUBJECTS[1]!.label);
	const [verdict, setVerdict] = useState<{ allow: boolean; reason: string; latencyMs: number; evaluating: boolean }>({
		allow: false, reason: "Secret key blocked in chat", latencyMs: 1, evaluating: false,
	});

	useEffect(() => {
		let cancelled = false;
		const timer = setTimeout(() => {
			setVerdict((v) => ({ ...v, evaluating: true }));
			const preset = CLIPBOARD_SUBJECTS.find((s) => s.id === selectedId && s.content === payload);
			const snippet = payload.replace(/\s+/g, " ").trim().slice(0, 120);
			const item = {
				id: preset?.id ?? "clip-custom",
				label: preset?.label ?? (label || "clipboard-paste.txt"),
				meta: `${preset?.meta ?? "Clipboard paste buffer"} · Payload: ${snippet} · ${destOpt.context}`,
				content: payload,
				secret: preset?.secret,
			};
			void policyEngine.evaluateItems("clipboard", [item]).then((res) => {
				if (cancelled) return;
				const dec = res.decisions[0] ?? { id: item.id, allow: false, reason: "Blocked" };
				setVerdict({ allow: dec.allow, reason: dec.reason, latencyMs: res.latencyMs, evaluating: false });
			});
		}, 40);
		return () => { cancelled = true; clearTimeout(timer); };
	}, [selectedId, payload, label, destOpt.context, mode, promptText]);

	const pickPreset = (s: (typeof CLIPBOARD_SUBJECTS)[number]) => {
		setSelectedId(s.id);
		setLabel(s.label);
		setPayload(s.content ?? "");
	};

	const runManualPaste = async () => {
		const snippet = payload.replace(/\s+/g, " ").trim().slice(0, 120);
		const res = await policyEngine.evaluateItems("clipboard", [{
			id: selectedId || "clip-custom",
			label: label || "clipboard-paste.txt",
			meta: `Clipboard paste · Payload: ${snippet} · ${destOpt.context}`,
			content: payload,
		}], { recordAudit: true });
		const dec = res.decisions[0]!;
		setVerdict({ allow: dec.allow, reason: dec.reason, latencyMs: res.latencyMs, evaluating: false });
	};

	return (
		<div id="clipboard-bench" className="flex flex-col gap-3.5">
			<fieldset className="flex flex-col gap-1.5">
				<div className="flex flex-wrap items-baseline justify-between gap-3 text-[11.5px] text-faint">
					<legend>Paste destination</legend>
					<span>active target window receiving ⌘V</span>
				</div>
				<div className="flex flex-wrap gap-x-5 gap-y-1" role="radiogroup" aria-label="Paste destination">
					{CLIPBOARD_DEST_OPTIONS.map((opt) => (
						<TermRadio key={opt.id} id={`clip-dest-${opt.id}`} name="clip-dest" checked={clipDest === opt.id}
							label={opt.label} onPick={() => void setClipboardDest(opt.id)} />
					))}
				</div>
			</fieldset>

			<div className="flex flex-wrap items-center gap-2">
				{CLIPBOARD_SUBJECTS.map((s) => {
					const active = selectedId === s.id && payload === (s.content ?? "");
					return (
						<button key={s.id} id={`clip-payload-${s.id}`} type="button" onClick={() => pickPreset(s)}
							className={`btn btn-sm ${active ? "border-line-strong text-fg" : "text-muted"}`}>
							{s.label}
						</button>
					);
				})}
				<button id="clip-test-paste" type="button" onClick={() => void runManualPaste()} className="btn btn-sm btn-primary ml-auto">
					Test ⌘V paste
				</button>
			</div>

			<textarea id="clip-payload-input" aria-label="Clipboard payload" rows={2} value={payload}
				onChange={(e) => { setSelectedId("clip-custom"); setLabel("custom-clipboard"); setPayload(e.currentTarget.value); }}
				spellCheck={false} className="field w-full resize-y px-2.5 py-1.5 font-mono text-[12px] text-fg" />

			<div id="clip-paste-result" data-paste-allow={String(verdict.allow)} className="flex flex-wrap items-baseline gap-x-3">
				<PolicyMarker r={verdict.evaluating ? "active" : verdict.allow ? "pass" : "fail"} />
				<span className={verdict.allow ? "text-fg" : "text-err"}>
					{verdict.allow ? `Pasted into ${destOpt.shortLabel}` : `Paste blocked in ${destOpt.shortLabel}`}
				</span>
				<span className="text-[11.5px] text-faint">{verdict.reason} ({verdict.latencyMs} ms)</span>
			</div>
		</div>
	);
}

function AgentSandboxBench() {
	const snap = usePolicySnapshot(), rows = snap.ledgers["agent-net"]?.rows ?? [];
	const [tested, setTested] = useState<{ label: string; allow: boolean; reason: string; latencyMs: number } | null>(null);
	const allowedCount = rows.filter((r) => r.allow).length, blockedCount = rows.length - allowedCount;

	const testSocket = async (item: (typeof AGENT_NET_SUBJECTS)[number]) => {
		const res = await policyEngine.evaluateItems("agent-net", [item], { recordAudit: true });
		const dec = res.decisions[0]!;
		setTested({ label: item.label, allow: dec.allow, reason: dec.reason, latencyMs: res.latencyMs });
	};

	const runFullSim = async () => {
		await policyEngine.refreshLedger("agent-net");
		const latest = policyEngine.getSnapshot().ledgers["agent-net"];
		const blocked = latest?.rows.find((r) => !r.allow) ?? latest?.rows[0];
		if (blocked) setTested({ label: blocked.label, allow: blocked.allow, reason: blocked.reason, latencyMs: latest?.latencyMs ?? 1 });
	};

	return (
		<div id="agent-sandbox-bench" className="flex flex-col gap-3">
			<div className="flex flex-wrap items-center gap-2">
				<button id="agent-run-sim" type="button" onClick={() => void runFullSim()} className="btn btn-sm btn-primary">
					Simulate npm install + agent run
				</button>
				{AGENT_NET_SUBJECTS.map((s) => (
					<button key={s.id} id={`agent-sock-${s.id}`} type="button" onClick={() => void testSocket(s)} className="btn btn-sm text-muted">
						{s.label.split(" -> ")[0]}
					</button>
				))}
			</div>
			<div id="agent-sim-summary" className="flex flex-wrap items-baseline gap-x-3">
				<PolicyMarker r={blockedCount > 0 && allowedCount > 0 ? "pass" : allowedCount === rows.length ? "warn" : "fail"} />
				<span className="text-fg">{allowedCount} outbound sockets SYN-ACK allowed · {blockedCount} sockets TCP RST blocked</span>
			</div>
			{tested && (
				<div id="agent-socket-result" data-socket-allow={String(tested.allow)} className="flex flex-wrap items-baseline gap-x-3">
					<PolicyMarker r={tested.allow ? "pass" : "fail"} />
					<span className={tested.allow ? "text-ok" : "text-err"}>
						{tested.allow ? "SYN-ACK · Allowed" : "TCP RST · Blocked"} · {tested.label}
					</span>
					<span className="text-[11.5px] text-faint">{tested.reason} ({tested.latencyMs} ms)</span>
				</div>
			)}
		</div>
	);
}

function HotspotBench({ mode }: { mode: PolicyMode }) {
	const hotspotLink = usePolicyUi((s) => s.hotspotLink), snap = usePolicySnapshot();
	const rows = snap.ledgers.hotspot?.rows ?? [];
	const linkOpt = HOTSPOT_LINK_OPTIONS.find((l) => l.id === hotspotLink) ?? HOTSPOT_LINK_OPTIONS[0]!;
	const activeCount = rows.filter((r) => r.allow).length;
	const pausedGb = rows.filter((r) => !r.allow).reduce((sum, r) => {
		const m = /(\d+(?:\.\d+)?)\s*GB/i.exec(r.label);
		return sum + (m ? Number.parseFloat(m[1]!) : 0);
	}, 0);

	return (
		<div id="hotspot-bench" className="flex flex-col gap-3">
			<fieldset className="flex flex-col gap-1.5">
				<div className="flex flex-wrap items-baseline justify-between gap-3 text-[11.5px] text-faint">
					<legend>Network connection</legend>
					<span>link state passed to /etc/policy/hotspot.prompt</span>
				</div>
				<div className="flex flex-wrap gap-x-5 gap-y-1" role="radiogroup" aria-label="Active network link">
					{HOTSPOT_LINK_OPTIONS.map((opt) => (
						<TermRadio key={opt.id} id={`hotspot-link-${opt.id}`} name="hotspot-link" checked={hotspotLink === opt.id}
							label={opt.label} onPick={() => void setHotspotLink(opt.id)} />
					))}
				</div>
			</fieldset>
			<div id="hotspot-summary" data-hotspot-link={hotspotLink} className="flex flex-wrap items-baseline gap-x-3">
				{mode === "off" && linkOpt.metered ? (
					<>
						<PolicyMarker r="warn" />
						<span className="text-warn">All {rows.length} transfers active · 14.5 GB background sync burning {linkOpt.shortLabel} quota</span>
					</>
				) : pausedGb > 0 ? (
					<>
						<PolicyMarker r="pass" />
						<span className="text-fg">{activeCount} essential streams active · {pausedGb.toFixed(1)} GB paused on {linkOpt.shortLabel}</span>
					</>
				) : (
					<>
						<PolicyMarker r="pass" />
						<span className="text-fg">All {activeCount} transfers active · {linkOpt.metered ? linkOpt.label : "Unmetered office fiber"}</span>
					</>
				)}
			</div>
		</div>
	);
}

function DeleteGuardBench() {
	const lastRm = usePolicyUi((s) => s.lastRmResult), snap = usePolicySnapshot();
	const workspaceModified = snap.workspace.length !== 10 || !snap.workspace.some((w) => w.id.includes("node_modules")) || !snap.workspace.some((w) => w.id.includes("Library/Caches"));

	return (
		<div id="delete-guard-bench" className="flex flex-col gap-3">
			<div className="flex flex-wrap items-center gap-2">
				{RM_TARGETS.map((t) => (
					<button key={t.id} id={t.id} type="button" onClick={() => void runGuardedRmTest(t.path)} className="btn btn-sm">
						{t.label}
					</button>
				))}
				{(workspaceModified || lastRm?.exitCode === 0) && (
					<button id="quick-restore-workspace" type="button" onClick={() => { policyEngine.resetWorkspace(); }} className="btn btn-sm text-muted">
						Restore /workspace
					</button>
				)}
			</div>
			{lastRm ? (
				<div id="rm-status-banner" data-rm-exit={String(lastRm.exitCode)} className="flex flex-wrap items-baseline gap-x-3">
					<PolicyMarker r={lastRm.exitCode === 0 ? "pass" : "fail"} />
					<span className={lastRm.exitCode === 0 ? "text-fg" : "text-err"}>
						exit {lastRm.exitCode} · rm -rf {lastRm.target}
					</span>
					<span className="text-[11.5px] text-faint">{lastRm.detail}</span>
				</div>
			) : (
				<small className="text-[11.5px] text-faint">Click any `rm -rf` command above to test live Linux userland deletion against /etc/policy/rm-guard.prompt.</small>
			)}
		</div>
	);
}

function NotificationsBench() {
	const snap = usePolicySnapshot(), burstRunning = usePolicyUi((s) => s.burstRunning);
	const [sender, setSender] = useState("Stripe Billing");
	const [msg, setMsg] = useState("Enterprise customer upgraded to $48k/yr annual plan");

	return (
		<div id="notifications-bench" className="flex flex-col gap-3">
			<div className="flex flex-wrap items-center gap-2">
				<button id="quick-fire-notifications" type="button" disabled={burstRunning} onClick={() => void runChaoticNotificationBurst()} className="btn btn-sm btn-primary">
					{burstRunning ? "Streaming 6 alerts…" : "Fire 6 incoming alerts"}
				</button>
				<button id="quick-focus-cli" type="button" onClick={() => void runCommandInTerminal('notify-send "PagerDuty" "SEV-1 prod api-gateway 502 spike"')} className="btn btn-sm">
					notify-send in Terminal
				</button>
				{snap.notifications.length > 0 && (
					<button id="focus-clear-feed" type="button" onClick={() => policyEngine.clearNotifications()} className="btn btn-sm text-muted">
						Clear
					</button>
				)}
			</div>
			<form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void policyEngine.fireNotification(sender, msg); }}>
				<input id="custom-notif-sender" type="text" value={sender} onChange={(e) => setSender(e.currentTarget.value)}
					placeholder="App / Sender" className="field h-8 w-40 px-2.5 text-[12.5px]" />
				<input id="custom-notif-msg" type="text" value={msg} onChange={(e) => setMsg(e.currentTarget.value)}
					placeholder="Notification message…" className="field h-8 min-w-48 flex-1 px-2.5 text-[12.5px]" />
				<button id="quick-send-custom-notif" type="submit" className="btn btn-sm">Send alert</button>
			</form>
			{snap.notifications.length > 0 && (
				<ul id="focus-live-feed" className="space-y-1.5">
					{snap.notifications.slice(0, 8).map((n) => (
						<li key={n.id} data-notif-delivered={String(n.delivered)} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 sm:grid sm:grid-cols-[auto_minmax(130px,26%)_minmax(0,1fr)]">
							<PolicyMarker r={n.delivered ? "pass" : "warn"} />
							<span className={n.delivered ? "text-fg" : "text-muted"}>{n.sender}</span>
							<span className="min-w-0 truncate text-[11.5px] text-faint">
								{n.delivered ? "Delivered" : "Muted"} ({n.reason}, {n.latencyMs} ms) · {n.message}
							</span>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

export function PolicyLiveBench({ policy }: { policy: PolicySetting }) {
	const snap = usePolicySnapshot();
	const rows = snap.ledgers[policy.id]?.rows ?? [];
	const [testSubject, setTestSubject] = useState(""), [testMeta, setTestMeta] = useState("");
	if (policy.id === "spotlight") return <SpotlightBench />;
	if (policy.id === "auto-sleep") return <AutoSleepDemoBench autoCheck />;
	if (policy.id === "internet") return <FocusInternetDemoBench promptText={policy.prompt} />;
	if (policy.id === "clipboard") return <ClipboardBench mode={policy.mode} promptText={policy.prompt} />;
	if (policy.id === "agent-net") return <AgentSandboxBench />;
	if (policy.id === "hotspot") return <HotspotBench mode={policy.mode} />;
	if (policy.id === "rm-guard") return <DeleteGuardBench />;
	if (policy.id === "focus") return <NotificationsBench />;
	return (
		<div className="flex flex-col gap-2.5">
			<form className="flex flex-wrap items-center gap-2" onSubmit={(e) => {
				e.preventDefault();
				if (!testSubject.trim()) return;
				void policyEngine.addTestInput(policy.id, testSubject, testMeta);
				setTestSubject("");
				setTestMeta("");
			}}>
				<input id="custom-policy-subject" type="text" value={testSubject} onChange={(e) => setTestSubject(e.currentTarget.value)}
					placeholder="Subject to evaluate (path, URL, port, snippet…)" className="field h-8 min-w-48 flex-1 px-2.5 text-[12.5px]" />
				<input id="custom-policy-meta" type="text" value={testMeta} onChange={(e) => setTestMeta(e.currentTarget.value)}
					placeholder="Optional context" className="field h-8 w-44 px-2.5 text-[12.5px]" />
				<button id="custom-policy-add-test" type="submit" className="btn btn-sm">Add test subject</button>
			</form>
			{rows[0] && (
				<div>
					<button id="custom-policy-run-cli" type="button" className="btn btn-sm"
						onClick={() => void runCommandInTerminal(`policy check ${shQuote(policy.id)} ${shQuote(rows[0]!.label)}`)}>
						Run `policy check {policy.id} {shQuote(rows[0]!.label.slice(0, 28))}` in Terminal
					</button>
				</div>
			)}
		</div>
	);
}

export function PolicyPane({ policyId }: { policyId: string }) {
	const snap = usePolicySnapshot();
	const policy = snap.policies.find((p) => p.id === policyId), ledger = snap.ledgers[policyId];

	useEffect(() => { void policyEngine.ensureEvaluated(policyId); }, [policyId]);
	if (!policy) return <p className="text-muted">Policy not found in /etc/policy.</p>;

	const rows = ledger?.rows ?? [], allowedCount = rows.filter((r) => r.allow).length, deniedCount = rows.length - allowedCount;
	const hasOverrides = rows.some((r) => r.overridden), denyTone = denyToneFor(policy.id);
	const recentAudit = snap.audit.filter((a) => a.policyId === policy.id).slice(0, 5);

	return (
		<div id={`policy-pane-${policy.id}`} data-policy-id={policy.id} className="flex max-w-4xl flex-col gap-2 sm:gap-5">
			<PolicyModeSwitch policy={policy} />
			<PolicyPromptCard policy={policy} />

			<div className="[&>h3]:mt-1 [&>h3]:mb-1.5 sm:[&>h3]:mt-6 sm:[&>h3]:mb-3">
				<H3>Live test</H3>
				<PolicyLiveBench policy={policy} />
			</div>

			<div id="policy-ledger">
				<H3>Decision ledger ({allowedCount} {policy.allowLabel.toLowerCase()}, {deniedCount} {policy.denyLabel.toLowerCase()})</H3>
				<ul className="space-y-1.5">
					{rows.map((row) => {
						const exposed = policy.id === "spotlight" && policy.mode === "on" && row.secret && row.allow;
						const tone: MarkTone = exposed ? "fail" : row.allow ? "pass" : denyTone;
						return (
							<li key={row.id} data-ledger-item={row.id} data-ledger-allow={String(row.allow)}
								className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:grid sm:grid-cols-[auto_minmax(140px,40%)_minmax(0,1fr)_auto]">
								<PolicyMarker r={tone} />
								<code className={`min-w-0 break-all sm:truncate ${row.allow ? "text-fg" : "text-muted"}`}>{row.label}</code>
								<span className="min-w-0 max-w-full truncate text-[11.5px] text-faint">
									{exposed ? <span className="text-err">Exposed on screen-share · {row.reason}</span>
										: <>{row.allow ? policy.allowLabel : policy.denyLabel} · {row.reason}</>}
								</span>
								<button type="button" title={row.overridden ? "Unpin manual override" : "Pin manual override"}
									onClick={() => policyEngine.toggleOverride(policy.id, row.id)}
									className={`btn btn-sm ${row.overridden ? "border-line-strong text-fg" : "text-faint"}`}>
									{row.overridden ? "Unpin" : "Pin"}
								</button>
							</li>
						);
					})}
				</ul>
				{hasOverrides && (
					<div className="mt-2.5">
						<button type="button" onClick={() => policyEngine.clearOverrides(policy.id)} className="btn btn-sm text-muted">
							Clear manual pins
						</button>
					</div>
				)}
			</div>

			{recentAudit.length > 0 && (
				<div id="policy-recent-events">
					<H3>Recent evaluations ({recentAudit.length})</H3>
					<ul className="space-y-1">
						{recentAudit.map((ev) => (
							<li key={ev.seq} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 sm:grid sm:grid-cols-[auto_minmax(180px,44%)_minmax(0,1fr)]">
								<PolicyMarker r={ev.allow ? "pass" : denyTone} />
								<code className="min-w-0 break-all text-fg sm:truncate">{ev.subject}</code>
								<span className="min-w-0 truncate text-[11.5px] text-faint">
									{ev.allow ? policy.allowLabel : policy.denyLabel} · {ev.reason} ({ev.latencyMs} ms)
								</span>
							</li>
						))}
					</ul>
				</div>
			)}
		</div>
	);
}

export function NewPolicyPane({ onCreated }: { onCreated: (policyId: string) => void }) {
	const [slug, setSlug] = useState("git-push-guard"), [title, setTitle] = useState("Git Push Guard");
	const [prompt, setPrompt] = useState("Allow pushing feature branches to origin. Block force-pushing to main or committing .env and SSH key files.");
	const [creating, setCreating] = useState(false);
	const cleanSlug = sanitizePolicySlug(slug);
	const createFromInit = async (init: Partial<PolicySetting> & { id: string; prompt: string }) => {
		setCreating(true);
		try { const created = await policyEngine.registerPolicy({ ...init, custom: true }); onCreated(created.id); } finally { setCreating(false); }
	};

	return (
		<div id="new-policy-pane" className="flex max-w-4xl flex-col gap-5">
			<p className="text-muted">
				Any OS subsystem or script can mount a policy file at <code className="text-fg">/etc/policy/&lt;slug&gt;.prompt</code> and query it from Linux with <code className="text-fg">policy check &lt;slug&gt; &lt;subject&gt;</code>.
			</p>
			<div>
				<H3>Starter templates</H3>
				<div className="flex flex-wrap gap-2">
					{CUSTOM_POLICY_TEMPLATES.map((tpl) => (
						<button key={tpl.id} id={`template-policy-${tpl.id}`} type="button" disabled={creating} onClick={() => void createFromInit(tpl)} className="btn btn-sm">
							+ {tpl.title} (/etc/policy/{tpl.id}.prompt)
						</button>
					))}
				</div>
			</div>
			<form className="flex flex-col gap-4" onSubmit={(e) => {
				e.preventDefault();
				if (!cleanSlug || !prompt.trim()) return;
				void createFromInit({
					id: cleanSlug, title: title.trim() || cleanSlug, prompt: prompt.trim(), custom: true,
					testInputs: [
						{ id: `${cleanSlug}-1`, label: "git push origin feat/prompt-policy", meta: "clean feature branch push" },
						{ id: `${cleanSlug}-2`, label: "git push --force origin main", meta: "destructive force-push to main" },
						{ id: `${cleanSlug}-3`, label: "git add .env.production && git commit", meta: "staging .env credentials" },
					],
				});
			}}>
				<H3>Custom policy file</H3>
				<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
					<Field label="Policy slug (/etc/policy/<slug>.prompt)">
						<input id="new-policy-slug" type="text" value={slug} onChange={(e) => setSlug(e.currentTarget.value)}
							className="field h-8 px-2.5 text-[12.5px]" placeholder="e.g. git-push-guard" />
					</Field>
					<Field label="Display title">
						<input id="new-policy-title" type="text" value={title} onChange={(e) => setTitle(e.currentTarget.value)}
							className="field h-8 px-2.5 text-[12.5px]" placeholder="e.g. Git Push Guard" />
					</Field>
				</div>
				<Field label="Policy rule">
					<textarea id="new-policy-prompt" rows={3} value={prompt} onChange={(e) => setPrompt(e.currentTarget.value)}
						className="field w-full resize-y px-2.5 py-1.5 text-[12.5px]" />
				</Field>
				<div className="flex flex-wrap items-center justify-between gap-2">
					<small className="text-[11.5px] text-faint">Creates /etc/policy/{cleanSlug || "custom"}.prompt</small>
					<button id="create-policy-submit" type="submit" disabled={creating || !cleanSlug || !prompt.trim()} className="btn btn-sm btn-primary">
						Create OS policy
					</button>
				</div>
			</form>
		</div>
	);
}
