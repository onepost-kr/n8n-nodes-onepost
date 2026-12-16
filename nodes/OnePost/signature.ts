/**
 * OnePost webhook signature verification.
 * Header: OnePost-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, t + "." + rawBody)>
 * Implemented in pure TypeScript (no Node built-ins) so it also runs where community
 * nodes cannot load Node modules.
 */

const K = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
	0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
	0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
	0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
	0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
	0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
	0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
	return ((x >>> n) | (x << (32 - n))) >>> 0;
}

/** UTF-8 encode a JS string (including surrogate pairs). */
export function utf8Bytes(input: string): Uint8Array {
	const out: number[] = [];
	for (let i = 0; i < input.length; i++) {
		let c = input.charCodeAt(i);
		if (c >= 0xd800 && c <= 0xdbff && i + 1 < input.length) {
			const d = input.charCodeAt(i + 1);
			if (d >= 0xdc00 && d <= 0xdfff) {
				c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
				i++;
			}
		}
		if (c < 0x80) out.push(c);
		else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
		else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
		else
			out.push(
				0xf0 | (c >> 18),
				0x80 | ((c >> 12) & 0x3f),
				0x80 | ((c >> 6) & 0x3f),
				0x80 | (c & 0x3f),
			);
	}
	return Uint8Array.from(out);
}

function sha256(message: Uint8Array): Uint8Array {
	const h = new Uint32Array([
		0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
	]);
	const bitLen = message.length * 8;
	const paddedLen = (((message.length + 8) >> 6) + 1) << 6;
	const buf = new Uint8Array(paddedLen);
	buf.set(message);
	buf[message.length] = 0x80;
	const view = new DataView(buf.buffer);
	view.setUint32(paddedLen - 4, bitLen >>> 0, false);
	view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);

	const w = new Uint32Array(64);
	for (let off = 0; off < paddedLen; off += 64) {
		for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
		for (let i = 16; i < 64; i++) {
			const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
			const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
			w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
		}
		let [a, b, c, d, e, f, g, hh] = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7]];
		for (let i = 0; i < 64; i++) {
			const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
			const ch = (e & f) ^ (~e & g);
			const t1 = (hh + s1 + ch + K[i] + w[i]) >>> 0;
			const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
			const maj = (a & b) ^ (a & c) ^ (b & c);
			const t2 = (s0 + maj) >>> 0;
			hh = g;
			g = f;
			f = e;
			e = (d + t1) >>> 0;
			d = c;
			c = b;
			b = a;
			a = (t1 + t2) >>> 0;
		}
		h[0] = (h[0] + a) >>> 0;
		h[1] = (h[1] + b) >>> 0;
		h[2] = (h[2] + c) >>> 0;
		h[3] = (h[3] + d) >>> 0;
		h[4] = (h[4] + e) >>> 0;
		h[5] = (h[5] + f) >>> 0;
		h[6] = (h[6] + g) >>> 0;
		h[7] = (h[7] + hh) >>> 0;
	}
	const out = new Uint8Array(32);
	const ov = new DataView(out.buffer);
	for (let i = 0; i < 8; i++) ov.setUint32(i * 4, h[i], false);
	return out;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
	const out = new Uint8Array(a.length + b.length);
	out.set(a);
	out.set(b, a.length);
	return out;
}

export function hmacSha256Hex(key: string | Uint8Array, message: Uint8Array): string {
	let k = typeof key === 'string' ? utf8Bytes(key) : key;
	if (k.length > 64) k = sha256(k);
	const block = new Uint8Array(64);
	block.set(k);
	const ipad = new Uint8Array(64);
	const opad = new Uint8Array(64);
	for (let i = 0; i < 64; i++) {
		ipad[i] = block[i] ^ 0x36;
		opad[i] = block[i] ^ 0x5c;
	}
	const inner = sha256(concat(ipad, message));
	const mac = sha256(concat(opad, inner));
	return Array.from(mac)
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

/** Constant-time comparison of two hex strings. */
export function timingSafeEqualHex(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

export interface SignatureCheck {
	ok: boolean;
	reason?: string;
}

/**
 * Verify an OnePost-Signature header against the raw request body.
 * toleranceSec <= 0 disables the timestamp check.
 */
export function verifyOnePostSignature(
	secret: string,
	header: string | undefined,
	rawBody: Uint8Array,
	toleranceSec = 300,
	nowSec = Math.floor(Date.now() / 1000),
): SignatureCheck {
	if (!secret) return { ok: false, reason: 'missing webhook secret' };
	if (!header) return { ok: false, reason: 'missing OnePost-Signature header' };
	let t: number | undefined;
	const sigs: string[] = [];
	for (const piece of header.split(',')) {
		const idx = piece.indexOf('=');
		if (idx === -1) continue;
		const key = piece.slice(0, idx).trim();
		const value = piece.slice(idx + 1).trim();
		if (key === 't') t = Number(value);
		if (key === 'v1') sigs.push(value.toLowerCase());
	}
	if (t === undefined || !Number.isFinite(t) || sigs.length === 0)
		return { ok: false, reason: 'malformed OnePost-Signature header' };
	if (toleranceSec > 0 && Math.abs(nowSec - t) > toleranceSec)
		return { ok: false, reason: 'signature timestamp outside tolerance' };
	const expected = hmacSha256Hex(secret, concat(utf8Bytes(String(t) + '.'), rawBody));
	const match = sigs.some((s) => /^[0-9a-f]{64}$/.test(s) && timingSafeEqualHex(s, expected));
	return match ? { ok: true } : { ok: false, reason: 'signature mismatch' };
}
