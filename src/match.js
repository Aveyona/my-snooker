/*
 * My Snooker: hra s režimom partie cez internet. V tréningu sa správa presne ako Training. V partii:
 * strieľa len hráč na rade, po údere vyhodnotí pravidlá (rules.js) a pošle stav stola na server;
 * súperov úder sa prehrá zo stavu pred úderom a potom sa zosúladí so stavom, ktorý poslal strelec.
 *
 * Stavy navyše: 'watch' (je na rade súper), 'wait' (súperov úder dobehol, čaká sa na jeho výsledok),
 * 'over' (koniec partie).
 */
import { takeShotData } from './integrity.js';
import { _t, _pts } from './i18n.js';
import { Training } from './training.js';
import { createRack, snapshot, restore, R } from './geometry.js';
import { evaluate, onLabel, newFrame, VALUE, snookered, remaining, fullBall } from './rules.js';

const SOLO_KEY = 'mySnookerSolo';

/** Pravidlá pred úderom bez voľby po faule (na vrátenie gúľ pred faul). */
function prevRules(r) {
	const o = { ...r, scores: [...r.scores] };
	delete o.choice;
	return o;
}

/** Id frame-u hry o skóre pre tep servera (0.40.3). */
function newFid() {
	let s = '';
	for (let i = 0; i < 16; i++) {
		s += 'abcdefghijklmnopqrstuvwxyz0123456789'[(Math.random() * 36) | 0];
	}
	return s;
}

export class Game extends Training {
	constructor() {
		super();
		this.match = null; // { id, me, seq, turn, rules, inHand, players, status }
		this.remote = false; // práve beží súperov úder
		this.onNet = null; // (typ, dáta) => odoslanie na server: 'shot', 'settle'
		// jeden hráč o najlepšie skóre: celý frame podľa pravidiel, rozhodujú body, pri rovnosti kratší čas
		this.solo = null; // { rules, time, shots, fouls, best, done }
		this.onSolo = null; // (výsledok) => uloženie skóre na server po skončení framu
	}

	/** Začne nový frame o najlepšie skóre, alebo pokračuje v rozohranom (uložený v prehliadači). */
	startSolo(fresh) {
		this.match = null;
		this.remote = false;
		this.history = [];
		let saved = null;
		if (!fresh) {
			try {
				saved = JSON.parse(window.localStorage.getItem(SOLO_KEY) || 'null');
			} catch (e) {
				saved = null;
			}
		}
		if (saved && saved.balls && saved.rules && !saved.done) {
			this.restoreBalls(saved.balls);
			// log = zápis úderov pre overenie serverom (0.11.0); frame rozohraný pred touto verziou ho nemá (null)
			this.solo = { rules: saved.rules, time: saved.time || 0, shots: saved.shots || 0, fouls: saved.fouls || 0, best: saved.best || 0, done: false, log: Array.isArray(saved.log) ? saved.log : null, fid: saved.fid || newFid(), bn: saved.fid ? saved.bn || 0 : 0 };
			this.message = _t('Pokračuješ v rozohranom frame.');
			if (saved.inHand) {
				this.startPlace();
				return;
			}
			this.state = 'aim';
		} else {
			const fresh2 = createRack();
			for (let i = 0; i < fresh2.length; i++) {
				Object.assign(this.balls[i], fresh2[i]);
			}
			this.solo = { rules: newFrame(0), time: 0, shots: 0, fouls: 0, best: 0, done: false, log: [], fid: newFid(), bn: 0 };
			this.message = _t('Nový frame: potop čo najviac bodov. Rozbíjaš z D.');
			this.saveSolo(true);
			this.startPlace();
			return;
		}
		this.aimAtNearest();
		this.emit('change');
	}

	/** Body vo frame: potopené gule mínus trestné body za fauly (najmenej 0). */
	get soloScore() {
		const r = this.solo && this.solo.rules;
		return r ? Math.max(0, r.scores[0] - r.scores[1]) : 0;
	}

	saveSolo(inHand) {
		if (!this.solo) {
			return;
		}
		try {
			if (this.solo.done) {
				window.localStorage.removeItem(SOLO_KEY);
				return;
			}
			const s = this.solo;
			window.localStorage.setItem(SOLO_KEY, JSON.stringify({ balls: snapshot(this.balls), rules: s.rules, time: Math.round(s.time), shots: s.shots, fouls: s.fouls, best: s.best, inHand: !!inHand, log: s.log, fid: s.fid, bn: s.bn || 0 }));
		} catch (e) {
			/* úložisko nemusí byť dostupné */
		}
	}

	/** Uloží len čas rozohraného framu (každých pár sekúnd a pri zatvorení stránky; stôl sa ukladá po údere). */
	saveSoloTime() {
		const so = this.solo;
		if (!so || so.done) {
			return;
		}
		try {
			const saved = JSON.parse(window.localStorage.getItem(SOLO_KEY) || 'null');
			if (saved && !saved.done) {
				saved.time = Math.round(so.time);
				window.localStorage.setItem(SOLO_KEY, JSON.stringify(saved));
			}
		} catch (e) {
			/* úložisko nemusí byť dostupné */
		}
	}

	/** Späť do tréningu (rozohraný frame ostáva uložený). */
	stopSolo() {
		if (this.solo) {
			this.saveSolo(this.state === 'place');
		}
		this.solo = null;
		super.reset();
	}

	settleSolo() {
		const so = this.solo;
		const pots = this.lastPots.map((b) => b.kind);
		const reds = this.balls.filter((b) => b.kind === 'red' && b.on).length;
		const fc = this.physics.firstContact;
		const res = evaluate(so.rules, { first: fc ? fc.kind : null, pots, reds, noMiss: true }); // hra o skóre: bez miss
		for (const k of res.respot) {
			const b = this.balls.find((x) => x.kind === k);
			if (b) {
				this.spotColour(b);
			}
		}
		const st = { ...res.state, turn: 0 };
		if (res.foul) {
			so.fouls++;
			st.brk = 0;
		}
		// hráč je stále na rade (súper nie je); trestné body sa odpočítajú zo skóre
		so.rules = st;
		so.shots++;
		so.best = Math.max(so.best, st.brk);
		const sc = this.soloScore;
		if (st.over || st.on === 'done') {
			so.done = true;
			so.rules.over = true;
			this.state = 'over';
			this.message = _t('Frame je dohraný: {pts} za {t}, najvyššia séria {b}.', { pts: _pts(sc), t: fmtTime(so.time), b: so.best });
			this.saveSolo(false);
			this.emit('settle', { pots: this.lastPots, points: res.points });
			this.emit('change');
			if (this.onSolo) {
				this.onSolo({ points: sc, seconds: Math.round(so.time), shots: so.shots, fouls: so.fouls, brk: so.best, log: so.log, fid: so.fid });
			}
			return;
		}
		this.message = res.points > 0 ? _t('+{p}, séria {b}.', { p: res.points, b: st.brk }) : _t('Bez bodov, séria sa skončila.');
		if (res.foul) {
			this.message = _t('Faul: {why} Mínus {pts}.', { why: res.why, pts: _pts(res.penalty) });
		}
		this.emit('settle', { pots: this.lastPots, points: res.points });
		if (res.inHand) {
			this.saveSolo(true);
			this.startPlace();
			return;
		}
		this.state = 'aim';
		this.saveSolo(false);
		this.emit('change');
	}

	get online() {
		return !!this.match;
	}

	get myTurn() {
		const m = this.match;
		return !m || (m.turn === m.me && !m.rules.over);
	}

	canShoot() {
		return !this.spectating && super.canShoot() && (!this.match || (this.myTurn && !this.remote && this.match.status === 'active' && !(this.match.pre && !this.match.pre.done))); // 0.44.0: počas žrebu sa nestrieľa
	}

	/** Spustí partiu zo stavu zo servera (nová partia aj pokračovanie po výpadku). */
	startMatch(info) {
		if (this.solo) {
			this.stopSolo();
		}
		this.match = { id: info.id, me: info.me, seq: -1, turn: 0, rules: null, inHand: false, players: info.players, status: info.status, league: !!info.league, tier: info.tier | 0, clock: info.clock | 0, training: !!info.training, best: [0, 0] };
		this.history = [];
		this.remote = false;
		this.applyState(info.state, info.seq);
	}

	endMatch() {
		this.match = null;
		this.solo = null;
		this.remote = false;
		this.reset();
	}

	/** Prevezme stav stola a skóre (po každom údere alebo pri pripojení). */
	applyState(st, seq) {
		const m = this.match;
		if (!st) {
			return;
		}
		if (st.balls) {
			this.restoreBalls(st.balls);
		} else {
			const fresh = createRack();
			for (let i = 0; i < fresh.length; i++) {
				Object.assign(this.balls[i], fresh[i]);
			}
		}
		for (const b of this.balls) {
			b.moving = false;
		}
		if (m.seq !== seq) {
			m.turnAt = Date.now(); // začiatok ťahu (časomiera ligového zápasu)
		}
		const fresh = m.seq >= 0 && seq > m.seq; // seq −1 = práve začatý alebo obnovený zápas: staré hlásenie sa neopakuje
		m.seq = seq;
		m.call = st.call ? { ...st.call, seq } : null; // posledné hlásenie (pre divákov v stave zápasu)
		if (fresh && st.call) {
			this.emit('call', st.call); // nové hlásenie rozhodcu (nie pri obnovení starého stavu)
		}
		m.rules = { ...st.rules, scores: [...st.rules.scores] };
		m.turn = m.rules.turn;
		m.inHand = !!st.inHand;
		m.best = Array.isArray(st.best) ? [...st.best] : [0, 0];
		m.frames = st.frames && st.frames.of > 1 ? { of: st.frames.of | 0, won: [st.frames.won[0] | 0, st.frames.won[1] | 0], n: st.frames.n | 0 || 1, first: st.frames.first | 0 } : null; // zápas na viac framov (first = kto rozbíjal 1. frame, 0.44.0 žreb)
		m.last = st.last || null; // posledný úder (pre divákov na štadióne)
		m.prev = st.prev || null; // stav pred faulom (na vrátenie gúľ, keď súper pošle faulujúceho hrať znova)
		this.remote = false;
		this.message = st.msg || '';
		if (m.rules.over) {
			this.state = 'over';
		} else if (m.turn === m.me) {
			if (m.inHand) {
				this.startPlace();
				return;
			}
			this.state = 'aim';
			this.aimAtNearest();
		} else {
			if (m.inHand) {
				this.startPlace(); // biela v D, súper ju posúva (vidno to cez jeho mierenie)
			}
			this.state = 'watch';
		}
		this.emit('change');
	}

	shoot(power, side = 0, top = 0, elev = 0, mech = null) {
		if (!this.canShoot()) {
			return false;
		}
		// kontrola férovej hry (0.36.0, 0.40.0): ruka, prekryv, mierenie, surový ťah; úder zavolaný priamo z kódu ich nemá
		this._tm = takeShotData();
		if (!super.shoot(power, side, top, elev, mech)) {
			return false;
		}
		if (this.match) {
			this.match.turnAt = 0; // časomiera sa po údere zastaví (znova beží až pri ďalšom ťahu)
		}
		return true;
	}

	/** 0.70.1: úder je známy (pri vzdialenej fyzike až po odpovedi servera): záznam, sieť. */
	committed(k, before, cx, cz) {
		const tm = this._tm;
		this._tm = null;
		// hra o skóre: vstupy úderu a polohy gúľ pred ním (server frame prehrá a overí výsledok)
		const e = k.e > 0 ? k.e : 0;
		const rec = this.solo && !this.match && Array.isArray(this.solo.log) ? { s: e > 0 ? [k.dir, k.power, k.side, k.top, cx, cz, e] : [k.dir, k.power, k.side, k.top, cx, cz], b: before.map((b) => [b.x, b.z, b.on ? 1 : 0]) } : null;
		if (tm && k.m) {
			tm.m = k.m; // násobok sily a šmyk podľa servera (kontrola sily ťahu)
			tm.q = k.miscue ? 1 : 0;
		}
		if (tm && rec) {
			rec.t = tm;
		}
		super.committed(k, before, cx, cz);
		const shot = this.lastShot;
		if (tm) {
			shot.tm = tm;
		}
		if (k.miscue !== undefined && Math.hypot(k.side, k.top) > 1.6) {
			shot.w = 1; // napitá voda: silnejšia falša (overovač ju pripustí)
		}
		if (rec) {
			this.solo.log.push(rec);
			if (this.onBeat) {
				this.onBeat(); // tep hry o skóre (0.40.3)
			}
		}
		if (this.match && this.onNet) {
			this.onNet('shot', { seq: this.match.seq + 1, shot });
		}
	}

	/**
	 * Súperov úder: z posledného stavu, biela na mieste, odkiaľ strieľal. own = môj vlastný úder po obnovení
	 * stránky (výsledok sa po dobehnutí znova vyhodnotí a odošle).
	 */
	playRemote(shot, own = false) {
		const c = this.cue;
		c.on = true;
		c.potted = null;
		c.p.x = shot.cx;
		c.p.z = shot.cz;
		this.dir = shot.dir;
		this.lastPots = [];
		this.physics.start(c, shot.dir, shot.power, shot.side, shot.top, shot.e || 0);
		this.remote = !own;
		if (this.match) {
			this.match.turnAt = 0; // súper vystrelil: časomiera sa zastaví
		}
		this.state = 'moving';
		this.message = '';
		this.emit('shot', { power: shot.power, shot, remote: !own });
	}

	/** Sledovanie cudzej partie (Pozerať hru): uloží moju rozohranú hru, divák sa len pozerá. info = { type, id, title, kind } */
	spectateBegin(info) {
		this._saved = { snap: snapshot(this.balls), state: this.state === 'moving' ? 'aim' : this.state, solo: this.solo };
		this.solo = null;
		this.spectating = info;
		this.state = 'watch';
		this.message = '';
		this.emit('change');
	}

	spectateEnd() {
		const s = this._saved;
		this.spectating = null;
		if (s) {
			this.restoreBalls(s.snap);
			for (const b of this.balls) {
				b.moving = false;
			}
			this.solo = s.solo;
			this.state = s.state === 'watch' ? 'aim' : s.state;
		}
		this._saved = null;
		this.message = '';
		this.emit('change');
	}

	/** Divák: stav stola (null = nové rozostavenie). */
	spectateSet(snap) {
		if (snap) {
			this.restoreBalls(snap);
		} else {
			const fresh = createRack();
			for (let i = 0; i < fresh.length; i++) {
				Object.assign(this.balls[i], fresh[i]);
			}
		}
		for (const b of this.balls) {
			b.moving = false;
		}
		this.state = 'watch';
		this.emit('change');
	}

	settle() {
		if (this.spectating) {
			this.state = 'watch'; // divák: výsledok úderu príde zo servera
			this.emit('change');
			return;
		}
		if (this.solo && !this.match) {
			this.settleSolo();
			return;
		}
		if (!this.match) {
			super.settle();
			return;
		}
		if (this.remote) {
			// výsledok súperovho úderu príde zo servera
			this.remote = false;
			this.state = 'wait';
			this.emit('change');
			return;
		}
		const m = this.match;
		const pots = this.lastPots.map((b) => b.kind);
		const reds = this.balls.filter((b) => b.kind === 'red' && b.on).length;
		const fc = this.physics.firstContact;
		const before = this.history.length ? this.history[this.history.length - 1].snap : null;
		const res = m.training ? this.judgeTraining(m, pots, reds) : evaluate(m.rules, { first: fc ? fc.kind : null, pots, reds, full: this.fullBefore(before, m.rules) });
		for (const k of res.respot) {
			const b = this.balls.find((x) => x.kind === k);
			if (b) {
				this.spotColour(b);
			}
		}
		if (res.inHand) {
			this.cue.on = false;
		}
		// voľná guľa: po faule je súper zasnookrovaný na guľu na rade (nevidí oba okraje žiadnej z nich)
		if (!m.training && res.foul && !res.inHand && !res.state.over && this.cue.on) {
			const on = res.state.on;
			const targets = this.balls.filter((b) => b.on && (on === 'red' ? b.kind === 'red' : b.kind === on)).map((b) => b.p);
			const others = this.balls.filter((b) => b.on && b !== this.cue).map((b) => b.p);
			if (snookered(this.cue.p, targets, others, R)) {
				res.state.free = true;
				res.msg += _t(' Voľná guľa: súper môže hrať ľubovoľnú farbu namiesto gule na rade.');
			}
		}
		const names = m.players.map((p) => p.name);
		delete res.state.choice;
		// po faule rozhoduje ten, kto faul nespravil: hrá sám, alebo pošle súpera hrať znova (choice = kto faulil)
		const choice = !m.training && res.foul && !res.state.over;
		if (choice) {
			res.state.choice = m.me;
		}
		// stav pred faulom: pri foul and a miss môže súper vrátiť gule sem (biela tam, odkiaľ sa hralo)
		const prev = choice && res.miss && before ? { balls: before, rules: prevRules(m.rules), inHand: !!m.inHand } : undefined;
		const fr = this.frameEnd(res.state);
		const st = {
			balls: snapshot(this.balls),
			rules: res.state,
			inHand: res.inHand,
			frames: m.frames || undefined,
			msg:
				`${names[m.me]}: ${res.msg}` +
				(res.state.over ? _t(' Koniec partie, víťaz: {n}.', { n: names[res.state.winner] }) : res.state.turn !== m.me ? _t(' Na rade je {n}.', { n: names[res.state.turn] }) : '') +
				(choice ? (res.miss ? _t(' {n} rozhodne: hrá sám, pošle súpera hrať znova, alebo vráti gule a súper hrá znova.', { n: names[res.state.turn] }) : _t(' {n} rozhodne: hrá sám, alebo pošle súpera hrať znova.', { n: names[res.state.turn] })) : ''),
			last: { by: m.me, points: res.points, foul: res.foul, penalty: res.penalty, brk: res.state.brk },
			prev,
			// najvyššia séria každého hráča v partii (do ligy)
			best: (() => {
				const b = [...(m.best || [0, 0])];
				b[m.me] = Math.max(b[m.me] || 0, res.state.turn === m.me ? res.state.brk : m.rules.brk + res.points);
				return b;
			})(),
		};
		// hlásenie rozhodcu (všetci klienti ho dostanú so stavom): faul a body, voľná guľa, koniec framu a zápasu
		st.call = { foul: res.foul ? res.penalty : 0, miss: res.miss ? 1 : 0, mfw: res.state.mf && res.state.mf.n === 2 ? 1 : 0, free: !!res.state.free && !res.state.over, frame: !!fr, over: !!res.state.over };
		// hlas rozhodcu (0.12.0): body v sérii, remíza (čierna späť), frame ball a potrebné snookery hráča na rade
		if (!res.foul && res.points > 0 && !m.training) {
			st.call.brk = res.state.turn === m.me ? res.state.brk : m.rules.brk + res.points;
		}
		if (res.tie) {
			st.call.respot = true;
		}
		if (fr || res.state.over) {
			st.call.fw = res.state.winner; // kto vyhral frame (komentátor Rudo)
		}
		if (!fr && !res.state.over && !res.tie && !m.training) {
			const t = res.state.turn;
			const reds = this.balls.filter((b) => b.on && b.kind === 'red').length;
			const rem = remaining(res.state, reds);
			const diff = res.state.scores[t] - res.state.scores[1 - t];
			const on = res.state.on;
			const v = on === 'red' ? 1 : on === 'colour' ? 7 : VALUE[on] || 0;
			const rem2 = on === 'red' ? rem - 1 : on === 'colour' ? rem - 7 : rem - v;
			if (diff + rem < 0) {
				st.call.snk = t; // ani všetky body na stole nestačia: potrebuje snookery
			} else if (v && diff <= rem && diff + v > rem2) {
				st.call.fb = t; // ďalšia guľa rozhodne frame
			}
		}
		// strelec práve dosiahol rozhodujúci náskok: súper by už potreboval snookery (potlesk publika, Rudo)
		if (!fr && !res.state.over && !res.foul && !res.tie && !m.training && res.points > 0) {
			const me = m.me;
			const o = 1 - me;
			const redsNow = this.balls.filter((b) => b.on && b.kind === 'red').length;
			const redsPrev = redsNow + pots.filter((k) => k === 'red').length;
			const need = (st0, r) => st0.scores[o] - st0.scores[me] + remaining(st0, r) < 0;
			if (need(res.state, redsNow) && !need(m.rules, redsPrev)) {
				st.call.won = me;
			}
		}
		if (fr) {
			// zápas na viac framov: frame skončil, ale zápas ešte nie (nové rozostavenie, rozbíja sa striedavo)
			st.frames = fr.frames;
			st.msg = `${names[m.me]}: ${res.msg} ` + _t('Frame {f} vyhral {w} ({a}:{b}). Stav vo framoch {fa}:{fb}, rozbíja {r}.', { f: fr.frames.n - 1, w: names[res.state.winner], a: res.state.scores[0], b: res.state.scores[1], fa: fr.frames.won[0], fb: fr.frames.won[1], r: names[fr.rules.turn] });
			st.rules = fr.rules;
			st.balls = null;
			st.inHand = true;
		} else if (res.state.over && m.frames && m.frames.of > 1) {
			const w = res.state.winner;
			const won = [...m.frames.won];
			won[w]++;
			st.frames = { ...m.frames, won };
			st.msg += ` Vo framoch ${won[0]}:${won[1]}.`;
		}
		const seq = m.seq + 1;
		if (this.decorateCall) {
			this.decorateCall(st.call, st); // strelec doplní hlásenie (Rudo): rovnaké pre súpera aj divákov
		}
		this.applyState(st, seq);
		this.emit('settle', { pots: this.lastPots, points: res.points });
		if (this.onNet) {
			this.onNet('settle', { seq, state: st, points: res.points, foul: res.foul });
		}
	}

	/**
	 * Zápas na viac framov: keď frame skončil a víťaz ešte nemá potrebný počet framov, vráti nový frame
	 * ({ rules, frames }); inak null. Ďalší frame rozbíja striedavo (nepárne framy p1, párne p2).
	 */
	frameEnd(rules) {
		const f = this.match && this.match.frames;
		if (!f || !(f.of > 1) || !rules.over) {
			return null;
		}
		const won = [...f.won];
		won[rules.winner]++;
		if (won[rules.winner] >= Math.ceil(f.of / 2)) {
			return null;
		}
		const n = f.n + 1;
		const first = f.first | 0; // 0.44.0: kto rozbíjal 1. frame (po žrebe), ďalšie striedavo
		const nr = newFrame(n % 2 === 1 ? first : 1 - first);
		nr.scores = [0, 0];
		return { rules: nr, frames: { ...f, won, n } };
	}

	/** 0.68.0: mal strelec pred úderom voľnú cestu na plný zásah gule na rade? (snap = gule pred úderom) */
	fullBefore(snap, rules) {
		if (!snap || !rules) {
			return false;
		}
		const cue = snap.find((b) => b.kind === 'white' && b.on);
		if (!cue) {
			return false;
		}
		const on = rules.on;
		const ok = (k) => (on === 'red' ? k === 'red' : on === 'colour' ? k !== 'red' && k !== 'white' : k === on);
		const targets = snap.filter((b) => b.on && ok(b.kind));
		const others = snap.filter((b) => b.on && b !== cue);
		return fullBall(cue, targets, others, R);
	}

	/**
	 * Voľba po súperovom faule (som na rade a choice je súperova strana): again = pošlem súpera hrať znova
	 * z miesta, kde gule ostali (bez voľnej gule). Vráti nový stav { st, seq } na odoslanie; inak len skryje voľbu.
	 */
	foulChoice(again, rep = false) {
		const m = this.match;
		if (!m || !m.rules || m.rules.choice === undefined || m.rules.choice === null || m.turn !== m.me) {
			return null;
		}
		if (!again) {
			m.choiceDone = m.seq; // hrám sám: voľba sa skryje, stav sa zmení až mojím úderom
			this.emit('change');
			return null;
		}
		const off = m.rules.choice;
		const names = m.players.map((p) => p.name);
		// gule sa vrátia, ako boli pred faulom (biela tam, odkiaľ faulujúci hral); body za faul ostávajú
		// 0.68.0: gule sa vracajú len pri foul and a miss a len keď o to súper požiada (rep)
		const pv = rep && m.rules.miss && m.prev && Array.isArray(m.prev.balls) ? m.prev : null;
		const rules = pv ? { ...pv.rules, scores: [...m.rules.scores], turn: off, brk: 0 } : { ...m.rules, scores: [...m.rules.scores], turn: off, free: false, brk: 0 };
		delete rules.choice;
		delete rules.miss;
		delete rules.mf;
		if (pv && m.rules.mf) {
			rules.mf = { ...m.rules.mf }; // počet miss pri voľnej ceste na plný zásah sa počíta ďalej
		}
		const st = {
			balls: pv ? pv.balls.map((b) => ({ ...b })) : snapshot(this.balls),
			rules,
			inHand: pv ? !!pv.inHand : !!m.inHand,
			frames: m.frames || undefined,
			msg: pv ? _t('{a} posiela {b} hrať znova: gule sa vrátili, ako boli pred faulom. Na rade je {b}.', { a: names[m.me], b: names[off] }) : _t('{a} posiela {b} hrať znova z miesta, kde gule ostali. Na rade je {b}.', { a: names[m.me], b: names[off] }),
			call: { again: true },
			last: m.last || null,
			best: [...(m.best || [0, 0])],
		};
		const seq = m.seq + 1;
		this.applyState(st, seq);
		return { st, seq, rep: !!pv };
	}

	/** Čaká sa na moju voľbu po súperovom faule (ukazuje sa okno Hrám ja / Nech hrá súper). */
	get choicePending() {
		const m = this.match;
		return !!(m && !this.spectating && m.rules && !m.rules.over && m.rules.choice !== undefined && m.rules.choice !== null && m.turn === m.me && m.choiceDone !== m.seq && (this.state === 'aim' || this.state === 'place'));
	}

	/**
	 * Spoločný tréning s priateľom: bez faulov, kto potopí, pokračuje, inak je na rade druhý. Farby sa vracajú
	 * na spoty, kým sú na stole červené; tréning skončí, keď je stôl prázdny (víťaz má viac bodov).
	 */
	judgeTraining(m, pots, reds) {
		const r = m.rules;
		const white = pots.includes('white');
		let points = 0;
		for (const k of pots) {
			if (k !== 'white') {
				points += VALUE[k] || 0;
			}
		}
		const respot = reds > 0 ? pots.filter((k) => k !== 'white' && k !== 'red') : [];
		const scores = [...r.scores];
		scores[m.me] += points;
		const keep = points > 0 && !white;
		const left = this.balls.filter((b) => b.kind !== 'white' && b.on).length + respot.length;
		const over = left === 0;
		const state = { ...r, scores, on: 'any', brk: keep ? r.brk + points : 0, turn: keep || over ? m.me : 1 - m.me, over, winner: over ? (scores[1] > scores[0] ? 1 : 0) : null };
		const msg = (points ? _pts(points) + '.' : _t('Nič nespadlo.')) + (white ? _t(' Biela spadla, súper ju položí do D.') : '');
		return { state, points, foul: false, penalty: 0, respot, inHand: white, msg };
	}

	/** Faul za čas (ligový zápas): stav po faule hráča na rade, ktorý do času na ťah (podľa sezóny ligy) neudrel. */
	timeFoulState() {
		const m = this.match;
		const off = m.rules.turn;
		const reds = this.balls.filter((b) => b.kind === 'red' && b.on).length;
		const res = evaluate({ ...m.rules, free: false }, { first: null, pots: [], reds, noMiss: true });
		const why = res.msg.replace(_t('Biela netrafila žiadnu guľu.'), _t('Čas na úder vypršal.'));
		const names = m.players.map((p) => p.name);
		delete res.state.choice;
		if (!res.state.over) {
			res.state.choice = off; // aj po faule za čas rozhoduje súper
		}
		const st = {
			balls: snapshot(this.balls),
			rules: res.state,
			inHand: !!m.inHand || !this.cue.on, // biela v ruke ostáva súperovi
			frames: m.frames || undefined,
			call: { foul: res.penalty || 4, time: true, over: !!res.state.over },
			prev: res.state.over ? undefined : { balls: snapshot(this.balls), rules: prevRules(m.rules), inHand: !!m.inHand || !this.cue.on },
			msg: `${names[off]}: ${why}` + (res.state.over ? _t(' Koniec partie, víťaz: {n}.', { n: names[res.state.winner] }) : _t(' Na rade je {n}, rozhodne, či hrá sám, alebo pošle súpera hrať znova.', { n: names[res.state.turn] })),
			last: { by: off, points: 0, foul: true, penalty: res.penalty, brk: 0, timeout: true },
			best: [...(m.best || [0, 0])],
		};
		return { st, seq: m.seq + 1 };
	}

	/** Text o tom, na čo sa hrá (pre tabuľu a lištu). */
	onText() {
		if (this.solo) {
			return onLabel(this.solo.rules.on);
		}
		return this.match && this.match.rules ? onLabel(this.match.rules.on, !!this.match.rules.free) : '';
	}

	undo() {
		return this.match || this.solo ? false : super.undo();
	}

	reset() {
		if (this.match || this.solo) {
			return;
		}
		super.reset();
	}

	ballInHand() {
		if (!this.match && !this.solo) {
			super.ballInHand();
		}
	}
}

/** Čas ako m:ss (alebo h:mm:ss). */
export function fmtTime(sec) {
	const t = Math.max(0, Math.round(sec));
	const h = Math.floor(t / 3600);
	const m = Math.floor((t % 3600) / 60);
	const ss = String(t % 60).padStart(2, '0');
	return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
