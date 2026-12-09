// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Pooya Parsa <pooya@pi0.io>
// Desktop Spotlight Modal (⌘K / Ctrl+Shift+K + TopBar button): instant workspace
// search governed live by /etc/policy/spotlight.prompt.

import { useEffect, useRef, useState } from "react";
import {
	closeSpotlight,
	policyEngine,
	runCommandInTerminal,
	setSpotlightQuery,
	shQuote,
	usePolicySnapshot,
	usePolicyUi,
} from "../policy-ui.ts";
import type { SpotlightHit } from "../sdk.ts";
import { openSection } from "../sysapps.ts";
import { ErrIcon, SearchIcon } from "./icons.tsx";
import { PolicyModeSwitch } from "./PolicySettings.tsx";

const SUGGESTED_QUERIES = ["2026", "plan", "key", "roadmap"] as const;

export function SpotlightModal() {
	const open = usePolicyUi((s) => s.spotlightOpen);
	const query = usePolicyUi((s) => s.spotlightQuery);
	const snap = usePolicySnapshot();
	const inputRef = useRef<HTMLInputElement>(null);
	const [selectedIdx, setSelectedIdx] = useState(0);
	const policy = snap.policies.find((p) => p.id === "spotlight");

	useEffect(() => {
		if (!open) return;
		void policyEngine.ensureEvaluated("spotlight");
		setSelectedIdx(0);
		requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select(); });
	}, [open]);

	useEffect(() => { setSelectedIdx(0); }, [query, policy?.mode, policy?.prompt]);

	if (!open || !policy) return null;
	const view = policyEngine.querySpotlight(query);

	const openHit = (hit: SpotlightHit) => {
		closeSpotlight();
		void runCommandInTerminal(`cat ${shQuote(hit.path)}`);
	};

	return (
		<div id="spotlight-modal" role="dialog" aria-modal="true" aria-label="Desktop Spotlight Search"
			className="fixed inset-0 z-[46] flex items-start justify-center bg-black/45 px-4 pt-[11vh] backdrop-blur-[2px]"
			onMouseDown={(e) => { if (e.target === e.currentTarget) closeSpotlight(); }}
			onKeyDown={(e) => {
				if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSpotlight(); }
				else if (e.key === "ArrowDown" && view.hits.length) { e.preventDefault(); setSelectedIdx((i) => (i + 1) % view.hits.length); }
				else if (e.key === "ArrowUp" && view.hits.length) { e.preventDefault(); setSelectedIdx((i) => (i - 1 + view.hits.length) % view.hits.length); }
				else if (e.key === "Enter" && view.hits[selectedIdx]) { e.preventDefault(); openHit(view.hits[selectedIdx]!); }
			}}>
			<div className="popover w-full max-w-[650px] overflow-hidden rounded-2xl border border-line-strong shadow-2xl">
				<div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
					<SearchIcon size={17} className="flex-none text-muted" />
					<input ref={inputRef} id="spotlight-input" type="text" value={query}
						onChange={(e) => setSpotlightQuery(e.currentTarget.value)}
						placeholder="Search /workspace files and contents…" autoComplete="off" spellCheck={false}
						className="min-w-0 flex-1 bg-transparent font-sans text-[15px] text-fg outline-none placeholder:text-faint" />
					<PolicyModeSwitch policy={policy} idPrefix="spotlight-mode" compact />
				</div>

				<div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-ink/3 px-4 py-2 text-[11.5px]">
					<div className="flex flex-wrap items-center gap-1.5">
						<span className="text-faint">Try query:</span>
						{SUGGESTED_QUERIES.map((q) => (
							<button key={q} id={`spotlight-chip-${q}`} type="button" onClick={() => setSpotlightQuery(q)}
								className={`rounded-full border px-2.5 py-0.5 font-mono transition-colors ${
									query.trim().toLowerCase() === q ? "border-accent/60 bg-accent/15 text-accent" : "border-line-strong bg-ink/5 text-muted hover:text-fg"
								}`}>
								"{q}"
							</button>
						))}
						{query && <button type="button" onClick={() => setSpotlightQuery("")} className="rounded-full px-2 py-0.5 text-faint hover:text-fg">Show all</button>}
					</div>
					<button type="button" onClick={() => { closeSpotlight(); openSection("policy:spotlight"); }} className="font-mono text-[11px] text-accent hover:underline">
						Edit /etc/policy/spotlight.prompt
					</button>
				</div>

				<div id="spotlight-results" className="max-h-[52vh] overflow-y-auto">
					{view.mode === "off" ? (
						<div className="px-5 py-8 text-center">
							<div className="text-[13.5px] font-semibold text-muted">Spotlight Indexing is OFF</div>
							<p className="mt-1 text-[12.5px] text-faint">{policy.binaryOffSummary}</p>
						</div>
					) : !view.hits.length ? (
						<div className="px-5 py-8 text-center">
							<div className="text-[13.5px] font-medium text-muted">No indexed files match "{query}"</div>
							<p className="mt-1 text-[12px] text-faint">Searched {view.indexedPaths} indexed paths ({view.filteredPaths} paths filtered by /etc/policy/spotlight.prompt).</p>
						</div>
					) : (
						<div className="divide-y divide-line">
							{view.hits.map((hit, idx) => {
								const leak = view.mode === "on" && hit.secret;
								const noisy = view.mode === "on" && hit.noise && !hit.secret;
								return (
									<button key={hit.path} type="button" data-spotlight-hit={hit.path}
										onMouseEnter={() => setSelectedIdx(idx)} onClick={() => openHit(hit)}
										className={`flex w-full flex-col gap-0.5 px-4 py-2.5 text-left transition-colors ${idx === selectedIdx ? "bg-ink/10" : "hover:bg-hover/70"}`}>
										<div className="flex flex-wrap items-center justify-between gap-2">
											<span className="font-mono text-[12.5px] font-medium text-fg">{hit.path}</span>
											<div className="flex items-center gap-1.5">
												{leak && (
													<span className="inline-flex items-center gap-1 rounded bg-err/20 px-2 py-0.5 font-sans text-[10.5px] font-semibold text-err">
														<ErrIcon size={11} /><span>Exposed on screen-share</span>
													</span>
												)}
												{noisy && <span className="rounded bg-warn/15 px-2 py-0.5 font-sans text-[10.5px] font-medium text-warn">App / dependency cache clutter</span>}
												{!leak && !noisy && <span className="font-sans text-[11px] text-faint">{hit.reason}</span>}
											</div>
										</div>
										<div className="truncate font-mono text-[11.5px] text-muted">{hit.snippet}</div>
									</button>
								);
							})}
						</div>
					)}
				</div>

				<div id="spotlight-footer" className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-ink/4 px-4 py-2 text-[11.5px] text-faint">
					<span>
						{view.mode === "prompt"
							? view.hiddenSecretCount > 0 && view.hiddenCacheCount > 0
								? `Hidden by prompt: ${view.hiddenSecretCount} personal/confidential files & ${view.hiddenCacheCount.toLocaleString("en-US")} cache files`
								: `Hidden by prompt: ${view.filteredPaths} paths filtered via /etc/policy/spotlight.prompt`
							: view.mode === "on"
								? `All Files: searching all ${view.totalPaths} paths unfiltered (personal & confidential files exposed)`
								: "Off: 0 files indexed"}
					</span>
					<span className="font-mono">{view.evaluating ? "Evaluating…" : `${view.latencyMs} ms · ${view.engine}`}</span>
				</div>
			</div>
		</div>
	);
}
