/*
 * My Snooker: vzdialená fyzika (0.70.0). Hra fyziku v sebe nemá: úder pošle na server (live.hedlajner.sk/snk/sim),
 * ten ho odsimuluje a vráti dráhy pohybujúcich sa gúľ (60 snímok za sekundu), udalosti s časom (nárazy,
 * mantinely, jamky), prvý dotyk bielej a konečné polohy. Tu sa dráhy len prehrajú. Rozhranie je rovnaké ako
 * pri serverovej simulácii (start, advance, events, firstContact, firstAt, time), takže hra a pravidlá
 * nepoznajú rozdiel.
 */

let cfg = { url: '', t: '', exp: 0, rest: '' };
let tokenWait = null;
let waitHook = null; // (on) => hra ukáže alebo skryje „Čakám na server…“

/** Nastavenie z config.sim (url, t = kľúč, exp) a adresa REST na obnovenie kľúča. */
export function setSim(sim, restUrl) {
	cfg = { url: (sim && sim.url) || '', t: (sim && sim.t) || '', exp: (sim && sim.exp) || 0, rest: restUrl || '' };
}

/** Hra sa dozvie, keď server dlhšie neodpovedá (ukáže hlásenie) a keď už odpovedal. */
export function onSimWait(fn) {
	waitHook = fn;
}

async function token(force = false) {
	const now = Date.now() / 1000;
	if (!force && cfg.t && cfg.exp - now > 120) {
		return cfg.t;
	}
	if (!tokenWait) {
		tokenWait = fetch(cfg.rest + 'sim/token', { credentials: 'same-origin', cache: 'no-store' })
			.then((r) => (r.ok ? r.json() : null))
			.then((d) => {
				if (d && d.t) {
					cfg.t = d.t;
					cfg.exp = d.exp || now + 3600;
					if (d.url) {
						cfg.url = d.url;
					}
				}
			})
			.catch(() => {})
			.finally(() => {
				tokenWait = null;
			});
	}
	await tokenWait;
	return cfg.t;
}

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

/** Pošle úder na server; pri výpadku skúša znova (úder sa nesmie stratiť, inak by sa hra rozišla so súperom). */
async function request(body) {
	let fail = 0;
	let force = false;
	for (;;) {
		try {
			const t = await token(force);
			force = false;
			const r = await fetch(cfg.url, { method: 'POST', body: JSON.stringify({ ...body, t }), headers: { 'Content-Type': 'text/plain' }, cache: 'no-store' });
			if (r.status === 401) {
				force = true;
				throw new Error('kľúč');
			}
			const d = await r.json();
			if (r.ok && d && d.ok) {
				return d;
			}
			if (r.status === 400) {
				return null; // server úder odmietol (neplatné údaje): úder sa zruší
			}
			throw new Error((d && d.error) || 'server');
		} catch (e) {
			fail++;
			if (fail === 2 && waitHook) {
				waitHook(true);
			}
			await sleep(Math.min(4000, 300 * fail));
		}
	}
}

/** Dráhy zo servera na pole snímok: polohy v metroch, rotácia po 4 snímkach. */
function decode(d) {
	const tracks = [];
	for (const t of d.tr || []) {
		const n = t.x.length;
		const x = new Float64Array(n);
		const z = new Float64Array(n);
		let ax = 0;
		let az = 0;
		for (let k = 0; k < n; k++) {
			ax = k ? ax + t.x[k] : t.x[k];
			az = k ? az + t.z[k] : t.z[k];
			x[k] = ax / 10000;
			z[k] = az / 10000;
		}
		tracks.push({ id: t.i, f: t.f, n, x, z, h: t.h || null, w: t.w || [] });
	}
	return { fps: d.fps || 60, d: d.d, n: d.n, tracks, ev: d.ev || [], fc: d.fc, fa: d.fa, end: d.end };
}

export class RemotePhysics {
	constructor(balls) {
		this.balls = balls;
		this.events = [];
		this.firstContact = null;
		this.firstAt = null;
		this.time = 0;
		this.moving = false;
		this.remote = true;
		this.data = null;
		this.t = 0;
		this.ei = 0;
		this.skip = false;
		this.cancelled = false;
		this.gen = 0;
	}

	/**
	 * Úder bielou: pošle sa na server, gule sa pohnú, keď príde odpoveď. mech = vstupy hráča a výbava (0.70.1):
	 * skutočný úder vypočíta server a pred prehrávaním ho oznámi cez onFinal(k).
	 */
	start(ball, dir, power, side = 0, top = 0, elev = 0, mech = null, ctx = null) {
		this.events = [];
		this.firstContact = null;
		this.firstAt = null;
		this.data = null;
		this.t = 0;
		this.ei = 0;
		this.skip = false;
		this.cancelled = false;
		this.judge = null;
		this.moving = true;
		const gen = ++this.gen;
		const body = { b: this.balls.map((b) => [Math.round(b.p.x * 1e6) / 1e6, Math.round(b.p.z * 1e6) / 1e6, b.on ? 1 : 0]) };
		if (ctx) {
			body.j = ctx; // 0.70.2: pravidlá vyhodnotí server (rozhodca) a výsledok pošle s dráhami
		}
		if (mech) {
			body.m = { ...mech, dir, cx: ball.p.x, cz: ball.p.z };
		} else {
			body.s = [dir, power, side, top, elev, ball.p.x, ball.p.z];
		}
		request(body).then((d) => {
			if (gen !== this.gen) {
				return; // medzitým iný úder (obnovenie stavu)
			}
			if (waitHook) {
				waitHook(false);
			}
			if (!d) {
				this.cancelled = true;
				this.moving = false;
				return;
			}
			if (this.onFinal) {
				const f = this.onFinal;
				this.onFinal = null;
				f(d.k || { dir, power, side, top, e: elev });
			}
			this.judge = d.J || null;
			this.data = decode(d);
			if (this.skip) {
				this.t = this.data.d + 1;
			}
		});
		return true;
	}

	/** Preskočiť na koniec. Vráti false, ak dráhy ešte neprišli (preskočí sa hneď po príchode). */
	skipToEnd() {
		if (!this.data) {
			this.skip = true;
			return false;
		}
		this.t = this.data.d + 1;
		return true;
	}

	/** Zastaví prehrávanie bez výsledku (stav hry sa obnovuje inak, napríklad zo servera). */
	abort() {
		this.gen++;
		this.data = null;
		this.moving = false;
	}

	/** Posun prehrávania o dt sekúnd; vráti true, kým sa gule hýbu (alebo sa čaká na server). */
	advance(dt) {
		if (!this.moving) {
			return false;
		}
		const D = this.data;
		if (!D) {
			return true; // čaká sa na odpoveď servera
		}
		this.t += dt;
		this.time += dt;
		const t = Math.min(this.t, D.d);
		// udalosti do aktuálneho času
		while (this.ei < D.ev.length && D.ev[this.ei].t <= this.t) {
			const e = D.ev[this.ei++];
			const o = { type: e.type, a: e.a };
			if (e.b !== undefined) {
				o.b = e.b;
			}
			o.speed = e.s || 0;
			if (e.type === 'pot') {
				o.pocket = e.k;
				if (e.off) {
					o.off = true;
				}
				const b = this.balls[e.a];
				b.on = false;
				b.moving = false;
				b.v.x = b.v.z = 0;
				b.w.x = b.w.y = b.w.z = 0;
				b.h = 0;
				if (e.p) {
					b.potted = { x: e.p[0], z: e.p[1], vx: e.p[2], vz: e.p[3], t: e.t, off: !!e.off };
				} else {
					b.potted = { x: b.p.x, z: b.p.z, vx: 0, vz: 0, t: e.t };
				}
			}
			if (e.type === 'ball' && !this.firstContact && (e.a === 0 || e.b === 0)) {
				this.firstContact = this.balls[e.a === 0 ? e.b : e.a];
				this.firstAt = D.fa ? { x: D.fa[0], z: D.fa[1] } : null;
			}
			this.events.push(o);
		}
		// polohy gúľ: medzi dvoma snímkami lineárne
		const fr = t * D.fps;
		for (const tr of D.tracks) {
			const b = this.balls[tr.id];
			if (!b || !b.on) {
				continue;
			}
			const k = fr - tr.f;
			if (k < 0) {
				continue;
			}
			const k0 = Math.min(tr.n - 1, Math.floor(k));
			const k1 = Math.min(tr.n - 1, k0 + 1);
			const a = Math.min(1, Math.max(0, k - k0));
			const nx = tr.x[k0] + (tr.x[k1] - tr.x[k0]) * a;
			const nz = tr.z[k0] + (tr.z[k1] - tr.z[k0]) * a;
			b.v.x = (tr.x[k1] - tr.x[k0]) * D.fps;
			b.v.z = (tr.z[k1] - tr.z[k0]) * D.fps;
			b.p.x = nx;
			b.p.z = nz;
			b.h = tr.h ? (tr.h[k0] + (tr.h[k1] - tr.h[k0]) * a) / 1000 : 0;
			const wi = Math.min(Math.floor(tr.w.length / 3) - 1, Math.floor(k0 / 4));
			if (wi >= 0) {
				b.w.x = tr.w[wi * 3] / 10;
				b.w.y = tr.w[wi * 3 + 1] / 10;
				b.w.z = tr.w[wi * 3 + 2] / 10;
			}
			b.moving = k < tr.n - 1;
			if (!b.moving) {
				b.v.x = b.v.z = 0;
				b.w.x = b.w.y = b.w.z = 0;
			}
		}
		if (this.t >= D.d) {
			// koniec: presne polohy zo servera
			D.end.forEach((q, i) => {
				const b = this.balls[i];
				if (!b) {
					return;
				}
				if (q[2]) {
					b.p.x = q[0];
					b.p.z = q[1];
					b.on = true;
				} else if (b.on) {
					b.on = false;
				}
				b.v.x = b.v.z = 0;
				b.w.x = b.w.y = b.w.z = 0;
				b.h = 0;
				b.vy = 0;
				b.moving = false;
			});
			this.moving = false;
			this.data = null;
		}
		return this.moving;
	}
}

/** 0.70.2: faul za čas vyhodnotí rozhodca na serveri. Vráti výsledok ako pri údere (state, penalty, msg …). */
export async function remoteTimeFoul(ctx, reds) {
	const d = await request({ tf: ctx, reds });
	if (!d || !d.res) {
		throw new Error('server');
	}
	return d.res;
}
