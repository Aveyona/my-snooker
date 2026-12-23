/*
 * My Snooker: rozhodca (0.70.2). Beží LEN na serveri (kópia v server/snkverify/game, do hry sa nebalí).
 * Po údere vyhodnotí pravidlá: body, faul a jeho dôvod, foul and a miss, farby na spoty, biela do ruky, voľná
 * guľa, koniec framu a zápasu na viac framov, hlásenia rozhodcu (snookery, frame ball, rozhodujúci náskok)
 * a pre úspechy, či bol strelec pred úderom zasnookrovaný a či po úderi zostal súper zasnookrovaný.
 * Hra výsledok len zobrazí (match.js).
 */
import { evaluate, snookered, remaining, fullBall, newFrame, VALUE } from './rules.js';
import { R, placeColour, snapshot } from './geometry.js';
import { setLang, _t, _pts } from './i18n.js';

/** Gule na rade (red, colour = všetky farby, jedna farba); bez pravidiel všetky okrem bielej. */
function targetsOf(balls, on) {
	return balls.filter((b) => b.on && b.kind !== 'white' && (!on || on === 'any' ? true : on === 'red' ? b.kind === 'red' : on === 'colour' ? b.kind !== 'red' : b.kind === on));
}

/** Je biela zasnookrovaná na gule na rade? balls = { kind, on, p: { x, z } }. */
function isSnookered(balls, on) {
	const cue = balls.find((b) => b.kind === 'white');
	const t = targetsOf(balls, on);
	if (!cue || !cue.on || !t.length) {
		return false;
	}
	return snookered(cue.p, t.map((b) => b.p), balls.filter((b) => b.on && b !== cue).map((b) => b.p), R);
}

/** Mal strelec pred úderom voľnú cestu na plný zásah gule na rade? before = snapshot (x, z, on, kind). */
function fullBefore(before, rules) {
	if (!before || !rules) {
		return false;
	}
	const cue = before.find((b) => b.kind === 'white' && b.on);
	if (!cue) {
		return false;
	}
	const on = rules.on;
	const ok = (k) => (on === 'red' ? k === 'red' : on === 'colour' ? k !== 'red' && k !== 'white' : k === on);
	const targets = before.filter((b) => b.on && ok(b.kind));
	const others = before.filter((b) => b.on && b !== cue);
	return fullBall(cue, targets, others, R);
}

/**
 * 0.70.6 liga: keď hráčovi skončí nájazd (na rade je súper) a súper by potreboval viac ako 7 trestných bodov
 * (rozdiel skóre je o viac ako 7 väčší než body na stole, nestačil by mu ani jeden snooker), frame končí
 * a vyhráva hráč, ktorý dohral. me = hráč, ktorému skončil ťah. Mení res (state, msg). Vráti true, ak frame skončil.
 */
function leagueDecided(res, me, reds) {
	const st = res.state;
	if (st.over || res.tie || st.turn === me || st.fminus) {
		return false; // 0.84.3 (Robo): vianočný turnaj (fminus) sa hrá do konca framu, aj keď súper potrebuje veľa snookerov
	}
	const opp = st.turn;
	const rem = remaining(st, reds);
	if (st.scores[me] - st.scores[opp] - rem <= 7) {
		return false;
	}
	st.over = true;
	st.on = 'done';
	st.winner = me;
	delete st.choice;
	delete st.miss;
	delete st.mf;
	res.decided = true;
	res.msg += ' ' + _t('Súper by potreboval viac ako 7 trestných bodov (viac snookerov), frame končí.');
	return true;
}

/** Zápas na viac framov: nový frame ({ rules, frames }), keď frame skončil a víťaz ešte nemá dosť framov. */
function frameEnd(rules, f) {
	if (!f || !(f.of > 1) || !rules.over) {
		return null;
	}
	const won = [...f.won];
	won[rules.winner]++;
	if (won[rules.winner] >= Math.ceil(f.of / 2)) {
		return null;
	}
	const n = f.n + 1;
	const first = f.first | 0; // kto rozbíjal 1. frame (po žrebe), ďalšie striedavo
	const nr = newFrame(n % 2 === 1 ? first : 1 - first);
	nr.scores = [0, 0];
	return { rules: nr, frames: { ...f, won, n } };
}

/** Tréning v partii (Rooms): body za spadnuté gule, bez faulov. */
function judgeTraining(rules, me, balls, pots, reds) {
	const white = pots.includes('white');
	let points = 0;
	for (const k of pots) {
		if (k !== 'white') {
			points += VALUE[k] || 0;
		}
	}
	const respot = reds > 0 ? pots.filter((k) => k !== 'white' && k !== 'red') : [];
	const scores = [...rules.scores];
	scores[me] += points;
	const keep = points > 0 && !white;
	const left = balls.filter((b) => b.kind !== 'white' && b.on).length + respot.length;
	const over = left === 0;
	const state = { ...rules, scores, on: 'any', brk: keep ? rules.brk + points : 0, turn: keep || over ? me : 1 - me, over, winner: over ? (scores[1] > scores[0] ? 1 : 0) : null };
	const msg = (points ? _pts(points) + '.' : _t('Nič nespadlo.')) + (white ? _t(' Biela spadla, súper ju položí do D.') : '');
	return { state, points, foul: false, penalty: 0, respot, inHand: white, msg };
}

/**
 * Vyhodnotenie úderu. ctx = { k: 'solo' | 'match' | 'mt' (tréning v partii), rules, me, frames, lg (jazyk) },
 * info = { balls (po údere, pred vrátením farieb; mení sa), pots (druhy v poradí pádu), first (druh alebo null),
 * before (snapshot pred úderom) }. Vráti { res, sp: [[id, x, z]] farby na spotoch, free, fr, x: hlásenia, s0, s1 }.
 */
export function judge(ctx, info) {
	setLang(ctx && ctx.lg);
	const rules = ctx.rules;
	const balls = info.balls;
	const pots = info.pots;
	const reds = balls.filter((b) => b.kind === 'red' && b.on).length;
	const me = ctx.me | 0;
	const beforeBalls = (info.before || []).map((b) => ({ kind: b.kind, on: b.on, p: { x: b.x, z: b.z } }));
	const s0 = ctx.k !== 'mt' ? isSnookered(beforeBalls, rules && rules.on) : false;
	let res;
	if (ctx.k === 'mt') {
		res = judgeTraining(rules, me, balls, pots, reds);
	} else if (ctx.k === 'solo') {
		res = evaluate(rules, { first: info.first, pots, reds, noMiss: true }); // hra o skóre: bez miss
	} else {
		res = evaluate(rules, { first: info.first, pots, reds, full: fullBefore(info.before, rules) });
	}
	if (ctx.k === 'match' && ctx.league) {
		leagueDecided(res, me, reds);
	}
	const sp = [];
	for (const k of res.respot) {
		const b = balls.find((x) => x.kind === k);
		if (b) {
			placeColour(balls, b);
			sp.push([b.id, b.p.x, b.p.z]);
		}
	}
	const cue = balls.find((b) => b.kind === 'white');
	if (res.inHand && cue) {
		cue.on = false;
	}
	let free = false;
	if (ctx.k === 'match' && res.foul && !res.inHand && !res.state.over && cue && cue.on) {
		free = isSnookered(balls, res.state.on);
	}
	const fr = ctx.k === 'match' || ctx.k === 'mt' ? frameEnd(res.state, ctx.frames) : null;
	const x = {};
	if (ctx.k === 'match' && !fr && !res.state.over && !res.tie) {
		const t = res.state.turn;
		const rem = remaining(res.state, reds);
		const diff = res.state.scores[t] - res.state.scores[1 - t];
		const on = res.state.on;
		const v = on === 'red' ? 1 : on === 'colour' ? 7 : VALUE[on] || 0;
		const rem2 = on === 'red' ? rem - 1 : on === 'colour' ? rem - 7 : rem - v;
		if (diff + rem < 0) {
			x.snk = t; // ani všetky body na stole nestačia: potrebuje snookery
		} else if (v && diff <= rem && diff + v > rem2) {
			x.fb = t; // ďalšia guľa rozhodne frame
		}
		if (!res.foul && res.points > 0) {
			const o = 1 - me;
			const redsPrev = reds + pots.filter((k) => k === 'red').length;
			const need = (st0, r) => st0.scores[o] - st0.scores[me] + remaining(st0, r) < 0;
			if (need(res.state, reds) && !need(rules, redsPrev)) {
				x.won = me; // strelec práve dosiahol rozhodujúci náskok
			}
		}
	}
	// po údere: zostal súper zasnookrovaný (úspech „snooker“)
	const s1 = ctx.k === 'match' && !res.state.over ? isSnookered(balls, res.state.on) : false;
	return { res, sp, free, fr, x, s0, s1 };
}

/** Faul za čas: hráč na rade neudrel včas (ako keby biela netrafila nič, bez miss). */
export function timeFoul(ctx, reds) {
	setLang(ctx && ctx.lg);
	const res = evaluate({ ...ctx.rules, free: false }, { first: null, pots: [], reds, noMiss: true });
	if (ctx.league) {
		leagueDecided(res, ctx.rules.turn, reds);
	}
	return res;
}

export { snapshot };
