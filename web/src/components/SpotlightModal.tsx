// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Pooya Parsa <pooya@pi0.io>
// Desktop Spotlight Modal (⌘K / Ctrl+Shift+K + TopBar button): instant workspace
// search governed live by /etc/policy/spotlight.prompt, in native terminal style.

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
import { SearchIcon } from "./icons.tsx";
import { PolicyMarker, PolicyModeSwitch, SUGGESTED_SPOTLIGHT_QUERIES } from "./PolicySettings.tsx";

export const SUGGESTED_QUERIES = SUGGESTED_SPOTLIGHT_QUERIES;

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
			className="fixed inset-0 z-[46] flex items-start justify-center bg-black/45 px-4 pt-[11vh] font-mono text-[12.5px] backdrop-blur-[2px]"
			onMouseDown={(e) => { if (e.target === e.currentTarget) closeSpotlight(); }}
			onKeyDown={(e) => {
				if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSpotlight(); }
				else if (e.key === "ArrowDown" && view.hits.length) { e.preventDefault(); setSelectedIdx((i) => (i + 1) % view.hits.length); }
				else if (e.key === "ArrowUp" && view.hits.length) { e.preventDefault(); setSelectedIdx((i) => (i - 1 + view.hits.length) % view.hits.length); }
				else if (e.key === "Enter" && view.hits[selectedIdx]) { e.preventDefault(); openHit(view.hits[selectedIdx]!); }
			}}>
			<div className="popover w-full max-w-[660px] overflow-hidden rounded-xl border border-line-strong">
				<div className="flex flex-wrap items-center gap-2.5 border-b border-line px-4 py-2.5">
					<SearchIcon size={15} className="flex-none text-muted" />
					<input ref={inputRef} id="spotlight-input" type="text" value={query}
						onChange={(e) => setSpotlightQuery(e.currentTarget.value)}
						placeholder="Search /workspace files and contents…" autoComplete="off" spellCheck={false}
						className="min-w-0 flex-1 bg-transparent font-mono text-[13.5px] text-fg outline-none placeholder:text-faint" />
					<PolicyModeSwitch policy={policy} idPrefix="spotlight-mode" inline />
				</div>

				<div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2 text-[11.5px]">
					<div className="flex flex-wrap items-center gap-1.5">
						<span className="text-faint">Query:</span>
						{SUGGESTED_QUERIES.map((q) => (
							<button key={q} id={`spotlight-chip-${q}`} type="button" onClick={() => setSpotlightQuery(q)}
								className={`btn btn-sm ${query.trim().toLowerCase() === q ? "border-line-strong text-fg" : "text-muted"}`}>
								"{q}"
							</button>
						))}
						{query && <button type="button" onClick={() => setSpotlightQuery("")} className="btn btn-sm text-faint">All</button>}
					</div>
					<button type="button" onClick={() => { closeSpotlight(); openSection("policy:spotlight"); }} className="text-[11.5px] text-muted hover:text-fg">
						/etc/policy/spotlight.prompt
					</button>
				</div>

				<div id="spotlight-results" className="max-h-[52vh] overflow-y-auto">
					{view.mode === "off" ? (
						<div className="px-4 py-6 text-muted">
							<PolicyMarker r="warn" /> Spotlight indexing is off ({policy.binaryOffSummary})
						</div>
					) : !view.hits.length ? (
						<div className="px-4 py-6 text-muted">
							<PolicyMarker r="info" /> No indexed files match "{query}" ({view.filteredPaths} paths filtered by /etc/policy/spotlight.prompt).
						</div>
					) : (
						<div className="divide-y divide-line">
							{view.hits.map((hit, idx) => {
								const leak = view.mode === "on" && hit.secret;
								const noisy = view.mode === "on" && hit.noise && !hit.secret;
								return (
									<button key={hit.path} type="button" data-spotlight-hit={hit.path}
										onMouseEnter={() => setSelectedIdx(idx)} onClick={() => openHit(hit)}
										className={`flex w-full flex-col gap-0.5 px-4 py-2 text-left transition-colors ${idx === selectedIdx ? "bg-ink/10" : "hover:bg-hover/70"}`}>
										<div className="flex flex-wrap items-baseline justify-between gap-2">
											<span className="flex items-baseline gap-2 text-fg">
												<PolicyMarker r={leak ? "fail" : noisy ? "warn" : "pass"} />
												<span>{hit.path}</span>
											</span>
											<span className={`text-[11.5px] ${leak ? "text-err" : noisy ? "text-warn" : "text-faint"}`}>
												{leak ? "Exposed on screen-share" : noisy ? "Cache clutter" : hit.reason}
											</span>
										</div>
										<div className="truncate pl-[9ch] text-[11.5px] text-muted">{hit.snippet}</div>
									</button>
								);
							})}
						</div>
					)}
				</div>

				<div id="spotlight-footer" className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2 text-[11.5px] text-faint">
					<span>
						{view.mode === "prompt"
							? view.hiddenSecretCount > 0 && view.hiddenCacheCount > 0
								? `Hidden by prompt: ${view.hiddenSecretCount} personal/confidential files & ${view.hiddenCacheCount.toLocaleString("en-US")} cache files`
								: `Hidden by prompt: ${view.filteredPaths} paths filtered via /etc/policy/spotlight.prompt`
							: view.mode === "on"
								? `All Files: searching all ${view.totalPaths} paths unfiltered (personal & confidential files exposed)`
								: "Off: 0 files indexed"}
					</span>
					<span>{view.evaluating ? "Evaluating…" : `${view.latencyMs} ms · ${view.engine}`}</span>
				</div>
			</div>
		</div>
	);
}
