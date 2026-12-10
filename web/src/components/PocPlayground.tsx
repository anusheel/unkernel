// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Pooya Parsa <pooya@pi0.io>
// Single-screen Prompt-as-an-OS-Setting demo POC (/), styled in crisp light
// editorial 2-column split (policy controls left, live interactive test bench +
// decision ledger right) with a collapsible dark Linux 7.3 terminal drawer.
// Scoped CSS tokens stay inside #poc-playground so /?desktop=unkernel keeps its
// native dark System & VM Settings look untouched.

import { useEffect, useState, type CSSProperties } from "react";
import { inTerminal } from "../focus.ts";
import { KW } from "../kw.ts";
import { policyEngine, runCommandInTerminal, setTerminalDrawerOpen, shQuote, usePolicySnapshot, usePolicyUi } from "../policy-ui.ts";
import type { PolicyMode, PolicySetting } from "../sdk.ts";
import { ui$, useStore } from "../store.ts";
import { selectSection } from "../sysapps.ts";
import { APPLE } from "../wm.ts";
import { useSection } from "./AppShell.tsx";
import { NewPolicyPane, PolicyLiveBench, buildPolicySections } from "./PolicySettings.tsx";

const POC_LIGHT_VARS = {
	colorScheme: "light",
	"--color-bg": "#f7f7f8",
	"--color-surface": "#ffffff",
	"--color-hover": "#f1f1f2",
	"--color-line": "#e5e5e5",
	"--color-line-strong": "#c8c8cc",
	"--color-fg": "#0d0d0d",
	"--color-muted": "#555555",
	"--color-faint": "#6b7280",
	"--color-ok": "#047857",
	"--color-warn": "#b45309",
	"--color-err": "#b91c1c",
	"--color-off": "#6b7280",
	"--color-accent": "#10a37f",
	"--color-ink": "#0d0d0d",
} as CSSProperties;

const SCENARIO_DOT: Record<string, string> = {
	spotlight: "bg-emerald-500",
	"auto-sleep": "bg-amber-500",
	internet: "bg-sky-500",
	clipboard: "bg-violet-500",
	"agent-net": "bg-rose-500",
	hotspot: "bg-teal-500",
	"rm-guard": "bg-orange-500",
	focus: "bg-indigo-500",
};

const SHORT_LABEL: Record<string, string> = {
	spotlight: "Spotlight",
	"auto-sleep": "Auto-Sleep",
	internet: "Internet & 9-5",
	clipboard: "Clipboard",
	"agent-net": "Agent Sandbox",
	hotspot: "Hotspot Wi-Fi",
	"rm-guard": "Delete Guard",
	focus: "Notifications",
};

const HARD_DENY_IDS = new Set(["clipboard", "agent-net", "rm-guard"]);

export function PocPlayground() {
	const snap = usePolicySnapshot();
	const vfsPreview = usePolicyUi((s) => s.vfsPreview);
	const drawerOpen = usePolicyUi((s) => s.terminalDrawerOpen);
	const state = useStore((s) => s.state), suspended = useStore((s) => s.suspended), paused = useStore((s) => s.paused);
	const activeSection = useSection("settings");

	const sections = buildPolicySections(snap.policies);
	useEffect(() => {
		if (!sections.some((s) => s.id === activeSection)) selectSection("policy:spotlight");
	}, [sections, activeSection]);

	const isNew = activeSection === "policy:new";
	const activePolicyId = !isNew && activeSection.startsWith("policy:") ? activeSection.slice("policy:".length) : "spotlight";
	const activePolicy = snap.policies.find((p) => p.id === activePolicyId) ?? snap.policies[0]!;

	useEffect(() => {
		if (!isNew && activePolicy) void policyEngine.ensureEvaluated(activePolicy.id);
	}, [isNew, activePolicy?.id]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (ui$().get().ask) return;
			if (e.key === "Escape" && drawerOpen && !inTerminal(e.target)) { setTerminalDrawerOpen(false); return; }
			if ((APPLE ? e.metaKey && !e.ctrlKey : e.ctrlKey && e.shiftKey) && !e.altKey && e.key.toLowerCase() === "k") {
				e.preventDefault();
				selectSection("policy:spotlight");
				requestAnimationFrame(() => document.getElementById("poc-spotlight-input")?.focus());
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [drawerOpen]);

	const drawerCmds = [
		`cat ${shQuote(`/etc/policy/${activePolicy.id}.prompt`)}`,
		"wget -S --spider -T 6 https://slack.com",
		"policy list",
	];
	const desktopHref = (() => {
		const p = new URLSearchParams(location.search);
		p.delete("poc");
		if (p.get("desktop") === "0") p.delete("desktop");
		p.set("policy", activePolicy.id);
		const q = p.toString();
		return q ? `?${q}` : "/";
	})();

	const kernelDot = suspended || paused || vfsPreview ? "bg-amber-500"
		: state === "error" ? "bg-rose-500"
		: state === "running" ? "bg-[#10a37f]"
		: "bg-sky-500 animate-pulse";
	const kernelLabel = suspended || paused ? "Linux 7.3 paused"
		: vfsPreview ? "VFS Preview"
		: state === "error" ? "Kernel error"
		: state === "running" ? "Linux 7.3 Wasm"
		: "Booting Linux 7.3…";

	return (
		<div id="poc-playground" style={POC_LIGHT_VARS} className="fixed inset-0 flex flex-col bg-[#f7f7f8] font-sans text-[#0d0d0d] antialiased">
			<header className="flex-none border-b border-[#e5e5e5] bg-white">
				<div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
					<div className="flex min-w-0 items-center gap-2.5">
						<span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#0d0d0d] font-mono text-[11px] font-semibold text-white">os</span>
						<h1 className="truncate text-[14.5px] font-semibold tracking-[-0.015em] text-[#0d0d0d]">
							Prompt as an OS Setting
						</h1>
						<span className="hidden rounded-full border border-[#e5e5e5] bg-[#f7f7f8] px-2 py-0.5 font-mono text-[11px] text-[#555555] sm:inline-block">
							/etc/policy/*.prompt
						</span>
					</div>

					<div className="flex flex-wrap items-center gap-2">
						<span id="poc-kernel-pill" className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e5e5] bg-[#f7f7f8] px-2.5 py-1 font-mono text-[11.5px] text-[#333333]">
							<span className={`h-2 w-2 rounded-full ${kernelDot}`} />
							<span>{kernelLabel}</span>
						</span>
						{(suspended || paused) && (
							<button type="button" onClick={() => (suspended ? KW.ui?.resume() : KW.continuePaused?.())}
								className="rounded-lg border border-[#e5e5e5] bg-white px-2.5 py-1 text-[12px] font-medium text-[#0d0d0d] transition hover:bg-[#f1f1f2]">
								Resume
							</button>
						)}
						<button id="poc-peek-toggle" type="button" aria-expanded={drawerOpen} onClick={() => setTerminalDrawerOpen(!drawerOpen)}
							className={`rounded-lg border px-2.5 py-1 font-mono text-[12px] font-medium transition ${
								drawerOpen
									? "border-[#0d0d0d] bg-[#0d0d0d] text-white"
									: "border-[#e5e5e5] bg-white text-[#0d0d0d] hover:border-[#c8c8cc] hover:bg-[#f7f7f8]"
							}`}>
							Terminal
						</button>
						<a id="poc-desktop-link" href={desktopHref}
							className="rounded-lg border border-[#e5e5e5] bg-white px-2.5 py-1 text-[12px] font-medium text-[#0d0d0d] transition hover:border-[#c8c8cc] hover:bg-[#f7f7f8]">
							Full desktop →
						</a>
					</div>
				</div>
			</header>

			<main className="min-h-0 flex-1 overflow-y-auto">
				<div className="mx-auto flex max-w-[1320px] flex-col gap-4 px-4 py-4 sm:px-6 sm:py-5">
					<nav aria-label="OS prompt policy scenarios" className="flex flex-wrap items-center gap-1.5">
						{snap.policies.map((p) => {
							const active = !isNew && activePolicy.id === p.id;
							const dot = SCENARIO_DOT[p.id] ?? "bg-slate-400";
							return (
								<button key={p.id} type="button" data-tab={`policy:${p.id}`} aria-current={active ? "page" : undefined}
									onClick={() => selectSection(`policy:${p.id}`)}
									className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition ${
										active
											? "border-[#0d0d0d] bg-[#0d0d0d] text-white shadow-xs"
											: "border-[#e5e5e5] bg-white text-[#3f3f46] hover:border-[#c8c8cc] hover:text-[#0d0d0d]"
									}`}>
									<span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-[#10a37f]" : dot}`} />
									<span>{SHORT_LABEL[p.id] ?? p.title}</span>
								</button>
							);
						})}
						<button type="button" data-tab="policy:new" aria-current={isNew ? "page" : undefined}
							onClick={() => selectSection("policy:new")}
							className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition ${
								isNew
									? "border-[#0d0d0d] bg-[#0d0d0d] text-white shadow-xs"
									: "border-dashed border-[#c8c8cc] bg-white/80 text-[#555555] hover:border-[#0d0d0d] hover:text-[#0d0d0d]"
							}`}>
							+ New Policy
						</button>
					</nav>

					{isNew ? (
						<div className="rounded-2xl border border-[#e5e5e5] bg-white p-5 shadow-xs sm:p-6">
							<NewPolicyPane onCreated={(pid) => selectSection(`policy:${pid}`)} />
						</div>
					) : (
						<div id="poc-split-grid" className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
							<PocPolicyControlCard policy={activePolicy} />
							<PocLiveStageCard policy={activePolicy} />
						</div>
					)}
				</div>
			</main>

			<section id="poc-terminal-drawer" aria-label="Linux 7.3 Terminal" inert={!drawerOpen || undefined}
				className={`flex-none overflow-hidden bg-[#0d0d0d] text-[#ededed] ${drawerOpen ? "max-h-72 border-t border-[#262626]" : "max-h-0"}`}>
				<div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#262626] px-4 py-1.5 font-mono text-[12px]">
					<span className="text-[#a1a1aa]">Linux 7.3 terminal · /etc/policy &amp; /workspace</span>
					<div className="flex flex-wrap items-center gap-1.5">
						{drawerCmds.map((cmd, idx) => (
							<button key={cmd} id={`poc-drawer-cmd-${idx}`} type="button" onClick={() => void runCommandInTerminal(cmd)}
								className="rounded border border-[#2e2e2e] bg-[#171717] px-2 py-0.5 text-[11.5px] text-[#d4d4d8] transition hover:border-[#52525b] hover:text-white">
								$ {cmd}
							</button>
						))}
						<button id="poc-drawer-close" type="button" onClick={() => setTerminalDrawerOpen(false)}
							className="rounded border border-[#2e2e2e] bg-[#171717] px-2 py-0.5 text-[11.5px] text-[#ededed] transition hover:border-[#52525b]">
							Hide
						</button>
					</div>
				</div>
				<div className="h-52 w-full bg-[#000000] px-3 py-1.5"><div id="term" className="h-full w-full" /></div>
			</section>
		</div>
	);
}

function PocPolicyControlCard({ policy }: { policy: PolicySetting }) {
	const snap = usePolicySnapshot();
	const ledger = snap.ledgers[policy.id];
	const [draft, setDraft] = useState(policy.prompt);
	useEffect(() => { setDraft(policy.prompt); }, [policy.id, policy.prompt]);
	const dirty = draft.trim() !== policy.prompt.trim();

	const modes: Array<{ id: PolicyMode; label: string }> = [
		{ id: "off", label: policy.offModeLabel },
		{ id: "on", label: policy.onModeLabel },
		{ id: "prompt", label: "Prompt" },
	];

	return (
		<section id={`policy-pane-${policy.id}`} data-policy-id={policy.id}
			className="flex flex-col gap-4 rounded-2xl border border-[#e5e5e5] bg-white p-5 shadow-xs lg:col-span-5">
			<div className="flex flex-col gap-2">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#0d0d0d]">{policy.title}</h2>
					<div className="flex items-center gap-1.5">
						<button type="button" onClick={() => void runCommandInTerminal(`cat ${shQuote(`/etc/policy/${policy.id}.prompt`)}`)}
							title="Inspect live file in Linux 7.3 guest"
							className="rounded-md border border-[#e5e5e5] bg-[#f7f7f8] px-2 py-0.5 font-mono text-[11px] text-[#404040] transition hover:border-[#c8c8cc] hover:text-[#0d0d0d]">
							/etc/policy/{policy.id}.prompt
						</button>
						{ledger && (
							<span className="rounded-md border border-[#e5e5e5] bg-[#f7f7f8] px-2 py-0.5 font-mono text-[11px] text-[#555555]">
								{ledger.evaluating ? "evaluating…" : ledger.latencyMs > 0 ? `${ledger.latencyMs} ms` : "0 ms"}
							</span>
						)}
					</div>
				</div>
				<p className="text-[13px] leading-relaxed text-[#555555]">{policy.subtitle}</p>
			</div>

			<div className="flex flex-col gap-1.5">
				<span className="text-[11px] font-semibold tracking-[0.04em] text-[#6b7280] uppercase">Setting mode</span>
				<div className="grid grid-cols-3 gap-1 rounded-xl bg-[#f1f1f2] p-1" role="radiogroup" aria-label={`${policy.title} mode`}>
					{modes.map((m) => {
						const active = policy.mode === m.id;
						const activeCls = m.id === "prompt"
							? "bg-[#10a37f] text-white shadow-xs"
							: m.id === "on"
								? "bg-amber-50 text-amber-800 ring-1 ring-amber-300 shadow-xs"
								: "bg-white text-[#0d0d0d] ring-1 ring-[#d4d4d8] shadow-xs";
						return (
							<button key={m.id} id={`policy-mode-${m.id}`} type="button" role="radio" aria-checked={active}
								onClick={() => void policyEngine.setMode(policy.id, m.id)}
								className={`rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium transition ${
									active ? activeCls : "text-[#555555] hover:text-[#0d0d0d]"
								}`}>
								{m.label}
							</button>
						);
					})}
				</div>
			</div>

			{policy.mode === "prompt" ? (
				<div className="flex flex-col gap-3">
					<div className="flex flex-col gap-1.5">
						<div className="flex items-center justify-between gap-2">
							<label htmlFor="policy-prompt-input" className="text-[11px] font-semibold tracking-[0.04em] text-[#6b7280] uppercase">
								Plain-English OS policy
							</label>
							<span className="font-mono text-[11px] text-[#6b7280]">⌘Enter to apply</span>
						</div>
						<textarea id="policy-prompt-input" rows={4} value={draft}
							onChange={(e) => setDraft(e.currentTarget.value)}
							onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && dirty) { e.preventDefault(); void policyEngine.setPrompt(policy.id, draft); } }}
							className="w-full rounded-xl border border-[#d4d4d8] bg-[#fafafa] px-3 py-2.5 text-[13px] leading-relaxed text-[#0d0d0d] outline-none transition focus:border-[#10a37f] focus:bg-white focus:ring-2 focus:ring-[#10a37f]/15" />
						<div className="flex items-center justify-between gap-2">
							<span className="truncate font-mono text-[11px] text-[#6b7280]">
								{ledger ? `engine: ${ledger.engine}` : "ready"}
							</span>
							<button id="policy-apply-btn" type="button" disabled={!dirty && !ledger?.evaluating}
								onClick={() => void policyEngine.setPrompt(policy.id, draft)}
								className={`rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition ${
									dirty
										? "bg-[#10a37f] text-white shadow-xs hover:bg-[#0d8a6a]"
										: "border border-[#e5e5e5] bg-[#f7f7f8] text-[#6b7280]"
								}`}>
								{ledger?.evaluating ? "Evaluating…" : dirty ? "Apply policy" : "Synced"}
							</button>
						</div>
					</div>

					{policy.presets.length > 0 && (
						<div className="flex flex-col gap-2 border-t border-[#efefef] pt-3">
							<span className="text-[11px] font-semibold tracking-[0.04em] text-[#6b7280] uppercase">One-click presets</span>
							<div className="flex flex-wrap gap-1.5">
								{policy.presets.map((preset, idx) => {
									const selected = policy.prompt.trim() === preset.prompt.trim();
									return (
										<button key={preset.label} id={`policy-preset-${idx}`} type="button"
											onClick={() => { setDraft(preset.prompt); void policyEngine.setPrompt(policy.id, preset.prompt); }}
											className={`rounded-lg border px-2.5 py-1.5 text-left text-[12px] transition ${
												selected
													? "border-[#10a37f]/45 bg-[#10a37f]/12 font-medium text-[#0d8a6a]"
													: "border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8] hover:border-[#93c5fd] hover:bg-[#dbeafe]"
											}`}>
											{preset.label}
										</button>
									);
								})}
							</div>
						</div>
					)}
				</div>
			) : (
				<div className={`flex flex-col gap-3 rounded-xl border p-4 ${
					policy.mode === "on"
						? "border-amber-200 bg-amber-50/70 text-amber-950"
						: "border-[#e5e5e5] bg-[#f7f7f8] text-[#333333]"
				}`}>
					<div className="flex items-center justify-between gap-2">
						<span className="text-[12px] font-semibold uppercase tracking-[0.04em]">
							Binary mode: {policy.mode === "on" ? policy.onModeLabel : policy.offModeLabel}
						</span>
						<button type="button" onClick={() => void policyEngine.setMode(policy.id, "prompt")}
							className="rounded-lg bg-[#10a37f] px-2.5 py-1 text-[12px] font-medium text-white shadow-xs transition hover:bg-[#0d8a6a]">
							Switch to Prompt
						</button>
					</div>
					<p className="text-[13px] leading-relaxed">
						{policy.mode === "on" ? policy.binaryOnSummary : policy.binaryOffSummary}
					</p>
				</div>
			)}
		</section>
	);
}

function PocLiveStageCard({ policy }: { policy: PolicySetting }) {
	const snap = usePolicySnapshot();
	const spotlightQuery = usePolicyUi((s) => s.spotlightQuery);
	const [showAllSpotlight, setShowAllSpotlight] = useState(false);
	useEffect(() => { setShowAllSpotlight(false); }, [policy.id, spotlightQuery]);

	const ledger = snap.ledgers[policy.id];
	const allRows = ledger?.rows ?? [];
	const q = policy.id === "spotlight" ? spotlightQuery.trim().toLowerCase() : "";
	const workspaceById = q ? new Map(snap.workspace.map((w) => [w.id, w])) : null;
	const rows = q && !showAllSpotlight
		? allRows.filter((r) => {
			const ws = workspaceById?.get(r.id);
			return `${r.label} ${r.meta} ${ws?.content ?? ""}`.toLowerCase().includes(q);
		})
		: allRows;
	const allowedCount = rows.filter((r) => r.allow).length;
	const deniedCount = rows.length - allowedCount;
	const hasOverrides = allRows.some((r) => r.overridden);
	const hardDeny = HARD_DENY_IDS.has(policy.id);

	return (
		<section className="flex flex-col gap-5 rounded-2xl border border-[#e5e5e5] bg-white p-5 shadow-xs lg:col-span-7">
			<div className="flex flex-col gap-3">
				<div className="flex items-center justify-between gap-2">
					<h3 className="text-[12px] font-semibold tracking-[0.05em] text-[#6b7280] uppercase">Live interactive test</h3>
					<span className="font-mono text-[11px] text-[#6b7280]">real kernel + policyd</span>
				</div>
				<div className="font-mono text-[12.5px]">
					<PolicyLiveBench policy={policy} />
				</div>
			</div>

			<div id="policy-ledger" className="flex flex-col gap-2.5 border-t border-[#efefef] pt-4">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h3 className="text-[12px] font-semibold tracking-[0.05em] text-[#6b7280] uppercase">
						{q && !showAllSpotlight ? `Live decision ledger · "${spotlightQuery.trim()}"` : "Live decision ledger"}
					</h3>
					<div className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-medium">
						{q && (
							<button type="button" onClick={() => setShowAllSpotlight((v) => !v)}
								className="rounded-full border border-[#bfdbfe] bg-[#eff6ff] px-2 py-0.5 text-[#1d4ed8] transition hover:bg-[#dbeafe]">
								{showAllSpotlight ? `Filter "${spotlightQuery.trim()}"` : `Show all ${allRows.length}`}
							</button>
						)}
						<span className="rounded-full border border-[#a7f3d0] bg-[#ecfdf5] px-2 py-0.5 text-[#047857]">
							{allowedCount} {policy.allowLabel.toLowerCase()}
						</span>
						<span className={`rounded-full border px-2 py-0.5 ${
							hardDeny
								? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
								: "border-[#fde68a] bg-[#fffbeb] text-[#b45309]"
						}`}>
							{deniedCount} {policy.denyLabel.toLowerCase()}
						</span>
						{hasOverrides && (
							<button type="button" onClick={() => policyEngine.clearOverrides(policy.id)}
								className="rounded-full border border-[#e5e5e5] bg-[#f7f7f8] px-2 py-0.5 text-[#555555] transition hover:text-[#0d0d0d]">
								Clear pins
							</button>
						)}
					</div>
				</div>

				<ul className="divide-y divide-[#f0f0f2] rounded-xl border border-[#e5e5e5] bg-[#fafafa]">
					{rows.map((row) => {
						const exposed = policy.id === "spotlight" && policy.mode === "on" && row.secret && row.allow;
						const badgeCls = exposed
							? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
							: row.allow
								? "border-[#a7f3d0] bg-[#ecfdf5] text-[#047857]"
								: hardDeny
									? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
									: "border-[#fde68a] bg-[#fffbeb] text-[#b45309]";
						const badgeText = exposed ? "Leaked" : row.allow ? policy.allowLabel : policy.denyLabel;
						return (
							<li key={row.id} data-ledger-item={row.id} data-ledger-allow={String(row.allow)}
								className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-2 text-[12px] sm:flex-nowrap">
								<span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${badgeCls}`}>
									{badgeText}
								</span>
								<code className={`min-w-0 truncate font-mono text-[12px] ${row.allow ? "font-medium text-[#0d0d0d]" : "text-[#555555]"}`}>
									{row.label}
								</code>
								<span className="ml-auto min-w-0 truncate text-[11.5px] text-[#6b7280]">
									{exposed ? `Exposed on screen-share · ${row.reason}` : row.reason}
								</span>
								<button type="button" title={row.overridden ? "Unpin manual override" : "Pin manual override"}
									onClick={() => policyEngine.toggleOverride(policy.id, row.id)}
									className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
										row.overridden
											? "border-[#0d0d0d] bg-[#0d0d0d] text-white"
											: "border-[#e5e5e5] bg-white text-[#6b7280] hover:border-[#c8c8cc] hover:text-[#0d0d0d]"
									}`}>
									{row.overridden ? "Pinned" : "Pin"}
								</button>
							</li>
						);
					})}
				</ul>
			</div>
		</section>
	);
}
