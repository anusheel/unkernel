// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Pooya Parsa <pooya@pi0.io>
// Built-in Nitro Wisp v1 WebSocket relay (/wisp/) with WebSocket Origin check,
// outbound port allowlist (80/443), stdlib net.BlockList + local interface IP
// SSRF protection, and per-IP / per-peer stream, frame, idle, and drain limits.

import dns from "node:dns/promises";
import net from "node:net";
import os from "node:os";
import { defineWebSocketHandler } from "nitro";

const WISP_CONNECT = 0x01, WISP_DATA = 0x02, WISP_CONTINUE = 0x03, WISP_CLOSE = 0x04, STREAM_TCP = 0x01;
const INITIAL_CREDIT = 64, CREDIT_STEP = 16;
const MAX_CONNS_PER_IP = 6, MAX_TOTAL_CONNS = 256, MAX_STREAMS_PER_PEER = 32;
const TRUST_PROXY = process.env.TRUST_PROXY === "1";
const MAX_FRAME_BYTES = 64 * 1024, MAX_PENDING_BYTES = 256 * 1024, HIGH_WATER_BYTES = 256 * 1024, MAX_SOCKET_BUFFER = 512 * 1024;
const CONNECT_TIMEOUT_MS = 10_000, IDLE_TIMEOUT_MS = 60_000;
const CLOSE_VOLUNTARY = 0x02, CLOSE_INVALID = 0x41, CLOSE_UNREACHABLE = 0x42, CLOSE_TIMEOUT = 0x43,
	CLOSE_REFUSED = 0x44, CLOSE_BLOCKED = 0x48, CLOSE_THROTTLED = 0x49;

const dec = new TextDecoder();
const ALLOWED_PORTS = new Set((process.env.WISP_ALLOWED_PORTS ?? "80,443").split(",").map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n >= 1 && n <= 65535));
const EXTRA_ORIGINS = new Set((process.env.WISP_ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));

const [BLOCK_V4, BLOCK_V6] = (() => {
	const b4 = new net.BlockList(), b6 = new net.BlockList();
	for (const [n4, p] of [
		["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
		["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
		["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
	] as const) b4.addSubnet(n4, p, "ipv4");
	for (const [n6, p] of [
		["::", 128], ["::1", 128], ["::ffff:0:0", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48],
		["100::", 64], ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
	] as const) b6.addSubnet(n6, p, "ipv6");
	for (const list of Object.values(os.networkInterfaces())) {
		for (const iface of list ?? []) {
			const addr = iface.address.split("%")[0]!, f = net.isIP(addr);
			if (f === 4) b4.addAddress(addr, "ipv4");
			else if (f === 6) b6.addAddress(addr, "ipv6");
		}
	}
	return [b4, b6] as const;
})();

export function isBlockedIp(rawIp: string): boolean {
	const ip = rawIp.trim().replace(/^\[|\]$/g, "").split("%")[0]!;
	const kind = net.isIP(ip);
	if (kind === 4) return BLOCK_V4.check(ip, "ipv4");
	if (kind !== 6) return true;
	const v4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
	if (v4) return true;
	const firstWord = Number.parseInt(ip.split(":")[0] || "0", 16);
	return !Number.isFinite(firstWord) || (firstWord & 0xe000) !== 0x2000 || BLOCK_V6.check(ip, "ipv6");
}

export function isBlockedHostname(rawHost: string): boolean {
	const h = rawHost.trim().toLowerCase().replace(/\.$/, "");
	if (!h || h.length > 253 || h === "localhost" || h === "metadata" || h === "instance-data" || /\.(?:localhost|local|internal|ts\.net)$/.test(h)) return true;
	return net.isIP(h) !== 0 ? isBlockedIp(h) : false;
}

type SocketReq = Request & { ip?: string; socket?: { remoteAddress?: string }; runtime?: { node?: { req?: { socket?: { remoteAddress?: string } } } } };

function extractIp(req?: Request, peerAddr?: string): string | null {
	if (TRUST_PROXY && req) {
		const xff = req.headers.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean);
		const proxied = xff?.length ? xff[xff.length - 1] : req.headers.get("x-real-ip")?.trim();
		if (proxied) return proxied.replace(/^::ffff:/i, "");
	}
	const r = req as SocketReq | undefined;
	const raw = peerAddr || r?.ip || r?.runtime?.node?.req?.socket?.remoteAddress || r?.socket?.remoteAddress;
	return raw ? raw.replace(/^::ffff:/i, "") : null;
}

export function isOriginAllowed(req: Request): boolean {
	const origin = req.headers.get("origin")?.trim().toLowerCase();
	if (!origin) return false;
	if (EXTRA_ORIGINS.has(origin)) return true;
	let originHost = "";
	try {
		const u = new URL(origin);
		if (u.protocol !== "http:" && u.protocol !== "https:") return false;
		originHost = u.host.toLowerCase();
	} catch { return false; }
	const rawHost = (TRUST_PROXY && req.headers.get("x-forwarded-host")) || req.headers.get("host") || (() => { try { return new URL(req.url).host; } catch { return ""; } })();
	const reqHost = rawHost.split(",")[0]!.trim().toLowerCase();
	return Boolean(reqHost && originHost === reqHost);
}

const pkt = (t: number, id: number, p?: Uint8Array): Uint8Array => {
	const b = new Uint8Array(5 + (p?.byteLength ?? 0));
	b[0] = t;
	new DataView(b.buffer).setUint32(1, id, true);
	if (p) b.set(p, 5);
	return b;
};
const continuePkt = (id: number, credit: number): Uint8Array => {
	const p = new Uint8Array(4);
	new DataView(p.buffer).setUint32(0, credit, true);
	return pkt(WISP_CONTINUE, id, p);
};
const closePkt = (id: number, reason: number): Uint8Array => pkt(WISP_CLOSE, id, Uint8Array.of(reason));

interface PeerLike { request?: Request; remoteAddress?: string; bufferedAmount?: number; send(data: Uint8Array): unknown; close?: (code?: number, reason?: string) => void }
interface ServerStream { id: number; socket: net.Socket | null; pending: Uint8Array[]; pendingBytes: number; sinceCredit: number; awaitingDrain: boolean; pausedForWs: boolean; closed: boolean }
interface PeerSession { ip: string | null; streams: Map<number, ServerStream> }

const sessions = new WeakMap<object, PeerSession>();
const connsPerIp = new Map<string, number>();
let totalConns = 0;
const sendSafe = (peer: PeerLike, data: Uint8Array) => { try { peer.send(data); } catch {} };

function closeStream(s: PeerSession, peer: PeerLike, st: ServerStream, reason?: number): void {
	if (st.closed) return;
	st.closed = true; st.pending = []; st.pendingBytes = 0;
	s.streams.delete(st.id);
	if (st.socket) { st.socket.removeAllListeners(); st.socket.destroy(); st.socket = null; }
	if (reason !== undefined) sendSafe(peer, closePkt(st.id, reason));
}

function dropSession(peer: PeerLike): void {
	const s = sessions.get(peer);
	if (!s) return;
	sessions.delete(peer);
	totalConns = Math.max(0, totalConns - 1);
	for (const st of [...s.streams.values()]) closeStream(s, peer, st);
	if (s.ip) {
		const n = (connsPerIp.get(s.ip) ?? 1) - 1;
		if (n <= 0) connsPerIp.delete(s.ip); else connsPerIp.set(s.ip, n);
	}
}

async function dialTcp(s: PeerSession, peer: PeerLike, st: ServerStream, host: string, port: number): Promise<void> {
	if (!ALLOWED_PORTS.has(port) || isBlockedHostname(host)) return closeStream(s, peer, st, CLOSE_BLOCKED);
	const lit = net.isIP(host);
	let resolved: Array<{ address: string; family: number }>;
	if (lit) resolved = [{ address: host, family: lit }];
	else {
		try { resolved = await dns.lookup(host, { all: true, verbatim: true }); }
		catch { return closeStream(s, peer, st, CLOSE_UNREACHABLE); }
	}
	if (st.closed) return;
	if (!resolved.length) return closeStream(s, peer, st, CLOSE_UNREACHABLE);
	if (resolved.some((r) => isBlockedIp(r.address))) return closeStream(s, peer, st, CLOSE_BLOCKED);
	const target = resolved.find((r) => r.family === 4) ?? resolved[0]!;

	const sock = net.createConnection({ host: target.address, port, family: target.family });
	st.socket = sock;
	sock.setNoDelay(true);
	sock.setTimeout(IDLE_TIMEOUT_MS, () => closeStream(s, peer, st, CLOSE_TIMEOUT));
	const timer = setTimeout(() => closeStream(s, peer, st, CLOSE_TIMEOUT), CONNECT_TIMEOUT_MS);

	sock.once("connect", () => {
		clearTimeout(timer);
		if (st.closed) return void sock.destroy();
		for (const chunk of st.pending.splice(0)) sock.write(chunk);
		st.pendingBytes = 0;
	});
	sock.on("drain", () => {
		if (!st.closed && st.awaitingDrain) { st.awaitingDrain = false; st.sinceCredit = 0; sendSafe(peer, continuePkt(st.id, INITIAL_CREDIT)); }
	});
	sock.on("data", (chunk: Buffer) => {
		if (st.closed) return;
		sendSafe(peer, pkt(WISP_DATA, st.id, chunk));
		if ((peer.bufferedAmount ?? 0) > HIGH_WATER_BYTES && !st.pausedForWs) { st.pausedForWs = true; sock.pause(); }
	});
	sock.on("error", (err: NodeJS.ErrnoException) => {
		clearTimeout(timer);
		closeStream(s, peer, st, err.code === "ECONNREFUSED" ? CLOSE_REFUSED : err.code === "ETIMEDOUT" ? CLOSE_TIMEOUT : CLOSE_UNREACHABLE);
	});
	sock.on("close", () => { clearTimeout(timer); closeStream(s, peer, st, CLOSE_VOLUNTARY); });
}

export default defineWebSocketHandler({
	upgrade(req) {
		if (!isOriginAllowed(req)) return new Response("Forbidden: invalid WebSocket Origin", { status: 403 });
		const ip = extractIp(req);
		if (totalConns >= MAX_TOTAL_CONNS || (ip && (connsPerIp.get(ip) ?? 0) >= MAX_CONNS_PER_IP)) {
			return new Response("Too Many Requests", { status: 429 });
		}
	},
	open(peer) {
		if (peer.request && !isOriginAllowed(peer.request)) { peer.close?.(1008, "Origin forbidden"); return; }
		const ip = extractIp(peer.request, peer.remoteAddress);
		const cur = ip ? (connsPerIp.get(ip) ?? 0) : 0;
		if (totalConns >= MAX_TOTAL_CONNS || (ip && cur >= MAX_CONNS_PER_IP)) { peer.close?.(1013, "Too many connections"); return; }
		totalConns++;
		if (ip) connsPerIp.set(ip, cur + 1);
		sessions.set(peer, { ip, streams: new Map() });
		sendSafe(peer, continuePkt(0, INITIAL_CREDIT));
	},
	drain(peer) {
		for (const st of sessions.get(peer)?.streams.values() ?? []) if (st.pausedForWs && st.socket) { st.pausedForWs = false; st.socket.resume(); }
	},
	message(peer, message) {
		const s = sessions.get(peer);
		if (!s) return;
		const buf = message.uint8Array();
		if (buf.byteLength < 5 || buf.byteLength > MAX_FRAME_BYTES) {
			if (buf.byteLength > MAX_FRAME_BYTES) peer.close?.(1009, "Frame too large");
			return;
		}
		const type = buf[0]!, streamId = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(1, true), payload = buf.subarray(5);
		if (type === WISP_CONNECT) {
			if (streamId === 0 || payload.byteLength < 4 || payload.byteLength > 260) {
				if (streamId !== 0) sendSafe(peer, closePkt(streamId, CLOSE_INVALID));
				return;
			}
			const prev = s.streams.get(streamId);
			if (prev) closeStream(s, peer, prev);
			if (s.streams.size >= MAX_STREAMS_PER_PEER) return void sendSafe(peer, closePkt(streamId, CLOSE_THROTTLED));
			const port = new DataView(payload.buffer, payload.byteOffset + 1, 2).getUint16(0, true);
			const host = dec.decode(payload.subarray(3)).trim().replace(/^\[|\]$/g, "");
			if (payload[0] !== STREAM_TCP) return void sendSafe(peer, closePkt(streamId, CLOSE_BLOCKED));
			if (port < 1 || port > 65535 || !host) return void sendSafe(peer, closePkt(streamId, CLOSE_INVALID));
			const st: ServerStream = { id: streamId, socket: null, pending: [], pendingBytes: 0, sinceCredit: 0, awaitingDrain: false, pausedForWs: false, closed: false };
			s.streams.set(streamId, st);
			void dialTcp(s, peer, st, host, port);
		} else if (type === WISP_DATA) {
			const st = s.streams.get(streamId);
			if (!st || st.closed) return;
			if (st.socket && !st.socket.connecting) {
				const ok = st.socket.write(payload);
				if (st.socket.writableLength > MAX_SOCKET_BUFFER) return closeStream(s, peer, st, CLOSE_THROTTLED);
				st.sinceCredit++;
				if (!ok || st.socket.writableLength >= HIGH_WATER_BYTES) st.awaitingDrain = true;
				else if (st.sinceCredit >= CREDIT_STEP) { st.sinceCredit = 0; sendSafe(peer, continuePkt(st.id, INITIAL_CREDIT)); }
			} else {
				if (st.pendingBytes + payload.byteLength > MAX_PENDING_BYTES) return closeStream(s, peer, st, CLOSE_THROTTLED);
				st.pending.push(payload.slice());
				st.pendingBytes += payload.byteLength;
			}
		} else if (type === WISP_CLOSE) {
			const st = s.streams.get(streamId);
			if (st) closeStream(s, peer, st);
		}
	},
	close: dropSession,
	error: dropSession,
});
