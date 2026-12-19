/*
 * My Snooker: mechanika úderu (0.70.1). Beží LEN na serveri (kópia v server/snkverify/game, do hry sa nebalí).
 * Z toho, čo hráč urobil (smer mierenia, sila ťahu, bod na bielej, uhol tága) a z výbavy (tágo, špica, krieda,
 * voda, predĺženie, natiahnutie) vypočíta skutočný úder: silu, falšu, odklon bielej (squirt), nepresnosť
 * opotrebovanej špice a predĺženia, šmyk tága, massé a skok.
 */
import { JUMP_TOP, JUMP_POWER } from './geometry.js';

const TIP_KINDS = { soft: { spin: 1.1, power: 0.97 }, medium: { spin: 1, power: 1 }, hard: { spin: 0.9, power: 1.03 } };
const CHALK_SPIN = 0.6; // bez kriedy má miesto úderu 60 % účinku (s kriedou naplno)
const SQUIRT = 0.012; // predvolený odklon bielej pri bočnej falši (rad na jednotku falše)

/** Nepresnosť opotrebovanej špice (stupne): od 80 % opotrebenia, mäkká menej, tvrdá viac, hrubšia špica viac. */
function tipInaccuracy(wear, kind, tipd) {
	let d = 0;
	if (wear > 0.95) {
		d = 0.6 + ((Math.min(1, wear) - 0.95) / 0.05) * 1.9;
	} else if (wear > 0.8) {
		d = ((wear - 0.8) / 0.15) * 0.6;
	}
	const k = kind === 'soft' ? 0.8 : kind === 'hard' ? 1.2 : 1;
	return d * k * (1 + 2 * (tipd || 0));
}

/** Nepresnosť od predĺženia tága (stupne). 0.72.1: zrušená (predĺženie je presné). */
function extInaccuracy() {
	return 0;
}

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * m = { dir, raw (sila ťahu 0..1), s, tp (bod na bielej -1..1), elev (°), chalk (0/1), water (0/1),
 * stretch (° natiahnutia), ext (m), cue: { power, grip, squirt, miscueK, tipd }, tip: { kind, wear } }.
 * rnd = náhoda 0..1 (server). Vráti { dir, power, side, top, elev, miscue, jump, masse } alebo null pri chybe.
 */
export function stroke(m, rnd = Math.random) {
	if (!m || !num(m.dir) || !num(m.raw) || !num(m.s) || !num(m.tp) || !num(m.elev)) {
		return null;
	}
	const cue = m.cue || {};
	const tip = m.tip || {};
	const raw = clamp(m.raw, 0, 1);
	const spot = { side: clamp(m.s, -1, 1), top: clamp(m.tp, -1, 1) };
	const elev = clamp(Math.round(m.elev * 10) / 10, 0, 80);
	const chalk = !!m.chalk;
	const water = !!m.water;
	const stretchDeg = num(m.stretch) ? clamp(m.stretch, 0, 10) : 0;
	const ext = num(m.ext) ? clamp(m.ext, 0, 0.5) : 0;
	const cPower = num(cue.power) ? clamp(cue.power, 0.5, 1.5) : 1;
	const cGrip = num(cue.grip) ? clamp(cue.grip, 0.3, 1.5) : 1;
	const sq = num(cue.squirt) ? clamp(cue.squirt, 0, 0.05) : SQUIRT;
	const miscueK = num(cue.miscueK) ? clamp(cue.miscueK, 0.3, 3) : 1;
	const tipd = num(cue.tipd) ? clamp(cue.tipd, -0.5, 0.5) : 0;
	const wear = num(tip.wear) ? clamp(tip.wear, 0, 1.2) : 0;
	const TK = TIP_KINDS[tip.kind] || TIP_KINDS.medium;
	const wearK = wear < 0.7 ? 1 : 1 - Math.min(1, (wear - 0.7) / 0.3) * 0.5;
	let dir = m.dir;
	let noise = 0; // náhodné odchýlky (nepresnosť, šmyk) – oprava mierenia (server) ich nevyrovnáva
	let power = Math.min(1, raw * cPower * TK.power);
	// krieda a napitá voda (s kriedou 3x, bez kriedy 4x, spolu stále slabšie ako s kriedou)
	const wk = water ? (chalk ? 3 : 4) : 1;
	const k = cGrip * (chalk ? 1 : CHALK_SPIN) * TK.spin * wearK * wk;
	let side = stretchDeg ? 0 : spot.side * k; // natiahnutý úder: bez falše, len stredom
	let top = stretchDeg ? 0 : spot.top * k;
	const spun = Math.hypot(spot.side, spot.top) > 0.25;
	// šmyk opotrebovanej špice
	const missChance = (wear >= 1 ? 0.3 : wear >= 0.9 ? 0.1 : 0) * miscueK;
	let miscue = false;
	if (missChance && spun && rnd() < missChance) {
		miscue = true;
		power *= 0.35;
		noise += (rnd() - 0.5) * 0.12;
		side = 0;
		top = 0;
	}
	// odklon bielej pri bočnej falši (squirt)
	if (!miscue && side) {
		dir -= side * sq;
	}
	// nepresnosť opotrebovanej špice (0.72.1: natiahnutý úder a predĺženie už nepresnosť nepridávajú,
	// natiahnutý úder ide len stredom bielej)
	const inacc = tipInaccuracy(wear, tip.kind, tipd) * (0.75 + 0.5 * power);
	const extDeg = extInaccuracy(ext) * (0.75 + 0.5 * power);
	if (inacc > 0) {
		noise += ((rnd() * 2 - 1) * inacc * Math.PI) / 180;
	}
	if (extDeg > 0) {
		const r = (rnd() + rnd() + rnd()) / 1.5 - 1;
		noise += (r * extDeg * Math.PI) / 180;
	}
	// massé (od 45°): bez kriedy častý šmyk, od 30° väčší rozptyl
	const masse = elev >= 45;
	if (!miscue && masse && !chalk && spun && rnd() < 0.35) {
		miscue = true;
		power *= 0.35;
		noise += (rnd() - 0.5) * 0.12;
		side = 0;
		top = 0;
	}
	if (!miscue && elev >= 30) {
		noise += ((rnd() * 2 - 1) * ((elev - 30) / 50) * 0.75 * Math.PI) / 180; // 0.72.1: polovičný rozptyl (najviac ±0,75°)
	}
	// skok: rozhoduje bod na bielej a sila ťahu (fyzika ho pozná podľa top pod JUMP_TOP)
	let jump = false;
	if (!miscue && !stretchDeg && spot.top <= JUMP_TOP && raw >= JUMP_POWER) {
		top = water ? -1.5 : chalk ? -1.2 : -1;
		jump = true;
	} else if (top <= JUMP_TOP) {
		top = JUMP_TOP + 0.01;
	}
	// m = násobok sily (tágo × špica) a šmyk pre kontrolu sily ťahu na serveri
	// dir = výsledný smer; aim = smer bez náhody (oprava mierenia ho doladí), noise = náhodná časť
	return { dir: dir + noise, aim: dir, noise, power, side, top, elev, miscue: miscue ? 1 : 0, jump: jump ? 1 : 0, masse: masse && !miscue ? 1 : 0, m: Math.round(cPower * TK.power * 1e6) / 1e6 };
}
