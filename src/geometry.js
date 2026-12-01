/*
 * My Snooker: geometria stola a gúľ (0.70.0). Je v hre aj na serveri: rozmery, jamky, spoty, rozostavenie,
 * kópia a obnovenie polôh, D a pomôcka na mierenie (len priamka, bez fyziky). Simulácia úderov je len na
 * serveri (physics.js), hra ju v sebe nemá.
 */

export const R = 0.02625; // polomer gule (priemer 52,5 mm)
export const L = 3.569; // dĺžka hracej plochy
export const W = 1.778; // šírka hracej plochy
export const BAULK_X = -L / 2 + 0.737; // čiara baulk
export const D_R = 0.292; // polomer D
// Skokový úder: tágo zasiahne bielu úplne dole (top ≤ JUMP_TOP) aspoň silou JUMP_POWER, biela vyletí nahor
export const JUMP_TOP = -0.85;
export const JUMP_POWER = 0.7;
/** Najvyšší uhol tága (massé) v stupňoch. */
export const ELEV_MAX = 80;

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

/* ---------- Jamky ---------- */

export const CG = 0.057; // medzera mantinelu pri rohovej jamke (od rohu po koniec mantinelu); turnajové, užšie jamky
export const MG = 0.048; // polovica medzery pri strednej jamke

/** Jamky: stred, polomer zachytenia (keď sa doň dostane stred gule, guľa padne). */
export const POCKETS = [
	{ x: -L / 2 - 0.012, z: -W / 2 - 0.012, r: 0.054, corner: true },
	{ x: -L / 2 - 0.012, z: W / 2 + 0.012, r: 0.054, corner: true },
	{ x: L / 2 + 0.012, z: -W / 2 - 0.012, r: 0.054, corner: true },
	{ x: L / 2 + 0.012, z: W / 2 + 0.012, r: 0.054, corner: true },
	{ x: 0, z: -W / 2 - 0.034, r: 0.052, corner: false },
	{ x: 0, z: W / 2 + 0.034, r: 0.052, corner: false },
];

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

/* ---------- Pomôcky na mierenie a kladenie bielej ---------- */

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

/**
 * 0.70.2: vráti farbu na jej spot (ak je obsadený, na najvyšší voľný spot alebo čo najbližšie za ním). Mení guľu b.
 * Používa ju hra aj server (rozhodca), aby farby ležali na rovnakom mieste.
 */
export function placeColour(balls, b) {
	const order = ['black', 'pink', 'blue', 'brown', 'green', 'yellow'];
	const tryAt = (x, z) => freeSpot(balls, x, z, b);
	let pos = null;
	const own = SPOTS[b.kind];
	if (tryAt(own.x, own.z)) {
		pos = own;
	} else {
		for (const k of order) {
			if (tryAt(SPOTS[k].x, SPOTS[k].z)) {
				pos = SPOTS[k];
				break;
			}
		}
	}
	if (!pos) {
		// za vlastným spotom smerom k hornému mantinelu
		for (let x = own.x; x < 1.78; x += 0.002) {
			if (tryAt(x, own.z)) {
				pos = { x, z: own.z };
				break;
			}
		}
	}
	pos = pos || own;
	b.p.x = pos.x;
	b.p.z = pos.z;
	b.on = true;
	b.potted = null;
	b.moving = false;
	b.v.x = b.v.z = 0;
	b.w.x = b.w.y = b.w.z = 0;
	return pos;
}
