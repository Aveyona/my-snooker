/*
 * My Snooker: fyzika stola a gúľ (bez grafiky, dá sa testovať v Node).
 *
 * Jednotky: metre, sekundy, radiány. Stôl leží v rovine x–z, x ide pozdĺž stola (baulk je pri x = -L/2),
 * z naprieč (pri pohľade od baulku je +z vpravo). Guľa: poloha p {x, z}, rýchlosť v {x, z}, uhlová rýchlosť
 * w {x, y, z} (y = bočná falša).
 *
 * Model: guľa najprv kĺže (trenie súkna mení rýchlosť aj rotáciu), potom sa kotúľa (malé valivé trenie).
 * Nárazy gúľ sú takmer pružné, mantinely vracajú časť rýchlosti a bočná falša pri náraze zmení uhol odrazu.
 */

export const R = 0.02625; // polomer gule (priemer 52,5 mm)
export const L = 3.569; // dĺžka hracej plochy
export const W = 1.778; // šírka hracej plochy
export const BAULK_X = -L / 2 + 0.737; // čiara baulk
export const D_R = 0.292; // polomer D
export const G = 9.81;

const MU_SLIDE = 0.2; // trenie pri kĺzaní
const MU_ROLL = 0.011; // valivé trenie (rýchle súkno)
const SPIN_DECAY = 9.0; // 0.69.3: ubúdanie bočnej falše trením v ploške dotyku so súknom (rad/s², rovnomerne)
const E_BALL = 0.95; // pružnosť nárazu gúľ
// 0.69.3 mantinel: pružnosť klesá so silou nárazu (gumu tvrdý náraz viac stlačí), trenie gule o nos mantinelu
const E_CUSHION_SLOW = 0.88;
const E_CUSHION_FAST = 0.72;
const MU_CUSHION = 0.14; // trenie gule o súkno na nose mantinelu
// 0.69.3 vlas súkna: vlákna smerujú od baulku k čiernej (+x). Proti vlasu sa guľa valí ťažšie, pomalú guľu
// vlas jemne unáša k čiernemu koncu a bočnú falšu stáča (s vlasom na stranu falše, proti vlasu opačne)
const NAP_ROLL = 0.04; // valivé trenie ±4 % podľa smeru
const NAP_DRIFT = 0.006; // unášanie pomalej gule naprieč (m/s²)
const NAP_SIDE = 0.00012; // stáčanie falšou (m/s² na rad/s)
export const V_MAX = 7.0; // najväčšia rýchlosť bielej pri plnej sile (m/s)
// Skokový úder: tágo zasiahne bielu úplne dole (top ≤ JUMP_TOP) aspoň silou JUMP_POWER, biela vyletí nahor
export const JUMP_TOP = -0.85;
export const JUMP_POWER = 0.7;
const E_TABLE = 0.45; // pružnosť dopadu na súkno (každý odskok menší)
const H_CUSHION = 0.036; // výška nosa mantinelu nad súknom: vyššie letiaca guľa ho preletí

/** Gule snookeru: názov, farba, body. */
export const COLOURS = {
	white: { name: 'Biela', color: 0xf4f1e8, value: 0 },
	red: { name: 'Červená', color: 0xb3121f, value: 1 },
	yellow: { name: 'Žltá', color: 0xf2c418, value: 2 },
	green: { name: 'Zelená', color: 0x0f7a3a, value: 3 },
	brown: { name: 'Hnedá', color: 0x6b3a1e, value: 4 },
	blue: { name: 'Modrá', color: 0x1747b5, value: 5 },
	pink: { name: 'Ružová', color: 0xf08aa8, value: 6 },
	black: { name: 'Čierna', color: 0x111111, value: 7 },
};

/** Spoty farebných gúľ. */
export const SPOTS = {
	yellow: { x: BAULK_X, z: D_R },
	green: { x: BAULK_X, z: -D_R },
	brown: { x: BAULK_X, z: 0 },
	blue: { x: 0, z: 0 },
	pink: { x: L / 4, z: 0 },
	black: { x: L / 2 - 0.324, z: 0 },
};

/* ---------- Jamky a mantinely ---------- */

const CG = 0.057; // medzera mantinelu pri rohovej jamke (od rohu po koniec mantinelu); turnajové, užšie jamky
const MG = 0.048; // polovica medzery pri strednej jamke

/** Jamky: stred, polomer zachytenia (keď sa doň dostane stred gule, guľa padne). */
export const POCKETS = [
	{ x: -L / 2 - 0.012, z: -W / 2 - 0.012, r: 0.054, corner: true },
	{ x: -L / 2 - 0.012, z: W / 2 + 0.012, r: 0.054, corner: true },
	{ x: L / 2 + 0.012, z: -W / 2 - 0.012, r: 0.054, corner: true },
	{ x: L / 2 + 0.012, z: W / 2 + 0.012, r: 0.054, corner: true },
	{ x: 0, z: -W / 2 - 0.034, r: 0.052, corner: false },
	{ x: 0, z: W / 2 + 0.034, r: 0.052, corner: false },
];

/** Úsečky mantinelov (nos mantinelu) vrátane čeľustí jamiek. Normála ukazuje do stola. */
function buildCushions() {
	const s = [];
	const hx = L / 2;
	const hz = W / 2;
	const seg = (ax, az, bx, bz) => s.push({ ax, az, bx, bz });
	const jaw = 0.045; // dĺžka čeľuste
	// Krátke mantinely (baulk a horný).
	for (const sx of [-1, 1]) {
		seg(sx * hx, -hz + CG, sx * hx, hz - CG);
		// čeľuste rohových jamiek (šikmo von)
		seg(sx * hx, -hz + CG, sx * (hx + jaw * 0.7), -hz + CG - jaw * 0.7);
		seg(sx * hx, hz - CG, sx * (hx + jaw * 0.7), hz - CG + jaw * 0.7);
	}
	// Dlhé mantinely (rozdelené strednou jamkou).
	for (const sz of [-1, 1]) {
		seg(-hx + CG, sz * hz, -MG, sz * hz);
		seg(MG, sz * hz, hx - CG, sz * hz);
		seg(-hx + CG, sz * hz, -hx + CG - jaw * 0.7, sz * (hz + jaw * 0.7));
		seg(hx - CG, sz * hz, hx - CG + jaw * 0.7, sz * (hz + jaw * 0.7));
		seg(-MG, sz * hz, -MG + 0.008, sz * (hz + jaw));
		seg(MG, sz * hz, MG - 0.008, sz * (hz + jaw));
	}
	return s;
}
export const CUSHIONS = buildCushions();

/* ---------- Rozostavenie ---------- */

/** Biela v D, farebné na spotoch, 15 červených v trojuholníku za ružovou. */
export function createRack() {
	const balls = [];
	const add = (kind, x, z) => balls.push(makeBall(balls.length, kind, x, z));
	add('white', BAULK_X - 0.06, -0.12);
	for (const k of ['yellow', 'green', 'brown', 'blue', 'pink', 'black']) {
		add(k, SPOTS[k].x, SPOTS[k].z);
	}
	const gap = 0.0006;
	const apexX = SPOTS.pink.x + 2 * R + 0.002;
	const dx = Math.sqrt(3) * (R + gap / 2);
	for (let row = 0; row < 5; row++) {
		for (let i = 0; i <= row; i++) {
			add('red', apexX + row * dx, (i - row / 2) * (2 * R + gap));
		}
	}
	return balls;
}

export function makeBall(id, kind, x, z) {
	return { id, kind, p: { x, z }, v: { x: 0, z: 0 }, w: { x: 0, y: 0, z: 0 }, h: 0, vy: 0, on: true, potted: null, moving: false };
}

/** Kópia stavu gúľ (na vrátenie úderu a zosúladenie hry cez internet). */
export function snapshot(balls) {
	return balls.map((b) => ({ id: b.id, kind: b.kind, x: b.p.x, z: b.p.z, on: b.on }));
}

export function restore(balls, snap) {
	for (const s of snap) {
		const b = balls[s.id];
		b.p.x = s.x;
		b.p.z = s.z;
		b.on = s.on;
		b.potted = null;
		b.v.x = b.v.z = 0;
		b.w.x = b.w.y = b.w.z = 0;
		b.h = 0;
		b.vy = 0;
	}
}

/**
 * Je úder skokový? O skoku rozhoduje hra pred úderom (bod úplne dole a sila na ukazovateli od JUMP_POWER) a fyzike
 * ho oznámi hodnotou top = -1; obyčajné údery majú top vždy nad JUMP_TOP.
 */
export function isJump(power, top) {
	return top <= JUMP_TOP;
}

/* ---------- Úder ---------- */

/** Najvyšší uhol tága (massé) v stupňoch a uhol, od ktorého sa počíta oblúk (tágo je vždy mierne zdvihnuté). */
export const ELEV_MAX = 80;
export const ELEV_BASE = 4;
// 0.69.0: aj pri najnižšom tágu (zadok tága je vždy nad mantinelom) je os falše trochu naklonená, takže biela
// s bočnou falšou ide jemným postupným oblúkom na stranu falše (asi 2,5 až 4 cm na 2 m pri plnej falši)
// 0.69.3: oblúk rastie s uhlom tága plynulo, bez umelého zosilnenia (predtým 2° navyše dali 5x väčší oblúk)
const SWERVE_BASE = (2.7 * Math.PI) / 180;

/**
 * Úder tágom do bielej. dir = uhol smeru (radiány, 0 = +x), power 0..1, side a top -1..1 (miesto na guli:
 * vpravo/vľavo a hore/dole; najviac pol polomeru od stredu, ďalej by tágo skĺzlo), elev = uhol tága nad súknom
 * v stupňoch (0.30.0).
 *
 * Zdvihnuté tágo (uhol θ nad ELEV_BASE) mieri šikmo dolu: do bielej ide len vodorovná časť rýchlosti (cos θ),
 * zvislá sa stratí v súkne. Bočná falša pri zdvihnutom tágu dostane os rotácie naklonenú v smere úderu
 * (sin θ): bod dotyku so súknom sa šmýka do strany a trenie bielu stáča na stranu falše – swerve (malý uhol)
 * a massé (veľký uhol, výrazný oblúk). Os otáčania pri falši: right × c = (dx·sin θ, cos θ, dz·sin θ).
 */
export function strike(ball, dir, power, side = 0, top = 0, elev = 0) {
	const th = (Math.max(0, Math.min(ELEV_MAX, +elev || 0) - ELEV_BASE) * Math.PI) / 180;
	const S = Math.sin(th + SWERVE_BASE); // náklon osi falše (oblúk); rýchlosť do súkna sa ráta len z th
	const C = Math.cos(th);
	const V0 = Math.max(0.05, Math.min(1, power)) * V_MAX;
	const V = V0 * C;
	const dx = Math.cos(dir);
	const dz = Math.sin(dir);
	ball.v.x = V * dx;
	ball.v.z = V * dz;
	const a = side * 0.5 * R;
	const b = top * 0.5 * R;
	const k = (5 * V0) / (2 * R * R);
	// ω = k · (b · (u' × c) + a · (right × c)); u' × c = (dz, 0, -dx), right × c = (dx·S, C, dz·S)
	// massé: pri strmom tágu sa súkno pod bielou viac stlačí a oblúk je výraznejší (mk)
	const mk = 1; // 0.69.3: bez umelého zosilnenia (predtým 4x až 5,2x)
	ball.w.x = k * (b * dz + a * S * dx * mk);
	ball.w.y = k * a * C;
	ball.w.z = k * (-b * dx + a * S * dz * mk);
	ball.h = 0;
	ball.vy = 0;
	// 0.30.9: pri swerve a massé trenie súkna stáča bielu do strany silnejšie (len do prvého nárazu), inak by
	// oblúk obmedzený trením bol pri bežnej sile sotva viditeľný
	ball.ck = 0; // 0.69.3: oblúk len z fyziky (naklonená os falše a trenie súkna), bez zosilnenia trenia
	if (isJump(power, top)) {
		// skok: časť energie ide do súkna a biela odskočí nahor (0,5 až 1,9 m/s podľa skutočnej sily úderu, teda
		// aj podľa tága; ponad guľu preletí asi od 75 % skutočnej sily),
		// dopredu letí pomalšie a so slabšou rotáciou
		const p = Math.max(0, Math.min(1, (Math.min(1, power) - 0.55) / 0.45));
		// 0,5 až 1,9 m/s (pri plnej sile asi 18 cm vysoko); nakriedovaná špica (hra pošle top = -1,2) skočí o 10 %
		// vyššie, po napitej vode (top = -1,5, 0.30.0) o 35 %
		ball.vy = (0.5 + 1.4 * p) * (top <= -1.4 ? 1.35 : top <= -1.1 ? 1.1 : 1);
		ball.v.x *= 0.8;
		ball.v.z *= 0.8;
		ball.w.x *= 0.3;
		ball.w.z *= 0.3;
	}
	ball.moving = true;
}

/* ---------- Simulácia ---------- */

const STEP = 1 / 1000;

export class Physics {
	constructor(balls) {
		this.balls = balls;
		this.events = []; // { type: 'ball'|'cushion'|'pot', a, b, speed }
		this.firstContact = null; // prvá guľa, ktorú trafila biela (pre pravidlá)
		this.time = 0;
	}

	get moving() {
		return this.balls.some((b) => b.on && b.moving);
	}

	/**
	 * Posunie simuláciu o dt sekúnd. Vždy len celé kroky STEP (zvyšok sa prenesie do ďalšieho snímku): výsledok
	 * úderu je tak rovnaký na každom počítači bez ohľadu na počet snímok za sekundu (60 Hz, 144 Hz, karta v pozadí).
	 * Predtým posledný kratší krok v každom snímku závisel od rýchlosti počítača a gule mohli skončiť inde.
	 */
	advance(dt) {
		this.acc = (this.acc || 0) + dt;
		while (this.acc >= STEP) {
			this.step(STEP);
			this.acc -= STEP;
			if (!this.moving) {
				this.acc = 0; // ďalší úder začne od nuly
				break;
			}
		}
		return this.moving;
	}

	step(h) {
		this.time += h;
		const balls = this.balls;
		for (const b of balls) {
			if (b.on && b.moving) {
				if (b.h > 0 || b.vy > 0) {
					// let vzduchom: bez trenia súkna, gravitácia; po dopade odskok, slabý odskok = guľa dopadne
					b.h += b.vy * h;
					b.vy -= G * h;
					if (b.h <= 0) {
						b.h = 0;
						const hit = -b.vy;
						b.vy = hit * E_TABLE;
						b.v.x *= 0.92;
						b.v.z *= 0.92;
						if (b.vy < 0.25) {
							b.vy = 0;
						}
						this.events.push({ type: 'bounce', a: b.id, speed: hit });
					}
				} else {
					friction(b, h);
				}
				b.p.x += b.v.x * h;
				b.p.z += b.v.z * h;
			}
		}
		// Nárazy gúľ (0.69.3): všetky dotyky v kroku sa riešia naraz z rovnakých rýchlostí a opakujú sa, kým sa
		// niektoré gule ešte približujú (zhluk pri rozbíjaní). Výsledok tak nezávisí od poradia gúľ v zozname
		// a rozbitie je súmerné.
		this.collide(balls);
		// Mantinely a jamky
		for (const b of balls) {
			if (!b.on || !b.moving) {
				continue;
			}
			for (const pk of POCKETS) {
				const dx = b.p.x - pk.x;
				const dz = b.p.z - pk.z;
				if (dx * dx + dz * dz < pk.r * pk.r && (b.h || 0) < R * 0.5) {
					b.on = false;
					b.moving = false;
					b.potted = { x: pk.x, z: pk.z, vx: b.v.x, vz: b.v.z, t: this.time };
					b.h = 0; // 0.28.9: guľa vrátená na stôl (spot, biela do ruky) nesmie ostať visieť vo vzduchu
					b.vy = 0;
					this.events.push({ type: 'pot', a: b.id, pocket: POCKETS.indexOf(pk), speed: Math.hypot(b.v.x, b.v.z) });
					break;
				}
			}
			if (!b.on) {
				continue;
			}
			if ((b.h || 0) > H_CUSHION) {
				// letí nad mantinelmi; keď je za okrajom hracej plochy mimo jamky, vyletela zo stola
				const outX = Math.abs(b.p.x) > L / 2 + R * 0.5;
				const outZ = Math.abs(b.p.z) > W / 2 + R * 0.5;
				const nearPk = POCKETS.some((pk) => Math.hypot(b.p.x - pk.x, b.p.z - pk.z) < pk.r * 1.6);
				if ((outX || outZ) && !nearPk) {
					b.on = false;
					b.moving = false;
					b.potted = { x: b.p.x, z: b.p.z, vx: b.v.x, vz: b.v.z, t: this.time, off: true };
					b.h = 0; // 0.28.9: po vrátení na stôl leží na súkne (inak ostala visieť nad stolom)
					b.vy = 0;
					// pre pravidlá ako guľa v jamke (biela mimo stola = faul, biela do ruky), jamka -1
					this.events.push({ type: 'pot', a: b.id, pocket: -1, off: true, speed: Math.hypot(b.v.x, b.v.z) });
				}
				continue;
			}
			for (const c of CUSHIONS) {
				cushionHit(b, c, this.events);
			}
			// poistka: guľa, ktorá by aj tak unikla zo stola mimo jamky, sa vráti na okraj
			const lim = 0.2;
			if (Math.abs(b.p.x) > L / 2 + lim || Math.abs(b.p.z) > W / 2 + lim) {
				b.p.x = Math.max(-L / 2 + R, Math.min(L / 2 - R, b.p.x));
				b.p.z = Math.max(-W / 2 + R, Math.min(W / 2 - R, b.p.z));
				b.v.x = b.v.z = 0;
			}
		}
	}

	/** Nárazy gúľ: prekrytia sa rozostúpia a nárazy sa riešia súčasne (Jacobi), najviac 12 opakovaní za krok. */
	collide(balls) {
		const n = balls.length;
		const pairs = [];
		for (let i = 0; i < n; i++) {
			const a = balls[i];
			if (!a.on) {
				continue;
			}
			for (let j = i + 1; j < n; j++) {
				const b = balls[j];
				if (!b.on || (!a.moving && !b.moving)) {
					continue;
				}
				const dy = (a.h || 0) - (b.h || 0);
				if (dy * dy >= 4 * R * R) {
					continue; // guľa letí ponad
				}
				const nx = b.p.x - a.p.x;
				const nz = b.p.z - a.p.z;
				const d2 = nx * nx + nz * nz;
				const lim = 4 * R * R - dy * dy;
				if (d2 >= lim || d2 < 1e-12) {
					continue;
				}
				const d = Math.sqrt(d2);
				pairs.push({ a, b, ux: nx / d, uz: nz / d, over: (Math.sqrt(lim) - d) / 2 + 1e-7, hit: false });
			}
		}
		if (!pairs.length) {
			return;
		}
		// rozostúpiť (z polôh pred posunom, súčasne)
		for (const c of pairs) {
			c.a.p.x -= c.ux * c.over;
			c.a.p.z -= c.uz * c.over;
			c.b.p.x += c.ux * c.over;
			c.b.p.z += c.uz * c.over;
		}
		const dv = new Map();
		const acc = (o) => {
			let r = dv.get(o);
			if (!r) {
				r = { vx: 0, vz: 0, wx: 0, wy: 0, wz: 0 };
				dv.set(o, r);
			}
			return r;
		};
		for (let it = 0; it < 12; it++) {
			let any = false;
			dv.clear();
			for (const c of pairs) {
				const { a, b, ux, uz } = c;
				const rel = (a.v.x - b.v.x) * ux + (a.v.z - b.v.z) * uz;
				if (rel <= 1e-9) {
					continue;
				}
				any = true;
				const J = ((1 + E_BALL) / 2) * rel;
				const da = acc(a);
				const db = acc(b);
				da.vx -= J * ux;
				da.vz -= J * uz;
				db.vx += J * ux;
				db.vz += J * uz;
				ballFriction(a, b, ux, uz, J, da, db); // 0.69.0: throw a prenos falše
				if (!c.hit) {
					c.hit = true;
					a.ck = b.ck = 0;
					if (this.firstContact === null && (a.kind === 'white' || b.kind === 'white')) {
						this.firstContact = a.kind === 'white' ? b : a;
						const wb = a.kind === 'white' ? a : b;
						this.firstAt = { x: wb.p.x, z: wb.p.z }; // poloha bielej pri prvom zásahu (tutoriál: stop, falše)
					}
					this.events.push({ type: 'ball', a: a.id, b: b.id, speed: rel });
				}
			}
			if (!any) {
				break;
			}
			for (const [o, r] of dv) {
				o.v.x += r.vx;
				o.v.z += r.vz;
				o.w.x += r.wx;
				o.w.y += r.wy;
				o.w.z += r.wz;
				o.moving = true;
			}
		}
	}
}

/**
 * 0.69.0: trenie medzi guľami pri náraze. Povrchy sa v mieste dotyku šmýkajú (pri zásahu pod uhlom a pri falši),
 * trenie preto zasiahnutú guľu trochu hodí do strany (throw: pri reze k menšiemu uhlu, pri bočnej falši na
 * opačnú stranu) a prenesie na ňu časť rotácie (dostane opačnú falšu, ako ozubené kolesá). Trenie gúľ je pri
 * pomalom šmyku väčšie (Alciatore: μ = 0,01 + 0,108·e^(−1,088·v)), preto pomalé rezy hádžu viac ako rýchle.
 * Impulz je obmedzený μ × normálový impulz aj tým, koľko treba na zastavenie šmyku (rovnaké gule: |šmyk| / 7).
 */
function ballFriction(a, b, ux, uz, J, da, db) {
	// rýchlosť povrchu v bode dotyku: v + ω × r; pre a je r = R·u, pre b je r = −R·u (u je vodorovný)
	const sax = a.v.x + R * a.w.y * uz;
	const say = R * (a.w.z * ux - a.w.x * uz);
	const saz = a.v.z - R * a.w.y * ux;
	const sbx = b.v.x - R * b.w.y * uz;
	const sby = -R * (b.w.z * ux - b.w.x * uz);
	const sbz = b.v.z + R * b.w.y * ux;
	let gx = sax - sbx;
	const gy = say - sby;
	let gz = saz - sbz;
	const gn = gx * ux + gz * uz; // len dotyčnicová časť šmyku
	gx -= gn * ux;
	gz -= gn * uz;
	const g = Math.hypot(gx, gy, gz);
	if (g < 1e-6) {
		return;
	}
	const mu = 0.00995 + 0.108 * Math.exp(-1.088 * g);
	const jt = Math.min(mu * J, g / 7);
	const ex = gx / g;
	const ey = gy / g;
	const ez = gz / g;
	// pohyb: a sa brzdí v smere šmyku, b sa ťahá (zvislú zložku zachytí súkno)
	da.vx -= jt * ex;
	da.vz -= jt * ez;
	db.vx += jt * ex;
	db.vz += jt * ez;
	// rotácia: Δω = −(5·jt / (2R)) · (u × e), rovnako pre obe gule
	const k = (5 * jt) / (2 * R);
	const cx = -uz * ey;
	const cy = uz * ex - ux * ez;
	const cz = ux * ey;
	da.wx -= k * cx;
	da.wy -= k * cy;
	da.wz -= k * cz;
	db.wx -= k * cx;
	db.wy -= k * cy;
	db.wz -= k * cz;
}

/** Trenie súkna: kĺzanie mení rýchlosť aj rotáciu, kým sa guľa nezačne kotúľať; potom valivé trenie. */
function friction(b, h) {
	const v = b.v;
	const w = b.w;
	// rýchlosť bodu dotyku so súknom
	const ux = v.x + R * w.z;
	const uz = v.z - R * w.x;
	const u = Math.hypot(ux, uz);
	if (u > 1e-4) {
		const du = 3.5 * MU_SLIDE * G * h;
		if (u <= du) {
			// začne sa kotúľať: lineárna rýchlosť sa zmení o 2/7 rozdielu
			v.x -= (2 / 7) * ux;
			v.z -= (2 / 7) * uz;
			w.z = -v.x / R;
			w.x = v.z / R;
			b.ck = 0;
		} else {
			const ex = ux / u;
			const ez = uz / u;
			const a = MU_SLIDE * G * h;
			v.x -= a * ex;
			v.z -= a * ez;
			if (b.ck > 1) {
				// swerve, massé: zložka trenia kolmo na smer pohybu sa zosilní (oblúk), rýchlosť dopredu sa nemení
				const s = Math.hypot(v.x, v.z);
				if (s > 1e-3) {
					const nx = -v.z / s;
					const nz = v.x / s;
					const lat = (ex * nx + ez * nz) * a * (b.ck - 1);
					v.x -= lat * nx;
					v.z -= lat * nz;
				}
			}
			const alpha = ((5 * MU_SLIDE * G) / (2 * R)) * h;
			w.x += alpha * ez;
			w.z -= alpha * ex;
		}
	} else {
		const s = Math.hypot(v.x, v.z);
		// 0.69.3 vlas: proti vlasu (−x) väčší odpor, s vlasom menší
		const along = s > 1e-6 ? v.x / s : 0;
		const dec = MU_ROLL * (1 - NAP_ROLL * along) * G * h;
		if (s <= dec) {
			v.x = v.z = 0;
		} else {
			v.x -= (v.x / s) * dec;
			v.z -= (v.z / s) * dec;
			// vlas unáša pomalú guľu idúcu naprieč k čiernemu koncu a stáča bočnú falšu (s vlasom na stranu falše)
			const cross = Math.abs(v.z) / s;
			const slow = Math.max(0, 1 - s / 0.6);
			v.x += NAP_DRIFT * cross * slow * h;
			if (w.y) {
				const lat = NAP_SIDE * w.y * along * h; // kladná falša (pravá) s vlasom → doprava, proti vlasu doľava
				const rx = -v.z / s;
				const rz = v.x / s;
				v.x += lat * rx;
				v.z += lat * rz;
			}
		}
		w.z = -v.x / R;
		w.x = v.z / R;
	}
	// bočná falša ubúda rovnomerne (trecí moment plôšky dotyku so súknom)
	const sd = SPIN_DECAY * h;
	w.y = Math.abs(w.y) <= sd ? 0 : w.y - Math.sign(w.y) * sd;
	if (Math.hypot(v.x, v.z) < 0.004 && Math.hypot(ux, uz) < 0.004) {
		v.x = v.z = 0;
		w.x = w.y = w.z = 0;
		b.moving = false;
	}
}

/** Náraz gule do úsečky mantinelu. */
function cushionHit(b, c, events) {
	const ex = c.bx - c.ax;
	const ez = c.bz - c.az;
	const len2 = ex * ex + ez * ez;
	let t = ((b.p.x - c.ax) * ex + (b.p.z - c.az) * ez) / len2;
	t = Math.max(0, Math.min(1, t));
	const cx = c.ax + t * ex;
	const cz = c.az + t * ez;
	const dx = b.p.x - cx;
	const dz = b.p.z - cz;
	const d2 = dx * dx + dz * dz;
	if (d2 >= R * R || d2 < 1e-14) {
		return;
	}
	const d = Math.sqrt(d2);
	const nx = dx / d;
	const nz = dz / d;
	const vn = b.v.x * nx + b.v.z * nz;
	// vytlačiť guľu z mantinelu
	b.p.x += nx * (R - d + 1e-7);
	b.p.z += nz * (R - d + 1e-7);
	if (vn >= 0) {
		return;
	}
	// 0.69.3 odraz podľa modelu s nosom mantinelu nad stredom gule (Mathavan a kol.): nos je H_CUSHION nad súknom,
	// guľa sa ho dotkne nad stredom pod uhlom θ (sin θ = (H − R) / R). Náraz tlačí guľu do mantinelu aj dolu do
	// súkna; trenie o nos mantinelu a o súkno mení dotyčnicovú rýchlosť a rotáciu (bočná falša mení uhol odrazu,
	// horná a spodná rotácia sa čiastočne otočí). Pružnosť klesá so silou nárazu.
	const sn = (H_CUSHION - R) / R;
	const cs = Math.sqrt(1 - sn * sn);
	const vin = -vn;
	const e = Math.max(E_CUSHION_FAST, E_CUSHION_SLOW - 0.04 * vin);
	// normála nárazu N = cs·n − sn·ŷ (n do stola); impulz na jednotku hmotnosti P
	const P = (1 + e) * vin * cs;
	const tx = -nz;
	const tz = nx;
	const w = b.w;
	const v0x = b.v.x;
	const v0z = b.v.z;
	// bod dotyku s nosom r_c = −R·cs·n + R·sn·ŷ; rýchlosť povrchu v + ω × r_c
	const rcx = -R * cs * nx;
	const rcy = R * sn;
	const rcz = -R * cs * nz;
	let sx = v0x + (w.y * rcz - w.z * rcy);
	let sy = w.z * rcx - w.x * rcz;
	let sz = v0z + (w.x * rcy - w.y * rcx);
	// len zložka kolmá na N (šmyk po nose mantinelu)
	const Nx = cs * nx;
	const Ny = -sn;
	const Nz = cs * nz;
	const sN = sx * Nx + sy * Ny + sz * Nz;
	sx -= sN * Nx;
	sy -= sN * Ny;
	sz -= sN * Nz;
	const s1 = Math.hypot(sx, sy, sz);
	// trenie na súkne pod guľou: prítlak = zvislá časť P, šmyk bodu dotyku r_t = −R·ŷ
	const tsx = v0x + R * w.z;
	const tsz = v0z - R * w.x;
	const s2 = Math.hypot(tsx, tsz);
	let fx = 0;
	let fy = 0;
	let fz = 0;
	let gx = 0;
	let gz = 0;
	if (s1 > 1e-6) {
		const f = Math.min(MU_CUSHION * P, s1 / 3.5);
		fx = (-f * sx) / s1;
		fy = (-f * sy) / s1;
		fz = (-f * sz) / s1;
	}
	if (s2 > 1e-6) {
		const g = Math.min(MU_SLIDE * P * sn, s2 / 3.5);
		gx = (-g * tsx) / s2;
		gz = (-g * tsz) / s2;
	}
	// pohyb: normálový impulz (vodorovná časť) + trenie (vodorovné časti)
	b.v.x += P * Nx + fx + gx;
	b.v.z += P * Nz + fz + gz;
	// rotácia: Δω = (5 / (2R²)) · Σ r × F
	const kk = 5 / (2 * R * R);
	// r_c × f
	w.x += kk * (rcy * fz - rcz * fy);
	w.y += kk * (rcz * fx - rcx * fz);
	w.z += kk * (rcx * fy - rcy * fx);
	// r_t × g, r_t = (0, −R, 0)
	w.x += kk * (-R * gz);
	w.z += kk * (R * gx);
	// odraz nesmie ostať smerom do mantinelu
	const vn2 = b.v.x * nx + b.v.z * nz;
	if (vn2 < 0.02 * vin) {
		b.v.x += (0.02 * vin - vn2) * nx;
		b.v.z += (0.02 * vin - vn2) * nz;
	}
	b.ck = 0;
	b.moving = true;
	events.push({ type: 'cushion', a: b.id, speed: -vn });
}

/* ---------- Pomôcky na mierenie ---------- */

/**
 * Prvá guľa, ktorú biela trafí pri danom smere (alebo mantinel). Vráti { ball, t (vzdialenosť), ghost {x,z} }.
 */
export function aimTrace(balls, cue, dir) {
	const dx = Math.cos(dir);
	const dz = Math.sin(dir);
	let best = null;
	for (const b of balls) {
		if (!b.on || b === cue) {
			continue;
		}
		const ox = b.p.x - cue.p.x;
		const oz = b.p.z - cue.p.z;
		const proj = ox * dx + oz * dz;
		if (proj <= 0) {
			continue;
		}
		const perp2 = ox * ox + oz * oz - proj * proj;
		if (perp2 > 4 * R * R) {
			continue;
		}
		const t = proj - Math.sqrt(4 * R * R - perp2);
		if (t >= 0 && (!best || t < best.t)) {
			best = { ball: b, t };
		}
	}
	// mantinel (obdĺžnik hracej plochy)
	let tw = Infinity;
	if (dx > 1e-9) tw = Math.min(tw, (L / 2 - R - cue.p.x) / dx);
	if (dx < -1e-9) tw = Math.min(tw, (-L / 2 + R - cue.p.x) / dx);
	if (dz > 1e-9) tw = Math.min(tw, (W / 2 - R - cue.p.z) / dz);
	if (dz < -1e-9) tw = Math.min(tw, (-W / 2 + R - cue.p.z) / dz);
	if (!best || tw < best.t) {
		return { ball: null, t: tw, ghost: { x: cue.p.x + dx * tw, z: cue.p.z + dz * tw } };
	}
	return { ball: best.ball, t: best.t, ghost: { x: cue.p.x + dx * best.t, z: cue.p.z + dz * best.t } };
}

/** Je bod v D (biela sa po faule alebo na začiatku kladie do D)? */
export function inD(x, z) {
	if (x > BAULK_X + 1e-9) {
		return false;
	}
	const dx = x - BAULK_X;
	return dx * dx + z * z <= D_R * D_R + 1e-9;
}

/** Je miesto voľné (nedotýka sa inej gule ani mantinelu)? */
export function freeSpot(balls, x, z, except = null) {
	if (Math.abs(x) > L / 2 - R || Math.abs(z) > W / 2 - R) {
		return false;
	}
	return balls.every((b) => !b.on || b === except || (b.p.x - x) ** 2 + (b.p.z - z) ** 2 >= 4 * R * R * 1.0001);
}
