// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Pooya Parsa <pooya@pi0.io>
// System Settings panes for Prompt-as-an-OS-Setting (/etc/policy/*.prompt):
// shared [ Off | On | ✦ Prompt ] switch, natural-language prompt editor + presets,
// Auto-Sleep /proc monitor, Focus Internet mini-browser + kernel TLS SNI status,
// Spotlight / Focus / rm-guard test benches, live audit ledger, and New Policy creator.

import { useEffect, useState } from "react";
import {
	CUSTOM_POLICY_TEMPLATES, FOCUS_INTERNET_SITES, openSpotlight, policyEngine,
	runChaoticNotificationBurst, runCommandInTerminal, shQuote, startDemoVideoExport,
	testLeavingLaptop, toggleDemoLocalServer, usePolicySnapshot, usePolicyUi,
	visitFocusBrowserSite, wakeLaptopDemo,
} from "../policy-ui.ts";
import { sanitizePolicySlug, type PolicyMode, type PolicySetting } from "../sdk.ts";
import { BellIcon, ErrIcon, LayersIcon, LockIcon, MoonIcon, NetIcon, PauseIcon, PlayIcon, PromptIcon, SearchIcon, ShieldIcon } from "./icons.tsx";

export const SITE_PREVIEWS: Record<string, { title: string; badge?: string; desc: string }> = {
	"docs.google.com": { title: "Q4 Board Deck · Slide 14 of 18", badge: "3 collaborators live", desc: "ARR growth, enterprise pipeline milestones, and 2026 operating plan synced cleanly." },
	"github.com": { title: "anusheel/unkernel · Pull Requests", badge: "CI passing", desc: "Prompt-as-an-OS-Setting (/etc/policy/*.prompt): kernel TLS SNI filter and live MemoryFs sync." },
	"wikipedia.org": { title: "Operating System Policy Architecture · Wikipedia", desc: "Separation of mechanism and policy allows user-defined rules to govern kernel subsystems." },
};

export function PolicyModeSwitch({ policy, idPrefix = "policy-mode", compact = false, large = false }: { policy: PolicySetting; idPrefix?: string; compact?: boolean; large?: boolean }) {
	return (
		<div role="radiogroup" aria-label={`${policy.title} mode`} className={`${large ? "grid w-full grid-cols-3 rounded-xl p-1" : "inline-flex flex-none rounded-lg p-0.5"} border border-line-strong bg-bg ${compact ? "text-[11.5px]" : ""}`}>
			{(["off", "on", "prompt"] as const).map((m: PolicyMode) => {
				const active = policy.mode === m, label = m === "off" ? policy.offModeLabel : m === "on" ? policy.onModeLabel : "✦ Prompt";
				return (
					<button key={m} id={`${idPrefix}-${m}`} data-policy-mode={m} type="button" role="radio" aria-checked={active}
						onClick={() => void policyEngine.setMode(policy.id, m)}
						className={`rounded-lg font-medium transition-colors select-none ${large ? "h-10 px-4 text-[15px]" : compact ? "px-2 py-0.5" : "h-7 px-3.5 text-[12.5px]"} ${
							active ? (m === "prompt" ? "bg-fg text-bg shadow-sm" : m === "on" ? "bg-warn/20 text-warn ring-1 ring-warn/50" : "bg-ink/15 text-fg") : "text-muted hover:text-fg"
						}`}>
						{label}
					</button>
				);
			})}
		</div>
	);
}

function AutoSleepDemoBench() {
	const exportState = usePolicyUi((s) => s.exportState), exportPct = usePolicyUi((s) => s.exportPct), exportPid = usePolicyUi((s) => s.exportPid);
	const localServerUp = usePolicyUi((s) => s.localServerUp), activePorts = usePolicyUi((s) => s.activePorts), sleepCheck = usePolicyUi((s) => s.sleepCheck);
	return (
		<div id="auto-sleep-monitor" className="rounded-xl border border-line-strong bg-ink/4 p-3.5">
			<div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-2">
					<span className="text-[11.5px] font-semibold tracking-wide text-faint uppercase">Live Activity &amp; Sleep Monitor</span>
					{(localServerUp || activePorts.length > 0) && (
						<span id="sleep-port-8080-pill" className="inline-flex items-center gap-1 rounded-full bg-ok/15 px-2 py-0.5 font-mono text-[10.5px] font-medium text-ok">
							<span className="size-1.5 rounded-full bg-ok" /><span>TCP {(activePorts.length ? activePorts : [8080]).map((p) => `:${p}`).join(", ")} active</span>
						</span>
					)}
				</div>
				<span className="font-mono text-[11px] text-faint">Reads live Linux /proc &amp; /proc/net/tcp</span>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				<button id="sleep-start-export" type="button" onClick={() => void startDemoVideoExport()} className="btn btn-sm">
					<PlayIcon size={13} /><span>{exportState === "running" ? `Exporting Q4-Demo.mp4 (${exportPct}%)` : "Start Export: Q4-Demo.mp4"}</span>
				</button>
				<button id="sleep-start-server" type="button" onClick={() => void toggleDemoLocalServer()} className={`btn btn-sm ${localServerUp ? "border-ok/50 text-ok" : ""}`}>
					<LayersIcon size={13} /><span>{localServerUp ? "Stop Local App (:8080)" : "Start Local App (:8080)"}</span>
				</button>
				<button id="sleep-test-leave" type="button" onClick={() => void testLeavingLaptop()} className="btn btn-sm btn-primary">
					<MoonIcon size={13} /><span>Test Leaving Laptop (Background Tab)</span>
				</button>
			</div>
			{exportState !== "idle" && (
				<div id="sleep-export-progress" className="mt-3 rounded-lg border border-line bg-bg/85 px-3 py-2">
					<div className="flex items-center justify-between text-[12px]">
						<span className="font-medium text-fg">{exportState === "running" ? `Exporting Q4-Demo.mp4 · ${exportPct}%` : "Export Q4-Demo.mp4 · 100% Finished"}</span>
						<span className="font-mono text-[11px] text-faint">{exportState === "running" ? `/tmp/export-q4-demo${exportPid ? ` (PID ${exportPid})` : ""}` : "/tmp/export.status = done"}</span>
					</div>
					<div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-ink/12">
						<div className={`h-full rounded-full transition-all duration-300 ${exportState === "done" ? "bg-ok" : "bg-accent"}`} style={{ width: `${exportPct}%` }} />
					</div>
				</div>
			)}
			{sleepCheck ? (
				<div id="sleep-status-banner" data-sleep-status={sleepCheck.status}
					className={`mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-lg border px-3.5 py-2.5 ${
						sleepCheck.status === "awake" ? "border-ok/45 bg-ok/12" : sleepCheck.status === "suspended" ? "border-accent/45 bg-accent/10" : "border-line-strong bg-bg/80"
					}`}>
					<div className="min-w-0 flex-1">
						<div className={`text-[12.5px] font-semibold ${sleepCheck.status === "awake" ? "text-ok" : "text-fg"}`}>{sleepCheck.headline}</div>
						<div className="mt-0.5 text-[11.5px] text-muted">{sleepCheck.detail}</div>
					</div>
					<div className="flex items-center gap-2">
						{sleepCheck.status !== "evaluating" && <span className="font-mono text-[10.5px] text-faint">{sleepCheck.latencyMs} ms · {sleepCheck.engine}</span>}
						{sleepCheck.status === "suspended" && <button id="sleep-wake-btn" type="button" onClick={wakeLaptopDemo} className="btn btn-sm">Reset Check</button>}
					</div>
				</div>
			) : (
				<div id="sleep-status-banner" data-sleep-status="idle" className="mt-3 rounded-lg border border-line bg-bg/60 px-3 py-2 text-[12px] text-faint">
					Start an export (or leave the shell idle) and click <span className="font-medium text-fg">Test Leaving Laptop</span> to watch live <code className="font-mono">/proc</code> evaluation.
				</div>
			)}
		</div>
	);
}

function FocusInternetDemoBench({ promptText }: { promptText: string }) {
	const browser = usePolicyUi((s) => s.browser), lastPacket = usePolicyUi((s) => s.lastKernelPacket);
	const [addressInput, setAddressInput] = useState(browser.url);
	useEffect(() => { setAddressInput(browser.url); }, [browser.url]);
	const card = Object.entries(SITE_PREVIEWS).find(([h]) => browser.host.includes(h))?.[1];

	return (
		<div id="focus-mini-browser" className="overflow-hidden rounded-xl border border-line-strong bg-bg/90">
			<div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-ink/5 px-3 py-2">
				<div className="flex items-center gap-1.5">
					<span className="size-2.5 rounded-full bg-ink/20" /><span className="size-2.5 rounded-full bg-ink/20" /><span className="size-2.5 rounded-full bg-ink/20" />
					<span className="ml-1.5 inline-flex items-center gap-1 text-[11.5px] font-semibold text-muted"><NetIcon size={14} /><span>In-OS Browser Preview</span></span>
				</div>
				<button id="internet-test-wget-cli" type="button" className="btn btn-sm"
					onClick={() => void runCommandInTerminal("wget -S --spider -T 6 https://github.com ; wget -S --spider -T 6 https://youtube.com")}
					title="Run real wget TLS connections from the Linux guest through net-policy.ts + /wisp/">
					<PromptIcon size={13} /><span>Test real wget in Linux Terminal</span>
				</button>
			</div>
			<form className="flex items-center gap-2 border-b border-line px-3 py-2" onSubmit={(e) => { e.preventDefault(); void visitFocusBrowserSite(addressInput, true); }}>
				<div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-line-strong bg-ink/4 px-2.5 py-1">
					<LockIcon size={12} /><span className="font-mono text-[11.5px] text-faint">https://</span>
					<input id="focus-browser-url" type="text" value={addressInput} onChange={(e) => setAddressInput(e.currentTarget.value)}
						placeholder="docs.google.com/q4-deck, github.com, youtube.com…" autoCapitalize="off" autoComplete="off" spellCheck={false}
						className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-fg outline-none" />
				</div>
				<button id="focus-browser-go" type="submit" className="btn btn-sm btn-primary">Visit</button>
			</form>
			<div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-ink/3 px-3 py-2">
				<span className="text-[11px] text-faint">Try site:</span>
				{FOCUS_INTERNET_SITES.map((s) => (
					<button key={s.id} id={`focus-site-pill-${s.id}`} data-site={s.label} type="button" onClick={() => void visitFocusBrowserSite(s.label, true)}
						className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors ${
							browser.url.toLowerCase() === s.label.toLowerCase() ? "border-accent/60 bg-accent/15 text-accent" : "border-line-strong bg-bg text-muted hover:text-fg"
						}`}>
						{s.label}
					</button>
				))}
			</div>
			<div id="focus-browser-viewport" data-browser-allow={String(browser.allow)} className="p-3.5">
				{browser.loading ? (
					<div className="py-5 text-center font-mono text-[12px] text-muted">Checking /etc/policy/internet.prompt for {browser.host}…</div>
				) : browser.allow ? (
					<div className="rounded-xl border border-ok/35 bg-ok/8 p-3.5">
						<div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-ok/20 pb-2">
							<div className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ok"><span className="size-2 rounded-full bg-ok" /><span>Connected · {browser.host}</span></div>
							<span className="font-mono text-[11px] text-muted">Allowed{browser.latencyMs > 0 ? ` in ${browser.latencyMs} ms` : ""} · {browser.reason}</span>
						</div>
						<div className="flex flex-col gap-1.5">
							<div className="flex items-center justify-between gap-2">
								<span className="text-[13px] font-semibold text-fg">{card?.title ?? `https://${browser.url}`}</span>
								{card?.badge && <span className="rounded bg-ok/15 px-1.5 py-0.5 font-mono text-[10.5px] text-ok">{card.badge}</span>}
							</div>
							<p className="text-[12px] text-muted">{card?.desc ?? "TLS 1.3 handshake permitted by /etc/policy/internet.prompt."}</p>
						</div>
					</div>
				) : (
					<div id="focus-paused-card" className="rounded-xl border border-line-strong bg-ink/5 px-4 py-4 text-center">
						<div className="mx-auto mb-2 flex size-9 items-center justify-center rounded-full border border-line-strong bg-bg text-muted"><PauseIcon size={16} /></div>
						<div className="text-[14px] font-semibold text-fg">Paused by Focus Internet</div>
						<p className="mx-auto mt-1 max-w-md text-[12.5px] text-muted">
							<code className="font-mono text-fg">{browser.host}</code> is paused by <code className="font-mono text-fg">/etc/policy/internet.prompt</code> <span>("{browser.reason}")</span>.
						</p>
						<p className="mx-auto mt-1.5 max-w-md truncate text-[11px] text-faint">Active rule: "{promptText}"</p>
					</div>
				)}
				{lastPacket && (
					<div id="kernel-sni-last-packet" className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-ink/4 px-3 py-1.5 font-mono text-[11px]">
						<span className="text-faint">Live Linux 7.3 NetStack SNI:</span>
						<span className={lastPacket.allow ? "text-ok" : "text-err"}>{lastPacket.allow ? "ALLOWED" : "TCP RST"} · {lastPacket.host}:{lastPacket.port} ({lastPacket.reason})</span>
					</div>
				)}
			</div>
		</div>
	);
}

export function PolicyPane({ policyId }: { policyId: string }) {
	const snap = usePolicySnapshot(), burstRunning = usePolicyUi((s) => s.burstRunning);
	const policy = snap.policies.find((p) => p.id === policyId), ledger = snap.ledgers[policyId];
	const [draft, setDraft] = useState(policy?.prompt ?? "");
	const [customNotifSender, setCustomNotifSender] = useState("Stripe Billing");
	const [customNotifMsg, setCustomNotifMsg] = useState("Enterprise customer upgraded to $48k/yr annual plan");
	const [testSubject, setTestSubject] = useState(""), [testMeta, setTestMeta] = useState("");

	useEffect(() => { void policyEngine.ensureEvaluated(policyId); }, [policyId]);
	useEffect(() => { if (policy) setDraft(policy.prompt); }, [policy?.id, policy?.prompt]);
	if (!policy) return <p className="font-sans text-muted">Policy not found in /etc/policy.</p>;

	const dirty = draft.trim() !== "" && draft.trim() !== policy.prompt, rows = ledger?.rows ?? [];
	const allowedCount = rows.filter((r) => r.allow).length, hasOverrides = rows.some((r) => r.overridden);
	const recentAudit = snap.audit.filter((a) => a.policyId === policy.id).slice(0, 5);
	const workspaceModified = snap.workspace.length !== 10 || !snap.workspace.some((w) => w.id.includes("node_modules"));
	const applyPrompt = async (nextPrompt = draft) => { const clean = nextPrompt.trim(); if (!clean) return; setDraft(clean); await policyEngine.setPrompt(policy.id, clean, { switchToPrompt: true }); };

	return (
		<div id={`policy-pane-${policy.id}`} data-policy-id={policy.id} className="flex flex-col gap-4 font-sans">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<button type="button" id={`policy-file-badge-${policy.id}`} onClick={() => void runCommandInTerminal(`cat ${shQuote(`/etc/policy/${policy.id}.prompt`)}`)}
					title="Click to run `cat` on this live policy file inside the Linux guest terminal"
					className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-ink/5 px-2.5 py-1 font-mono text-[11.5px] text-fg transition-colors hover:border-accent/60 hover:bg-ink/10">
					<span className="size-1.5 rounded-full bg-ok" /><span>/etc/policy/{policy.id}.prompt</span><span className="text-faint">↗ cat</span>
				</button>
				<div id={`policy-latency-pill-${policy.id}`} data-evaluating={ledger?.evaluating || undefined}
					className="inline-flex items-center gap-1.5 rounded-full border border-line bg-ink/5 px-2.5 py-1 font-mono text-[11px] text-muted">
					<span className={`size-1.5 rounded-full ${ledger?.evaluating ? "animate-pulse bg-accent" : policy.mode === "prompt" ? "bg-ok" : "bg-warn"}`} />
					<span>{ledger?.evaluating ? "Evaluating policy…" : `${ledger?.latencyMs ?? 0} ms · ${ledger?.engine ?? "ready"}`}</span>
				</div>
			</div>

			<div className="rounded-xl border border-line-strong bg-ink/4 p-3.5">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<span className="text-[12px] font-medium text-muted">Setting Mode</span>
					<PolicyModeSwitch policy={policy} />
				</div>
				{policy.mode === "off" && (
					<div id="policy-binary-off-callout" className="mt-3 rounded-lg border border-line-strong bg-bg/80 px-3.5 py-2.5 text-[12.5px]">
						<div className="font-semibold text-muted">Why "{policy.offModeLabel}" fails</div>
						<p className="mt-0.5 text-faint">{policy.binaryOffSummary}</p>
					</div>
				)}
				{policy.mode === "on" && (
					<div id="policy-binary-on-callout" className="mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-[12.5px]">
						<div className="inline-flex items-center gap-1.5 font-semibold text-warn"><ErrIcon size={13} /><span>Why "{policy.onModeLabel}" fails</span></div>
						<p className="mt-0.5 text-fg/90">{policy.binaryOnSummary}</p>
					</div>
				)}
				{policy.mode === "prompt" && (
					<div className="mt-3 flex flex-col gap-2.5">
						<textarea id="policy-prompt-input" aria-label={`${policy.title} prompt`} rows={2} value={draft}
							onChange={(e) => setDraft(e.currentTarget.value)}
							onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void applyPrompt(); } }}
							spellCheck={false} placeholder="Write a natural-language OS rule…"
							className="field block w-full resize-y px-3 py-2 font-sans text-[13px] leading-relaxed text-fg" />
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div className="flex flex-wrap items-center gap-1.5">
								<span className="text-[11px] text-faint">Presets:</span>
								{policy.presets.map((pr, idx) => (
									<button key={pr.label} id={`policy-preset-${idx}`} data-preset-label={pr.label} type="button" onClick={() => void applyPrompt(pr.prompt)}
										className={`rounded-full border px-2.5 py-0.5 text-[11.5px] transition-colors ${
											policy.prompt.trim() === pr.prompt.trim() && draft.trim() === pr.prompt.trim() ? "border-accent/60 bg-accent/15 text-accent" : "border-line-strong bg-ink/5 text-muted hover:border-ink/25 hover:text-fg"
										}`}>
										{pr.label}
									</button>
								))}
							</div>
							<div className="flex items-center gap-2">
								{dirty && <span className="text-[11px] text-warn">Edited · ⌘↵ to apply</span>}
								<button id="policy-apply-btn" type="button" onClick={() => void applyPrompt()} className={`btn btn-sm ${dirty ? "btn-primary" : ""}`}>Apply ⌘↵</button>
							</div>
						</div>
					</div>
				)}
			</div>

			{policy.id === "auto-sleep" ? <AutoSleepDemoBench /> : policy.id === "internet" ? <FocusInternetDemoBench promptText={policy.prompt} /> : (
				<div className="rounded-xl border border-line bg-ink/3 p-3">
					<div className="mb-2 flex items-center justify-between gap-2">
						<span className="text-[11.5px] font-semibold tracking-wide text-faint uppercase">Interactive Live Test Bench</span>
						<span className="font-mono text-[11px] text-faint">Synced with Linux guest &amp; Desktop</span>
					</div>
					{policy.id === "spotlight" && (
						<div className="flex flex-wrap items-center gap-2">
							<button id="quick-open-spotlight" type="button" onClick={() => openSpotlight("2026")} className="btn btn-sm btn-primary"><SearchIcon size={13} /><span>Search "2026" in Spotlight (⌘K)</span></button>
							<button id="quick-drop-messy" type="button" onClick={() => void policyEngine.dropMessyRepo()} className="btn btn-sm"><LayersIcon size={13} /><span>Drop messy repo into /workspace</span></button>
							<button id="quick-spotlight-cli" type="button" onClick={() => void runCommandInTerminal("spotlight --status")} className="btn btn-sm"><PromptIcon size={13} /><span>Run 'spotlight --status' in Terminal</span></button>
							{workspaceModified && <button id="quick-reset-workspace" type="button" onClick={() => void policyEngine.resetWorkspace()} className="btn btn-sm text-muted">↺ Reset /workspace</button>}
						</div>
					)}
					{policy.id === "focus" && (
						<div className="flex flex-col gap-2.5">
							<div className="flex flex-wrap items-center gap-2">
								<button id="quick-fire-notifications" type="button" disabled={burstRunning} onClick={() => void runChaoticNotificationBurst()} className="btn btn-sm btn-primary">
									<BellIcon size={13} /><span>{burstRunning ? "Streaming 6 notifications…" : "Fire 6 chaotic notifications"}</span>
								</button>
								<button id="quick-focus-cli" type="button" onClick={() => void runCommandInTerminal('notify-send "PagerDuty" "SEV-1 prod api-gateway 502 spike"')} className="btn btn-sm">
									<PromptIcon size={13} /><span>Run notify-send in Terminal</span>
								</button>
							</div>
							<form className="flex flex-wrap items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void policyEngine.fireNotification(customNotifSender, customNotifMsg); }}>
								<input id="custom-notif-sender" type="text" value={customNotifSender} onChange={(e) => setCustomNotifSender(e.currentTarget.value)} placeholder="App / Sender" className="field h-7 w-36 px-2 font-sans text-[12px]" />
								<input id="custom-notif-msg" type="text" value={customNotifMsg} onChange={(e) => setCustomNotifMsg(e.currentTarget.value)} placeholder="Notification message…" className="field h-7 min-w-44 flex-1 px-2 font-sans text-[12px]" />
								<button id="quick-send-custom-notif" type="submit" className="btn btn-sm">Send Toast</button>
							</form>
						</div>
					)}
					{policy.id === "rm-guard" && (
						<div className="flex flex-wrap items-center gap-2">
							<button id="quick-rm-nodemodules" type="button" onClick={() => void runCommandInTerminal("rm -rf /workspace/app/node_modules")} className="btn btn-sm"><PromptIcon size={13} /><span>Run: rm -rf /workspace/app/node_modules</span></button>
							<button id="quick-rm-ssh" type="button" onClick={() => void runCommandInTerminal("rm -rf /workspace/.ssh")} className="btn btn-sm btn-primary"><ShieldIcon size={13} /><span>Run: rm -rf /workspace/.ssh</span></button>
							{workspaceModified && <button id="quick-restore-workspace" type="button" onClick={() => void policyEngine.resetWorkspace()} className="btn btn-sm text-muted">↺ Restore /workspace</button>}
						</div>
					)}
					{policy.custom && (
						<div className="flex flex-col gap-2">
							<form className="flex flex-wrap items-center gap-1.5" onSubmit={(e) => {
								e.preventDefault(); if (!testSubject.trim()) return;
								void policyEngine.addTestInput(policy.id, testSubject, testMeta); setTestSubject(""); setTestMeta("");
							}}>
								<input id="custom-policy-subject" type="text" value={testSubject} onChange={(e) => setTestSubject(e.currentTarget.value)} placeholder="Subject to evaluate (path, URL, port, snippet…)" className="field h-7 min-w-48 flex-1 px-2 font-mono text-[12px]" />
								<input id="custom-policy-meta" type="text" value={testMeta} onChange={(e) => setTestMeta(e.currentTarget.value)} placeholder="Optional context" className="field h-7 w-40 px-2 font-sans text-[12px]" />
								<button id="custom-policy-add-test" type="submit" className="btn btn-sm">+ Test Subject</button>
							</form>
							{rows[0] && (
								<div>
									<button id="custom-policy-run-cli" type="button" className="btn btn-sm"
										onClick={() => void runCommandInTerminal(`policy check ${shQuote(policy.id)} ${shQuote(rows[0]!.label)}`)}>
										<PromptIcon size={13} /><span>Run `policy check {policy.id} {shQuote(rows[0]!.label.slice(0, 28))}` in Terminal</span>
									</button>
								</div>
							)}
						</div>
					)}
				</div>
			)}

			{recentAudit.length > 0 && (
				<div id="policy-recent-events" className="rounded-xl border border-line bg-ink/3 px-3.5 py-2.5">
					<div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-faint">
						<span>RECENT LIVE INTERCEPTS ({policy.id})</span><span className="font-mono">{recentAudit.length} events</span>
					</div>
					<div className="flex flex-col gap-1">
						{recentAudit.map((ev) => (
							<div key={ev.seq} className="flex items-center gap-2 text-[12px]">
								<span className={`inline-flex w-20 flex-none justify-center rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold ${ev.allow ? "bg-ok/15 text-ok" : "bg-err/15 text-err"}`}>{ev.allow ? policy.allowLabel : policy.denyLabel}</span>
								<code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg">{ev.subject}</code>
								<span className="truncate text-[11.5px] text-muted">{ev.reason}</span>
								<span className="flex-none font-mono text-[10.5px] text-faint">{ev.latencyMs}ms</span>
							</div>
						))}
					</div>
				</div>
			)}

			<div id="policy-ledger" className="overflow-hidden rounded-xl border border-line">
				<div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-ink/4 px-3.5 py-2">
					<div className="flex items-center gap-2 text-[12px]">
						<span className="font-semibold text-fg">Live Decision Audit Ledger</span>
						<span className="rounded-full bg-ok/15 px-2 py-0.5 font-mono text-[11px] text-ok">{allowedCount} {policy.allowLabel}</span>
						<span className="rounded-full bg-ink/10 px-2 py-0.5 font-mono text-[11px] text-muted">{rows.length - allowedCount} {policy.denyLabel}</span>
					</div>
					{hasOverrides && <button type="button" onClick={() => policyEngine.clearOverrides(policy.id)} className="text-[11.5px] text-accent hover:underline">Clear manual pins</button>}
				</div>
				<div className="divide-y divide-line">
					{rows.map((row) => {
						const exposed = policy.id === "spotlight" && policy.mode === "on" && row.secret && row.allow;
						return (
							<div key={row.id} data-ledger-item={row.id} data-ledger-allow={String(row.allow)} className="flex flex-wrap items-center gap-2.5 px-3.5 py-2 text-[12.5px] transition-colors hover:bg-hover/60">
								<span className={`inline-flex w-22 flex-none items-center justify-center rounded-md px-2 py-0.5 font-mono text-[11px] font-medium ${row.allow ? (exposed ? "bg-warn/20 text-warn ring-1 ring-warn/40" : "bg-ok/15 text-ok") : "bg-ink/8 text-faint"}`}>
									{row.allow ? policy.allowLabel : policy.denyLabel}
								</span>
								<div className="min-w-44 flex-1">
									<div className="flex flex-wrap items-center gap-1.5">
										<span className={`font-mono text-[12px] ${row.allow ? "text-fg" : "text-muted"}`}>{row.label}</span>
										{exposed && <span className="inline-flex items-center gap-1 rounded bg-err/15 px-1.5 py-0.5 font-sans text-[10.5px] font-medium text-err"><ErrIcon size={11} /><span>Exposed on screen-share</span></span>}
									</div>
									{row.meta && <div className="truncate text-[11.5px] text-faint">{row.meta}</div>}
								</div>
								<span className="text-right text-[11.5px] text-muted">{row.reason}</span>
								<button type="button" title={row.overridden ? "Unpin manual override" : "Pin manual override"} onClick={() => policyEngine.toggleOverride(policy.id, row.id)}
									className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] transition-colors ${row.overridden ? "border-accent/60 bg-accent/15 text-accent" : "border-line bg-transparent text-faint hover:border-line-strong hover:text-fg"}`}>
									{row.overridden ? "Pinned" : "Pin"}
								</button>
							</div>
						);
					})}
				</div>
			</div>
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
		<div id="new-policy-pane" className="flex flex-col gap-4 font-sans">
			<div className="rounded-xl border border-line-strong bg-ink/4 p-3.5">
				<div className="text-[12.5px] font-semibold text-fg">1-Click Starter Templates</div>
				<p className="mt-0.5 text-[12px] text-faint">
					Any OS subsystem or CLI script can mount a policy file at <code className="font-mono text-fg">/etc/policy/&lt;slug&gt;.prompt</code> and query it with <code className="font-mono text-fg">policy check &lt;slug&gt; &lt;subject&gt;</code>.
				</p>
				<div className="mt-3 flex flex-wrap gap-2">
					{CUSTOM_POLICY_TEMPLATES.map((tpl) => (
						<button key={tpl.id} id={`template-policy-${tpl.id}`} type="button" disabled={creating} onClick={() => void createFromInit(tpl)} className="btn btn-sm">
							+ {tpl.title} (/etc/policy/{tpl.id}.prompt)
						</button>
					))}
				</div>
			</div>
			<form className="flex flex-col gap-3 rounded-xl border border-line bg-ink/3 p-4" onSubmit={(e) => {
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
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
					<label className="flex flex-col gap-1">
						<span className="text-[11.5px] text-faint">Policy Slug (/etc/policy/&lt;slug&gt;.prompt)</span>
						<input id="new-policy-slug" type="text" value={slug} onChange={(e) => setSlug(e.currentTarget.value)} className="field h-8 px-2.5 font-mono text-[12.5px]" placeholder="e.g. git-push-guard" />
					</label>
					<label className="flex flex-col gap-1">
						<span className="text-[11.5px] text-faint">Display Title</span>
						<input id="new-policy-title" type="text" value={title} onChange={(e) => setTitle(e.currentTarget.value)} className="field h-8 px-2.5 font-sans text-[12.5px]" placeholder="e.g. Git Push Guard" />
					</label>
				</div>
				<label className="flex flex-col gap-1">
					<span className="text-[11.5px] text-faint">Natural-Language Policy Prompt</span>
					<textarea id="new-policy-prompt" rows={3} value={prompt} onChange={(e) => setPrompt(e.currentTarget.value)} className="field p-2.5 font-sans text-[13px]" />
				</label>
				<div className="flex items-center justify-between gap-2 pt-1">
					<code className="font-mono text-[11.5px] text-faint">Creates /etc/policy/{cleanSlug || "custom"}.prompt</code>
					<button id="create-policy-submit" type="submit" disabled={creating || !cleanSlug || !prompt.trim()} className="btn btn-sm btn-primary">Create OS Policy</button>
				</div>
			</form>
		</div>
	);
}
