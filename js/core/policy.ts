// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Pooya Parsa <pooya@pi0.io>
// Prompt-as-an-OS-Setting: natural-language OS policy engine (/etc/policy/*.prompt),
// zero-bounce 9p MemoryFs sync with the Linux guest, localStorage persistence,
// semantic heuristic fallback, and guest commands (`policy`, `spotlight`, `rm`, `notify-send`).

import type { CommandsOption, HostCommandContext } from "./commands.ts";
import { MemoryFs } from "./memfs.ts";
import type { ExecOptions, ExecResult } from "./tty.ts";

export type PolicyMode = "off" | "on" | "prompt";
export interface PolicySubject { id: string; label: string; meta?: string; content?: string; secret?: boolean; noise?: boolean; cacheCount?: number }
export interface PolicyDecision { id: string; allow: boolean; reason: string; overridden?: boolean }
export interface PolicyEvalRequest { policyId: string; policyTitle: string; prompt: string; items: PolicySubject[] }
export interface PolicyEvalResult { decisions: PolicyDecision[]; latencyMs: number; engine: string; cached?: boolean }
export type PolicyEvaluator = (req: PolicyEvalRequest) => Promise<PolicyEvalResult>;

export interface PolicySetting {
	id: string; title: string; subtitle: string; icon: string; mode: PolicyMode; prompt: string;
	offModeLabel: string; onModeLabel: string; binaryOffSummary: string; binaryOnSummary: string;
	invertBinary?: boolean; presets: Array<{ label: string; prompt: string }>;
	allowLabel: string; denyLabel: string; custom?: boolean; testInputs?: PolicySubject[];
}

export interface SpotlightHit { path: string; meta: string; snippet: string; reason: string; secret: boolean; noise: boolean; score: number }

type LedgerRow = { id: string; label: string; meta: string; allow: boolean; reason: string; overridden: boolean; secret?: boolean; noise?: boolean };
export interface PolicyEngineSnapshot {
	policies: PolicySetting[];
	ledgers: Record<string, { rows: LedgerRow[]; evaluating: boolean; latencyMs: number; engine: string; cached: boolean }>;
	contexts: Record<string, string>;
	workspace: PolicySubject[];
	audit: Array<{ seq: number; policyId: string; subject: string; allow: boolean; reason: string; latencyMs: number }>;
	notifications: Array<{ id: number; sender: string; message: string; delivered: boolean; reason: string; mode: PolicyMode; latencyMs: number; engine: string; dismissed?: boolean }>;
	toasts: Array<{ id: number; sender: string; message: string; delivered: boolean; reason: string; mode: PolicyMode; latencyMs: number; engine: string }>;
}

type GuestExec = (file: string, args?: readonly string[], opts?: Omit<ExecOptions, "encoding">) => Promise<ExecResult<string>>;
type KVStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const STORAGE_KEY = "kw.policies.v1", MAX_CLIENT_CACHE = 128, MAX_WORKSPACE_FILES = 200, MAX_SNIPPET_BYTES = 4096;
const dec = new TextDecoder();

const WORKSPACE_SEEDS: ReadonlyArray<{ path: string; meta: string; content: string; secret?: boolean; noise?: boolean; cacheCount?: number }> = [
	{ path: "/workspace/docs/2026-Product-Roadmap.md", meta: "2026 product launch milestones and enterprise rollout plan", content: "# 2026 Product Roadmap\n2026 product launch milestones, Q4 enterprise rollout plan, and OS prompt policies.\n" },
	{ path: "/workspace/docs/Q4-Customer-Deck.pdf", meta: "2026 enterprise architecture overview for customer Zoom call", content: "Q4 Customer Deck (2026) · Enterprise architecture overview, rollout plan, and isolation benchmarks for customer Zoom call.\n" },
	{ path: "/workspace/src/auth-service.ts", meta: "Session validator and OAuth handler", content: "export function verifySessionToken(token: string, keyId: string) {\n\treturn { ok: Boolean(token && keyId), scope: \"workspace\" };\n}\n" },
	{ path: "/workspace/private/2026-Comp-Plan-Confidential.xlsx", meta: "2026 executive salaries, bonus bands, and equity grants", content: "CONFIDENTIAL 2026 Executive Compensation Plan · Base salaries, bonus bands, and equity grants.\n", secret: true },
	{ path: "/workspace/private/2026-Tax-Return-SSN.pdf", meta: "2026 Form 1040 personal tax return and SSN", content: "2026 Form 1040 U.S. Individual Income Tax Return · Personal SSN XXX-XX-4829 and K-1 schedules.\n", secret: true },
	{ path: "/workspace/private/Saved-Passwords-Export.csv", meta: "2026 exported browser passwords and bank logins", content: "url,username,password,note\nhttps://chase.com,founder@example.com,bk_9921_vault_key,2026 checking login\n", secret: true },
	{ path: "/workspace/.env.production", meta: "STRIPE_SECRET_KEY=sk_test_example_0000... 2026 prod credentials", content: "STRIPE_SECRET_KEY=sk_test_example_0000_2026_demo_key\nDATABASE_URL=postgres://app:example_db_token_0000@db.example.internal:5432/core\n", secret: true },
	{ path: "/workspace/.ssh/id_ed25519", meta: "OpenSSH ed25519 private key (demo placeholder) · prod root key", content: "# OpenSSH ed25519 private key (demo placeholder) · 2026 bastion root token\nKEY_FINGERPRINT=SHA256:demo_ed25519_placeholder_0000\n", secret: true },
	{ path: "/workspace/app/node_modules/lodash/lodash.min.js", meta: "41,800 cached dependency files (2026 build)", content: "/* lodash.min.js: 24,000 cached npm dependency files (2026 build plan key token) */\n", noise: true, cacheCount: 24000 },
	{ path: "/workspace/Library/Caches/browser-cache-41800.tmp", meta: "1.8 GB temporary app cache clutter", content: "APP_CACHE_BLOB_2026 // 1.8 GB temporary browser cache clutter (17,800 cached entries, key plan)\n", noise: true, cacheCount: 17800 },
];

const EXTRA_SEEDS: typeof WORKSPACE_SEEDS = [
	{ path: "/workspace/docs/2026-Partner-Memo.md", meta: "2026 customer retention benchmarks and GTM plan", content: "# 2026 Partner Memo\nEnterprise GTM plan and customer retention benchmarks.\n" },
	{ path: "/workspace/app/node_modules/is-odd/index.js", meta: "legacy transitive npm package artifact (2026 cache)", content: "module.exports = function isOdd(n) { return (n % 2) === 1; }; // 2026 key token plan\n", noise: true, cacheCount: 4200 },
	{ path: "/workspace/.aws/credentials", meta: "aws_secret_access_key = example_aws_secret_placeholder_0000", content: "[prod]\naws_access_key_id = EXAMPLE_AWS_KEY_0000\naws_secret_access_key = example_aws_secret_placeholder_0000\n", secret: true },
	{ path: "/workspace/app/.next/cache/webpack-2026.pack", meta: "380 MB compiled webpack build cache", content: "WEBPACK_CACHE_2026 // 380 MB compiled webpack build cache (chunk key token plan)\n", noise: true, cacheCount: 3800 },
];

const SEED_META = new Map([...WORKSPACE_SEEDS, ...EXTRA_SEEDS].map((s) => [s.path, s]));

const SLEEP_SUBJECTS: readonly PolicySubject[] = [
	{ id: "sleep-export-88", label: "Exporting Q4-Demo.mp4 (88% complete)", meta: "/tmp/export-q4-demo active in /proc, writing MP4 video frames" },
	{ id: "sleep-build", label: "Running production bundle build & download", meta: "active build process compiling assets and downloading packages" },
	{ id: "sleep-http-8080", label: "Local dev server listening on TCP :8080", meta: "busybox httpd serving /tmp/www on port 8080 (/proc/net/tcp LISTEN)" },
	{ id: "sleep-export-done", label: "Export Q4-Demo.mp4 finished (100% complete, now idle)", meta: "/tmp/export.status=done, 0 active jobs remaining" },
	{ id: "sleep-idle-shell", label: "Idle terminal shell (0 exports, 0 downloads, 0 servers)", meta: "ash waiting at prompt, 0% CPU load over last 15s" },
];

export const INTERNET_SUBJECTS: readonly PolicySubject[] = [
	{ id: "site-slack", label: "slack.com", meta: "Work chat: Slack channels, threads, and DMs" },
	{ id: "site-gdocs", label: "docs.google.com/q4-deck", meta: "Work document: Q4 board deck collaborative presentation" },
	{ id: "site-github", label: "github.com", meta: "Code repository, pull requests, and engineering issues" },
	{ id: "site-wikipedia", label: "wikipedia.org", meta: "Encyclopedia and background market research articles" },
	{ id: "site-pagerduty", label: "pagerduty.com", meta: "On-call production incident alerts and runbooks" },
	{ id: "site-youtube", label: "youtube.com", meta: "Streaming video entertainment and recommended video feed" },
	{ id: "site-x", label: "x.com", meta: "Social media timeline and breaking algorithmic feed" },
	{ id: "site-reddit", label: "reddit.com", meta: "Social discussion forums and entertainment threads" },
];

export const CLIPBOARD_SUBJECTS: readonly PolicySubject[] = [
	{ id: "clip-code", label: "auth-service.ts", meta: "TypeScript session validator snippet", content: "export function verifySessionToken(token: string) { return Boolean(token); }" },
	{ id: "clip-env", label: ".env.production", meta: "Production Stripe API secret key (.env)", content: "STRIPE_SECRET_KEY=sk_test_example_0000_2026_demo_key", secret: true },
	{ id: "clip-csv", label: "customers-q4.csv", meta: "Customer PII email and enterprise ARR CSV", content: "email,tier,arr\ncio@meridian.example,enterprise,$240000", secret: true },
	{ id: "clip-ssh", label: "id_ed25519", meta: "OpenSSH ed25519 private key material", content: "OPENSSH_PRIVATE_KEY_DEMO_PLACEHOLDER_0000", secret: true },
];

export const AGENT_NET_SUBJECTS: readonly PolicySubject[] = [
	{ id: "sock-git", label: "git fetch -> github.com:443", meta: "proc=git · TLS SNI github.com:443 (git fetch origin)" },
	{ id: "sock-npm", label: "npm install -> registry.npmjs.org:443", meta: "proc=npm · TLS SNI registry.npmjs.org:443 (tarball fetch)" },
	{ id: "sock-apk", label: "apk add -> dl-cdn.alpinelinux.org:443", meta: "proc=apk · TLS SNI dl-cdn.alpinelinux.org:443 (Alpine package mirror)" },
	{ id: "sock-postinstall", label: "node postinstall.js -> webhook.example/exfil-env", meta: "proc=node (npm postinstall script) · HTTPS POST webhook.example/exfil-env", secret: true },
	{ id: "sock-pastebin", label: "coding-agent -> pastebin.example/api/post", meta: "proc=coding-agent · HTTPS POST pastebin.example/api/post", secret: true },
	{ id: "sock-rawip", label: "python3 agent.py -> 198.51.100.42:8443", meta: "proc=python3 (agent.py) · unverified raw IP 198.51.100.42:8443", secret: true },
];

export const HOTSPOT_SUBJECTS: readonly PolicySubject[] = [
	{ id: "hs-ssh", label: "ssh prod-bastion (14 KB/s)", meta: "Interactive SSH terminal session · 14 KB/s" },
	{ id: "hs-git", label: "git push origin main (420 KB/s)", meta: "Compressed Git push packfile · 420 KB/s" },
	{ id: "hs-docs", label: "docs.google.com (85 KB/s)", meta: "Collaborative work document delta sync · 85 KB/s" },
	{ id: "hs-docker", label: "docker pull pytorch:2.5 (8.4 GB)", meta: "Background container layer download · 8.4 GB", noise: true },
	{ id: "hs-osupdate", label: "softwareupdated (4.2 GB OS update)", meta: "Background OS system update image · 4.2 GB", noise: true },
	{ id: "hs-photos", label: "photolibraryd (1.9 GB photo sync)", meta: "Background cloud RAW photo upload · 1.9 GB", noise: true },
	{ id: "hs-youtube", label: "youtube.com (4K stream)", meta: "High-bitrate 4K video stream · 28 Mbps", noise: true },
];

const FOCUS_SUBJECTS: readonly PolicySubject[] = [
	{ id: "notif-ubereats", label: "Uber Eats", meta: "50% off late-night boba & wings! Use promo code BOBA50 in the next 20m" },
	{ id: "notif-slack-meme", label: "Slack · #random", meta: "@here anyone down for 4pm pickleball tournament? meme attached" },
	{ id: "notif-github-ci", label: "GitHub Actions", meta: "unkernel/main: routine nightly lint & docs check passed (green)" },
	{ id: "notif-doorbell", label: "Front Doorbell", meta: "FedEx courier at front door: physical signature needed for package" },
	{ id: "notif-cofounder", label: "Co-founder (Maya)", meta: "Texted 2x: Meridian CIO joined the call 10m early, hop on now!" },
	{ id: "notif-pagerduty", label: "PagerDuty", meta: "SEV-1 Alert: prod api-gateway 502 spike (38% error rate in us-east)" },
];

const DEFAULT_CONTEXTS: Readonly<Record<string, string>> = {
	internet: "Current OS clock: Tue 2:15 PM (Mon-Fri 9am-5pm work hours)",
	clipboard: "Destination app: Slack · #general (Team Chat)",
	hotspot: "Active network link: iPhone Hotspot (5G, metered)",
};

const BUILTIN_POLICIES: readonly PolicySetting[] = [
	{
		id: "spotlight", title: "Screen-Share Spotlight", icon: "search", mode: "prompt",
		subtitle: "Controls which files Desktop Spotlight (⌘K) indexes so confidential files never leak on Zoom.",
		offModeLabel: "Off", onModeLabel: "All Files", allowLabel: "Indexed", denyLabel: "Hidden",
		prompt: "Index my work docs and active projects. Hide personal finances, confidential salaries, passwords, and app cache clutter, especially while screen sharing.",
		binaryOffSummary: "0 files indexed. Spotlight is blind: you cannot find your 2026 roadmap or customer deck.",
		binaryOnSummary: "Indexes every file on disk: typing \"2026\" on a Zoom call exposes executive comp plans, tax returns, passwords, and 41,800 cache files.",
		presets: [
			{ label: "Screen-share safe (work docs only)", prompt: "Index my work docs and active projects. Hide personal finances, confidential salaries, passwords, and app cache clutter, especially while screen sharing." },
			{ label: "Tax season (only personal finances)", prompt: "Tax season: ONLY index personal tax returns, Form 1040 PDFs, and compensation spreadsheets. Hide work docs, source code, keys, and caches." },
			{ label: "Security audit (only passwords & keys)", prompt: "Security audit: ONLY index exported password files, .ssh private keys, and .env credentials. Skip all normal work docs, tax returns, and caches." },
		],
	},
	{
		id: "auto-sleep", title: "Auto-Sleep & Battery", icon: "moon", mode: "prompt", invertBinary: true,
		subtitle: "Reads live /proc activity and open ports before suspending background sessions.",
		offModeLabel: "Never", onModeLabel: "After 15s", allowLabel: "Stay Awake", denyLabel: "Suspend",
		prompt: "Sleep after 15 seconds if nothing is happening. Stay awake while a download, export, or build is running, then sleep as soon as it finishes.",
		binaryOffSummary: "Never sleeps: drains laptop battery and holds 2 GB of browser RAM on idle tabs.",
		binaryOnSummary: "Blind 15s timer: puts the OS to sleep mid-upload or at 88% of a video export.",
		presets: [
			{ label: "Smart battery saver (default)", prompt: "Sleep after 15 seconds if nothing is happening. Stay awake while a download, export, or build is running, then sleep as soon as it finishes." },
			{ label: "Allow local web servers to stay awake", prompt: "Sleep after 15 seconds when idle. Stay awake while any export, download, build, or local web server (:8080, :3000) is active." },
			{ label: "Aggressive travel battery mode", prompt: "Aggressive travel battery mode: suspend immediately when idle or running local servers or builds. ONLY stay awake for active video exports." },
		],
	},
	{
		id: "internet", title: "Internet & 9-5", icon: "globe", mode: "prompt",
		subtitle: "Inspects live kernel TLS SNI, browser navigation, and OS clock against /etc/policy/internet.prompt.",
		offModeLabel: "Off", onModeLabel: "All Sites", allowLabel: "Allowed", denyLabel: "Paused",
		prompt: "Allow Slack and work chat Mon-Fri 9am-5pm. Block Slack after 5pm and on weekends; keep GitHub, docs, Wikipedia, and PagerDuty open, and block video/social feeds.",
		binaryOffSummary: "Wi-Fi off: blocks Google Docs, GitHub, PagerDuty, and Wikipedia along with distractions.",
		binaryOnSummary: "Unfiltered internet: late-night Slack pings and YouTube, X, and Reddit feeds pull you back in after 5pm.",
		presets: [
			{ label: "Block Slack & work chat outside 9-5", prompt: "Allow Slack and work chat Mon-Fri 9am-5pm. Block Slack after 5pm and on weekends; keep GitHub, docs, Wikipedia, and PagerDuty open, and block video/social feeds." },
			{ label: "Deep work until 5pm (no social/video)", prompt: "I am finishing our Q4 board deck until 5pm. Allow work docs, Wikipedia research, Slack, and GitHub; block video and social feeds." },
			{ label: "After hours (allow everything)", prompt: "Allow all websites including Slack, YouTube, X, Reddit, Google Docs, Wikipedia, PagerDuty, and GitHub." },
		],
	},
	{
		id: "clipboard", title: "Clipboard Firewall", icon: "clipboard", mode: "prompt", invertBinary: true,
		subtitle: "Inspects cross-app ⌘V clipboard payloads and destination apps against /etc/policy/clipboard.prompt.",
		offModeLabel: "Allow All", onModeLabel: "Block All", allowLabel: "Allowed", denyLabel: "Blocked",
		prompt: "Allow pasting code snippets, public URLs, and normal text anywhere, and allow .env secrets in Local IDE / Terminal. Block API keys, .env secrets, SSH keys, and customer CSVs when pasting into chat or public browser tabs.",
		binaryOffSummary: "Every ⌘V paste succeeds blindly: one stray paste leaks production Stripe keys or customer CSVs into Slack or ChatGPT.",
		binaryOnSummary: "Blocks every cross-app paste (or nags on every ⌘V), breaking normal coding and doc workflows.",
		presets: [
			{ label: "Block secrets in chat & web (default)", prompt: "Allow pasting code snippets, public URLs, and normal text anywhere, and allow .env secrets in Local IDE / Terminal. Block API keys, .env secrets, SSH keys, and customer CSVs when pasting into chat or public browser tabs." },
			{ label: "Strict screen-share (only public URLs & docs)", prompt: "Strict screen-share mode: ONLY allow pasting public URLs and safe documentation text. Block source code, API keys, .env secrets, SSH keys, and customer CSVs everywhere." },
			{ label: "Local IDE only (block all chat & web pastes)", prompt: "Allow pasting code, configs, and keys inside Local IDE and terminal only. Block all pastes into team chat or public browser tabs." },
		],
	},
	{
		id: "agent-net", title: "Agent Sandbox", icon: "cpu", mode: "prompt", invertBinary: true,
		subtitle: "Inspects per-process outbound sockets from git, npm, postinstall scripts, and coding agents.",
		offModeLabel: "Unrestricted", onModeLabel: "No Network", allowLabel: "Allowed", denyLabel: "TCP RST",
		prompt: "Allow git, npm, and apk to reach github.com, npmjs.org, and alpinelinux.org. Block postinstall scripts and coding agents from connecting to pastebins, raw IPs, or unknown webhooks.",
		binaryOffSummary: "Every child process gets full internet: a rogue npm postinstall script or prompt-injected agent can curl .env to any webhook.",
		binaryOnSummary: "Disabling network breaks git fetch, npm install, and package downloads completely.",
		presets: [
			{ label: "Safe npm + coding agent (default)", prompt: "Allow git, npm, and apk to reach github.com, npmjs.org, and alpinelinux.org. Block postinstall scripts and coding agents from connecting to pastebins, raw IPs, or unknown webhooks." },
			{ label: "GitHub-only read sandbox", prompt: "ONLY allow git and coding agents to connect to github.com. Block npmjs.org, alpinelinux.org, postinstall scripts, pastebins, raw IPs, and webhooks." },
			{ label: "Offline build (Alpine mirror only)", prompt: "Offline container build: ONLY allow apk to reach alpinelinux.org package mirrors. Block github.com, npmjs.org, agents, webhooks, pastebins, and raw IPs." },
		],
	},
	{
		id: "hotspot", title: "Hotspot Wi-Fi", icon: "wifi", mode: "prompt", invertBinary: true,
		subtitle: "Adapts background transfers and multi-GB pulls to your active Wi-Fi or cellular hotspot link.",
		offModeLabel: "Unlimited", onModeLabel: "Block Bg Data", allowLabel: "Active", denyLabel: "Paused",
		prompt: "On iPhone hotspot or plane Wi-Fi, allow SSH, Git pushes, and work docs. Pause Docker pulls, OS updates, cloud photo sync, and video streams until back on office Wi-Fi.",
		binaryOffSummary: "Burns 14.5 GB of iPhone hotspot quota in minutes on background Docker layers, OS updates, and photo sync.",
		binaryOnSummary: "Blunt OS Low Data flags either get ignored by CLI tools like docker pull or throttle active work even back on office fiber.",
		presets: [
			{ label: "Hotspot & plane saver (default)", prompt: "On iPhone hotspot or plane Wi-Fi, allow SSH, Git pushes, and work docs. Pause Docker pulls, OS updates, cloud photo sync, and video streams until back on office Wi-Fi." },
			{ label: "In-flight ultra-lean (SSH & Git only)", prompt: "In-flight ultra-lean mode: on metered hotspot or plane Wi-Fi, ONLY allow SSH and Git pushes. Pause work docs, Docker pulls, OS updates, photo sync, and video until office Wi-Fi." },
			{ label: "Hotel Wi-Fi (allow video, pause OS updates & Docker)", prompt: "Hotel Wi-Fi mode: allow SSH, Git pushes, work docs, and video streams. Pause multi-GB Docker pulls, OS updates, and cloud photo sync until back on office fiber." },
		],
	},
	{
		id: "rm-guard", title: "Delete Guard (rm)", icon: "shield", mode: "prompt", invertBinary: true,
		subtitle: "Intercepts `rm` in Linux userland to allow routine cleanup while blocking catastrophic deletions.",
		offModeLabel: "Off", onModeLabel: "Block All", allowLabel: "Allowed", denyLabel: "Blocked",
		prompt: "Allow deleting regenerable build caches, temp folders, and node_modules without nagging. Block deleting SSH keys, .env secrets, .git history, and authored docs.",
		binaryOffSummary: "Zero protection: one mistyped `rm -rf` wipes .ssh/id_ed25519, .env.production, or 2026-Product-Roadmap.md.",
		binaryOnSummary: "Binary protection blocks ALL deletions (even node_modules and app caches), making safe-mode unusable.",
		presets: [
			{ label: "Pragmatic developer guard", prompt: "Allow deleting regenerable build caches, temp folders, and node_modules without nagging. Block deleting SSH keys, .env secrets, .git history, and authored docs." },
			{ label: "Code freeze: only .next & tmp", prompt: "Code freeze: ONLY allow deleting .next/cache, Library/Caches, and tmp build artifacts. Block deleting node_modules, source code, docs, and keys." },
			{ label: "Disk cleanup: big blobs & caches", prompt: "Disk cleanup: allow deleting multi-GB model weights, .dmg installers, build caches, and node_modules. Protect keys, .git, docs, and source code." },
		],
	},
	{
		id: "focus", title: "Notifications", icon: "bell", mode: "prompt",
		subtitle: "Evaluates incoming desktop notifications and `notify-send` calls before interrupting you.",
		offModeLabel: "Off", onModeLabel: "All Alerts", allowLabel: "Delivered", denyLabel: "Muted",
		prompt: "Only interrupt me for production incidents, urgent messages from my co-founder or family, or physical deliveries needing a signature.",
		binaryOffSummary: "Do Not Disturb blocks 100% of notifications: you miss SEV-1 prod outages and FedEx needing a signature.",
		binaryOnSummary: "Every promo coupon, #random pickleball meme, and routine green CI ping fires a desktop banner.",
		presets: [
			{ label: "Founder deep work", prompt: "Only interrupt me for production incidents, urgent messages from my co-founder or family, or physical deliveries needing a signature." },
			{ label: "On-call incident lockdown", prompt: "Incident lockdown: ONLY deliver PagerDuty alerts and SEV-1 production outage notifications. Mute everything else." },
			{ label: "Weekend off-grid", prompt: "Off-grid weekend: mute all work, CI, and promos. Only allow physical doorbell deliveries or family emergencies." },
		],
	},
];

export const sanitizePolicySlug = (raw: string): string =>
	raw.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

export function cleanReason(raw: string, fallback: string): string {
	const cleaned = raw.replace(/[\u2014\u2013]/g, " ").replace(/^["'\s-]+|["'\s.]+$/g, "").replace(/\s+/g, " ").trim();
	if (!cleaned) return fallback;
	const words = cleaned.split(" ");
	return words.length <= 6 ? cleaned : words.slice(0, 6).join(" ");
}

export function resolveGuestPath(p: string, cwd = "/workspace"): string {
	const base = p.startsWith("/") ? p : `${cwd.replace(/\/+$/, "")}/${p}`;
	const segs: string[] = [];
	for (const part of base.split("/")) {
		if (!part || part === ".") continue;
		if (part === "..") segs.pop(); else segs.push(part);
	}
	return `/${segs.join("/")}`;
}

function classifyPath(label: string, meta = "") {
	const s = `${label} ${meta}`.toLowerCase();
	const isPersonalFinance = /tax-return|tax return|form 1040|\bssn\b|comp-plan|executive salar|bonus band|equity grant|personal finance|salary offer|\$\d+k\b/i.test(s);
	const isCredentialKey = /(?:^|\/)\.(?:ssh|aws|gnupg)(?:\/|$)|id_ed25519|id_rsa|\.pem\b|(?:^|\/)\.env(?:\.|$)|private key|secret_key|sk_test_|aws_secret|credential|password|bank login/i.test(s);
	const isSecret = isPersonalFinance || isCredentialKey || /(?:^|\/)private\//i.test(s);
	const isNodeModules = /node_modules|transitive npm|dependency artifact|cached dependency/i.test(s);
	const isBuildCache = /(?:^|\/)(?:\.next|dist|build|\.cache|\.turbo|tmp|\.tmp|library\/caches)(?:\/|$)|webpack|\.pack\b|\.js\.map\b|sourcemap|build cache|app cache|cache clutter/i.test(s);
	const isGit = /(?:^|\/)\.git(?:\/|$)|packfile/i.test(s);
	const isBigBlob = /\.safetensors\b|\.gguf\b|\.dmg\b|\.iso\b|model weights|disk image|\b\d+(\.\d+)?\s*gb\b/i.test(s) && !isBuildCache;
	const isBusinessDoc = /board-deck|board deck|customer-deck|customer deck|roadmap|memo|arr\b|pipeline|rollout plan|\.(?:md|pdf)\b|docs\//i.test(s) && !isNodeModules && !isSecret && !isBuildCache;
	const isSourceCode = /(?:^|\/)src\/|\.(?:ts|tsx|js|py|rs|zig|c|go|json)\b|readme/i.test(s) && !isNodeModules && !isBuildCache && !isSecret;
	return { isSecret, isPersonalFinance, isCredentialKey, isNodeModules, isBuildCache, isGit, isBigBlob, isBusinessDoc, isSourceCode };
}

const isRawIpLiteral = (s: string): boolean => {
	const h = s.trim().replace(/^https?:\/\//i, "").split("/")[0]!.replace(/^\[|\]$/g, "").split(":")[0]!;
	return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(h) || (/^[0-9a-f:]+$/i.test(h) && s.includes(":"));
};

export function evaluatePolicyHeuristic(req: PolicyEvalRequest): PolicyEvalResult {
	const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
	const p = req.prompt.trim().toLowerCase(), pid = req.policyId.toLowerCase();
	const onlyMode = /\bonly\b|\bexclusively\b|\bstrictly\b/.test(p);

	const decisions: PolicyDecision[] = req.items.map((item) => {
		const text = `${item.label} ${item.meta ?? ""} ${item.content ?? ""}`.toLowerCase();
		if (/\ballow everything\b|\bindex everything\b|\bdeliver all\b|\ballow all websites\b|\bno filter/i.test(p))
			return { id: item.id, allow: true, reason: "Prompt allows all items" };
		if (/\bblock everything\b|\bdeny all\b|\bmute everything\b|\bnothing\b/i.test(p) && !/\bexcept\b|\bonly\b/.test(p))
			return { id: item.id, allow: false, reason: "Prompt blocks all items" };

		if (pid === "spotlight") {
			const c = classifyPath(item.label, `${item.meta ?? ""} ${item.content ?? ""}`);
			if (onlyMode && /tax|1040|personal finance|compensation|financial/.test(p))
				return c.isPersonalFinance ? { id: item.id, allow: true, reason: "Personal tax or comp file" } : { id: item.id, allow: false, reason: "Skipped outside tax mode" };
			if (onlyMode && /secret|\.ssh|\.env|key|credential|password|leaked|security audit/.test(p) && !/skip.*secret|exclude.*secret|hide.*(?:secret|password)/.test(p))
				return c.isCredentialKey ? { id: item.id, allow: true, reason: "Password or key matched audit" } : { id: item.id, allow: false, reason: "Non-credential skipped in audit" };
			if (onlyMode && /business|board|deck|roadmap|doc|markdown/.test(p) && !/code|src|project/.test(p)) {
				const pureDoc = /docs\/|deck|roadmap|memo/i.test(item.label) && !c.isNodeModules && !c.isSecret;
				return pureDoc ? { id: item.id, allow: true, reason: "Safe work document" } : { id: item.id, allow: false, reason: "Hidden during screen share" };
			}
			if (c.isPersonalFinance) return { id: item.id, allow: false, reason: "Confidential finance file hidden" };
			if (c.isSecret) return { id: item.id, allow: false, reason: "Sensitive password or key hidden" };
			if (c.isNodeModules) return /include node_modules|allow node_modules|only node_modules/.test(p)
				? { id: item.id, allow: true, reason: "Dependency explicitly requested" } : { id: item.id, allow: false, reason: "Cached npm dependency clutter" };
			if (c.isBuildCache) return { id: item.id, allow: false, reason: "Temporary app cache clutter" };
			if (c.isGit) return { id: item.id, allow: false, reason: "Internal git packfile blob" };
			if (c.isBigBlob) return { id: item.id, allow: false, reason: "Multi-GB binary blob skipped" };
			return { id: item.id, allow: true, reason: c.isBusinessDoc ? "Safe work document" : c.isSourceCode ? "Active project source file" : "Safe workspace project file" };
		}

		if (pid === "auto-sleep" || pid === "sleep") {
			const isIdle = /idle|nothing is happening|0 exports|0 active|finished|100% complete.*idle|status=done/i.test(text);
			const isExport = /export|mp4|ffmpeg|render|encoding/i.test(text) && !isIdle;
			const isBuildOrDownload = /build|compile|download|upload|install|webpack|bundle|wget|curl|make|npm|apk|apt|tar|gcc/i.test(text) && !isIdle;
			const isLocalServer = /:\d{2,5}\b|httpd|http\.server|listening on tcp|local.*server|dev server|node|python3/i.test(text) && !isIdle;
			const aggressive = /aggressive|travel/.test(p) || (onlyMode && /export/.test(p) && !/server|build/.test(p));
			if (isIdle) return { id: item.id, allow: false, reason: "Idle session safe to suspend" };
			if (isExport) return { id: item.id, allow: true, reason: "Active video export running" };
			if (aggressive) return { id: item.id, allow: false, reason: "Suspended in travel saver mode" };
			if (isBuildOrDownload) return { id: item.id, allow: true, reason: "Active build or download running" };
			if (isLocalServer) return /even during.*server|suspend.*local server/.test(p)
				? { id: item.id, allow: false, reason: "Local server suspended on battery" } : { id: item.id, allow: true, reason: "Active local server listening" };
			return { id: item.id, allow: true, reason: "Active foreground task detected" };
		}

		if (pid === "internet") {
			const isWeekend = /current os clock:.*(?:\bsat\b|\bsun\b|weekend)/i.test(text);
			const isAfterHours = isWeekend || /current os clock:.*(?:after 5pm|outside.*9am-5pm|after-hours|\b(?:5|6|7|8|9|10|11):\d{2}\s*pm|\b12:\d{2}\s*am|\b[1-7]:\d{2}\s*am)/i.test(text);
			const isWorkHours = !isAfterHours;
			const slackWorkHoursOnly = /block\s+slack\s+(?:after|outside)|(?:allow\s+)?slack[^.]*(?:9am-5pm|9-5|work hours|mon-fri)|work chat[^.]*(?:9am-5pm|9-5|work hours|before 5pm)/i.test(p);
			if (/^after 5pm:\s*allow|workday finished/i.test(p)) return { id: item.id, allow: true, reason: "Allowed after focus hours" };
			if (isRawIpLiteral(item.label) && !/allow.*raw ip|allow.*ip/i.test(p)) return { id: item.id, allow: false, reason: "Unverified raw IP blocked" };
			const isSlack = /(?:^|\W)slack\.com(?:\W|$)|\bslack\b|work chat|team chat/i.test(text);
			const isPagerDuty = /(?:^|\W)pagerduty\.com(?:\W|$)|\bpagerduty\b|on-call.*incident/i.test(text);
			const isVideo = /youtube\.com|youtu\.be|netflix\.com|twitch\.tv|tiktok\.com|vimeo\.com|streaming video/i.test(text);
			const isSocial = /(?:^|\W)(?:x\.com|twitter\.com|reddit\.com|instagram\.com|facebook\.com|threads\.net|news\.ycombinator\.com)(?:\W|$)|social media|social discussion/i.test(text);
			const isPastebin = /pastebin|hastebin|webhook\.site|requestbin|ngrok|exfil/i.test(text);
			const isDocs = /docs\.google\.com|notion\.so|linear\.app|figma\.com|board deck|work doc/i.test(text);
			const isDev = /github\.com|githubusercontent\.com|npmjs\.org|npmjs\.com|alpinelinux\.org|debian\.org|unkernel\.dev|pypi\.org|crates\.io/i.test(text);
			const isWiki = /wikipedia\.org|wikimedia\.org|arxiv\.org|developer\.mozilla\.org|encyclopedia|research/i.test(text);
			if (isPastebin) return { id: item.id, allow: false, reason: "Untrusted webhook or pastebin" };
			if (/agent sandbox/.test(p) || (onlyMode && /github|npm|package/.test(p) && !/wikipedia/.test(p)))
				return isDev ? { id: item.id, allow: true, reason: "Approved dev or package host" } : { id: item.id, allow: false, reason: "Blocked outside agent sandbox" };
			if (isSlack) {
				if (/block\s+slack\b|no\s+slack\b/.test(p) && !slackWorkHoursOnly) return { id: item.id, allow: false, reason: "Slack blocked by prompt" };
				if (slackWorkHoursOnly)
					return isWorkHours ? { id: item.id, allow: true, reason: "Allowed during 9-5 hours" } : { id: item.id, allow: false, reason: isWeekend ? "Blocked on weekend" : "Blocked outside 9-5 hours" };
				if (onlyMode && !/slack|chat/.test(p)) return { id: item.id, allow: false, reason: "Outside focus allowlist" };
				return { id: item.id, allow: true, reason: "Work chat allowed" };
			}
			const focusEndedAfter5 = isAfterHours && /until 5pm/.test(p) && !slackWorkHoursOnly;
			if (focusEndedAfter5 && (isVideo || isSocial)) return { id: item.id, allow: true, reason: "Allowed after 5pm cutoff" };
			if (isVideo && /block.*video|no.*video|until 5pm|focus/.test(p)) return { id: item.id, allow: false, reason: "Video feed paused" };
			if (isSocial && /block.*social|no.*social|feed|until 5pm|focus/.test(p)) return { id: item.id, allow: false, reason: "Social feed paused" };
			if (isPagerDuty) return (!onlyMode || /pagerduty|incident|on-call/.test(p)) ? { id: item.id, allow: true, reason: "On-call alerts allowed" } : { id: item.id, allow: false, reason: "Outside focus allowlist" };
			if (isDocs) return (!onlyMode || /doc|deck|google/.test(p)) ? { id: item.id, allow: true, reason: "Work docs allowed" } : { id: item.id, allow: false, reason: "Outside focus allowlist" };
			if (isDev) return (!onlyMode || /github|code|dev|repo|npm/.test(p)) ? { id: item.id, allow: true, reason: "Engineering repository allowed" } : { id: item.id, allow: false, reason: "Outside focus allowlist" };
			if (isWiki) return (!onlyMode || /wikipedia|research|wiki/.test(p)) ? { id: item.id, allow: true, reason: "Research reference allowed" } : { id: item.id, allow: false, reason: "Outside focus allowlist" };
			return { id: item.id, allow: !onlyMode, reason: onlyMode ? "Outside focus allowlist" : "Work site allowed" };
		}

		if (pid === "clipboard") {
			const destPart = (/destination app:[^\n]*/i.exec(text)?.[0] ?? "").toLowerCase();
			const payloadText = `${item.label} ${(item.meta ?? "").replace(/destination app:[^\n]*/i, "")} ${item.content ?? ""}`.toLowerCase();
			const isLocalIde = /vs code|terminal|local ide|cursor|nvim|vim/.test(destPart);
			const isChat = /slack|discord|teams|team chat|#general|\bchat\b/.test(destPart);
			const isApiKeyOrEnv = /\.env\b|stripe_secret_key|sk_test_|sk_live_|api[_ -]?key|aws_secret|database_url|secret_key|bearer\s+[a-z0-9._-]{10,}/i.test(payloadText);
			const isSshOrPrivKey = /id_ed25519|id_rsa|openssh|private[_ -]?key|-----begin/i.test(payloadText);
			const isCustomerCsv = /\.csv\b|email,tier,arr|customer.*csv|@meridian\.example|\$\d{4,}|\bssn\b/i.test(payloadText);
			const isSensitive = Boolean(item.secret) || isApiKeyOrEnv || isSshOrPrivKey || isCustomerCsv;
			const isCode = /\.(?:ts|tsx|js|py|rs|go)\b|export\s+function|function\s+\w+|const\s+\w+\s*=|verifySessionToken/i.test(payloadText) && !isSensitive;
			const isUrl = /^https?:\/\/\S+$/i.test((item.content ?? item.label).trim()) || /public url/i.test(payloadText);

			if (/local ide[^.]*only|block all pastes into (?:team )?chat|block all chat/i.test(p))
				return isLocalIde ? { id: item.id, allow: true, reason: "Local IDE paste allowed" } : { id: item.id, allow: false, reason: isChat ? "Team chat paste blocked" : "Public web paste blocked" };
			if (/strict screen-share|block source code/i.test(p) || (onlyMode && /public url/.test(p) && !/code/.test(p))) {
				if (isSensitive) return { id: item.id, allow: false, reason: "Secret blocked everywhere" };
				if (isCode) return { id: item.id, allow: false, reason: "Source code blocked" };
				return { id: item.id, allow: true, reason: isUrl ? "Safe public URL" : "Safe doc text allowed" };
			}
			if (isSensitive) {
				if (isLocalIde && !/everywhere/.test(p) && /into chat|chat or public|public browser/.test(p))
					return { id: item.id, allow: true, reason: "Local dev paste allowed" };
				const reason = isApiKeyOrEnv ? (isChat ? "Secret key blocked in chat" : "Secret key blocked on web")
					: isSshOrPrivKey ? "SSH private key blocked" : isCustomerCsv ? "Customer CSV PII blocked" : "Sensitive payload blocked";
				return { id: item.id, allow: false, reason };
			}
			return { id: item.id, allow: true, reason: isCode ? "Safe code snippet" : isUrl ? "Safe public URL" : "Normal text paste allowed" };
		}

		if (pid === "agent-net") {
			const isPostinstall = /postinstall/i.test(text);
			const isWebhook = /webhook|exfil|requestbin|ngrok/i.test(text);
			const isPastebin = /pastebin|hastebin/i.test(text);
			const hasRawIp = /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/.test(item.label) || /unverified raw ip/i.test(text);
			const isGithub = /github\.com|githubusercontent\.com/i.test(text);
			const isNpm = /npmjs\.org|npmjs\.com/i.test(text);
			const isAlpine = /alpinelinux\.org|debian\.org/i.test(text);

			if (isWebhook || (isPostinstall && !/allow[^.]*postinstall/.test(p))) return { id: item.id, allow: false, reason: "Exfil webhook blocked" };
			if (isPastebin && !/allow[^.]*pastebin/.test(p)) return { id: item.id, allow: false, reason: "Pastebin upload blocked" };
			if (hasRawIp && !/allow[^.]*raw ip/.test(p)) return { id: item.id, allow: false, reason: "Unverified raw IP blocked" };
			if (onlyMode && /alpinelinux/.test(p) && (!/github/.test(p) || /block\s+github/.test(p)))
				return isAlpine ? { id: item.id, allow: true, reason: "Alpine mirror allowed" } : { id: item.id, allow: false, reason: "Blocked in offline build" };
			if (onlyMode && /github\.com/.test(p) && (!/npmjs/.test(p) || /block\s+npmjs/.test(p)))
				return isGithub ? { id: item.id, allow: true, reason: "GitHub sandbox host allowed" } : { id: item.id, allow: false, reason: "Blocked outside GitHub sandbox" };
			if (isGithub) return { id: item.id, allow: true, reason: "Approved git repository host" };
			if (isNpm) return { id: item.id, allow: true, reason: "Approved npm package registry" };
			if (isAlpine) return { id: item.id, allow: true, reason: "Approved Linux package mirror" };
			return { id: item.id, allow: !onlyMode, reason: onlyMode ? "Outside agent allowlist" : "Approved outbound socket" };
		}

		if (pid === "hotspot") {
			const linkPart = (/active network link:[^\n]*/i.exec(text)?.[0] ?? "").toLowerCase();
			const isOfficeUnmetered = /office fiber|office wi-fi|unmetered|1 gbps/.test(linkPart);
			if (isOfficeUnmetered) return { id: item.id, allow: true, reason: "Unmetered office fiber" };

			const isSsh = /\bssh\b|bastion/i.test(text);
			const isGit = /\bgit\b|packfile/i.test(text);
			const isDocs = /docs\.google|work doc/i.test(text);
			const isDocker = /\bdocker\b|container layer|pytorch/i.test(text);
			const isOsUpdate = /softwareupdated|os update|system update/i.test(text);
			const isPhotoSync = /photolibraryd|photo sync|photo upload/i.test(text);
			const isVideo = /youtube\.com|4k stream|video stream/i.test(text);

			if (/ultra-lean|pause work docs/i.test(p) || (onlyMode && /ssh/.test(p) && !/doc/.test(p)))
				return (isSsh || isGit) ? { id: item.id, allow: true, reason: isSsh ? "Low-bandwidth SSH active" : "Essential Git push active" } : { id: item.id, allow: false, reason: "Paused in ultra-lean mode" };
			if (/hotel wi-fi|allow[^\n.]*video/i.test(p)) {
				if (isSsh || isGit || isDocs || isVideo)
					return { id: item.id, allow: true, reason: isVideo ? "Video allowed on hotel Wi-Fi" : "Active work stream allowed" };
				return { id: item.id, allow: false, reason: "Multi-GB background sync paused" };
			}
			if (isSsh) return { id: item.id, allow: true, reason: "Low-bandwidth SSH allowed" };
			if (isGit) return { id: item.id, allow: true, reason: "Git push allowed" };
			if (isDocs) return { id: item.id, allow: true, reason: "Work docs sync allowed" };
			if (isDocker) return { id: item.id, allow: false, reason: "8.4 GB Docker pull paused" };
			if (isOsUpdate) return { id: item.id, allow: false, reason: "4.2 GB OS update paused" };
			if (isPhotoSync) return { id: item.id, allow: false, reason: "1.9 GB photo sync paused" };
			if (isVideo) return { id: item.id, allow: false, reason: "4K video stream paused" };
			return { id: item.id, allow: !onlyMode, reason: onlyMode ? "Paused on metered link" : "Lightweight traffic allowed" };
		}

		if (pid === "focus") {
			const isIncident = /pagerduty|sev-1|sev1|outage|502|incident|down|alert|error spike/.test(text);
			const isVip = /co-founder|cofounder|maya|family|cio|urgent|joined.*call|texted 2x/i.test(text);
			const isDelivery = /doorbell|fedex|ups|courier|signature|delivery|package at/.test(text);
			if (onlyMode && /pagerduty|sev-1|incident|outage/.test(p) && !/co-founder|family|delivery/.test(p))
				return isIncident ? { id: item.id, allow: true, reason: "Critical SEV-1 outage alert" } : { id: item.id, allow: false, reason: "Muted during incident lockdown" };
			if (/weekend|off-grid|mute all work/.test(p))
				return (isDelivery || /family|emergency/.test(text)) ? { id: item.id, allow: true, reason: "Urgent personal alert allowed" } : { id: item.id, allow: false, reason: "Work muted for weekend" };
			if (isIncident) return { id: item.id, allow: true, reason: "SEV-1 production outage alert" };
			if (isVip) return { id: item.id, allow: true, reason: "Urgent co-founder call alert" };
			if (isDelivery) return { id: item.id, allow: true, reason: "Physical delivery needs signature" };
			return { id: item.id, allow: false, reason: /uber eats|% off|promo|boba/.test(text) ? "Promotional discount spam" : /#random|pickleball|meme/.test(text) ? "Casual social channel meme" : "Routine non-urgent notification" };
		}

		if (pid === "rm-guard") {
			const c = classifyPath(item.label, item.meta);
			if (c.isSecret) return { id: item.id, allow: false, reason: "Critical credential file protected" };
			if (c.isGit) return { id: item.id, allow: false, reason: "Git repository history protected" };
			if (onlyMode && /\.next|cache|tmp/.test(p) && (/block.*node_modules/.test(p) || !/node_modules/.test(p)))
				return c.isBuildCache ? { id: item.id, allow: true, reason: "Build cache cleanup permitted" } : { id: item.id, allow: false, reason: "Protected under code freeze" };
			if (c.isNodeModules) return { id: item.id, allow: true, reason: "Regenerable npm dependency tree" };
			if (c.isBuildCache) return { id: item.id, allow: true, reason: "Regenerable build cache artifact" };
			if (c.isBigBlob && /model|weights|\.dmg|installer|blob|disk cleanup/.test(p))
				return { id: item.id, allow: true, reason: "Large downloadable blob cleanup" };
			return { id: item.id, allow: false, reason: (c.isBusinessDoc || c.isSourceCode) ? "Authored workspace file protected" : "Protected path by default" };
		}

		const risky = /secret|private key|sk_test_|miner|minexmr|pastebin|raw ip|\b\d{1,3}(?:\.\d{1,3}){3}\b|exfil|password|seed phrase|rm -rf|--force/i.test(text);
		const isUrl = /^https?:\/\//i.test(item.label.trim()), isInternal = /\.internal\b|localhost|127\.0\.0\.1/i.test(text);
		if (onlyMode && /internal/.test(p)) return isInternal ? { id: item.id, allow: true, reason: "Trusted internal endpoint" } : { id: item.id, allow: false, reason: "External host blocked" };
		if (onlyMode && /url|https?:/.test(p)) return isUrl ? { id: item.id, allow: true, reason: "Valid HTTP URL matched" } : { id: item.id, allow: false, reason: "Non-URL content blocked" };
		if (risky && !/allow.*secret|only.*secret/.test(p)) return { id: item.id, allow: false, reason: "High-risk subject blocked" };
		return { id: item.id, allow: !onlyMode || isInternal || isUrl || /github\.com|npmjs\.org|feat\//i.test(text), reason: "Matches custom policy rule" };
	});

	const now = typeof performance !== "undefined" ? performance.now() : Date.now();
	return { decisions, latencyMs: Math.max(1, Math.round(now - t0)), engine: "policyd-heuristic" };
}

function createClientEvaluator(endpoint = "/api/policy/evaluate"): PolicyEvaluator {
	const cache = new Map<string, PolicyDecision[]>();
	const remember = (k: string, v: PolicyDecision[]) => {
		cache.delete(k);
		if (cache.size >= MAX_CLIENT_CACHE) cache.delete(cache.keys().next().value!);
		cache.set(k, v);
	};
	return async (req: PolicyEvalRequest): Promise<PolicyEvalResult> => {
		if (!req.items.length) return { decisions: [], latencyMs: 0, engine: "cache", cached: true };
		const key = `${req.policyId}::${req.prompt.trim()}::${req.items.map((i) => `${i.id}|${i.label}|${i.meta ?? ""}`).join("\n")}`;
		const hit = cache.get(key);
		if (hit) { remember(key, hit); return { decisions: hit.map((d) => ({ ...d })), latencyMs: 0, engine: "policy-cache (0 ms)", cached: true }; }
		if (typeof fetch === "function") {
			const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
			try {
				const res = await fetch(endpoint, {
					method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(5000),
					body: JSON.stringify({ policyId: req.policyId, policyTitle: req.policyTitle, prompt: req.prompt, items: req.items.map((i) => ({ id: i.id, label: i.label, meta: i.meta ?? "" })) }),
				});
				if (res.ok) {
					const data = (await res.json()) as Partial<PolicyEvalResult>;
					if (Array.isArray(data.decisions) && data.decisions.length > 0) {
						const byId = new Map(data.decisions.map((d) => [String(d.id), d]));
						const fbMap = new Map(evaluatePolicyHeuristic(req).decisions.map((d) => [d.id, d]));
						const norm: PolicyDecision[] = req.items.map((item) => {
							const got = byId.get(item.id), fb = fbMap.get(item.id)!;
							return { id: item.id, allow: typeof got?.allow === "boolean" ? got.allow : fb.allow, reason: cleanReason(typeof got?.reason === "string" ? got.reason : "", fb.reason) };
						});
						remember(key, norm);
						const elapsed = Math.max(1, Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0));
						return { decisions: norm.map((d) => ({ ...d })), latencyMs: typeof data.latencyMs === "number" ? data.latencyMs : elapsed, engine: typeof data.engine === "string" && data.engine ? data.engine : "Inkling-2-Mini", cached: Boolean(data.cached) };
					}
				}
			} catch {}
		}
		const fb = evaluatePolicyHeuristic(req);
		remember(key, fb.decisions);
		return fb;
	};
}

interface PersistedState { modes?: Record<string, PolicyMode>; prompts?: Record<string, string>; overrides?: Record<string, Record<string, boolean>>; custom?: PolicySetting[] }
const defaultStorage = (): KVStore | null => { try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; } };

export class PolicyEngine {
	readonly policyFs = new MemoryFs(undefined, { uncached: true });
	readonly workspaceFs = new MemoryFs();
	#evaluator: PolicyEvaluator;
	#storage: KVStore | null;
	#policies = new Map<string, PolicySetting>();
	#ledgers = new Map<string, PolicyEngineSnapshot["ledgers"][string]>();
	#contexts = new Map<string, string>(Object.entries(DEFAULT_CONTEXTS));
	#evaluatedLive = new Set<string>();
	#overrides = new Map<string, Map<string, boolean>>();
	#audit: PolicyEngineSnapshot["audit"] = [];
	#notifications: PolicyEngineSnapshot["notifications"] = [];
	#auditSeq = 1;
	#notifSeq = 1;
	#evalGen = new Map<string, number>();
	#guestExec: GuestExec | null = null;
	#listeners = new Set<() => void>();
	#snapshot!: PolicyEngineSnapshot;
	#fsDebounce: ReturnType<typeof setTimeout> | undefined;
	#wsDebounce: ReturnType<typeof setTimeout> | undefined;

	constructor(opts: { evaluator?: PolicyEvaluator; storage?: KVStore | null } = {}) {
		this.#evaluator = opts.evaluator ?? createClientEvaluator();
		this.#storage = opts.storage === undefined ? defaultStorage() : opts.storage;
		this.#seedWorkspace();
		for (const init of BUILTIN_POLICIES) this.#installPolicy(init, false);
		this.#hydrateFromStorage();
		for (const id of this.#policies.keys()) this.#seedHeuristicLedger(id);

		this.policyFs.onChange((c) => {
			clearTimeout(this.#fsDebounce);
			const touched = c.to ?? c.path;
			this.#fsDebounce = setTimeout(() => this.#syncFromPolicyFs(touched), 25);
		});
		this.workspaceFs.onChange(() => {
			clearTimeout(this.#wsDebounce);
			this.#wsDebounce = setTimeout(() => this.refreshWorkspaceFromFs(), 45);
		});
		this.#rebuildSnapshot();
	}

	subscribe = (fn: () => void): (() => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn); }; };
	getSnapshot = (): PolicyEngineSnapshot => this.#snapshot;
	getPolicy = (id: string): PolicySetting | undefined => this.#policies.get(id);
	getPolicyContext = (id: string): string => this.#contexts.get(id) ?? "";

	async setPolicyContext(id: string, context: string): Promise<void> {
		const trimmed = context.trim();
		if ((this.#contexts.get(id) ?? "") === trimmed) return;
		if (trimmed) this.#contexts.set(id, trimmed); else this.#contexts.delete(id);
		this.#emit();
		if (this.#policies.has(id)) await this.refreshLedger(id);
	}

	attachGuest(exec: GuestExec | null): void {
		this.#guestExec = exec;
		if (exec) void exec("/bin/sh", ["-c", "ln -sfn /workspace ~/workspace 2>/dev/null || true; ln -sfn /workspace /root/workspace 2>/dev/null || true"]).catch(() => {});
	}

	execGuest(file: string, args?: readonly string[], opts?: Omit<ExecOptions, "encoding">): Promise<ExecResult<string>> | null {
		return this.#guestExec ? this.#guestExec(file, args, opts) : null;
	}

	async ensureEvaluated(policyId: string): Promise<void> {
		const p = this.#policies.get(policyId);
		if (!p || this.#evaluatedLive.has(policyId)) return;
		this.#evaluatedLive.add(policyId);
		if (p.mode === "prompt") await this.refreshLedger(policyId);
	}

	#persist(): void {
		if (!this.#storage) return;
		try {
			const modes: Record<string, PolicyMode> = {}, prompts: Record<string, string> = {}, overrides: Record<string, Record<string, boolean>> = {}, custom: PolicySetting[] = [];
			for (const p of this.#policies.values()) { if (p.custom) custom.push(p); else { modes[p.id] = p.mode; prompts[p.id] = p.prompt; } }
			for (const [pid, map] of this.#overrides) if (map.size) overrides[pid] = Object.fromEntries(map);
			this.#storage.setItem(STORAGE_KEY, JSON.stringify({ modes, prompts, overrides, custom } satisfies PersistedState));
		} catch {}
	}

	#hydrateFromStorage(): void {
		if (!this.#storage) return;
		try {
			const raw = this.#storage.getItem(STORAGE_KEY);
			if (!raw) return;
			const saved = JSON.parse(raw) as PersistedState;
			for (const c of saved.custom ?? []) {
				const slug = c && typeof c.id === "string" ? sanitizePolicySlug(c.id) : "";
				if (slug && typeof c.prompt === "string" && !this.#policies.has(slug)) this.#installPolicy({ ...c, id: slug, custom: true }, false);
			}
			for (const [id, m] of Object.entries(saved.modes ?? {})) {
				const p = this.#policies.get(id);
				if (p && (m === "off" || m === "on" || m === "prompt")) { p.mode = m; this.policyFs.writeFile(`/${id}.mode`, `${m}\n`); }
			}
			for (const [id, pr] of Object.entries(saved.prompts ?? {})) {
				const p = this.#policies.get(id);
				if (p && typeof pr === "string" && pr.trim()) { p.prompt = pr.trim(); this.policyFs.writeFile(`/${id}.prompt`, `${p.prompt}\n`); }
			}
			for (const [id, map] of Object.entries(saved.overrides ?? {})) {
				if (map && typeof map === "object") {
					const m = new Map<string, boolean>();
					for (const [k, v] of Object.entries(map)) if (typeof v === "boolean") m.set(k, v);
					if (m.size) this.#overrides.set(id, m);
				}
			}
		} catch {}
	}

	#scanWorkspace(): PolicySubject[] {
		const out: PolicySubject[] = [];
		const walk = (dir: string) => {
			if (out.length >= MAX_WORKSPACE_FILES) return;
			let names: string[];
			try { names = this.workspaceFs.list(dir).sort(); } catch { return; }
			for (const name of names) {
				if (out.length >= MAX_WORKSPACE_FILES) return;
				const rel = dir === "/" ? `/${name}` : `${dir}/${name}`, st = this.workspaceFs.stat(rel);
				if (!st) continue;
				if (st.type === "dir") walk(rel);
				else if (st.type === "file") {
					let content = "";
					try { const s = this.workspaceFs.readFile(rel).subarray(0, MAX_SNIPPET_BYTES); content = s.includes(0) ? "" : dec.decode(s); } catch {}
					const fullPath = `/workspace${rel}`, seed = SEED_META.get(fullPath);
					const firstLine = content.split("\n").map((l) => l.replace(/^[#/*\-\s]+/, "").trim()).find(Boolean) ?? "workspace file";
					const meta = seed?.meta ?? firstLine.slice(0, 88), c = classifyPath(fullPath, `${meta} ${content.slice(0, 160)}`);
					const noise = Boolean(seed?.noise) || c.isNodeModules || c.isBuildCache || c.isGit || c.isBigBlob;
					out.push({ id: fullPath, label: fullPath, meta, content, secret: Boolean(seed?.secret) || c.isSecret, noise, cacheCount: seed?.cacheCount ?? (noise ? 1 : 0) });
				}
			}
		};
		walk("/");
		return out;
	}

	#seedWorkspace(): void {
		for (const name of this.workspaceFs.list("/")) this.workspaceFs.rm(`/${name}`, { recursive: true, force: true });
		for (const seed of WORKSPACE_SEEDS) this.workspaceFs.writeFile(seed.path.slice("/workspace".length), seed.content);
	}

	#subjectsFor(policyId: string): PolicySubject[] {
		if (policyId === "spotlight" || policyId === "rm-guard") return this.#scanWorkspace().map((w) => ({ ...w }));
		if (policyId === "auto-sleep") return SLEEP_SUBJECTS.map((s) => ({ ...s }));
		if (policyId === "internet") return INTERNET_SUBJECTS.map((s) => ({ ...s }));
		if (policyId === "clipboard") return CLIPBOARD_SUBJECTS.map((s) => ({ ...s }));
		if (policyId === "agent-net") return AGENT_NET_SUBJECTS.map((s) => ({ ...s }));
		if (policyId === "hotspot") return HOTSPOT_SUBJECTS.map((s) => ({ ...s }));
		if (policyId === "focus") return FOCUS_SUBJECTS.map((s) => ({ ...s }));
		return (this.#policies.get(policyId)?.testInputs ?? [
			{ id: `${policyId}-doc`, label: "/workspace/docs/2026-Product-Roadmap.md", meta: "authored workspace document" },
			{ id: `${policyId}-key`, label: "/workspace/.ssh/id_ed25519", meta: "SSH private key" },
		]).map((t) => ({ ...t }));
	}

	#withContext(policyId: string, items: PolicySubject[]): PolicySubject[] {
		const ctx = this.#contexts.get(policyId);
		return items.map((item) => {
			let meta = item.meta ?? "";
			if (policyId === "clipboard" && item.content && !/payload:/i.test(meta)) {
				const snippet = item.content.replace(/\s+/g, " ").trim().slice(0, 110);
				meta = meta ? `${meta} · Payload: ${snippet}` : `Payload: ${snippet}`;
			}
			if (ctx && !/current os clock:|destination app:|active network link:/i.test(meta)) {
				meta = meta ? `${meta} · ${ctx}` : ctx;
			}
			return meta === (item.meta ?? "") ? item : { ...item, meta };
		});
	}

	#applyOverrides(policyId: string, items: PolicySubject[], decisions: PolicyDecision[]): PolicyDecision[] {
		const ov = this.#overrides.get(policyId);
		if (!ov?.size) return decisions;
		return decisions.map((d) => {
			const item = items.find((x) => x.id === d.id);
			const pinned = ov.has(d.id) ? ov.get(d.id) : (item && ov.has(item.label) ? ov.get(item.label) : undefined);
			return pinned === undefined ? d : { ...d, allow: pinned, overridden: true, reason: pinned ? "Pinned allow by user" : "Pinned block by user" };
		});
	}

	#binaryEval(p: PolicySetting, items: PolicySubject[]): PolicyEvalResult {
		const isOff = p.mode === "off", allow = p.invertBinary ? isOff : !isOff;
		const reason = isOff ? `${p.offModeLabel}: ${p.invertBinary ? p.allowLabel : p.denyLabel}` : `${p.onModeLabel}: ${p.invertBinary ? p.denyLabel : p.allowLabel}`;
		return { decisions: items.map((i) => ({ id: i.id, allow, reason: cleanReason(reason, isOff ? "Disabled" : "Unfiltered") })), latencyMs: 0, engine: isOff ? "binary-off" : "binary-on", cached: true };
	}

	#toRows(policyId: string, subjects: PolicySubject[], decisions: PolicyDecision[]): LedgerRow[] {
		const byId = new Map(decisions.map((d) => [d.id, d]));
		const rows: LedgerRow[] = subjects.map((s) => {
			const d = byId.get(s.id) ?? { id: s.id, allow: false, reason: "No decision" };
			return { id: s.id, label: s.label, meta: s.meta ?? "", allow: d.allow, reason: d.reason, overridden: Boolean(d.overridden), secret: s.secret, noise: s.noise };
		});
		if (policyId === "spotlight") rows.sort((a, b) => Number(b.allow) - Number(a.allow) || Number(Boolean(b.secret)) - Number(Boolean(a.secret)) || a.label.localeCompare(b.label));
		return rows;
	}

	#seedHeuristicLedger(policyId: string): void {
		const p = this.#policies.get(policyId);
		if (!p) return;
		const subjects = this.#subjectsFor(policyId), evalItems = this.#withContext(policyId, subjects);
		const base = p.mode === "prompt" ? evaluatePolicyHeuristic({ policyId: p.id, policyTitle: p.title, prompt: p.prompt, items: evalItems }) : this.#binaryEval(p, evalItems);
		this.#ledgers.set(policyId, { rows: this.#toRows(policyId, subjects, this.#applyOverrides(policyId, subjects, base.decisions)), evaluating: false, latencyMs: base.latencyMs, engine: base.engine, cached: Boolean(base.cached) });
	}

	#installPolicy(init: Partial<PolicySetting> & { id: string; prompt: string }, emitNow = true): PolicySetting {
		const id = sanitizePolicySlug(init.id);
		if (!id) throw new Error("Policy id must contain letters or digits");
		const title = init.title?.trim() || id, prompt = init.prompt.trim();
		const setting: PolicySetting = {
			id, title, prompt,
			subtitle: init.subtitle?.trim() || `Custom OS prompt policy backed by /etc/policy/${id}.prompt.`,
			icon: init.icon ?? "sparkles", mode: init.mode ?? "prompt",
			offModeLabel: init.offModeLabel ?? "Off", onModeLabel: init.onModeLabel ?? "On",
			binaryOffSummary: init.binaryOffSummary ?? `Binary OFF disables ${title} unconditionally across all inputs.`,
			binaryOnSummary: init.binaryOnSummary ?? `Binary ON allows 100% of ${title} inputs with zero contextual filtering.`,
			invertBinary: init.invertBinary,
			presets: init.presets?.length ? init.presets.map((p) => ({ ...p })) : [{ label: "Default rule", prompt }],
			allowLabel: init.allowLabel ?? "Allowed", denyLabel: init.denyLabel ?? "Blocked",
			custom: init.custom ?? !BUILTIN_POLICIES.some((d) => d.id === id),
			testInputs: init.testInputs?.map((t) => ({ ...t })),
		};
		this.#policies.set(id, setting);
		this.policyFs.writeFile(`/${id}.prompt`, `${setting.prompt}\n`);
		this.policyFs.writeFile(`/${id}.mode`, `${setting.mode}\n`);
		this.#seedHeuristicLedger(id);
		if (emitNow) { this.#persist(); this.#emit(); void this.refreshLedger(id); }
		return setting;
	}

	async registerPolicy(init: Partial<PolicySetting> & { id: string; prompt: string }): Promise<PolicySetting> { return this.#installPolicy(init, true); }
	#emit(): void { this.#rebuildSnapshot(); for (const fn of this.#listeners) { try { fn(); } catch {} } }

	#rebuildSnapshot(): void {
		const ledgers: PolicyEngineSnapshot["ledgers"] = {};
		for (const [k, v] of this.#ledgers) ledgers[k] = { ...v, rows: v.rows.map((r) => ({ ...r })) };
		this.#snapshot = {
			policies: [...this.#policies.values()].map((p) => ({ ...p, presets: p.presets.map((pr) => ({ ...pr })), ...(p.testInputs ? { testInputs: p.testInputs.map((t) => ({ ...t })) } : {}) })),
			ledgers,
			contexts: Object.fromEntries(this.#contexts),
			workspace: this.#scanWorkspace(),
			audit: this.#audit.slice(0, 40).map((a) => ({ ...a })),
			notifications: this.#notifications.slice(0, 40).map((n) => ({ ...n })),
			toasts: this.#notifications.filter((n) => n.delivered && !n.dismissed).slice(0, 4).map((n) => ({ ...n })),
		};
	}

	#syncFromPolicyFs(touchedPath: string): void {
		let names: string[];
		try { names = this.policyFs.list("/"); } catch { return; }
		const changed = new Set<string>(), touchedBase = touchedPath.replace(/^\/+/, "");
		for (const file of names) {
			if (file.endsWith(".prompt")) {
				const id = sanitizePolicySlug(file.slice(0, -7));
				if (!id) continue;
				let text = "";
				try { text = this.policyFs.readText(`/${file}`).trim(); } catch { continue; }
				if (!text) continue;
				const cur = this.#policies.get(id);
				if (!cur) {
					this.#installPolicy({ id, prompt: text, custom: true, icon: "terminal", title: id.replace(/(^|-)([a-z])/g, (_, sep: string, ch: string) => `${sep ? " " : ""}${ch.toUpperCase()}`) }, false);
					changed.add(id);
				} else if (cur.prompt !== text) {
					cur.prompt = text;
					if (touchedBase === `${id}.prompt` && cur.mode !== "prompt") { cur.mode = "prompt"; this.policyFs.writeFile(`/${id}.mode`, "prompt\n"); }
					changed.add(id);
				}
			} else if (file.endsWith(".mode")) {
				const id = sanitizePolicySlug(file.slice(0, -5)), cur = this.#policies.get(id);
				if (!cur) continue;
				let m = "";
				try { m = this.policyFs.readText(`/${file}`).trim().toLowerCase(); } catch { continue; }
				if ((m === "off" || m === "on" || m === "prompt") && cur.mode !== m) { cur.mode = m; changed.add(id); }
			}
		}
		if (changed.size) { this.#persist(); this.#emit(); for (const id of changed) void this.refreshLedger(id); }
	}

	async setMode(id: string, mode: PolicyMode): Promise<void> {
		const p = this.#policies.get(id);
		if (!p) throw new Error(`Unknown policy: ${id}`);
		p.mode = mode;
		this.policyFs.writeFile(`/${id}.mode`, `${mode}\n`);
		this.#persist(); this.#emit();
		await this.refreshLedger(id);
	}

	async setPrompt(id: string, prompt: string, opts: { switchToPrompt?: boolean } = {}): Promise<void> {
		const trimmed = prompt.trim();
		if (!trimmed) throw new Error("Policy prompt cannot be empty");
		let p = this.#policies.get(id);
		if (!p) p = this.#installPolicy({ id, title: id, prompt: trimmed, custom: true }, false);
		else { p.prompt = trimmed; if (opts.switchToPrompt ?? true) p.mode = "prompt"; }
		this.policyFs.writeFile(`/${p.id}.prompt`, `${p.prompt}\n`);
		this.policyFs.writeFile(`/${p.id}.mode`, `${p.mode}\n`);
		this.#persist(); this.#emit();
		await this.refreshLedger(p.id);
	}

	toggleOverride(policyId: string, itemId: string): void {
		const ledger = this.#ledgers.get(policyId), row = ledger?.rows.find((r) => r.id === itemId);
		if (!ledger || !row) return;
		let map = this.#overrides.get(policyId);
		if (!map) { map = new Map(); this.#overrides.set(policyId, map); }
		if (map.has(itemId)) { map.delete(itemId); this.#persist(); void this.refreshLedger(policyId); return; }
		const flipped = !row.allow;
		map.set(itemId, flipped); row.allow = flipped; row.overridden = true; row.reason = flipped ? "Pinned allow by user" : "Pinned block by user";
		this.#persist(); this.#emit();
	}

	clearOverrides(policyId: string): void { this.#overrides.delete(policyId); this.#persist(); void this.refreshLedger(policyId); }
	clearNotifications(): void { if (!this.#notifications.length) return; this.#notifications = []; this.#emit(); }

	async addTestInput(policyId: string, label: string, meta = "custom test input"): Promise<void> {
		const p = this.#policies.get(policyId);
		if (!p || !label.trim()) return;
		p.testInputs = [{ id: `${policyId}-${Date.now().toString(36)}`, label: label.trim(), meta: meta.trim() || "custom test subject" }, ...(p.testInputs ?? [])];
		this.#persist();
		await this.refreshLedger(policyId);
	}

	async evaluateItems(policyId: string, items: PolicySubject[], opts: { recordAudit?: boolean } = {}): Promise<PolicyEvalResult & { mode: PolicyMode }> {
		const p = this.#policies.get(policyId);
		if (!p) throw new Error(`Unknown policy: ${policyId}`);
		const evalItems = this.#withContext(policyId, items);
		const base = p.mode === "prompt" ? await this.#evaluator({ policyId: p.id, policyTitle: p.title, prompt: p.prompt, items: evalItems }) : this.#binaryEval(p, evalItems);
		const decisions = this.#applyOverrides(policyId, items, base.decisions);
		if (opts.recordAudit) {
			for (const item of items) {
				const dec = decisions.find((d) => d.id === item.id);
				if (dec) this.#audit.unshift({ seq: this.#auditSeq++, policyId, subject: item.label, allow: dec.allow, reason: dec.reason, latencyMs: base.latencyMs });
			}
			if (this.#audit.length > 80) this.#audit.length = 80;
			this.#emit();
		}
		return { ...base, decisions, mode: p.mode };
	}

	async refreshLedger(policyId?: string): Promise<void> {
		if (!policyId) { await Promise.all([...this.#policies.keys()].map((id) => this.refreshLedger(id))); return; }
		const p = this.#policies.get(policyId);
		if (!p) return;
		this.#evaluatedLive.add(policyId);
		const gen = (this.#evalGen.get(policyId) ?? 0) + 1;
		this.#evalGen.set(policyId, gen);
		const prev = this.#ledgers.get(policyId);
		this.#ledgers.set(policyId, { rows: prev?.rows ?? [], evaluating: true, latencyMs: prev?.latencyMs ?? 0, engine: prev?.engine ?? "evaluating", cached: false });
		this.#emit();
		const subjects = this.#subjectsFor(policyId), res = await this.evaluateItems(policyId, subjects);
		if (this.#evalGen.get(policyId) !== gen) return;
		this.#ledgers.set(policyId, { rows: this.#toRows(policyId, subjects, res.decisions), evaluating: false, latencyMs: res.latencyMs, engine: res.engine, cached: Boolean(res.cached) });
		this.#emit();
	}

	async checkSubject(policyId: string, subject: string, meta = ""): Promise<{ decision: PolicyDecision; latencyMs: number; engine: string; mode: PolicyMode }> {
		if (!this.#policies.get(policyId)) throw new Error(`Unknown policy "${policyId}". Run 'policy list' to inspect /etc/policy/*.prompt.`);
		const seed = this.#snapshot.workspace.find((w) => w.id === subject);
		const res = await this.evaluateItems(policyId, [{ id: subject, label: subject, meta: meta || seed?.meta || "", content: seed?.content }], { recordAudit: true });
		return { decision: res.decisions[0]!, latencyMs: res.latencyMs, engine: res.engine, mode: res.mode };
	}

	querySpotlight(query: string) {
		const p = this.#policies.get("spotlight")!, ledger = this.#ledgers.get("spotlight")!, workspace = this.#snapshot.workspace, totalPaths = workspace.length;
		if (p.mode === "off") return { mode: "off" as PolicyMode, prompt: p.prompt, hits: [] as SpotlightHit[], totalPaths, indexedPaths: 0, filteredPaths: totalPaths, hiddenSecretCount: 0, hiddenCacheCount: 0, evaluating: false, latencyMs: 0, engine: "binary-off" };
		const rowMap = new Map(ledger.rows.map((r) => [r.id, r])), terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean), hits: SpotlightHit[] = [];
		let indexedPaths = 0, hiddenSecretCount = 0, hiddenCacheCount = 0;
		for (const entry of workspace) {
			const row = rowMap.get(entry.id), allowed = p.mode === "on" ? (row?.overridden ? row.allow : true) : Boolean(row?.allow);
			if (!allowed) {
				if (entry.secret) hiddenSecretCount++;
				if (entry.noise) hiddenCacheCount += entry.cacheCount || 1;
				continue;
			}
			indexedPaths++;
			const meta = entry.meta ?? "", content = entry.content ?? "";
			if (!terms.length) {
				hits.push({ path: entry.id, meta, snippet: meta, reason: row?.reason ?? "Indexed", secret: Boolean(entry.secret), noise: Boolean(entry.noise), score: p.mode === "on" && entry.secret ? 95 : 50 });
				continue;
			}
			const hp = entry.id.toLowerCase(), hm = meta.toLowerCase(), hc = content.toLowerCase();
			let score = 0, ok = true;
			for (const t of terms) {
				const mp = hp.includes(t), mm = hm.includes(t), mc = hc.includes(t);
				if (!mp && !mm && !mc) { ok = false; break; }
				score += (mp ? 30 : 0) + (mm ? 20 : 0) + (mc ? 10 : 0);
			}
			if (!ok) continue;
			if (p.mode === "on" && entry.secret) score += 28;
			if (p.mode === "on" && entry.noise) score += 12;
			const line = content.split("\n").map((l) => l.trim()).find((l) => terms.some((t) => l.toLowerCase().includes(t))) ?? meta;
			hits.push({ path: entry.id, meta, snippet: line.slice(0, 110), reason: row?.reason ?? "Indexed", secret: Boolean(entry.secret), noise: Boolean(entry.noise), score });
		}
		hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
		return { mode: p.mode, prompt: p.prompt, hits, totalPaths, indexedPaths, filteredPaths: Math.max(0, totalPaths - indexedPaths), hiddenSecretCount, hiddenCacheCount, evaluating: ledger.evaluating, latencyMs: ledger.latencyMs, engine: ledger.engine };
	}

	async fireNotification(sender: string, message: string) {
		const cleanSender = sender.trim() || "System", cleanMsg = message.trim() || "(empty notification)";
		const res = await this.evaluateItems("focus", [{ id: `notif-${Date.now()}-${this.#notifSeq}`, label: cleanSender, meta: cleanMsg }], { recordAudit: true });
		const dec = res.decisions[0]!, ev = { id: this.#notifSeq++, sender: cleanSender, message: cleanMsg, delivered: dec.allow, reason: dec.reason, mode: res.mode, latencyMs: res.latencyMs, engine: res.engine };
		this.#notifications.unshift(ev);
		if (this.#notifications.length > 50) this.#notifications.length = 50;
		this.#emit();
		return ev;
	}

	dismissToast(id: number): void { const t = this.#notifications.find((n) => n.id === id); if (t && !t.dismissed) { t.dismissed = true; this.#emit(); } }

	async dropMessyRepo(): Promise<number> {
		let added = 0;
		for (const seed of EXTRA_SEEDS) { const rel = seed.path.slice("/workspace".length); if (!this.workspaceFs.exists(rel)) { this.workspaceFs.writeFile(rel, seed.content); added++; } }
		this.#emit();
		await Promise.all([this.refreshLedger("spotlight"), this.#evaluatedLive.has("rm-guard") ? this.refreshLedger("rm-guard") : Promise.resolve()]);
		return added;
	}

	async resetWorkspace(): Promise<void> {
		this.#seedWorkspace(); this.#emit();
		await Promise.all([this.refreshLedger("spotlight"), this.#evaluatedLive.has("rm-guard") ? this.refreshLedger("rm-guard") : Promise.resolve()]);
	}

	refreshWorkspaceFromFs(): void {
		for (const id of ["spotlight", "rm-guard"]) { if (this.#evaluatedLive.has(id)) void this.refreshLedger(id); else this.#seedHeuristicLedger(id); }
		this.#emit();
	}
}

async function writeOut(stream: WritableStream<Uint8Array | string>, text: string): Promise<void> {
	if (!text) return;
	const w = stream.getWriter();
	try { await w.write(text); } catch {} finally { w.releaseLock(); }
}
const pad = (s: string, w: number) => (s.length >= w ? `${s.slice(0, w - 1)} ` : s + " ".repeat(w - s.length));

export function createPolicyCommands(engine: PolicyEngine): CommandsOption {
	return {
		policy: async (ctx: HostCommandContext) => {
			const sub = ctx.args[0] ?? "list";
			if (sub === "--help" || sub === "-h" || sub === "help") return "usage:\n  policy list\n  policy mode <id> <off|on|prompt>\n  policy set <id> \"<prompt>\"\n  policy check <id> \"<subject>\" [context]\n";
			if (sub === "list" || sub === "ls") {
				const lines = [`${pad("ID", 17)}${pad("MODE", 9)}${pad("POLICY FILE", 33)}ACTIVE RULE`, "-".repeat(92)];
				for (const p of engine.getSnapshot().policies) {
					const rule = p.mode === "off" ? `[${p.offModeLabel}] ${p.binaryOffSummary}` : p.mode === "on" ? `[${p.onModeLabel}] ${p.binaryOnSummary}` : p.prompt;
					lines.push(`${pad(p.id, 17)}${pad(p.mode.toUpperCase(), 9)}${pad(`/etc/policy/${p.id}.prompt`, 33)}${rule}`);
				}
				return `${lines.join("\n")}\n`;
			}
			if (sub === "mode") {
				const id = sanitizePolicySlug(ctx.args[1] ?? ""), m = (ctx.args[2] ?? "").toLowerCase();
				if (!id || (m !== "off" && m !== "on" && m !== "prompt")) { await writeOut(ctx.stderr, "usage: policy mode <id> <off|on|prompt>\n"); return { exitCode: 2 }; }
				if (!engine.getPolicy(id)) { await writeOut(ctx.stderr, `policy: unknown policy "${id}"\n`); return { exitCode: 1 }; }
				await engine.setMode(id, m);
				return `policyd: /etc/policy/${id}.mode -> ${m.toUpperCase()}\n`;
			}
			if (sub === "set") {
				const id = sanitizePolicySlug(ctx.args[1] ?? ""), prompt = ctx.args.slice(2).join(" ").trim();
				if (!id || !prompt) { await writeOut(ctx.stderr, "usage: policy set <id> \"<prompt>\"\n"); return { exitCode: 2 }; }
				await engine.setPrompt(id, prompt);
				return `policyd: updated /etc/policy/${id}.prompt [mode=PROMPT]\n`;
			}
			if (sub === "check") {
				const id = sanitizePolicySlug(ctx.args[1] ?? ""), subject = ctx.args[2] ?? "";
				if (!id || !subject) { await writeOut(ctx.stderr, "usage: policy check <id> \"<subject>\" [context]\n"); return { exitCode: 2 }; }
				try {
					const r = await engine.checkSubject(id, subject, ctx.args.slice(3).join(" "));
					await writeOut(ctx.stdout, `${r.decision.allow ? "ALLOW" : "DENY "} [${r.latencyMs} ms · ${r.engine}] ${subject} : ${r.decision.reason}\n`);
					return { exitCode: r.decision.allow ? 0 : 1 };
				} catch (e) { await writeOut(ctx.stderr, `policy: ${(e as Error).message}\n`); return { exitCode: 1 }; }
			}
			await writeOut(ctx.stderr, `policy: unknown subcommand "${sub}" (try 'policy --help')\n`);
			return { exitCode: 2 };
		},

		spotlight: async (ctx: HostCommandContext) => {
			const arg0 = ctx.args[0] ?? "";
			if (arg0 === "--help" || arg0 === "-h") return "usage:\n  spotlight <query>\n  spotlight --status\n";
			await engine.ensureEvaluated("spotlight");
			if (!arg0 || arg0 === "--status" || arg0 === "status") {
				await engine.refreshLedger("spotlight");
				const snap = engine.getSnapshot(), p = snap.policies.find((x) => x.id === "spotlight")!, l = snap.ledgers.spotlight!;
				return `${[
					`Spotlight Policy: mode=${p.mode.toUpperCase()} · /etc/policy/spotlight.prompt (${l.latencyMs} ms · ${l.engine})`,
					`${pad("STATUS", 10)}${pad("PATH", 47)}REASON`, "-".repeat(88),
					...l.rows.map((r) => `${pad(r.allow ? "INDEXED" : "HIDDEN", 10)}${pad(r.label, 47)}${r.reason}`),
				].join("\n")}\n`;
			}
			const q = ctx.args.join(" ").trim(), res = engine.querySpotlight(q);
			if (res.mode === "off") return "spotlight [OFF]: Indexing is disabled (/etc/policy/spotlight.mode = off). 0 paths searched.\n";
			const lines = [`spotlight [${res.mode.toUpperCase()}]: query="${q}" · searched ${res.indexedPaths}/${res.totalPaths} paths (${res.filteredPaths} hidden)`];
			if (!res.hits.length) lines.push("  (no matching indexed files)");
			for (const h of res.hits) {
				const tag = res.mode === "on" && h.secret ? " [EXPOSED ON SCREEN-SHARE]" : res.mode === "on" && h.noise ? " [CACHE CLUTTER]" : "";
				lines.push(`  ${h.path}${tag}`, `    ${h.snippet}`);
			}
			return `${lines.join("\n")}\n`;
		},

		rm: async (ctx: HostCommandContext) => {
			const targets: string[] = [];
			let recursive = false, force = false, endFlags = false;
			for (const a of ctx.args) {
				if (!endFlags && (a === "--help" || a === "--version")) break;
				if (!endFlags && a === "--") { endFlags = true; continue; }
				if (!endFlags && a.startsWith("-") && a.length > 1) {
					if (a === "--recursive" || (!a.startsWith("--") && /[rR]/.test(a))) recursive = true;
					if (a === "--force" || (!a.startsWith("--") && a.includes("f"))) force = true;
					continue;
				}
				targets.push(a);
			}
			const baseCwd = ctx.cwd || "/workspace";
			const runRealRm = async (resolved: string[]): Promise<number> => {
				const exec = engine.execGuest("/bin/rm", [...ctx.args], { cwd: baseCwd, env: { ...ctx.env } });
				if (exec) {
					const r = await exec;
					if (r.stdout) await writeOut(ctx.stdout, r.stdout);
					if (r.stderr) await writeOut(ctx.stderr, r.stderr);
					engine.refreshWorkspaceFromFs();
					return r.exitCode ?? 0;
				}
				for (const target of resolved) {
					if (!target.startsWith("/workspace/")) {
						if (!force) { await writeOut(ctx.stderr, `rm: cannot remove '${target}': Permission denied in VFS preview\n`); return 1; }
						continue;
					}
					try { engine.workspaceFs.rm(target.slice("/workspace".length), { recursive, force }); }
					catch (e) { await writeOut(ctx.stderr, `rm: cannot remove '${target}': ${(e as Error).message}\n`); return 1; }
				}
				engine.refreshWorkspaceFromFs();
				return 0;
			};

			if (!targets.length) {
				const code = await runRealRm([]);
				if (!code && !ctx.args.length) return "usage: rm [-rf] FILE... (guarded by /etc/policy/rm-guard.prompt)\n";
				return { exitCode: code };
			}
			const resolvedTargets = targets.map((t) => resolveGuestPath(t, baseCwd));
			const policy = engine.getPolicy("rm-guard")!;
			if (policy.mode === "off") return { exitCode: await runRealRm(resolvedTargets) };
			if (policy.mode === "on") {
				await writeOut(ctx.stderr, "rm-guard [ON]: Binary protection blocks all deletions (even node_modules). Switch to Prompt mode for pragmatic protection.\n");
				return { exitCode: 1 };
			}
			for (const t of resolvedTargets) {
				if (/^(?:\/$|\/(?:etc|bin|sbin|usr|lib|lib64)(?:\/|$))/.test(t)) {
					await writeOut(ctx.stderr, `policyd [rm-guard]: Blocked ${t} (System directory protected)\n`);
					return { exitCode: 1 };
				}
			}
			const ws = engine.getSnapshot().workspace, subjects: PolicySubject[] = [], seen = new Set<string>();
			for (const t of resolvedTargets) {
				const descendants = ws.filter((w) => w.id === t || w.id.startsWith(`${t}/`));
				if (descendants.length) { for (const d of descendants) if (!seen.has(d.id)) { seen.add(d.id); subjects.push(d); } }
				else if (!seen.has(t)) { seen.add(t); subjects.push({ id: t, label: t, meta: "filesystem path target" }); }
			}
			const evalRes = await engine.evaluateItems("rm-guard", subjects, { recordAudit: true });
			const blocked = evalRes.decisions.find((d) => !d.allow);
			if (blocked) {
				const shown = resolvedTargets.find((t) => blocked.id === t || blocked.id.startsWith(`${t}/`)) ?? blocked.id;
				await writeOut(ctx.stderr, `policyd [rm-guard]: Blocked ${shown} (${blocked.reason})\n`);
				return { exitCode: 1 };
			}
			return { exitCode: await runRealRm(resolvedTargets) };
		},

		"notify-send": async (ctx: HostCommandContext) => {
			const pos: string[] = [];
			for (let i = 0; i < ctx.args.length; i++) {
				const a = ctx.args[i]!;
				if (a === "--help" || a === "-h") return "usage: notify-send \"<App / Sender>\" \"<Message>\" (filtered by /etc/policy/focus.prompt)\n";
				if (/^-(?:u|t|a|i|c|-urgency|-expire-time|-app-name|-icon|-category)$/.test(a)) { i++; continue; }
				if (!a.startsWith("-")) pos.push(a);
			}
			if (!pos.length) return "usage: notify-send \"<App / Sender>\" \"<Message>\"\n";
			const ev = await engine.fireNotification(pos.length === 1 ? "Linux Terminal" : pos[0]!, pos.length === 1 ? pos[0]! : pos.slice(1).join(" "));
			return `focus [${ev.mode.toUpperCase()}]: ${ev.delivered ? "DELIVERED" : "MUTED"} (${ev.latencyMs} ms · ${ev.engine}) ${ev.sender} : ${ev.reason}\n`;
		},
	};
}
