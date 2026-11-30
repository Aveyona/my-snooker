/*
 * My Snooker: pravidlá snookeru pre dvoch hráčov (etapa 2 a 4). Čistá logika bez kreslenia, testuje sa v Node.
 *
 * Stav framu: { scores: [a, b], turn: 0|1, on: 'red'|'colour'|'yellow'..'black', brk: séria, over, winner }
 * Výsledok úderu: { first: druh prvej trafenej gule alebo null, pots: [druhy spadnutých gúľ], reds: počet
 * červených na stole po údere }. Vyhodnotenie vráti nový stav, body, faul, ktoré farby vrátiť na spoty,
 * či má ďalší hráč bielu do ruky a správu pre hráčov.
 */
import { _t, _pts } from './i18n.js';

export const VALUE = { red: 1, yellow: 2, green: 3, brown: 4, blue: 5, pink: 6, black: 7 };
export const SEQUENCE = ['yellow', 'green', 'brown', 'blue', 'pink', 'black'];
const NAME = { red: _t('červená'), yellow: _t('žltá'), green: _t('zelená'), brown: _t('hnedá'), blue: _t('modrá'), pink: _t('ružová'), black: _t('čierna'), white: _t('biela'), colour: _t('farba') };

export function newFrame(turn = 0) {
	return { scores: [0, 0], turn, on: 'red', brk: 0, over: false, winner: null };
}

/** Text pre hráča: na akú guľu hrá (free = voľná guľa po súperovom faule). */
export function onLabel(on, free = false) {
	if (free && (on === 'red' || VALUE[on])) {
		return _t('voľná guľa (ľubovoľná farba) alebo {on}', { on: onLabel(on) });
	}
	if (on === 'red') {
		return _t('červená');
	}
	if (on === 'colour') {
		return _t('ľubovoľná farba');
	}
	if (on === 'done') {
		return _t('koniec framu');
	}
	if (on === 'any') {
		return _t('ľubovoľná guľa');
	}
	return NAME[on] || on;
}

/** Zostávajúce body na stole (pre informáciu na tabuli). */
export function remaining(state, reds) {
	if (state.on === 'red' || state.on === 'colour') {
		return reds * 8 + (state.on === 'colour' ? 7 : 0) + 27;
	}
	const i = SEQUENCE.indexOf(state.on);
	return i < 0 ? 0 : SEQUENCE.slice(i).reduce((s, k) => s + VALUE[k], 0);
}

/**
 * Je hráč po faule zasnookrovaný? Zasnookrovaný je, keď z miesta bielej nemôže priamo trafiť oba krajné okraje
 * žiadnej gule na rade (iná guľa stojí v ceste). Body sú { x, z }, R polomer gule. Mantinely sa neberú do úvahy.
 */
export function snookered(cue, targets, others, R) {
	const blocked = (ax, az, bx, bz, skip) => {
		const dx = bx - ax;
		const dz = bz - az;
		const L2 = dx * dx + dz * dz || 1e-9;
		for (const o of others) {
			if (o === skip) {
				continue;
			}
			const t = Math.max(0, Math.min(1, ((o.x - ax) * dx + (o.z - az) * dz) / L2));
			const px = ax + dx * t - o.x;
			const pz = az + dz * t - o.z;
			if (px * px + pz * pz < (2 * R - 1e-4) ** 2) {
				return true; // biela by po ceste narazila do inej gule
			}
		}
		return false;
	};
	for (const t of targets) {
		const dx = t.x - cue.x;
		const dz = t.z - cue.z;
		const L = Math.hypot(dx, dz) || 1e-9;
		const nx = -dz / L;
		const nz = dx / L;
		const g = 2 * R - 0.0005; // biela sa len dotkne krajného okraja
		const left = !blocked(cue.x, cue.z, t.x + nx * g, t.z + nz * g, t);
		const right = !blocked(cue.x, cue.z, t.x - nx * g, t.z - nz * g, t);
		if (left && right) {
			return false;
		}
	}
	return targets.length > 0;
}

/**
 * Foul and a miss (0.68.0): mal hráč voľnú cestu na plný (stredový) zásah niektorej gule na rade? Cesta stredu bielej
 * k stredu gule nesmie prejsť popri inej guli bližšie ako 2R. Body sú { x, z }.
 */
export function fullBall(cue, targets, others, R) {
	for (const t of targets) {
		// stred bielej ide po priamke k stredu gule a zastaví sa pri dotyku (2R pred jej stredom)
		const L = Math.hypot(t.x - cue.x, t.z - cue.z) || 1e-9;
		const k = Math.max(0, L - 2 * R) / L;
		const dx = (t.x - cue.x) * k;
		const dz = (t.z - cue.z) * k;
		const L2 = dx * dx + dz * dz || 1e-9;
		let free = true;
		for (const o of others) {
			if (o === t) {
				continue;
			}
			const u = Math.max(0, Math.min(1, ((o.x - cue.x) * dx + (o.z - cue.z) * dz) / L2));
			const px = cue.x + dx * u - o.x;
			const pz = cue.z + dz * u - o.z;
			if (px * px + pz * pz < (2 * R - 1e-4) ** 2) {
				free = false;
				break;
			}
		}
		if (free) {
			return true;
		}
	}
	return false;
}

/**
 * Vyhodnotí úder. Nominovaná farba (keď sa hrá na farbu) je prvá trafená farba.
 * Voľná guľa (state.free): prvá trafená farba môže zastúpiť guľu na rade; potopená platí ako guľa na rade
 * a vráti sa na spot.
 */
export function evaluate(state, shot) {
	if (state.free && shot.first && shot.first !== 'white' && shot.first !== 'red' && shot.first !== state.on && (state.on === 'red' || VALUE[state.on])) {
		return evaluateFree(state, shot);
	}
	const s = { ...state, scores: [...state.scores], free: false };
	delete s.miss;
	const first = shot.first || null;
	const pots = shot.pots || [];
	const cuePotted = pots.includes('white');
	const balls = pots.filter((k) => k !== 'white');
	const reds = shot.reds;
	const me = s.turn;
	let foul = '';
	let points = 0;
	let penalty = 4;
	const respot = [];
	const hit = first && first !== 'white' ? first : null;
	let missed = false; // netrafil povolenú guľu (žiadnu alebo najprv inú): možný foul and a miss

	const raise = (k) => {
		if (k && VALUE[k]) {
			penalty = Math.max(penalty, VALUE[k]);
		}
	};

	if (s.on === 'red') {
		missed = hit !== 'red';
		if (!hit) {
			foul = _t('Biela netrafila žiadnu guľu.');
		} else if (hit !== 'red') {
			foul = _t('Prvá trafená guľa musí byť červená (trafená {b}).', { b: NAME[hit] });
			raise(hit);
		}
		for (const k of balls) {
			if (k !== 'red') {
				respot.push(k);
				raise(k);
				foul = foul || _t('Spadla {b}, hralo sa na červenú.', { b: NAME[k] });
			}
		}
		if (!foul && !cuePotted) {
			points = balls.filter((k) => k === 'red').length;
		}
	} else if (s.on === 'colour') {
		// Domáce pravidlo (0.26.0): na farbu stačí, aby biela najprv trafila ľubovoľnú farbu; nominovaná je farba,
		// ktorá spadne (aj keď ju potopí iná farba). Spadnú dve farby alebo červená: faul ako doteraz.
		const potCols = balls.filter((k) => k !== 'red');
		const nom = hit && hit !== 'red' ? (potCols.length === 1 ? potCols[0] : hit) : null;
		missed = !hit || hit === 'red';
		if (!hit) {
			foul = _t('Biela netrafila žiadnu guľu.');
		} else if (!nom) {
			foul = _t('Po červenej treba trafiť farbu (trafená červená).');
		}
		raise(nom);
		for (const k of balls) {
			if (k !== 'red') {
				respot.push(k);
			}
			if (k !== nom) {
				raise(k === 'red' ? null : k);
				foul = foul || _t('Spadla {b}, nominovaná bola {n}.', { b: NAME[k], n: NAME[nom] });
			}
		}
		if (!foul && !cuePotted && balls.includes(nom)) {
			points = VALUE[nom];
		}
	} else {
		const on = s.on;
		raise(on);
		missed = hit !== on;
		if (!hit) {
			foul = _t('Biela netrafila žiadnu guľu.');
		} else if (hit !== on) {
			foul = _t('Prvá trafená guľa musí byť {on} (trafená {b}).', { on: NAME[on], b: NAME[hit] });
			raise(hit);
		}
		for (const k of balls) {
			raise(k);
			if (k !== on) {
				foul = foul || `Spadla ${NAME[k]}, hralo sa na ${NAME[on]}.`;
			}
		}
		if (!foul && !cuePotted && balls.includes(on)) {
			points = VALUE[on];
		}
		// guľa na rade ostáva dole iba pri správnom potopení, ostatné farby idú späť na spoty
		for (const k of balls) {
			if (k !== 'red' && !(k === on && points > 0)) {
				respot.push(k);
			}
		}
	}
	if (cuePotted && !foul) {
		foul = 'Biela spadla do jamky.';
	}

	let msg = '';
	if (foul) {
		s.scores[1 - me] += penalty;
		s.turn = 1 - me;
		s.brk = 0;
		msg = _t('Faul: {why} Súper dostáva {pts}.', { why: foul, pts: _pts(penalty) });
		if (s.on === 'red' || s.on === 'colour') {
			s.on = reds > 0 ? 'red' : 'yellow';
		}
	} else if (points > 0) {
		s.scores[me] += points;
		s.brk += points;
		if (s.on === 'red') {
			s.on = 'colour';
		} else if (s.on === 'colour') {
			s.on = reds > 0 ? 'red' : 'yellow';
		} else {
			const i = SEQUENCE.indexOf(s.on);
			s.on = i < SEQUENCE.length - 1 ? SEQUENCE[i + 1] : 'done';
		}
		msg = _t('+{p}, séria {b}.', { p: points, b: s.brk });
	} else {
		s.turn = 1 - me;
		s.brk = 0;
		if (s.on === 'red' || s.on === 'colour') {
			s.on = reds > 0 ? 'red' : 'yellow';
		}
		msg = _t('Bez bodov, na rade je súper.');
	}

	// koniec framu: potopená alebo faulom ukončená posledná čierna
	const blackLast = state.on === 'black';
	if (s.on === 'done' || (blackLast && foul)) {
		if (s.scores[0] === s.scores[1]) {
			// remíza: čierna sa vráti na spot, ďalší hráč s bielou v ruke
			s.on = 'black';
			s.turn = foul ? s.turn : 1 - me;
			if (!respot.includes('black')) {
				respot.push('black');
			}
			msg += _t(' Remíza, čierna sa vracia na spot.');
			delete s.mf;
			return { state: s, points, foul: !!foul, why: foul || '', penalty: foul ? penalty : 0, respot, inHand: true, msg, tie: true };
		}
		s.over = true;
		s.on = 'done';
		s.winner = s.scores[0] > s.scores[1] ? 0 : 1;
		const i = respot.indexOf('black');
		if (i >= 0) {
			respot.splice(i, 1);
		}
	}
	// 0.68.0 foul and a miss: netrafil povolenú guľu. Nevyhlasuje sa, keď niektorý hráč pred úderom alebo po ňom
	// potrebuje snookre, okrem prípadu, keď mal voľnú cestu na plný zásah (shot.full) – vtedy vždy.
	let miss = false;
	if (foul && missed && !s.over && !shot.noMiss) {
		const rb = remaining(state, reds + balls.filter((k) => k === 'red').length);
		const ra = remaining(s, reds);
		const need = Math.abs(state.scores[0] - state.scores[1]) > rb || Math.abs(s.scores[0] - s.scores[1]) > ra;
		miss = !!shot.full || !need;
	}
	if (miss) {
		s.miss = true;
		msg = _t('Faul a miss!') + ' ' + msg;
		if (shot.full) {
			// voľná cesta na plný zásah: po 2. miss varovanie, po 3. prehra framu (počíta sa, kým sa gule vracajú)
			const n = (state.mf && state.mf.p === me ? state.mf.n : 0) + 1;
			s.mf = { p: me, n };
			if (n >= 3) {
				s.over = true;
				s.on = 'done';
				s.winner = 1 - me;
				delete s.miss;
				delete s.mf;
				msg += ' ' + _t('Tretí miss pri voľnej ceste na plný zásah: frame vyhráva súper.');
				return { state: s, points, foul: true, why: foul, penalty, respot, inHand: cuePotted, msg, miss: true, missOut: true };
			}
			if (n === 2) {
				msg += ' ' + _t('Varovanie: ďalší miss pri voľnej ceste na plný zásah znamená prehru framu.');
			}
		} else {
			delete s.mf;
		}
	} else {
		delete s.mf;
	}
	return { state: s, points, foul: !!foul, why: foul || '', penalty: foul ? penalty : 0, respot, inHand: cuePotted, msg, miss };
}

/** Voľná guľa: prvá trafená farba (fb) zastupuje guľu na rade (červenú alebo farbu v poradí). */
function evaluateFree(state, shot) {
	const s = { ...state, scores: [...state.scores], free: false };
	delete s.miss; // voľnú guľu trafil: nie je to miss
	delete s.mf;
	const fb = shot.first;
	const pots = shot.pots || [];
	const cuePotted = pots.includes('white');
	const balls = pots.filter((k) => k !== 'white');
	const reds = shot.reds;
	const me = s.turn;
	const onRed = state.on === 'red';
	const worth = onRed ? 1 : VALUE[state.on]; // voľná guľa platí ako guľa na rade
	let foul = '';
	let penalty = Math.max(4, onRed ? 4 : VALUE[state.on], VALUE[fb] || 0);
	const respot = [];
	let points = 0;
	for (const k of balls) {
		if (k !== 'red') {
			respot.push(k); // voľná guľa aj iné farby sa vracajú na spot
		}
		const legal = k === fb || (onRed ? k === 'red' : k === state.on);
		if (!legal) {
			penalty = Math.max(penalty, VALUE[k] || 4);
			foul = foul || _t('Spadla {b}, voľná guľa bola {fb}.', { b: NAME[k], fb: NAME[fb] });
		}
	}
	if (!foul && !cuePotted && balls.length) {
		// voľná guľa a guľa na rade naraz: počíta sa len guľa na rade (pri červených každá červená)
		points = onRed ? Math.max(1, balls.filter((k) => k === 'red').length) : worth;
	}
	if (cuePotted && !foul) {
		foul = 'Biela spadla do jamky.';
	}
	let msg = '';
	if (foul) {
		s.scores[1 - me] += penalty;
		s.turn = 1 - me;
		s.brk = 0;
		s.on = onRed ? (reds > 0 ? 'red' : 'yellow') : state.on;
		msg = _t('Faul: {why} Súper dostáva {pts}.', { why: foul, pts: _pts(penalty) });
	} else if (points > 0) {
		s.scores[me] += points;
		s.brk += points;
		// po voľnej guli namiesto červenej sa hrá farba; namiesto farby v poradí ostáva tá istá farba na rade
		s.on = onRed ? 'colour' : state.on;
		msg = _t('Voľná guľa {fb} za {pts}, séria {b}.', { fb: NAME[fb], pts: _pts(points), b: s.brk });
	} else {
		s.turn = 1 - me;
		s.brk = 0;
		s.on = onRed ? (reds > 0 ? 'red' : 'yellow') : state.on;
		msg = _t('Bez bodov, na rade je súper.');
	}
	return { state: s, points, foul: !!foul, why: foul || '', penalty: foul ? penalty : 0, respot, inHand: cuePotted, msg };
}
