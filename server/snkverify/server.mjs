// My Snooker: overovač úderov (live.hedlajner.sk/snk/...). Prehrá frame hry o najlepšie skóre tým istým kódom
// fyziky a pravidiel ako hra (game/ = kópia plugins/my-snooker/src: physics.js, rules.js, training.js, match.js)
// a vráti výsledok vypočítaný serverom. Prehliadač posiela len vstupy úderov (smer, sila, falša, miesto bielej)
// a polohy gúľ pred každým úderom; tie sa porovnajú s výsledkom predošlého úderu na serveri (nesmú sa líšiť,
// inak by sa gule dali „prestaviť“).
// Prístup len pre web: JWT HS256 podpísaný kľúčom LiveKit (ako My Hetzner), druh snkv. GET /snk/ping bez kľúča.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { Game, setReferee } from './game/match.js';
import { judge, timeFoul } from './game/referee.js';
import { setEngine } from './game/training.js';
import { restore, inD, R, Physics, createRack, snapshot, aimTrace, makeBall } from './game/physics.js';
import { stroke } from './game/stroke.js';

// 0.70.0: hra na serveri počíta skutočnou fyzikou (v prehliadači je len vzdialená fyzika)
setEngine((balls) => new Physics(balls));
// 0.70.2: rozhodca na serveri (hra dostane výsledok spolu s dráhami)
setReferee(judge, timeFoul);
import { shotWindow, precisionSummary } from './precision.mjs';

const LK = '/etc/livekit.yaml';
const VERSION = '8';
const TOL = 0.02; // najväčší povolený rozdiel polohy gule (m) medzi serverom a prehliadačom pred úderom

function keys() {
	const out = {};
	let inKeys = false;
	for (const line of fs.readFileSync(LK, 'utf8').split('\n')) {
		if (/^keys:\s*$/.test(line)) { inKeys = true; continue; }
		if (inKeys) {
			const m = /^\s+([^:\s]+):\s*(\S+)/.exec(line);
			if (m) { out[m[1]] = m[2]; } else if (/^\S/.test(line)) { inKeys = false; }
		}
	}
	return out;
}
const b64 = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
function verifyJwt(tok, kind = 'snkv') {
	const p = String(tok || '').split('.');
	if (p.length !== 3) return false;
	let h, c;
	try { h = JSON.parse(b64(p[0])); c = JSON.parse(b64(p[1])); } catch (e) { return false; }
	if (h.alg !== 'HS256' || c.mh !== kind) return false;
	const sec = keys()[c.iss];
	if (!sec) return false;
	const sig = crypto.createHmac('sha256', sec).update(p[0] + '.' + p[1]).digest();
	const got = b64(p[2]);
	if (got.length !== sig.length || !crypto.timingSafeEqual(got, sig)) return false;
	const now = Date.now() / 1000;
	return c.exp > now && c.exp - now < (kind === 'snks' ? 3700 : 900) ? c : false;
}

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** Štatistika úderu (4. časť ochrany): vzdialenosť bielej od prvej trafenej gule a či tá guľa spadla. */
function shotStat(g, pre) {
	const fc = g.physics.firstContact;
	if (!fc || !pre[fc.id]) {
		return null;
	}
	const d = Math.hypot(pre[fc.id].x - pre[0].x, pre[fc.id].z - pre[0].z);
	return { d: Math.round(d * 100) / 100, pot: g.lastPots.includes(fc) };
}

/**
 * Prehrá frame. log = [{ s: [dir, power, side, top, cx, cz], b: [[x, z, on], ...] }] (b = polohy pred úderom podľa
 * prehliadača, index = id gule). claim = { points, shots, fouls, brk, seconds }. Vráti výsledok servera.
 */
export function replay(log, claim, opts = {}) {
	if (!Array.isArray(log) || log.length < 1 || log.length > 400) {
		return { ok: false, error: 'Zápis úderov chýba alebo je príliš dlhý.' };
	}
	const g = new Game();
	let result = null;
	g.onSolo = (r) => { result = r; };
	g.startSolo(true);
	let sim = 0;
	const st = { ln: 0, lk: 0 };
	const wins = []; // dlhé údery (nad 1,2 m): počet a koľkokrát trafená guľa spadla
	for (let i = 0; i < log.length; i++) {
		const e = log[i];
		const s = e && e.s;
		if (!Array.isArray(s) || (s.length !== 6 && s.length !== 7) || !s.every(num)) {
			return { ok: false, error: `Úder ${i + 1}: neplatné údaje.`, at: i };
		}
		const [dir, power, side, top, cx, cz] = s;
		const elev = s.length === 7 ? s[6] : 0; // uhol tága (0.30.0)
		if (power < 0 || power > 1.0001 || Math.hypot(side, top) > 6 || elev < 0 || elev > 80.5) {
			return { ok: false, error: `Úder ${i + 1}: sila alebo falša mimo hraníc.`, at: i, cheat: true };
		}
		const place = g.state === 'place';
		if (g.state !== 'aim' && !place) {
			return { ok: false, error: `Úder ${i + 1}: frame už bol na serveri dohraný.`, at: i };
		}
		// polohy pred úderom: musia sedieť so serverom (biela v ruke sa kladie zvlášť)
		const b = e.b;
		if (!Array.isArray(b) || b.length !== g.balls.length) {
			return { ok: false, error: `Úder ${i + 1}: chýbajú polohy gúľ.`, at: i };
		}
		let worst = 0;
		for (let k = 0; k < g.balls.length; k++) {
			const q = b[k];
			const ball = g.balls[k];
			if (!Array.isArray(q) || q.length !== 3 || !num(q[0]) || !num(q[1])) {
				return { ok: false, error: `Úder ${i + 1}: neplatná poloha gule.`, at: i };
			}
			if (k === 0 && place) {
				continue;
			}
			if (!!q[2] !== !!ball.on) {
				return { ok: false, error: `Úder ${i + 1}: na stole sú iné gule ako na serveri.`, at: i, cheat: true, mismatch: true };
			}
			if (ball.on) {
				worst = Math.max(worst, Math.hypot(q[0] - ball.p.x, q[1] - ball.p.z));
			}
		}
		if (worst > TOL) {
			return { ok: false, error: `Úder ${i + 1}: gule stoja inde ako na serveri (${Math.round(worst * 1000)} mm).`, at: i, cheat: worst > 0.1, mismatch: true };
		}
		// drobné rozdiely (iný prehliadač) sa zosúladia s prehliadačom
		const snap = b.map((q, id) => ({ id, x: q[0], z: q[1], on: !!q[2] }));
		if (place) {
			const cue = g.balls[0];
			const keep = { x: cue.p.x, z: cue.p.z };
			restore(g.balls, snap.slice(1).map((x) => x));
			cue.on = true;
			cue.p.x = keep.x;
			cue.p.z = keep.z;
			if (!inD(cx, cz) || !g.movePlace(cx, cz) || Math.hypot(g.cue.p.x - cx, g.cue.p.z - cz) > 0.001) {
				return { ok: false, error: `Úder ${i + 1}: biela položená mimo D alebo na inej guli.`, at: i, cheat: true };
			}
			g.confirmPlace();
		} else {
			restore(g.balls, snap);
			if (Math.hypot(g.cue.p.x - cx, g.cue.p.z - cz) > 0.001) {
				return { ok: false, error: `Úder ${i + 1}: biela je inde, než odkiaľ sa strieľalo.`, at: i, cheat: true };
			}
		}
		g.dir = dir;
		const t0 = g.physics.time;
		const pre = g.balls.map((x) => ({ x: x.p.x, z: x.p.z, on: x.on }));
		if (!g.shoot(power, side, top, elev)) {
			return { ok: false, error: `Úder ${i + 1}: server úder nevedel vykonať.`, at: i };
		}
		g.finish();
		if (g.state === 'moving') {
			return { ok: false, error: `Úder ${i + 1}: gule sa nezastavili.`, at: i };
		}
		sim += g.physics.time - t0;
		const ss = shotStat(g, pre);
		// presnosť zahrania (0.35.0): poloha smeru v okne, v ktorom guľa ešte spadne; null = nespadlo (0.40.4: poradie úderov)
		wins.push(ss && ss.pot ? shotWindow(pre, { dir, power, side, top, e: elev, cx: pre[0].x, cz: pre[0].z }) : null);
		if (ss && ss.d > 1.2) {
			st.ln++;
			st.lk += ss.pot ? 1 : 0;
		}
		if (result) {
			if (i !== log.length - 1) {
				return { ok: false, error: 'Frame sa na serveri skončil skôr ako v zápise.', at: i, mismatch: true };
			}
			break;
		}
	}
	if (!result && opts.partial) {
		// len na skúšky: rozohraný frame (body doteraz)
		result = { points: g.soloScore, shots: g.solo.shots, fouls: g.solo.fouls, brk: g.solo.best };
	}
	if (!result) {
		return { ok: false, error: 'Frame sa podľa servera neskončil (posledný úder ho nedohral).', mismatch: true };
	}
	const out = { ok: true, points: result.points, shots: result.shots, fouls: result.fouls, brk: result.brk, sim: Math.round(sim), ln: st.ln, lk: st.lk, pr: precisionSummary(wins), wins };
	// čas framu: nemôže byť kratší ako čas, keď sa gule hýbali, plus aspoň pol sekundy na každý úder
	if (claim && num(claim.seconds) && claim.seconds + 2 < sim + 0.5 * out.shots) {
		return { ...out, ok: false, error: `Čas framu ${claim.seconds} s je kratší, než je možné (gule sa hýbali ${Math.round(sim)} s).`, cheat: true };
	}
	if (claim) {
		out.diff = ['points', 'shots', 'fouls', 'brk'].filter((k) => num(claim[k]) && claim[k] !== out[k]);
	}
	return out;
}

/**
 * Jeden úder v partii cez internet a v lige (0.11.1): stav pred úderom (uložený na serveri), úder strelca a stav,
 * ktorý strelec nahlásil. Server úder prehrá tým istým kódom (Game v režime partie) a vráti svoj stav po údere;
 * same = zhoduje sa s nahláseným (pravidlá rovnaké, gule do 2 cm).
 * m = { me, names: [meno1, meno2], league, training, seq }
 */
export function verifyMove(before, shot, m, claim) {
	if (!before || !before.rules || !shot) {
		return { ok: false, error: 'Chýba stav alebo úder.' };
	}
	const s = [shot.dir, shot.power, shot.side, shot.top, shot.cx, shot.cz];
	if (!s.every(num)) {
		return { ok: false, error: 'Neplatný úder.' };
	}
	// napitá voda (server nastaví shot.w): falša až 3x silnejšia
	const elev = shot.e === undefined ? 0 : shot.e; // uhol tága (0.30.0), najviac 80° (massé)
	if (!num(elev) || elev < 0 || elev > 80.5 || shot.power < 0 || shot.power > 1.0001 || Math.hypot(shot.side, shot.top) > (shot.w ? 4.8 : 1.6)) {
		return { ok: false, error: 'Sila alebo falša mimo hraníc.', cheat: true };
	}
	const me = m.me === 1 ? 1 : 0;
	const g = new Game();
	let out = null;
	g.onNet = (type, d) => {
		if (type === 'settle') {
			out = d;
		}
	};
	g.startMatch({ id: 1, me, players: [{ name: (m.names && m.names[0]) || 'Hráč 1' }, { name: (m.names && m.names[1]) || 'Hráč 2' }], status: 'active', league: !!m.league, training: !!m.training, state: before, seq: m.seq | 0 });
	if (g.match.turn !== me) {
		return { ok: false, error: 'Podľa servera nie je na rade.', cheat: true };
	}
	if (g.state === 'place') {
		if (!inD(shot.cx, shot.cz) || !g.movePlace(shot.cx, shot.cz) || Math.hypot(g.cue.p.x - shot.cx, g.cue.p.z - shot.cz) > 0.001) {
			return { ok: false, error: 'Biela položená mimo D alebo na inej guli.', cheat: true };
		}
		g.confirmPlace();
	} else if (g.state === 'aim') {
		if (Math.hypot(g.cue.p.x - shot.cx, g.cue.p.z - shot.cz) > TOL) {
			return { ok: false, error: 'Biela je inde, než odkiaľ sa strieľalo.', cheat: true };
		}
		g.cue.p.x = shot.cx; // drobný rozdiel prehliadača
		g.cue.p.z = shot.cz;
	} else {
		return { ok: false, error: 'Partia na serveri nečaká na úder.' };
	}
	g.dir = shot.dir;
	const pre = g.balls.map((x) => ({ x: x.p.x, z: x.p.z, on: x.on }));
	if (!g.shoot(shot.power, shot.side, shot.top, elev)) {
		return { ok: false, error: 'Server úder nevedel vykonať.' };
	}
	const evs = g.finish();
	if (!out) {
		return { ok: false, error: 'Úder sa na serveri nedokončil.' };
	}
	const st = out.state;
	// priebeh úderu pre komentátora Ruda (server rozhoduje, čo povie): spadnuté gule a gule, čo trafili mantinel
	const cush = new Set();
	const ev = { pots: [] };
	for (const e of evs) {
		if (e.type === 'cushion') {
			cush.add(e.a);
		} else if (e.type === 'pot') {
			ev.pots.push({ id: e.a, kind: pre[e.a] ? g.balls[e.a].kind : '', cush: cush.has(e.a) });
		}
	}
	const diff = [];
	if (claim && claim.rules) {
		const a = st.rules, b = claim.rules;
		for (const k of ['turn', 'on', 'brk', 'over', 'winner', 'free', 'choice', 'miss']) {
			const x = a[k] === undefined || a[k] === null ? null : a[k];
			const y = b[k] === undefined || b[k] === null ? null : b[k];
			if (JSON.stringify(x) !== JSON.stringify(y)) diff.push(k);
		}
		if (JSON.stringify(a.scores) !== JSON.stringify(b.scores)) diff.push('scores');
		if (!!st.inHand !== !!claim.inHand) diff.push('inHand');
		const fa = st.frames ? JSON.stringify([st.frames.won, st.frames.n]) : '';
		const fb = claim.frames ? JSON.stringify([claim.frames.won, claim.frames.n]) : '';
		if (fa !== fb) diff.push('frames');
		const A = st.balls, B = claim.balls;
		if (!A !== !B) {
			diff.push('balls');
		} else if (A && B) {
			let worst = 0, onDiff = false;
			for (const x of A) {
				const y = Array.isArray(B) ? B.find((q) => q && q.id === x.id) : null;
				if (!y || !!y.on !== !!x.on) { onDiff = true; continue; }
				if (x.on) worst = Math.max(worst, Math.hypot(x.x - y.x, x.z - y.z));
			}
			if (onDiff) diff.push('pots');
			if (worst > TOL) diff.push('pos ' + Math.round(worst * 1000) + ' mm');
		}
	}
	const stat = shotStat(g, pre);
	const pw = stat && stat.pot ? shotWindow(pre, { ...shot, e: elev, cx: pre[0].x, cz: pre[0].z }) : null; // presnosť (0.35.0)
	return { ok: true, same: diff.length === 0, diff, state: st, points: out.points, foul: !!out.foul, stat, pw, ev };
}

/**
 * 0.70.0: simulácia jedného úderu pre hru (fyzika je len na serveri). b = [[x, z, on], ...] polohy všetkých gúľ
 * pred úderom (index = id), s = [dir, power, side, top, elev, cx, cz]. Vráti dráhy pohybujúcich sa gúľ (60 snímok
 * za sekundu), udalosti s časom, prvý dotyk bielej a konečné polohy.
 * Dráha: { i: id, f: prvá snímka, x/z: polohy v 0,1 mm (prvá celá, ďalej rozdiely), h: výška v mm (len pri skoku),
 * w: rotácia v 0,1 rad/s každú 4. snímku (wx, wy, wz) }.
 */
const FPS = 60;
export function simulate(b, s, m = null, j = null) {
	// 0.70.1: m = vstupy hráča a výbava; skutočný úder (sila, falša, odklon, nepresnosť, šmyk, skok) vypočíta server
	let k = null;
	if (m) {
		k = stroke(m);
		if (!k || !num(m.cx) || !num(m.cz)) {
			return { ok: false, error: 'Neplatný úder.' };
		}
		// 0.70.4: oprava mierenia – pri bežnom údere s falšou (bez skoku a šmyku) sa smer doladí tak,
		// aby biela napriek odklonu od tága a oblúku prišla tam, kam hráč mieril (k zameranej guli alebo mantinelu)
		// 0.80.0 (Robo: falše sa nedali hrať): oprava platí pre každý uhol tága pod massé (45°) – predtým len do 10°,
		// takže pri zdvihnutom tágu (pri mantineli, ponad guľu) išla biela s falšou o 5 až 30° mimo
		if (!k.miscue && !k.jump && k.elev < 45 && Math.abs(k.side) > 0.01 && Array.isArray(b) && b.length === 22) {
			const tmp = createRack();
			restore(tmp, b.map((q, i) => ({ id: i, x: +q[0] || 0, z: +q[1] || 0, on: !!q[2] })));
			tmp[0].on = true;
			tmp[0].p.x = m.cx;
			tmp[0].p.z = m.cz;
			const tr = aimTrace(tmp, tmp[0], m.dir);
			const c = aimFix(m.cx, m.cz, m.dir, k, Math.max(0.05, Math.min(4, tr.t)));
			k.dir = k.aim + c + k.noise;
			k.fix = c;
		}
		s = [k.dir, k.power, k.side, k.top, k.elev, m.cx, m.cz];
	}
	if (!Array.isArray(b) || b.length < 1 || b.length > 40 || !Array.isArray(s) || s.length !== 7 || !s.every(num)) {
		return { ok: false, error: 'Neplatný úder.' };
	}
	const [dir, power, side, top, elev, cx, cz] = s;
	if (power < 0 || power > 1.0001 || Math.hypot(side, top) > 6 || elev < 0 || elev > 80.5) {
		return { ok: false, error: 'Sila alebo falša mimo hraníc.' };
	}
	const balls = createRack();
	if (b.length !== balls.length) {
		return { ok: false, error: 'Nesprávny počet gúľ.' };
	}
	const snap = [];
	for (let i = 0; i < b.length; i++) {
		const q = b[i];
		if (!Array.isArray(q) || !num(q[0]) || !num(q[1]) || Math.abs(q[0]) > 2 || Math.abs(q[1]) > 1.1) {
			return { ok: false, error: 'Neplatná poloha gule.' };
		}
		snap.push({ id: i, x: q[0], z: q[1], on: !!q[2] });
	}
	restore(balls, snap);
	const cue = balls[0];
	cue.on = true;
	cue.p.x = cx;
	cue.p.z = cz;
	const before = snapshot(balls);
	const potKinds = [];
	const ph = new Physics(balls);
	ph.start(cue, dir, power, side, top, elev);
	const tracks = new Map();
	const ev = [];
	const q = (v) => Math.round(v * 10000);
	let frame = 0;
	const dt = 1 / FPS;
	let moving = true;
	while (moving && frame < FPS * 40) {
		moving = ph.advance(dt);
		frame++;
		for (const e of ph.events) {
			const o = { t: Math.round(ph.time * 1000) / 1000, type: e.type, a: e.a };
			if (e.b !== undefined) o.b = e.b;
			if (e.speed !== undefined) o.s = Math.round(e.speed * 1000) / 1000;
			if (e.type === 'pot') {
				const pb = balls[e.a];
				potKinds.push(pb.kind);
				o.k = e.pocket;
				if (e.off) o.off = 1;
				if (pb.potted) o.p = [Math.round(pb.potted.x * 1e4) / 1e4, Math.round(pb.potted.z * 1e4) / 1e4, Math.round(pb.potted.vx * 1e3) / 1e3, Math.round(pb.potted.vz * 1e3) / 1e3];
			}
			ev.push(o);
		}
		ph.events = [];
		for (const ball of balls) {
			let tr = tracks.get(ball.id);
			const active = ball.on && (ball.moving || ball.h > 0);
			if (!tr && !active) continue;
			if (!tr) {
				// začiatok dráhy: aj poloha snímku pred pohybom, aby bol pohyb plynulý
				tr = { i: ball.id, f: frame, x: [], z: [], h: [], w: [], lx: 0, lz: 0, hasH: false, last: frame, done: false };
				tracks.set(ball.id, tr);
			}
			if (tr.done) continue;
			if (!ball.on) {
				tr.done = true; // spadla: dráha končí udalosťou pot
				continue;
			}
			// snímky medzi poslednou zapísanou a touto (guľa mohla chvíľu stáť) sa doplnia rovnakou polohou
			while (tr.last < frame - 1 && tr.x.length) {
				tr.x.push(0); tr.z.push(0); tr.h.push(tr.h.length ? tr.h[tr.h.length - 1] : 0);
				if ((tr.x.length - 1) % 4 === 0) tr.w.push(0, 0, 0);
				tr.last++;
			}
			const X = q(ball.p.x);
			const Z = q(ball.p.z);
			tr.x.push(tr.x.length ? X - tr.lx : X);
			tr.z.push(tr.z.length ? Z - tr.lz : Z);
			tr.lx = X;
			tr.lz = Z;
			const H = Math.round((ball.h || 0) * 1000);
			if (H) tr.hasH = true;
			tr.h.push(H);
			if ((tr.x.length - 1) % 4 === 0) tr.w.push(Math.round(ball.w.x * 10), Math.round(ball.w.y * 10), Math.round(ball.w.z * 10));
			tr.last = frame;
		}
	}
	const out = [];
	for (const tr of tracks.values()) {
		if (!tr.x.length) continue;
		const o = { i: tr.i, f: tr.f, x: tr.x, z: tr.z, w: tr.w };
		if (tr.hasH) o.h = tr.h;
		out.push(o);
	}
	const fc = ph.firstContact ? ph.firstContact.id : -1;
	const end = balls.map((x) => [Math.round(x.p.x * 1e5) / 1e5, Math.round(x.p.z * 1e5) / 1e5, x.on ? 1 : 0]);
	// 0.70.2: rozhodca (pravidlá) z výsledku úderu; farby na spoty až po zapísaní konečných polôh
	let J;
	if (j && typeof j === 'object' && j.rules && typeof j.rules === 'object') {
		J = judge(j, { balls, pots: potKinds, first: ph.firstContact ? ph.firstContact.kind : null, before });
		J.sp = J.sp.map(([id, x, z]) => [id, Math.round(x * 1e5) / 1e5, Math.round(z * 1e5) / 1e5]);
	}
	return {
		J,
		ok: true,
		k: k ? { dir: k.dir, power: k.power, side: k.side, top: k.top, e: k.elev, miscue: k.miscue, jump: k.jump, masse: k.masse, m: k.m } : undefined,
		fps: FPS,
		d: Math.round(ph.time * 1000) / 1000,
		n: frame,
		tr: out,
		ev,
		fc,
		fa: ph.firstAt ? [Math.round(ph.firstAt.x * 1e4) / 1e4, Math.round(ph.firstAt.z * 1e4) / 1e4] : null,
		end,
	};
}

/**
 * 0.70.4: oprava mierenia. Biela sama (bez ostatných gúľ) sa nasimuluje so smerom aim + c; c sa doladí, kým biela
 * vo vzdialenosti dist v smere mierenia neleží na čiare mierenia. Vráti opravu c (rad).
 */
function aimFix(cx, cz, aimDir, k, dist) {
	const ux = Math.cos(aimDir);
	const uz = Math.sin(aimDir);
	let c = 0;
	for (let it = 0; it < 4; it++) {
		const w = makeBall(0, 'white', cx, cz);
		const ph = new Physics([w]);
		ph.start(w, k.aim + c, k.power, k.side, k.top, k.elev);
		let along = 0;
		let lat = 0;
		for (let t = 0; t < 6; t += 1 / 240) {
			const moving = ph.advance(1 / 240);
			const dx = w.p.x - cx;
			const dz = w.p.z - cz;
			along = dx * ux + dz * uz;
			lat = -dx * uz + dz * ux;
			if (along >= dist || !moving) {
				break;
			}
		}
		if (along < 0.02) {
			break;
		}
		const err = Math.atan2(lat, along);
		c -= err;
		if (Math.abs(err) < 2e-5) {
			break;
		}
	}
	return Math.max(-0.08, Math.min(0.08, c));
}

// 0.70.0: obmedzenie simulácií na hráča (alebo IP): najviac 6 za 2 s a 400 za 10 minút
const rate = new Map();
function rateOk(key) {
	const now = Date.now();
	let r = rate.get(key);
	if (!r) {
		r = { s: [], m: [] };
		rate.set(key, r);
	}
	r.s = r.s.filter((t) => now - t < 2000);
	r.m = r.m.filter((t) => now - t < 600000);
	if (r.s.length >= 6 || r.m.length >= 400) return false;
	r.s.push(now);
	r.m.push(now);
	if (rate.size > 5000) {
		for (const [k, v] of rate) if (!v.m.length || now - v.m[v.m.length - 1] > 600000) rate.delete(k);
	}
	return true;
}
const ORIGINS = new Set(['https://mysnooker.in', 'https://www.mysnooker.in', 'https://hedlajner.sk', 'https://www.hedlajner.sk', 'https://snooker.hedlajner.sk']);

if (process.argv[1] && process.argv[1].endsWith('server.mjs')) {
	http.createServer((req, res) => {
		const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
		const url = (req.url || '').split('?')[0];
		if (url === '/snk/ping') return send(200, { ok: true, v: VERSION, t: Math.floor(Date.now() / 1000) });
		if (url === '/snk/sim') return simRequest(req, res);
		if ((url !== '/snk/verify' && url !== '/snk/move') || req.method !== 'POST') return send(404, { error: 'not found' });
		if (!verifyJwt(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''))) return send(401, { error: 'unauthorized' });
		let body = '';
		req.on('data', (d) => { body += d; if (body.length > 3e6) req.destroy(); });
		req.on('end', () => {
			let b;
			try { b = JSON.parse(body); } catch (e) { return send(400, { error: 'bad json' }); }
			const t0 = Date.now();
			let r;
			try {
				r = url === '/snk/move' ? verifyMove(b.before, b.shot, b.m || {}, b.claim || null) : replay(b.log, b.claim || null);
			} catch (e) {
				r = { ok: false, error: 'Chyba overovača: ' + String(e && e.message).slice(0, 200) };
			}
			r.v = VERSION;
			r.ms = Date.now() - t0;
			send(200, r);
		});
	}).listen(8091);
}

/**
 * POST /snk/sim z hry: telo (text/plain, bez predbežného dopytu CORS) = { t: kľúč snks, b, s }. Odpoveď gzip.
 */
function simRequest(req, res) {
	const origin = String(req.headers.origin || '');
	const head = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin' };
	if (ORIGINS.has(origin)) head['Access-Control-Allow-Origin'] = origin;
	const end = (code, obj) => {
		const raw = Buffer.from(JSON.stringify(obj));
		if (/\bgzip\b/.test(String(req.headers['accept-encoding'] || '')) && raw.length > 1024) {
			head['Content-Encoding'] = 'gzip';
			res.writeHead(code, head);
			res.end(zlib.gzipSync(raw, { level: 5 }));
		} else {
			res.writeHead(code, head);
			res.end(raw);
		}
	};
	if (req.method === 'OPTIONS') {
		head['Access-Control-Allow-Methods'] = 'POST';
		head['Access-Control-Allow-Headers'] = 'Content-Type';
		res.writeHead(204, head);
		return res.end();
	}
	if (req.method !== 'POST') return end(405, { ok: false, error: 'POST' });
	let body = '';
	req.on('data', (d) => { body += d; if (body.length > 20000) req.destroy(); });
	req.on('end', () => {
		let b;
		try { b = JSON.parse(body); } catch (e) { return end(400, { ok: false, error: 'bad json' }); }
		const c = verifyJwt(b && b.t, 'snks');
		if (!c) return end(401, { ok: false, error: 'unauthorized' });
		const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
		if (!rateOk(c.uid ? 'u' + c.uid : 'ip' + ip)) return end(429, { ok: false, error: 'Príliš veľa úderov naraz.' });
		const t0 = Date.now();
		let r;
		try {
			if (b.tf && typeof b.tf === 'object' && b.tf.rules && typeof b.tf.rules === 'object') {
				r = { ok: true, res: timeFoul(b.tf, Math.max(0, Math.min(15, b.reds | 0))) }; // faul za čas
			} else {
				r = simulate(b.b, b.s, b.m || null, b.j || null);
			}
		} catch (e) {
			r = { ok: false, error: 'Chyba simulácie: ' + String(e && e.message).slice(0, 200) };
		}
		r.ms = Date.now() - t0;
		end(r.ok ? 200 : 400, r);
	});
}
