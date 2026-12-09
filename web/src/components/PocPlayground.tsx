// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Pooya Parsa <pooya@pi0.io>
// Distraction-free playground for Prompt-as-an-OS-Setting (/etc/policy/*.prompt),
// backed live by the Linux 7.3 Wasm kernel, 9p MemoryFs, Inkling-2-Mini, and Wisp TLS SNI.

import { useEffect, useRef, useState } from "react";
import { KW } from "../kw.ts";
import { addWorkspaceTestFile, FOCUS_INTERNET_SITES, policyEngine, runCommandInTerminal, setSpotlightQuery, shQuote, startDemoVideoExport, testLeavingLaptop, toggleDemoLocalServer, usePolicySnapshot, usePolicyUi, visitFocusSite } from "../policy-ui.ts";
import { useStore } from "../store.ts";
import { CloseIcon, ErrIcon, LayersIcon, LockIcon, Mark, MoonIcon, NetIcon, PauseIcon, PlayIcon, PromptIcon, SearchIcon } from "./icons.tsx";
import { PolicyModeSwitch, SITE_PREVIEWS } from "./PolicySettings.tsx";

type ScenarioId = "spotlight" | "auto-sleep" | "internet";
const SCENARIOS: ReadonlyArray<{ id: ScenarioId; label: string; context: string }> = [
	{ id: "spotlight", label: "Screen-Share Spotlight", context: "/workspace · live 9p filesystem" },
	{ id: "auto-sleep", label: "Auto-Sleep & Battery", context: "Linux /proc & /proc/net/tcp" },
	{ id: "internet", label: "Focus Internet", context: "In-OS Browser + Kernel TLS SNI" },
];
const SPOTLIGHT_CHIPS = [{ q: "2026", label: '"2026"' }, { q: "plan", label: '"plan"' }, { q: "password", label: '"password"' }, { q: "roadmap", label: '"roadmap"' }, { q: "", label: "All" }] as const;
const DRAWER_CMDS = ["cat /etc/policy/spotlight.prompt", "wget -S --spider https://youtube.com", "policy list"] as const;

export function PocPlayground() {
	const [tab, setTab] = useState<ScenarioId>(() => { const r = new URLSearchParams(location.search).get("policy")?.trim().toLowerCase(); return r === "auto-sleep" || r === "sleep" ? "auto-sleep" : r === "internet" ? "internet" : "spotlight"; });
	const [drawerOpen, setDrawerOpen] = useState(false);
	const snap = usePolicySnapshot(), vfsPreview = usePolicyUi((s) => s.vfsPreview);
	const state = useStore((s) => s.state), suspended = useStore((s) => s.suspended), paused = useStore((s) => s.paused);
	const policy = snap.policies.find((p) => p.id === tab) ?? snap.policies[0]!, ledger = snap.ledgers[policy.id];
	const [draft, setDraft] = useState(policy.prompt), promptRef = useRef<HTMLTextAreaElement>(null);

	useEffect(() => { void policyEngine.ensureEvaluated(tab); }, [tab]);
	useEffect(() => { setDraft(policy.prompt); }, [policy.id, policy.prompt]);
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setTab("spotlight"); requestAnimationFrame(() => document.getElementById("poc-spotlight-input")?.focus()); } };
		window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
	}, []);

	const dirty = draft.trim() !== "" && draft.trim() !== policy.prompt;
	const applyPrompt = async (next = draft) => { const clean = next.trim(); if (!clean) return; setDraft(clean); await policyEngine.setPrompt(policy.id, clean, { switchToPrompt: true }); if (policy.id === "auto-sleep") void testLeavingLaptop(); };
	const runInDrawer = (cmd: string) => { setDrawerOpen(true); void runCommandInTerminal(cmd); };
	const focusPromptEditor = () => { if (policy.mode !== "prompt") void policyEngine.setMode(policy.id, "prompt"); requestAnimationFrame(() => { promptRef.current?.focus(); promptRef.current?.select(); }); };

	return (
		<div id="poc-playground" className="fixed inset-0 flex flex-col bg-bg font-sans text-fg selection:bg-accent/25">
			<div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_70%_50%_at_50%_-15%,rgba(82,168,255,0.12),transparent)]" />
			<header className="relative z-10 flex flex-wrap items-center justify-between gap-2.5 border-b border-line bg-surface/90 px-5 py-2.5 backdrop-blur-md xl:flex-nowrap">
				<div className="flex min-w-0 items-center gap-2.5">
					<Mark size={24} className="flex-none" />
					<div className="min-w-0">
						<div className="text-[15.5px] leading-tight font-semibold tracking-tight text-fg">Prompt as an OS Setting</div>
						<p className="truncate text-[12.5px] leading-tight text-muted">Replace blunt <code className="font-mono text-fg/90">On / Off</code> switches with plain-English OS rules.</p>
					</div>
				</div>
				<div role="tablist" aria-label="OS Setting Scenarios" className="flex flex-wrap items-center gap-1 rounded-xl border border-line-strong bg-bg p-1">
					{SCENARIOS.map((sc) => (
						<button key={sc.id} id={`poc-tab-${sc.id}`} type="button" role="tab" aria-selected={sc.id === tab} onClick={() => setTab(sc.id)}
							className={`inline-flex h-8.5 items-center gap-1.5 rounded-lg px-3 text-[13.5px] font-medium whitespace-nowrap transition-colors ${sc.id === tab ? "bg-fg text-bg shadow-sm" : "text-muted hover:bg-hover hover:text-fg"}`}>
							{sc.id === "spotlight" ? <SearchIcon size={14} /> : sc.id === "auto-sleep" ? <MoonIcon size={14} /> : <NetIcon size={14} />}<span>{sc.label}</span>
						</button>
					))}
				</div>
				<div className="flex flex-none items-center gap-2">
					{suspended || paused ? (
						<button id="poc-kernel-pill" type="button" onClick={() => (suspended ? KW.ui?.resume() : KW.continuePaused?.())} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-warn/45 bg-warn/12 px-2.5 font-mono text-[11.5px] text-warn"><span className="size-2 rounded-full bg-warn" /><span>Linux 7.3 Paused · Resume</span></button>
					) : (
						<span id="poc-kernel-pill" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-bg px-2.5 font-mono text-[11.5px] text-muted">
							<span className={`size-2 rounded-full ${vfsPreview ? "bg-warn" : state === "running" ? "bg-ok" : "animate-pulse bg-accent"}`} />
							<span>{vfsPreview ? "VFS Preview" : state === "running" ? "Linux 7.3 Wasm" : "Booting Linux 7.3…"}</span>
						</span>
					)}
					<button id="poc-peek-toggle" type="button" aria-expanded={drawerOpen} onClick={() => { const next = !drawerOpen; setDrawerOpen(next); if (next && !KW.config.coarse) requestAnimationFrame(() => KW.term?.focus()); }}
						className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 font-mono text-[12px] font-medium whitespace-nowrap transition-colors ${drawerOpen ? "border-accent/60 bg-accent/15 text-accent" : "border-line-strong bg-bg text-fg hover:bg-hover"}`}>&gt;_ Peek inside Linux</button>
					<a id="poc-desktop-link" href="?desktop=1" className="px-1 text-[12.5px] font-medium whitespace-nowrap text-muted transition-colors hover:text-fg">Full Desktop -&gt;</a>
				</div>
			</header>

			<main className="relative z-10 min-h-0 flex-1 overflow-y-auto px-5 py-5">
				<div className="mx-auto grid w-full max-w-[1320px] grid-cols-1 items-start gap-5 lg:grid-cols-12">
					<section aria-label="The OS Setting" className="flex flex-col rounded-2xl border border-line-strong bg-surface p-6 shadow-xl lg:col-span-5">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<span className="text-[11.5px] font-semibold tracking-wider text-faint uppercase">The OS Setting</span>
							<div className="flex flex-wrap items-center gap-1.5">
								<button id="poc-policy-file" type="button" onClick={() => runInDrawer(`cat ${shQuote(`/etc/policy/${policy.id}.prompt`)}`)} title="Inspect live file inside Linux /etc/policy" className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-bg px-2.5 py-1 font-mono text-[11.5px] text-fg transition-colors hover:border-accent/60"><span className="size-1.5 rounded-full bg-ok" /><span>/etc/policy/{policy.id}.prompt</span></button>
								<span id="poc-latency-pill" className="inline-flex items-center gap-1.5 rounded-full border border-line bg-bg px-2.5 py-1 font-mono text-[11.5px] text-muted">
									<span className={`size-1.5 rounded-full ${ledger?.evaluating ? "animate-pulse bg-accent" : policy.mode === "prompt" ? "bg-ok" : "bg-warn"}`} />
									<span>{ledger?.evaluating ? "Evaluating…" : `${ledger?.latencyMs ?? 0} ms · ${ledger?.engine ?? "Inkling-2-Mini"}`}</span>
								</span>
							</div>
						</div>
						<h1 className="mt-3 text-[22px] font-semibold tracking-tight text-fg">{policy.title}</h1>
						<p className="mt-1 text-[15px] leading-relaxed text-muted">{policy.subtitle}</p>
						<div className="mt-5"><PolicyModeSwitch policy={policy} idPrefix="poc-mode" large /></div>

						{policy.mode === "off" && <div id="poc-binary-callout" className="mt-5 rounded-xl border border-line-strong bg-bg p-4"><div className="text-[15.5px] font-semibold text-fg">Why "{policy.offModeLabel}" fails</div><p className="mt-1.5 text-[15px] leading-relaxed text-muted">{policy.binaryOffSummary}</p></div>}
						{policy.mode === "on" && <div id="poc-binary-callout" className="mt-5 rounded-xl border border-warn/45 bg-warn/10 p-4"><div className="inline-flex items-center gap-2 text-[15.5px] font-semibold text-warn"><ErrIcon size={15} /><span>Why "{policy.onModeLabel}" fails</span></div><p className="mt-1.5 text-[15px] leading-relaxed text-fg/90">{policy.binaryOnSummary}</p></div>}
						{policy.mode === "prompt" && (
							<div className="mt-5 flex flex-col gap-3">
								<textarea ref={promptRef} id="poc-prompt-input" aria-label={`${policy.title} rule`} rows={3} value={draft} onChange={(e) => setDraft(e.currentTarget.value)}
									onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void applyPrompt(); } }}
									spellCheck={false} placeholder="Write a plain-English OS rule…" className="field block w-full resize-y rounded-xl p-3.5 font-sans text-[16px] leading-relaxed text-fg" />
								<div className="flex items-center justify-between gap-2">
									<span className={`text-[13px] ${dirty ? "font-medium text-warn" : "text-faint"}`}>{dirty ? "Edited · press Apply Rule or ⌘↵" : "Synced live to Linux /etc/policy"}</span>
									<button id="poc-apply-btn" type="button" onClick={() => void applyPrompt()} className="btn btn-primary h-9 px-4 text-[14px]">Apply Rule</button>
								</div>
								<div className="mt-1 border-t border-line pt-3.5">
									<div className="mb-2 text-[12.5px] font-medium text-faint">One-click presets:</div>
									<div className="flex flex-wrap gap-1.5">
										{policy.presets.map((pr, idx) => (
											<button key={pr.label} id={`poc-preset-${idx}`} type="button" onClick={() => void applyPrompt(pr.prompt)}
												className={`rounded-full border px-3 py-1 text-[13px] transition-colors ${policy.prompt.trim() === pr.prompt.trim() && draft.trim() === pr.prompt.trim() ? "border-accent/60 bg-accent/15 font-medium text-accent" : "border-line-strong bg-bg text-muted hover:text-fg"}`}>{pr.label}</button>
										))}
									</div>
								</div>
							</div>
						)}
					</section>

					<section aria-label="Watch the OS React Live" className="flex flex-col rounded-2xl border border-line-strong bg-surface p-6 shadow-xl lg:col-span-7">
						<div className="mb-4 flex flex-wrap items-center justify-between gap-2">
							<span className="text-[11.5px] font-semibold tracking-wider text-faint uppercase">Watch the OS React Live</span>
							<span className="font-mono text-[12px] text-faint">{SCENARIOS.find((s) => s.id === tab)!.context}</span>
						</div>
						{tab === "spotlight" && <SpotlightStage onOpenFile={(p) => runInDrawer(`cat ${shQuote(p)}`)} />}
						{tab === "auto-sleep" && <AutoSleepStage mode={policy.mode} />}
						{tab === "internet" && <FocusInternetStage promptText={policy.prompt} onEditPrompt={focusPromptEditor} onRunWget={() => runInDrawer("wget -S --spider https://youtube.com")} />}
					</section>
				</div>
			</main>

			<section id="poc-terminal-drawer" aria-label="Linux 7.3 Terminal Drawer" inert={!drawerOpen || undefined}
				className={`relative z-20 flex-none overflow-hidden bg-surface ${drawerOpen ? "max-h-72 border-t border-line-strong shadow-2xl" : "max-h-0"}`}>
				<div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-bg/90 px-4 py-2">
					<div className="flex items-center gap-2 font-mono text-[12px] text-muted"><PromptIcon size={14} className="text-ok" /><span className="font-semibold text-fg">Linux 7.3 (Wasm)</span><span className="hidden text-faint sm:inline">· /etc/policy &amp; /workspace mounted live</span></div>
					<div className="flex flex-wrap items-center gap-1.5">
						{DRAWER_CMDS.map((cmd, idx) => <button key={cmd} id={`poc-drawer-cmd-${idx}`} type="button" onClick={() => void runCommandInTerminal(cmd)} className="rounded-md border border-line-strong bg-surface px-2.5 py-1 font-mono text-[11.5px] text-muted transition-colors hover:border-accent/60 hover:text-fg">$ {cmd}</button>)}
						<button id="poc-drawer-close" type="button" aria-label="Close Linux drawer" onClick={() => setDrawerOpen(false)} className="ml-1 rounded-md p-1 text-muted hover:bg-hover hover:text-fg"><CloseIcon size={14} /></button>
					</div>
				</div>
				<div className="h-52 w-full bg-black px-3 py-1.5"><div id="term" className="h-full w-full" /></div>
			</section>
		</div>
	);
}

function SpotlightStage({ onOpenFile }: { onOpenFile: (path: string) => void }) {
	const query = usePolicyUi((s) => s.spotlightQuery), snap = usePolicySnapshot();
	const [fileName, setFileName] = useState(""), [snippet, setSnippet] = useState("");
	const view = policyEngine.querySpotlight(query), rows = snap.ledgers.spotlight?.rows ?? [];
	const rowMap = new Map(rows.map((r) => [r.id, r])), hiddenRows = rows.filter((r) => !r.allow), hasOverrides = rows.some((r) => r.overridden);

	return (
		<div className="flex flex-col gap-3.5">
			<div className="flex items-center gap-3 rounded-xl border border-line-strong bg-bg px-4 py-2.5">
				<SearchIcon size={18} className="flex-none text-muted" />
				<input id="poc-spotlight-input" type="text" value={query} onChange={(e) => setSpotlightQuery(e.currentTarget.value)} placeholder="Search /workspace files and contents…" autoComplete="off" spellCheck={false} className="min-w-0 flex-1 bg-transparent text-[16px] text-fg outline-none placeholder:text-faint" />
				<span className="font-mono text-[12px] text-faint">{view.hits.length} results</span>
			</div>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex flex-wrap items-center gap-1.5">
					<span className="text-[12.5px] text-faint">Query:</span>
					{SPOTLIGHT_CHIPS.map((c) => <button key={c.label} id={`poc-query-${c.q || "all"}`} type="button" onClick={() => setSpotlightQuery(c.q)} className={`rounded-full border px-2.5 py-0.5 font-mono text-[12px] transition-colors ${query.trim().toLowerCase() === c.q ? "border-accent/60 bg-accent/15 text-accent" : "border-line-strong bg-bg text-muted hover:text-fg"}`}>{c.label}</button>)}
				</div>
				{hasOverrides && <button type="button" onClick={() => policyEngine.clearOverrides("spotlight")} className="text-[12px] text-accent hover:underline">Reset pins</button>}
			</div>
			<div id="poc-spotlight-results" className="max-h-60 overflow-y-auto rounded-xl border border-line bg-bg">
				{view.mode === "off" ? <div className="px-5 py-7 text-center"><div className="text-[15.5px] font-semibold text-muted">Spotlight Indexing is Off</div><p className="mt-1 text-[14px] text-faint">0 files indexed · you cannot find your 2026 roadmap or customer deck.</p></div>
				: !view.hits.length ? <div className="px-5 py-7 text-center"><div className="text-[15.5px] font-medium text-muted">No safe indexed files match "{query}"</div><p className="mt-1 text-[13.5px] text-faint">{view.filteredPaths} sensitive or cache paths hidden by your prompt.</p></div>
				: (
					<div className="divide-y divide-line">
						{view.hits.map((hit) => {
							const leak = view.mode === "on" && hit.secret, noisy = view.mode === "on" && hit.noise && !hit.secret, pinned = rowMap.get(hit.path)?.overridden;
							return (
								<div key={hit.path} data-poc-hit={hit.path} className="flex items-start justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-hover/60">
									<button type="button" onClick={() => onOpenFile(hit.path)} className="min-w-0 flex-1 text-left"><div className="truncate font-mono text-[13.5px] font-medium text-fg">{hit.path.replace(/^\/workspace\//, "")}</div><div className="truncate text-[13px] text-muted">{hit.snippet}</div></button>
									<div className="flex flex-none items-center gap-1.5 pt-0.5">
										{leak ? <span className="inline-flex items-center gap-1 rounded-md bg-err/20 px-2 py-0.5 text-[11.5px] font-semibold text-err"><ErrIcon size={11} /><span>Leaked on Screen-Share</span></span>
											: noisy ? <span className="rounded-md bg-warn/15 px-2 py-0.5 text-[11.5px] font-medium text-warn">Cache clutter</span>
											: <span className="rounded-md bg-ok/12 px-2 py-0.5 text-[11.5px] font-medium text-ok">{hit.reason}</span>}
										{pinned && <button type="button" onClick={() => policyEngine.toggleOverride("spotlight", hit.path)} className="rounded-md border border-accent/60 bg-accent/15 px-2 py-0.5 font-mono text-[11px] text-accent">Unpin</button>}
									</div>
								</div>
							);
						})}
					</div>
				)}
			</div>
			{view.mode !== "off" && hiddenRows.length > 0 && (
				<div id="poc-spotlight-xray" className="rounded-xl border border-line bg-bg/70 px-4 py-3">
					<div className="mb-2 text-[12.5px] font-semibold text-muted">Filtered out by your prompt · <span className="font-mono text-faint">{view.hiddenSecretCount > 0 && view.hiddenCacheCount > 0 ? `${view.hiddenSecretCount} sensitive + ${view.hiddenCacheCount.toLocaleString("en-US")} cache files` : `${hiddenRows.length} files hidden`}</span></div>
					<div className="max-h-36 divide-y divide-line/70 overflow-y-auto">
						{hiddenRows.map((row) => (
							<div key={row.id} className="flex items-center justify-between gap-2 py-1.5 text-[13px]">
								<code className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-muted">{row.label.replace(/^\/workspace\//, "")}</code><span className="truncate text-[12.5px] text-faint">{row.reason}</span>
								<button type="button" onClick={() => policyEngine.toggleOverride("spotlight", row.id)} className={`rounded-md border px-2 py-0.5 font-mono text-[11px] ${row.overridden ? "border-accent/60 bg-accent/15 text-accent" : "border-line-strong text-faint hover:text-fg"}`}>{row.overridden ? "Pinned" : "Pin"}</button>
							</div>
						))}
					</div>
				</div>
			)}
			<form id="poc-drop-form" className="flex flex-wrap items-center gap-2 pt-0.5" onSubmit={async (e) => {
				e.preventDefault(); const added = await addWorkspaceTestFile(fileName, snippet); if (!added) return;
				if (query.trim() && !`${added} ${snippet}`.toLowerCase().includes(query.trim().toLowerCase())) setSpotlightQuery("");
				setFileName(""); setSnippet("");
			}}>
				<input id="poc-drop-name" type="text" value={fileName} onChange={(e) => setFileName(e.currentTarget.value)} placeholder="My-Offer-Letter.pdf" className="field h-9 w-48 px-3 font-mono text-[13px]" />
				<input id="poc-drop-snippet" type="text" value={snippet} onChange={(e) => setSnippet(e.currentTarget.value)} placeholder="File contents (e.g. 2026 salary offer $245k)…" className="field h-9 min-w-44 flex-1 px-3 font-sans text-[13.5px]" />
				<button id="poc-drop-btn" type="submit" disabled={!fileName.trim()} className="btn h-9 px-3 text-[13px]">+ Drop a test file</button>
				{snap.workspace.length > 10 && <button type="button" onClick={() => void policyEngine.resetWorkspace()} className="btn h-9 px-2.5 text-[12.5px] text-muted">Reset</button>}
			</form>
		</div>
	);
}

function AutoSleepStage({ mode }: { mode: "off" | "on" | "prompt" }) {
	const exportState = usePolicyUi((s) => s.exportState), exportPct = usePolicyUi((s) => s.exportPct), exportPid = usePolicyUi((s) => s.exportPid);
	const localServerUp = usePolicyUi((s) => s.localServerUp), sleepCheck = usePolicyUi((s) => s.sleepCheck);
	const rows = usePolicySnapshot().ledgers["auto-sleep"]?.rows ?? [], serverAllowed = rows.find((r) => r.id === "sleep-http-8080")?.allow ?? true;

	let tone = "border-accent/45 bg-accent/10 text-accent", headline = "Asleep · VM snapshotted while idle (1.4 GB RAM saved)", detail = "0 active exports, builds, or listening servers in Linux /proc.";
	if (mode === "off") { tone = "border-warn/45 bg-warn/12 text-warn"; headline = "Battery Draining · Never sleeps (2 GB RAM pinned while idle)"; detail = "Binary Never keeps background tabs awake indefinitely even with 0 active Linux jobs."; }
	else if (mode === "on") {
		tone = exportState === "running" || localServerUp ? "border-err/45 bg-err/12 text-err" : "border-warn/45 bg-warn/12 text-warn";
		headline = exportState === "running" ? `Killed Export at ${exportPct}% · Blind 15s timer put OS to sleep mid-job` : localServerUp ? "Killed Local Server (:8080) · Blind 15s timer put OS to sleep" : "Blind 15s Timer Armed · Will sleep mid-export or mid-upload";
		detail = exportState === "running" ? "Binary 15s timer ignores active Linux /proc jobs and cuts off Q4-Demo.mp4." : "Fixed 15s timer ignores /proc activity and active sockets.";
	} else if (exportState === "running") { tone = "border-ok/45 bg-ok/12 text-ok"; headline = `Staying Awake · Exporting Q4-Demo.mp4 (${exportPct}%) · will sleep as soon as it finishes`; detail = `Protected Linux job${exportPid ? ` (PID ${exportPid})` : ""} · ${sleepCheck?.reason ?? "Active video export running"}`; }
	else if (localServerUp && (sleepCheck ? sleepCheck.status === "awake" : serverAllowed)) { tone = "border-ok/45 bg-ok/12 text-ok"; headline = "Staying Awake · Local server listening on TCP :8080"; detail = `/proc/net/tcp :8080 LISTEN · ${sleepCheck?.reason ?? "Active local server listening"}`; }
	else if (exportState === "done") { headline = "Asleep · VM snapshotted after job finished (1.4 GB RAM saved)"; detail = `Q4-Demo.mp4 reached 100% -> cleared to sleep · ${sleepCheck?.reason ?? "Idle session safe to suspend"}`; }
	else if (sleepCheck) detail = sleepCheck.detail;

	return (
		<div className="flex flex-col gap-4">
			<div id="poc-sleep-banner" className={`rounded-xl border p-4 ${tone}`}>
				<div className="text-[16px] leading-snug font-semibold">{headline}</div><p className="mt-1 text-[14px] text-fg/80">{detail}</p>
				{exportState !== "idle" && (
					<div className="mt-3">
						<div className="mb-1 flex justify-between font-mono text-[12px] text-fg/85"><span>Q4-Demo.mp4 · {exportPct}%</span><span>{exportState === "running" ? `/tmp/export-q4-demo${exportPid ? ` (PID ${exportPid})` : ""}` : "100% complete"}</span></div>
						<div className="h-2 w-full overflow-hidden rounded-full bg-ink/15"><div className={`h-full rounded-full transition-all duration-300 ${mode === "on" && exportState === "running" ? "bg-err" : "bg-ok"}`} style={{ width: `${exportPct}%` }} /></div>
					</div>
				)}
			</div>
			<div className="flex flex-wrap gap-2">
				<button id="poc-sleep-export" type="button" onClick={() => void startDemoVideoExport().then(() => testLeavingLaptop())} className="btn h-10 px-3.5 text-[13.5px]"><PlayIcon size={13} /><span>{exportState === "running" ? `Exporting Q4-Demo.mp4 (${exportPct}%)` : "Start Video Export (Q4-Demo.mp4)"}</span></button>
				<button id="poc-sleep-server" type="button" onClick={() => void toggleDemoLocalServer().then(() => testLeavingLaptop())} className={`btn h-10 px-3.5 text-[13.5px] ${localServerUp ? "border-ok/50 text-ok" : ""}`}><LayersIcon size={13} /><span>{localServerUp ? "Local Server (:8080) ON" : "Toggle Local Server (:8080)"}</span></button>
				<button id="poc-sleep-leave" type="button" onClick={() => void testLeavingLaptop()} className="btn btn-primary h-10 px-3.5 text-[13.5px]"><MoonIcon size={13} /><span>Simulate Closing Tab / Walking Away</span></button>
			</div>
			<div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-bg">
				{rows.map((row) => <div key={row.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13.5px]"><span className={`inline-flex w-24 flex-none justify-center rounded-md px-2 py-0.5 font-mono text-[11.5px] font-semibold ${row.allow ? "bg-ok/15 text-ok" : "bg-accent/15 text-accent"}`}>{row.allow ? "Stay Awake" : "Suspend"}</span><span className="min-w-0 flex-1 truncate text-fg">{row.label}</span><span className="truncate text-[12.5px] text-muted">{row.reason}</span></div>)}
			</div>
		</div>
	);
}

function FocusInternetStage({ promptText, onEditPrompt, onRunWget }: { promptText: string; onEditPrompt: () => void; onRunWget: () => void }) {
	const browser = usePolicyUi((s) => s.browser), lastPacket = usePolicyUi((s) => s.lastKernelPacket);
	const [urlInput, setUrlInput] = useState(browser.url);
	useEffect(() => { setUrlInput(browser.url); }, [browser.url]);
	const preview = Object.entries(SITE_PREVIEWS).find(([h]) => browser.host.includes(h))?.[1];

	return (
		<div className="flex flex-col gap-3.5">
			<div className="overflow-hidden rounded-xl border border-line-strong bg-bg">
				<form className="flex items-center gap-2 border-b border-line bg-ink/4 px-3.5 py-2.5" onSubmit={(e) => { e.preventDefault(); void visitFocusSite(urlInput, true); }}>
					<div className="hidden items-center gap-1.5 pr-1 sm:flex"><span className="size-2.5 rounded-full bg-ink/20" /><span className="size-2.5 rounded-full bg-ink/20" /><span className="size-2.5 rounded-full bg-ink/20" /></div>
					<div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5">
						<LockIcon size={13} className="flex-none text-muted" /><span className="font-mono text-[13px] text-faint">https://</span>
						<input id="poc-browser-url" type="text" value={urlInput} onChange={(e) => setUrlInput(e.currentTarget.value)} placeholder="Type any site: espn.com, arxiv.org, netflix.com, stripe.com…" autoCapitalize="off" autoComplete="off" spellCheck={false} className="min-w-0 flex-1 bg-transparent font-mono text-[14px] text-fg outline-none" />
					</div>
					<button id="poc-browser-go" type="submit" className="btn btn-primary h-9 px-4 text-[13.5px]">Go</button>
				</form>
				<div className="flex flex-wrap items-center gap-1.5 border-b border-line px-3.5 py-2">
					{FOCUS_INTERNET_SITES.map((s) => <button key={s.id} id={`poc-site-${s.id}`} type="button" onClick={() => void visitFocusSite(s.label, true)} className={`rounded-full border px-2.5 py-0.5 font-mono text-[12px] transition-colors ${browser.url.toLowerCase() === s.label.toLowerCase() ? "border-accent/60 bg-accent/15 text-accent" : "border-line-strong bg-surface text-muted hover:text-fg"}`}>{s.label}</button>)}
				</div>
				<div id="poc-browser-viewport" data-browser-allow={String(browser.allow)} className="p-5">
					{browser.loading ? <div className="py-8 text-center font-mono text-[14px] text-muted">Evaluating {browser.host} against /etc/policy/internet.prompt…</div> : browser.allow ? (
						<div className="rounded-xl border border-ok/40 bg-ok/8 p-5">
							<div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-ok/20 pb-2.5"><span className="inline-flex items-center gap-2 text-[14.5px] font-semibold text-ok"><span className="size-2.5 rounded-full bg-ok" /><span>Connected · {browser.host}</span></span><span className="font-mono text-[12.5px] text-muted">{browser.latencyMs > 0 ? `${browser.latencyMs} ms · ` : ""}{browser.reason}</span></div>
							<div className="text-[16px] font-semibold text-fg">{preview?.title ?? `https://${browser.url}`}</div><p className="mt-1 text-[14.5px] leading-relaxed text-muted">{preview?.desc ?? "TLS 1.3 handshake permitted live by /etc/policy/internet.prompt."}</p>
						</div>
					) : (
						<div id="poc-browser-paused" className="rounded-xl border border-line-strong bg-surface px-6 py-6 text-center">
							<div className="mx-auto mb-2.5 flex size-10 items-center justify-center rounded-full border border-line-strong bg-bg text-muted"><PauseIcon size={17} /></div>
							<div className="text-[17px] font-semibold text-fg">Paused by Focus Internet</div>
							<p className="mx-auto mt-1 max-w-md text-[14.5px] text-muted"><code className="font-mono text-fg">{browser.host}</code> was paused ({browser.latencyMs > 0 ? `${browser.latencyMs} ms · ` : ""}"{browser.reason}").</p>
							<p className="mx-auto mt-1.5 max-w-md truncate text-[12.5px] text-faint">Rule: "{promptText}"</p>
							<button id="poc-change-prompt" type="button" onClick={onEditPrompt} className="mt-3 text-[13.5px] font-medium text-accent hover:underline">Change Prompt -&gt;</button>
						</div>
					)}
				</div>
			</div>
			<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-bg px-3.5 py-2.5 font-mono text-[12px]">
				{lastPacket ? <div id="poc-kernel-sni" className="flex flex-wrap items-center gap-2"><span className="text-faint">Linux 7.3 Kernel TLS SNI:</span><span className={lastPacket.allow ? "font-semibold text-ok" : "font-semibold text-err"}>{lastPacket.allow ? "ALLOWED" : "TCP RST"} · {lastPacket.host}:{lastPacket.port} ({lastPacket.reason})</span></div>
				: <span className="text-faint">Kernel-level enforcement: Linux TCP/TLS packets are gated by the same prompt.</span>}
				<button id="poc-test-wget" type="button" onClick={onRunWget} className="btn btn-sm font-sans"><PromptIcon size={12} /><span>Test wget in Linux</span></button>
			</div>
		</div>
	);
}
