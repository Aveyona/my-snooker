/*
 * My Snooker: hra cez internet (klient). Signál „som v hre“ (ping), zoznam živých hráčov, pozvánky.
 * Partia aj sledovanie idú priamo medzi prehliadačmi cez WebRTC (src/rtc.js): mierenie, úder a výsledok
 * dostane súper a divák hneď. Server partiu len ukladá (úder a stav po údere) a vyhodnotí koniec a ligu;
 * po obnovení stránky sa rozohraná partia načíta zo servera a pokračuje sa v nej.
 */
import { Rtc, setIce, rtcSelfTest } from './rtc.js';
import { snapshot } from './geometry.js';
import { fpAnswer } from './fp.js';
import { ROT } from './rot.js';
import { _t } from './i18n.js';

let zxAns = ''; // odpoveď na výzvu servera pre najbližšiu požiadavku

const PING_MS = 5000;
// 0.67.3: identifikácia okna hry (viac okien toho istého hráča v zápase – spojenie riadi posledne otvorené)
const CL_ID = Math.random().toString(36).slice(2, 12);
const CL_ST = Date.now();
const AIM_MS = 50; // mierenie cez priame spojenie asi 20-krát za sekundu (len keď sa zmenilo)
const RETRY_MS = 3000;
const FLAGS = new Set(['w-spot', 'w-lcd']); // prepínače štadióna, ktoré mení divák

export class Net {
	constructor(cfg) {
		this.base = cfg.restUrl || '/wp-json/my-snooker/v1/';
		this.nonce = cfg.nonce || '';
		this.ver = cfg.version || '';
		this.down = false; // posledná požiadavka zlyhala (výpadok spojenia)
	}

	headers() {
		const h = { 'Content-Type': 'application/json', 'X-WP-Nonce': this.nonce, 'X-Mysn-V': this.ver };
		if (zxAns) {
			h[ROT.h] = zxAns; // hlavička aj kľúč výzvy sa menia s verziou (rotácia kontrol)
			zxAns = '';
		}
		return h;
	}

	async call(path, body, method = 'POST') {
		let r;
		try {
			r = await fetch(this.base + path, {
				method,
				credentials: 'same-origin',
				cache: 'no-store',
				headers: this.headers(),
				body: body ? JSON.stringify(body) : undefined,
			});
		} catch (e) {
			this.down = true;
			const err = new Error(_t('Spojenie so serverom sa prerušilo.'));
			err.net = true;
			throw err;
		}
		this.down = false;
		const j = await r.json().catch(() => null);
		const zx = j && j[ROT.k];
		if (zx && typeof zx === 'object' && zx.n) {
			// výzva zo servera (0.40.1): odpoveď ide s ďalšou požiadavkou
			zxAns = zx.n + ':' + fpAnswer(zx.n, zx.s);
			delete j[ROT.k];
		}
		if (!r.ok) {
			const err = new Error((j && j.message) || 'Chyba servera ' + r.status);
			err.status = r.status;
			throw err;
		}
		return j;
	}
}

export class Online {
	/**
	 * hooks: { lobby(data) prekreslí zoznam, toast(text) krátka správa, started(match) partia začala,
	 *          ended(match) partia skončila alebo je prerušená, status() zmena stavu spojenia alebo súpera }
	 */
	constructor(cfg, game, hooks) {
		this.cfg = cfg;
		this.net = new Net(cfg);
		this.game = game;
		this.hooks = hooks;
		this.data = { live: [], invites: [], outgoing: null, paused: [] };
		this.lobbyOpen = false;
		this.myRack = null;
		this.flags = {};
		this.matchId = 0;
		this.info = null; // posledný stav partie zo servera
		this.queue = []; // odosielanie úderov a výsledkov (poradie sa zachová, pri výpadku sa opakuje)
		this.sending = false;
		this.played = new Set(); // súperove údery, ktoré sa už prehrali
		this.pendingInfo = null;
		this.aimTarget = null; // mierenie súpera pre zobrazenie tága
		this._aimSent = '';
		this._aimT = 0;
		this._polling = false;
		this.oppOnline = false; // priame spojenie so súperom je otvorené
		this.opp = 0;
		this.myId = 0;
		this.pendingShot = null;
		this.watching = null;
		setIce(cfg.ice);
		this.rtc = new Rtc(this.net, {
			accept: (from, tag) => this.rtcAccept(from, tag),
			inMatch: () => !!this.matchId, // 0.67.2: rýchle čítanie signálov – signály zápasu len v zápase
			clId: () => CL_ID,
			open: (p) => this.rtcOpen(p),
			message: (p, m) => this.rtcMessage(p, m),
			close: (p) => this.rtcClose(p),
			// spojenie so súperom sa opravilo bez nového nadväzovania: tiež do diagnostiky
			repaired: (p) => p.tag === 'match' && p.uid === this.opp && this.diag(p, 'opravené (ICE restart)'),
		});
		game.onNet = (type, d) => this.send(type, d);
		this.liveConnect();
		this.ping();
		// 0.63.7: každých 5 s sa rozhodne, či už treba ping (tempo podľa situácie, pozri pingMs)
		this._pingTimer = setInterval(() => {
			if (Date.now() - (this._pingAt || 0) >= this.pingMs() - 500) {
				this.ping();
			}
		}, PING_MS);
		// návrat na kartu = hneď ping (signály a stav bez čakania)
		document.addEventListener('visibilitychange', () => {
			if (!document.hidden && Date.now() - (this._pingAt || 0) > PING_MS) {
				this.ping();
			}
		});
	}

	/*
	 * 0.63.7: tempo pingu podľa situácie (šetrí hosting – ping bol najväčšia záťaž webu):
	 * partia, rad, sledovanie, lobby alebo bez živého spojenia = 5 s; inak so živým spojením (Centrifugo
	 * oznámi signály a pozvánky hneď) 15 s – hráč ostáva „online“ (MYSN_LIVE 20 s); skrytá karta mimo partie 60 s.
	 */
	pingMs() {
		if (this.inMatch || this.queueing || this.watching || this.lobbyOpen) {
			return PING_MS;
		}
		if (document.hidden) {
			return 60000;
		}
		return this._live && this._live.readyState === 1 ? 15000 : PING_MS;
	}

	/*
	 * Okamžité signály cez live server (Centrifugo na live.hedlajner.sk): osobný kanál hráča. Prichádza len
	 * oznámenie (sig = nový signál spojenia, inv = pozvánka alebo začiatok partie), údaje sa načítajú z webu.
	 * Pri výpadku sa spojenie obnoví; dovtedy ide všetko cez pravidelný ping ako predtým.
	 */
	liveConnect() {
		const L = this.cfg.live;
		if (!L || !L.ws || !L.chan || this._live || typeof WebSocket === 'undefined' || document.hidden) {
			return;
		}
		let w;
		try {
			w = new WebSocket(L.ws);
		} catch (e) {
			return;
		}
		this._live = w;
		w.onopen = () => w.send(JSON.stringify({ id: 1, connect: {} }) + '\n' + JSON.stringify({ id: 2, subscribe: { channel: L.chan } }));
		w.onmessage = (ev) => {
			for (const line of String(ev.data).split('\n')) {
				if (!line) {
					continue;
				}
				let m;
				try {
					m = JSON.parse(line);
				} catch (e) {
					continue;
				}
				if (!Object.keys(m).length) {
					w.send('{}'); // ping, odpoveď pong
					continue;
				}
				if (m.id === 2 && m.subscribe) {
					this.rtc.liveOk = true;
					this._liveTry = 0;
				}
				const d = m.push && m.push.pub && m.push.pub.data;
				if (d && d.t === 'sig') {
					this.rtc.pull();
				} else if (d && d.t === 'inv') {
					this.ping();
				} else if (d && d.t === 'match' && this.matchId) {
					this.poll(); // 0.44.0: súper niečo zmenil (žreb pred zápasom)
				}
			}
		};
		w.onclose = () => {
			this._live = null;
			this.rtc.liveOk = false;
			this._liveTry = Math.min((this._liveTry || 0) + 1, 6);
			clearTimeout(this._liveT);
			this._liveT = setTimeout(() => this.liveConnect(), 2000 * this._liveTry * this._liveTry);
		};
		w.onerror = () => {
			try {
				w.close();
			} catch (e) {}
		};
		if (!this._liveVis) {
			this._liveVis = true;
			document.addEventListener('visibilitychange', () => {
				if (!document.hidden) {
					this.liveConnect();
				}
			});
		}
	}

	get inMatch() {
		return !!this.game.match;
	}

	async ping() {
		this._pingAt = Date.now();
		try {
			const seats = this.seatCtx ? this.seatCtx() : ''; // diváci partie, ktorú hrám alebo sledujem
			const d = await this.net.call('ping', { state: this.inMatch ? 'match' : this.queueing ? 'queue' : this.watching ? 'watch' : this.away ? 'away' : this.lobbyOpen ? 'lobby' : 'training', seats, cl: CL_ID, st: CL_ST }); // away = zhasnutá lampa v kancelárii (nie som online)
			if (d.nonce) {
				this.net.nonce = d.nonce;
			}
			// 0.67.3: zápas otvorený aj v inom (novšom) okne – priame spojenie riadi to okno, toto nechá súpera na pokoji
			const own = d.rtcown !== 0;
			if (own !== !this.rtcNotOwner) {
				this.rtcNotOwner = !own;
				if (!own && this.opp) {
					this.rtc.close && this.rtc.close(this.opp, 'match');
				} else if (own) {
					this.matchPeer();
				}
				this.hooks.status();
			}
			if (d.signals && d.signals.length) {
				this.rtc.handle(d.signals);
			}
			this.foundSync(d.found || null, !!d.match);
			if (this.inMatch && this.matchId && !d.match) {
				this.poll(); // partia na serveri už nebeží (prerušená alebo skončená): načítať jej koniec
			} else if (this.inMatch && d.match === this.matchId && this.game.match && d.mseq > this.game.match.seq && !this.queue.length && !this._polling) {
				// server má novší úder, než aký mám ja (priame spojenie so súperom vypadlo a jeho výsledok neprišiel):
				// načítať uložený stav stola, aby obaja hráči videli gule rovnako
				this.poll();
			}
			const prevInv = (this.data.invites || []).map((i) => i.id).join(',');
			this.data = d;
			if (this.hooks.seats) {
				this.hooks.seats(seats, d.seats || []);
			}
			if (d.stats && this.hooks.stats) {
				this.hooks.stats(d.stats); // notes na stole v kancelárii
			}
			const inv = (d.invites || []).map((i) => i.id).join(',');
			if (inv && inv !== prevInv && !this.inMatch) {
				this.hooks.invite(d.invites[0]);
				this.hooks.notice && this.hooks.notice('invite'); // 0.44.1: zvuk pozvánky
			}
			if (d.outgoing && d.outgoing.status === 'declined' && this._waitFor === d.outgoing.id) {
				this._waitFor = 0;
				this.hooks.toast(_t('{n}: pozvánka odmietnutá.', { n: d.outgoing.to.name }));
				this.hooks.notice && this.hooks.notice('info');
			}
			if (d.match && !this.inMatch) {
				if (this._waitFor && this.hooks.notice) {
					this.hooks.notice('info'); // súper prijal moju výzvu
				}
				// partia začala (súper prijal pozvánku) alebo pokračovanie po obnovení stránky
				this.join(d.match);
			}
			this.hooks.lobby(d);
		} catch (e) {
			this.hooks.status();
		}
	}

	async invite(uid, league = false, training = false, frames = 1) {
		this.seekStopFor(_t('Vyhľadávanie ligového zápasu je zrušené, poslal si výzvu na partiu.'));
		try {
			const r = await this.net.call('invite', { user: uid, league: league ? 1 : 0, training: training ? 1 : 0, frames: !league && !training ? frames : 1 });
			this._waitFor = r.id;
			await this.ping();
		} catch (e) {
			this.hooks.toast(e.message);
		}
	}

	async cancelInvite() {
		const o = this.data.outgoing;
		if (o) {
			this._waitFor = 0;
			await this.net.call('cancel', { id: o.id }).catch(() => null);
			await this.ping();
		}
	}

	async answer(id, accept) {
		if (accept) {
			this.seekStopFor(_t('Vyhľadávanie ligového zápasu je zrušené, prijal si výzvu na partiu.'));
		}
		try {
			await this.net.call('answer', { id, accept: accept ? 1 : 0 });
			this.data.invites = (this.data.invites || []).filter((i) => i.id !== id);
			if (accept) {
				await this.join(id);
			} else {
				await this.ping();
			}
		} catch (e) {
			this.hooks.toast(e.message);
			this.ping();
		}
	}

	async resume(id) {
		try {
			await this.net.call('resume', { id });
			await this.join(id);
		} catch (e) {
			this.hooks.toast(e.message);
		}
	}

	async leave(mode) {
		const id = this.matchId;
		if (!id) {
			return;
		}
		await this.flush();
		const r = await this.net.call('leave', { id, mode }).catch(() => null);
		if (r && r.match) {
			this.rtcSendOpp({ k: 'info', m: r.match });
		}
		const g = this.game;
		const me = g.match && g.match.players ? g.match.players[g.match.me] : null;
		this.stopMatch(mode === 'resign' ? _t('Partia je vzdaná.') : _t('Partia je prerušená. Pokračovať sa dá v ponuke Poslať výzvu.'), mode === 'resign' ? _t('{n} sa vzdáva partie.', { n: me ? me.name : _t('Hráč') }) : _t('Zápas je prerušený.'));
	}

	/** Pripojí sa do partie a načíta jej stav. */
	/** Vyhľadanie ligového zápasu: on = true zaradí do fronty a každé 3 s skúša nájsť súpera. */
	/** Otvorená partia (dvere otvorené): stav stola pre divákov. */
	roomPost(d) {
		return this.net.call('room', d).catch(() => null);
	}

	async rooms() {
		try {
			return (await this.net.call('rooms', null, 'GET')).rooms || [];
		} catch (e) {
			return [];
		}
	}

	/**
	 * Sledovanie: divák sa priamo spojí s hráčom otvorenej partie alebo s oboma hráčmi ligového zápasu.
	 * peers: id hráčov. Správy od hráčov idú do hooks.watch(správa); pri ukončení { k: 'w-end' }.
	 */
	watchStart(type, id, peers) {
		this.watchStop();
		this.watching = { type, id, peers: [...(peers || [])], opened: 0, tries: {} };
		if (!this.rtc.supported) {
			setTimeout(() => this.hooks.watch && this.hooks.watch({ k: 'w-end', text: _t('Prehliadač nepodporuje priame spojenie WebRTC, sledovanie nie je možné.') }), 0);
			return;
		}
		for (const uid of this.watching.peers) {
			this.rtc.connect(uid, 'watch');
		}
	}

	watchStop() {
		const w = this.watching;
		this.remoteCue = null;
		this._rcKey = '';
		this.watching = null;
		if (w) {
			for (const uid of w.peers) {
				this.rtc.close(uid, 'watch');
			}
		}
	}

	/** Divák si sadne na miesto (seat = -1: odíde). Vráti zoznam obsadených miest alebo vyhodí chybu. */
	async seat(ctx, seat) {
		return this.net.call('seat', { ctx, seat });
	}

	/** Moji diváci (spojenia, kde som hráč). */
	watchers() {
		return this.rtc.list('watch', (p) => !p.offerer);
	}

	/** Správa všetkým mojim divákom. */
	wsend(msg) {
		return this.rtc.broadcast('watch', msg, (p) => !p.offerer);
	}

	/** Môj zvuk hráča (napitie, grgnutie...): súperovi a mojim divákom. */
	sendSnd(m) {
		this.rtcSendOpp({ k: 'snd', m });
		this.wsend(m);
	}

	/** Kamera hráča pre divákov (F8): poloha voči stolu, natočenie, zorný uhol, vrstvy. Najviac 10-krát za sekundu. */
	sendCam(c) {
		const now = performance.now();
		const g = this.game;
		const toOpp = !!(g.match && g.match.league && g.myTurn); // súper ho potrebuje pre obrazovky nad stolom
		const toW = this.rtc.list('watch', (p) => !p.offerer).length > 0;
		if (!this.matchId || now - (this._camAt || 0) < 100 || (!toOpp && !toW)) {
			return;
		}
		this._camAt = now;
		if (toW) {
			this.wsend({ k: 'w-cam', t: g.myTurn ? 1 : 0, ...c });
		}
		if (toOpp) {
			this.rtcSendOpp({ k: 'cam', ...c });
		}
	}

	/**
	 * Prepínače na štadióne, ktoré mení divák (w-spot reflektor, w-lcd obrazovky): stav si pamätám a pošlem
	 * súperovi aj svojim divákom (nový divák ho dostane hneď po pripojení).
	 */
	sendFlag(m) {
		if (!FLAGS.has(m.k)) {
			return;
		}
		const f = { k: m.k, on: !!m.on, id: String(m.id || '') };
		this.flags[m.k] = f;
		if (!this.matchId) {
			return;
		}
		this.rtcSendOpp({ k: 'flag', f });
		this.wsend(f);
	}

	/** Divák: správa hráčom, ktorých partiu sledujem (napríklad konfety F7). */
	watchSend(msg) {
		for (const p of this.rtc.list('watch', (x) => x.offerer)) {
			this.rtc.send(p, msg);
		}
	}

	wsendTo(p, msg) {
		return this.rtc.send(p, msg);
	}

	/** Ukončí sledovanie mojej partie všetkým divákom. */
	closeWatchers(text, keepStaff) {
		const who = (p) => !p.offerer && !(keepStaff && this.isStaff(p.uid));
		for (const p of this.rtc.list('watch', who)) {
			this.rtc.send(p, { k: 'w-end', text: text || _t('Partia už nie je otvorená.') });
		}
		setTimeout(() => this.rtc.closeTag('watch', who), 300);
	}

	/** Je hráč admin alebo správca hry? */
	isStaff(uid) {
		return (this.cfg.staff || []).includes(uid);
	}

	/* ---------- priame spojenie (WebRTC) ---------- */

	rtcAccept(from, tag) {
		if (tag === 'match') {
			return !!this.matchId && from === this.opp;
		}
		if (this.watching) {
			return false; // kým sledujem, moja partia nie je otvorená
		}
		if (this.isStaff(from)) {
			return true; // admin a správca hry sledujú neviditeľne každú partiu (aj súkromnú)
		}
		if (this.inMatch) {
			return !!(this.info && this.info.league); // ligový zápas sa dá sledovať vždy
		}
		return !!(this.hooks.acceptWatch && this.hooks.acceptWatch(from));
	}

	rtcOpen(p) {
		if (p.tag === 'match') {
			this.oppOnline = true;
			this.rtcWasOpen = this.matchId; // v tomto zápase už priame spojenie bežalo (výpadok = záložné spojenie)
			this.hooks.status();
			const g = this.game;
			this.rtc.send(p, { k: 'hello', seq: g.match ? g.match.seq : -1 });
			if (this.myRack) {
				this.rtc.send(p, { k: 'rack', ...this.myRack }); // súper uvidí moje tágá na mojom stojane
			}
			return;
		}
		if (p.offerer) {
			if (this.watching) {
				this.watching.opened++;
				this.watching.tries[p.uid] = 0;
			}
			return;
		}
		// nový divák: hneď dostane stav stola
		if (this.inMatch) {
			this.rtc.send(p, this.matchWState());
			if (this.myRack) {
				this.rtc.send(p, { k: 'w-rack', ...this.myRack });
			}
			for (const f of Object.values(this.flags)) {
				this.rtc.send(p, f);
			}
			this.hooks.status();
		} else if (this.hooks.watcherOpen) {
			this.hooks.watcherOpen(p);
		}
	}

	/**
	 * Diagnostika: pri výpadku spojenia so súperom pošle na server záznam udalostí spojenia (administrácia,
	 * My Snooker, Diagnostika spojení). Najviac raz za 20 s.
	 */
	diag(p, why) {
		if (!this.cfg.diag) {
			return; // zapisovanie výpadkov je vypnuté (administrácia, Diagnostika spojení)
		}
		const now = Date.now();
		if (now - (this._diagAt || 0) < 20000) {
			return;
		}
		this._diagAt = now;
		const c = navigator.connection || {};
		const ua = navigator.userAgent || '';
		const br = (ua.match(/(Edg|OPR|Opera|Firefox|Chrome|Safari)\/[\d.]+/g) || []).pop() || '';
		this.net
			.call('rtc/diag', {
				match: this.matchId || 0,
				peer: p.uid,
				tag: p.tag,
				why: String(why || p.why || 'close').slice(0, 120),
				path: p.path || '',
				net: [c.type, c.effectiveType, c.rtt ? c.rtt + ' ms' : ''].filter(Boolean).join(' '),
				ua: br + (/Mobile|Android|iPhone/.test(ua) ? ' mobil' : ''),
				hidden: document.visibilityState === 'hidden' ? 1 : 0,
				log: this.rtc.log.slice(-60).join('\n'),
				off: typeof navigator.onLine === 'boolean' && !navigator.onLine ? 1 : 0, // 0.30.3: komu vypadlo
				down: this.net.down ? 1 : 0,
				rx: p.lastRx ? Math.round((now - p.lastRx) / 1000) : -1,
				...this.rtc.diagInfo(p),
			})
			.catch(() => null);
	}

	/** Test spojenia z Nastavení (0.30.3): výsledok sa ukáže hráčovi a uloží do diagnostiky. */
	async selfTest() {
		const r = await rtcSelfTest();
		if (!this.cfg.diag) {
			return r; // výsledok len pre hráča, zapisovanie je vypnuté
		}
		const c = navigator.connection || {};
		const ua = navigator.userAgent || '';
		const br = (ua.match(/(Edg|OPR|Opera|Firefox|Chrome|Safari)\/[\d.]+/g) || []).pop() || '';
		this.net
			.call('rtc/diag', {
				match: 0,
				peer: 0,
				tag: 'test',
				why: 'test: ' + r.text,
				path: '',
				net: [c.type, c.effectiveType, c.rtt ? c.rtt + ' ms' : ''].filter(Boolean).join(' '),
				ua: br + (/Mobile|Android|iPhone/.test(ua) ? ' mobil' : ''),
				hidden: 0,
				log: `${_t('Kandidáti')}: ${r.cand}\n${_t('Chyby')}: ${r.errs.join('; ') || _t('žiadne')}\n${_t('Trvanie')}: ${r.ms} ms`,
				cand: 'ja: ' + r.cand,
				lr: r.lc.relay || 0,
				rr: -1,
				rn: -1,
				err: r.errs.join('; '),
				stage: r.relayOk ? 'TURN funguje' : 'TURN nefunguje',
				test: 1,
			})
			.catch(() => null);
		return r;
	}

	rtcClose(p) {
		if (p.tag === 'match') {
			if (this.opp !== p.uid) {
				return;
			}
			if (this.matchId && p.why !== 'local') {
				this.diag(p);
			}
			this.oppOnline = false;
			this.hooks.status();
			if (this.matchId && p.why !== 'local') {
				// spojenie so súperom sa prerušilo: skúsiť znova (ponuku posiela hráč s menším číslom)
				clearTimeout(this._retryT);
				this._retryT = setTimeout(() => this.matchPeer(), RETRY_MS);
			}
			return;
		}
		const w = this.watching;
		if (p.offerer && w && w.peers.includes(p.uid) && p.why !== 'local') {
			// spojenie sa nenadviazalo alebo sa prerušilo: skúsiť ešte dvakrát
			const n = (w.tries[p.uid] = (w.tries[p.uid] || 0) + 1);
			if (n <= 2 && p.why !== 'bye') {
				setTimeout(() => this.watching === w && this.rtc.connect(p.uid, 'watch'), 1000);
				return;
			}
			const left = w.peers.some((u) => u !== p.uid && this.rtc.get(u, 'watch'));
			if (!left && this.hooks.watch) {
				this.hooks.watch({ k: 'w-end', text: w.opened ? _t('Spojenie s hráčom sa prerušilo.') : _t('Priame spojenie (WebRTC) s hráčom sa nepodarilo nadviazať.') });
			}
		}
	}

	rtcMessage(p, m) {
		if (p.tag === 'watch') {
			if (p.offerer && this.watching && this.hooks.watch) {
				this.hooks.watch(m);
			} else if (!p.offerer && m.k === 'w-conf' && this.hooks.watcherConf) {
				this.hooks.watcherConf(m); // konfety od môjho diváka (F7)
			} else if (!p.offerer && m.k === 'w-snd' && this.hooks.snd) {
				this.hooks.snd(m, false); // zvuk od môjho diváka (potlesk, jooooj...)
			} else if (!p.offerer && FLAGS.has(m.k) && this.hooks.flag) {
				this.hooks.flag(m); // divák prepol reflektor alebo obrazovky
			}
			return;
		}
		if (p.uid !== this.opp || !this.matchId) {
			return;
		}
		const g = this.game;
		if (!g.match) {
			return;
		}
		if (m.k === 'hello') {
			if (m.seq > g.match.seq) {
				this.poll(); // súper je o úder ďalej (napr. po obnovení stránky): načítať uloženú partiu
			}
		} else if (m.k === 'aim') {
			this.setRemoteCue(m.a && m.a.cue); // tágo súpera (model), aby sme videli rovnaké
			if (m.a && typeof m.a.cc === 'number') {
				this.remoteChalk = m.a.cc; // farba kriedy súpera (stopy na súkne)
			}
			if (m.a && g.state === 'watch' && m.a.seq === g.match.seq) {
				this.aimTarget = m.a;
			}
		} else if (m.k === 'shot') {
			if (g.match) {
				g.match.turnAt = 0; // súper vystrelil: časomiera sa hneď zastaví (aj kým sa jeho úder prehrá)
			}
			this.pendingShot = m.shot;
			this.takeShot();
		} else if (m.k === 'settle') {
			this.applyInfo({ ...(this.info || {}), id: this.matchId, status: 'active', seq: m.seq, state: m.state, shot: null, players: g.match.players, me: g.match.me });
		} else if (m.k === 'fix' && m.m) {
			this.applyFix({ ...m.m, me: 1 - m.m.me }, !!m.force);
		} else if (m.k === 'info' && m.m) {
			this.applyInfo({ ...m.m, me: 1 - m.m.me });
		} else if (m.k === 'cam') {
			if (this.hooks.cam) {
				this.hooks.cam(m); // pohľad súpera na rade (LCD na štadióne)
			}
		} else if (m.k === 'cond' && m.c && this.hooks.cond) {
			this.hooks.cond(m.c); // nešportové správanie súpera (liga)
		} else if (m.k === 'snd' && m.m && this.hooks.snd) {
			this.hooks.snd(m.m, true); // zvuk od súpera alebo od jeho diváka
		} else if (m.k === 'flag') {
			if (this.hooks.flag && m.f && FLAGS.has(m.f.k)) {
				this.hooks.flag({ k: m.f.k, on: !!m.f.on, id: String(m.f.id || '') });
			}
		} else if (m.k === 'rack') {
			if (this.hooks.rack) {
				this.hooks.rack(m);
			}
		} else if (m.k === 'chalk') {
			if (this.hooks.chalk) {
				this.hooks.chalk(m); // súper kriedi tágo v kresle
			}
		} else if (m.k === 'lights') {
			// súper zapol alebo zhasol bodové svetlá na štadióne: aj u mňa a u mojich divákov
			this.wsend({ k: 'w-lights', on: !!m.on });
			if (this.hooks.lights) {
				this.hooks.lights(!!m.on);
			}
		}
	}

	/** Súperov úder z priameho spojenia sa prehrá, keď je stôl pripravený. */
	takeShot() {
		const g = this.game;
		const s = this.pendingShot;
		if (!s || !g.match) {
			return;
		}
		if (s.seq <= g.match.seq || this.played.has(s.seq)) {
			this.pendingShot = null;
			return;
		}
		if (g.state !== 'watch' || s.seq !== g.match.seq + 1) {
			return;
		}
		this.pendingShot = null;
		this.played.add(s.seq);
		this.aimTarget = null;
		const before = snapshot(g.balls);
		g.playRemote(s, false);
		this.wsend({ k: 'w-shot', seq: s.seq, before, shot: s });
	}

	/** Spojenie so súperom v partii. */
	matchPeer() {
		if (!this.matchId || !this.opp || this.rtcNotOwner) {
			return;
		}
		if (this.rtc.isOpen(this.opp, 'match')) {
			return;
		}
		if (this.myId < this.opp) {
			this.rtc.connect(this.opp, 'match');
		} else {
			this.rtc.expect(this.opp, 'match');
		}
	}

	/** Stav ligového zápasu pre divákov. */
	matchWState() {
		const g = this.game;
		const m = g.match;
		const sc = (m.rules && m.rules.scores) || [0, 0];
		// scr = údaje pre veľkú obrazovku na štadióne (mená, skóre, kto je na rade, séria, guľa na rade)
		const r = m.rules || {};
		const scr = { tier: m.tier || 0, clock: m.clock || 0, soft: m.soft ? 1 : 0, names: m.players.map((p) => p.name), elos: m.players.map((p) => Number(p.elo) || 0), scores: sc, turn: r.over ? -1 : r.turn, brk: r.brk || 0, on: g.onText ? g.onText() : '', left: (m.league || m.clock > 0) && m.turnAt ? Math.max(0, (m.clock || 45) - (Date.now() - m.turnAt) / 1000) : null };
		// call = hlásenie rozhodcu a Ruda k poslednému úderu (divák ho prehrá raz, keď dostane nový stav)
		return { k: 'w-state', seq: m.seq, ver: 0, balls: snapshot(g.balls), place: g.state === 'place' ? 1 : 0, info: `${m.players[0].name} ${sc[0]} : ${sc[1]} ${m.players[1].name}`, scr, call: m.call && m.call.seq === m.seq ? m.call : null, rudo: m.rudo === true || m.rudo === false ? m.rudo : null, rlang: m.rlang || '' };
	}

	/** Vyhľadávanie ligového zápasu: beží aj mimo kancelárie (tréning, hra o skóre), kým ho hráč nezruší. */
	async seek(on) {
		clearInterval(this._queueT);
		this.queueing = !!on;
		if (!on) {
			this.found = null;
			this.seekSince = 0;
			if (this.hooks.queue) {
				this.hooks.queue('off');
			}
			await this.net.call('league/queue', { on: 0 }).catch(() => null);
			return null;
		}
		this.seekSince = this.seekSince || Date.now();
		const tick = async () => {
			if (!this.queueing || this.found) {
				return; // nájdený zápas čaká na potvrdenie
			}
			try {
				const r = await this.net.call('league/queue', { on: 1 });
				if (r.found) {
					this.foundSync(r.found, false);
				} else if (r.matched) {
					this.queueing = false;
					clearInterval(this._queueT);
					await this.ping(); // ping prinesie rozbehnutú partiu
				} else if (this.hooks.queue) {
					this.hooks.queue('wait', r.waiting || 1);
				}
			} catch (e) {
				this.queueing = false;
				clearInterval(this._queueT);
				if (this.hooks.queue) {
					this.hooks.queue('error', e.message);
				}
			}
		};
		await tick();
		if (this.queueing) {
			this._queueT = setInterval(tick, 3000);
		}
		return true;
	}

	/** Výzva na partiu zruší vyhľadávanie ligového zápasu. */
	seekStopFor(text) {
		if (this.queueing) {
			this.seek(false);
			this.hooks.toast(text);
		}
	}

	/**
	 * Nájdený ligový zápas zo servera (f = { id, left, mine } alebo null). Okno Prijať alebo Zrušiť; keď zmizne
	 * bez začatého zápasu, ten kto prijal hľadá ďalej, kto neprijal, tomu sa vyhľadávanie vypne.
	 */
	foundSync(f, started) {
		const had = this.found;
		if (f && this.queueing) {
			const fresh = !had || had.id !== f.id;
			this.found = { id: f.id, mine: !!f.mine || (had && had.id === f.id && had.mine), until: Date.now() + f.left * 1000 };
			if (fresh && this.hooks.queue) {
				this.hooks.queue('found', this.found);
			}
			return;
		}
		if (had && !f) {
			this.found = null;
			if (started) {
				this.queueing = false;
				clearInterval(this._queueT);
				this.seekSince = 0;
				this.hooks.queue('started');
			} else if (had.mine) {
				this.hooks.queue('gone', true); // súper nepotvrdil: hľadám ďalej
			} else {
				this.hooks.queue('gone', false);
				this.seek(false);
			}
		}
	}

	/** Okno nájdeného zápasu: ok = prijať, inak zrušiť (zruší aj vyhľadávanie). */
	async accept(ok) {
		const f = this.found;
		if (!f) {
			return;
		}
		if (!ok) {
			this.found = null;
			this.queueing = false; // ping už nesmie hlásiť čakanie vo fronte
			clearInterval(this._queueT);
			await this.net.call('league/accept', { id: f.id, ok: 0 }).catch(() => null);
			await this.seek(false);
			return;
		}
		try {
			const r = await this.net.call('league/accept', { id: f.id, ok: 1 });
			if (r.matched) {
				this.found = null;
				this.queueing = false;
				clearInterval(this._queueT);
				this.seekSince = 0;
				this.hooks.queue('started');
				await this.ping(); // ping prinesie rozbehnutý zápas
			} else if (r.waiting) {
				f.mine = true;
				this.hooks.queue('accepted', f);
			} else {
				this.foundSync(null, false);
			}
		} catch (e) {
			this.hooks.toast(e.message);
		}
	}

	async join(id) {
		if (this._joining) {
			return;
		}
		this._joining = true;
		try {
			const m = await this.net.call('match/' + id + '?t=' + Date.now(), null, 'GET');
			if (m.status !== 'active') {
				this.hooks.toast(m.status === 'paused' ? _t('Partia je prerušená.') : _t('Partia už skončila.'));
				return;
			}
			this.matchId = m.id;
			this.info = m;
			this.played = new Set();
			this.queue = [];
			this.pendingShot = null;
			this.myId = m.players[m.me].id;
			this.opp = m.players[1 - m.me].id;
			this.oppOnline = this.rtc.isOpen(this.opp, 'match');
			this.game.startMatch(m);
			this.hooks.started(m);
			this.recover(m);
			this.matchPeer();
			this._preKey = undefined;
			this.applyInfo(m); // 0.44.0: žreb pred zápasom a Rudo
		} catch (e) {
			this.hooks.toast(e.message);
		} finally {
			this._joining = false;
		}
	}

	/** Po obnovení stránky: rozohraný úder sa prehrá (vlastný sa znova vyhodnotí a odošle). */
	recover(m) {
		const s = m.shot;
		if (s && s.seq === m.seq + 1) {
			this.played.add(s.seq);
			this.game.playRemote(s, s.by === m.me);
		}
	}

	/** text0 pre mňa, wtext pre divákov (bez „ty“, rovnaký od oboch hráčov). */
	stopMatch(text0, wtext) {
		this.flags = {};
		this.remoteCue = null;
		this._rcKey = '';
		const text = (text0 || '') + (this.stopMatchText || '');
		this.stopMatchText = '';
		if (this.watchers().length) {
			this.closeWatchers(wtext || _t('Zápas skončil.'));
		}
		clearTimeout(this._retryT);
		const opp = this.opp;
		this.opp = 0;
		this.oppOnline = false;
		this.pendingShot = null;
		setTimeout(() => this.rtc.close(opp, 'match'), 1500); // súper ešte dostane posledný stav
		this.matchId = 0;
		this.myRack = null;
		this.info = null;
		this.queue = [];
		this.aimTarget = null;
		this.game.endMatch();
		this.hooks.ended(text);
	}

	/**
	 * Faul za čas v ligovom zápase: pošle ho hráč na rade (vypršal mu čas na ťah), alebo súper, keď hráč na rade
	 * nereaguje. Server overí čas od začiatku ťahu; nový stav ide súperovi a divákom priamo.
	 */
	async timeout() {
		const g = this.game;
		const m = g.match;
		if (!m || !this.matchId || this._toBusy || (this._toSeq === m.seq && Date.now() < this._toNext)) {
			return;
		}
		this._toBusy = true;
		this._toSeq = m.seq;
		this._toNext = Date.now() + 2500; // server ešte nepustil: skúsi sa znova o chvíľu
		let st;
		let seq;
		try {
			({ st, seq } = await g.timeFoulState());
		} catch (e) {
			this._toBusy = false;
			return; // server nedostupný: skúsi sa znova
		}
		try {
			const r = await this.net.call('timeout', { id: this.matchId, seq, state: st });
			if (r && r.ok && g.match && g.match.seq < seq) {
				g.applyState(st, seq);
				this.rtcSendOpp({ k: 'settle', seq, state: st });
				this.wsend(this.matchWState());
			}
			if (r && r.match) {
				this.rtcSendOpp({ k: 'info', m: r.match });
				this.applyInfo(r.match);
			}
		} catch (e) {
			/* čas na serveri ešte nevypršal alebo výpadok: ďalší pokus o chvíľu */
		}
		this._toBusy = false;
	}

	/** Vzdať frame (zápas na viac framov): nový stav zostaví server, ide súperovi a divákom. */
	async concedeFrame() {
		const g = this.game;
		const m = g.match;
		if (!m || !this.matchId || this._concBusy) {
			return;
		}
		this._concBusy = true;
		try {
			await this.flush();
			const r = await this.net.call('concede', { id: this.matchId, seq: m.seq + 1 });
			if (r && r.match) {
				this.rtcSendOpp({ k: 'info', m: r.match });
				this.applyInfo(r.match);
			}
		} catch (e) {
			this.hooks.toast(e.message || _t('Frame sa nepodarilo vzdať.'));
		}
		this._concBusy = false;
	}

	/** Po súperovom faule: again = pošlem súpera hrať znova (stav ide súperovi, divákom a na server), inak hrám sám. */
	foulChoice(again, rep = false) {
		const r = this.game.foulChoice(again, rep);
		if (r) {
			this.send('choice', { seq: r.seq, state: r.st, rep: r.rep ? 1 : 0 });
		}
	}

	/** Model tága hráča na rade (od súpera alebo pre diváka od sledovaného hráča). Mení sa len pri zmene. */
	setRemoteCue(c) {
		if (!c || typeof c !== 'object' || typeof c.id !== 'string') {
			return;
		}
		const k = JSON.stringify(c);
		if (k !== this._rcKey) {
			this._rcKey = k;
			this.remoteCue = c;
		}
	}

	/** Moje tágá na stojane na štadióne: súperovi a mojim divákom (aj po nadviazaní spojenia). */
	sendRack(r) {
		this.myRack = r;
		if (!this.matchId) {
			return;
		}
		this.rtcSendOpp({ k: 'rack', ...r });
		this.wsend({ k: 'w-rack', ...r });
	}

	/** Kriedovanie v kresle (F3 v F7): súperovi a mojim divákom. */
	sendChalk(c) {
		if (!this.matchId) {
			return;
		}
		this.rtcSendOpp({ k: 'chalk', ...c });
		this.wsend({ k: 'w-chalk', ...c });
	}

	/** Bodové svetlá na štadióne (F12): súperovi a divákom. */
	sendLights(on) {
		if (!this.matchId) {
			return;
		}
		this.rtcSendOpp({ k: 'lights', on: !!on });
		this.wsend({ k: 'w-lights', on: !!on });
	}

	rtcSendOpp(msg) {
		return this.opp ? this.rtc.send(this.rtc.get(this.opp, 'match'), msg) : false;
	}

	/** Môj úder a výsledok: hneď súperovi a divákom priamo, na server do záznamu partie. */
	send(type, d) {
		if (!this.matchId) {
			return;
		}
		const g = this.game;
		if (type === 'shot') {
			const shot = { ...d.shot, seq: d.seq, by: g.match.me };
			this.rtcSendOpp({ k: 'shot', shot });
			this.wsend({ k: 'w-shot', seq: d.seq, before: snapshot(g.balls), shot });
		} else if (type === 'settle' || type === 'choice') {
			this.rtcSendOpp({ k: 'settle', seq: d.seq, state: d.state });
			this.wsend(this.matchWState());
		}
		this.queue.push({ type, d: { id: this.matchId, ...d } });
		this.flush();
	}

	async flush() {
		if (this.sending) {
			return this._flushP;
		}
		this.sending = true;
		this._flushP = (async () => {
			while (this.queue.length) {
				const it = this.queue[0];
				try {
					const r = await this.net.call(it.type, it.d);
					this.queue.shift();
					if (r && r.fixed && r.match && r.match.state) {
						// server úder prehral a výsledok vyšiel inak: platí stav servera, súperovi aj divákom (0.11.1)
						this.applyFix(r.match);
						this.rtcSendOpp({ k: 'fix', m: r.match });
					}
					if (r && r.match) {
						// stav uloženej partie (koniec partie, liga): súperovi priamo a sebe
						this.rtcSendOpp({ k: 'info', m: r.match });
						this.applyInfo(r.match);
					}
				} catch (e) {
					if (e.net || (e.status && e.status >= 500)) {
						this.hooks.status();
						await new Promise((r) => setTimeout(r, 2000)); // výpadok: skúsiť znova
					} else {
						this.queue.shift(); // server úder odmietol
						// 0.72.2: hra nesmie pokračovať mimo servera – hneď sa zosúladí so stavom servera
						if (it.type === 'shot' || it.type === 'settle' || it.type === 'choice') {
							this.queue = [];
							this.resyncServer(e.message);
						}
					}
				}
			}
			this.sending = false;
			this.hooks.status();
		})();
		return this._flushP;
	}

	/** Volá sa v každom snímku: mierenie súperovi a divákom, odložený úder a výsledok súpera. */
	update(dt, aim) {
		if (!this.matchId) {
			return;
		}
		const g = this.game;
		const now = performance.now();
		const step = this._lastNow ? now - this._lastNow : 0;
		this._lastNow = now;
		// mierenie posielam, keď som na rade (súper a diváci vidia moje tágo)
		this._aimT += step;
		if (aim && g.myTurn && (g.state === 'aim' || g.state === 'place') && this._aimT >= AIM_MS) {
			const a = { seq: g.match.seq, dir: +aim.dir.toFixed(4), cx: +aim.cx.toFixed(4), cz: +aim.cz.toFixed(4), pull: +aim.pull.toFixed(3), side: +aim.side.toFixed(2), top: +aim.top.toFixed(2), place: g.state === 'place' ? 1 : 0, rest: aim.rest || 0, ch: aim.ch === undefined ? -1 : aim.ch }; // rest = nádstavec, ch = kriedovanie
			const key = JSON.stringify(a);
			// moje tágo (model) pribalím na začiatku ťahu, pri zmene a potom každé 2 s: súper a diváci vidia rovnaké tágo
			this._cueT = (this._cueT || 0) + step;
			const ck = aim.cue ? aim.cue.id + ':' + g.match.seq : '';
			const sendCue = aim.cue && (ck !== this._cueKey || this._cueT >= 2000);
			if (key !== this._aimSent || sendCue) {
				this._aimT = 0;
				this._aimSent = key;
				if (sendCue) {
					a.cue = aim.cue;
					this._cueKey = ck;
					this._cueT = 0;
				}
				this.rtcSendOpp({ k: 'aim', a });
				this.wsend({ k: 'w-aim', a });
			}
		}
		if (this.pendingShot) {
			this.takeShot();
		}
		// výsledok súperovho úderu prišiel, keď ešte bežala simulácia: použiť po jej skončení
		if (this.pendingInfo && g.state === 'wait') {
			const p = this.pendingInfo;
			this.pendingInfo = null;
			this.applyInfo(p);
		}
		if (this._fixLater && g.state !== 'moving') {
			const f = this._fixLater;
			this._fixLater = null;
			this.applyFix(f, !!f._force);
		}
	}

	/** Žreb pred zápasom (0.44.0): d = { rps } alebo { pick } alebo { rudo }. */
	async prematch(d) {
		if (!this.matchId) {
			return;
		}
		try {
			const r = await this.net.call('prematch', { id: this.matchId, ...d });
			if (r && r.match) {
				this.applyInfo(r.match);
			}
		} catch (e) {
			if (this.hooks.toast) {
				this.hooks.toast(e.message);
			}
		}
	}

	/**
	 * 0.72.2: server odmietol môj úder alebo výsledok – stôl, poradie a ťah sa prevezmú zo servera (aj súperovi),
	 * aby partia nepokračovala len v prehliadačoch a koniec zápasu sa zapísal.
	 */
	async resyncServer(why) {
		if (!this.matchId || this._resyncing) {
			return;
		}
		this._resyncing = true;
		try {
			const g = this.game;
			const m = await this.net.call('match/' + this.matchId + '?t=' + Date.now(), null, 'GET');
			if (g.match && m && m.id === this.matchId && m.state && m.status === 'active') {
				if (g.state === 'moving' && g.physics && g.physics.skipToEnd) {
					g.physics.skipToEnd();
				}
				g.applyState(m.state, m.seq);
				this.syncTurn(m);
				this.rtcSendOpp({ k: 'fix', m, force: 1 });
				this.wsend(this.matchWState());
				if (this.hooks.toast) {
					this.hooks.toast(_t('Server úder neprijal ({why}), stôl je znova podľa servera.', { why: why || '?' }));
				}
			}
			this.applyInfo(m);
		} catch (e) {
			/* skúsi sa pri ďalšom čítaní */
		} finally {
			this._resyncing = false;
		}
	}

	/** Jedno načítanie uloženej partie zo servera (po obnovení spojenia alebo keď server partiu ukončil). */
	async poll() {
		this._polling = true;
		try {
			const m = await this.net.call('match/' + this.matchId + '?t=' + Date.now(), null, 'GET');
			this.applyInfo(m);
		} catch (e) {
			if (e.status === 403 || e.status === 404) {
				this.stopMatch(_t('Partia sa nenašla.'));
			}
			this.hooks.status();
		} finally {
			this._polling = false;
		}
	}

	/** Oprava výsledku úderu serverom: stav servera prepíše aj rovnaký ťah (seq), aby sa stoly zhodovali. */
	applyFix(m, force = false) {
		const g = this.game;
		if (!g.match || m.id !== this.matchId || !m.state || (m.seq < g.match.seq && !force)) {
			return;
		}
		if (g.state === 'moving') {
			this._fixLater = force ? { ...m, _force: 1 } : m; // dobehne úder, potom
			return;
		}
		g.applyState(m.state, m.seq);
		this.wsend(this.matchWState());
		if (this.hooks.toast) {
			this.hooks.toast(_t('Rozhodca (server) prehral úder a výsledok opravil, stôl je podľa servera.'));
		}
	}

	/**
	 * Časomiera ligy podľa servera: začiatok ťahu sa prevezme zo servera (turnat), prepočítaný na hodiny prehliadača.
	 * Len keď údaj patrí presne k ťahu na stole a čas beží (nie počas úderu); inak ostane miestny odhad.
	 */
	syncTurn(m) {
		const g = this.game;
		const gm = g.match;
		if (!gm || !m || !(m.league || m.clock > 0) || !(m.turnat > 0) || !(m.nowms > 0) || m.tseq !== m.seq || m.seq !== gm.seq || !gm.turnAt || g.state === 'moving') {
			return;
		}
		if (m.shot && m.shot.seq === gm.seq + 1) {
			return; // úder už beží
		}
		const off = m.nowms - Date.now(); // o koľko idú hodiny servera napred
		gm.turnAt = m.turnat * 1000 + 500 - off; // turnat je v celých sekundách: stred sekundy
	}

	applyInfo(m) {
		const g = this.game;
		if (!g.match || m.id !== this.matchId) {
			return;
		}
		this.info = m;
		if (!!m.research !== !!this._research) {
			this._research = !!m.research; // upozornenie: admin testuje pomocníka (AI)
			this.hooks.status();
		}
		const opp = m.players[1 - m.me];
		if (opp.online !== this.oppOnline) {
			this.oppOnline = opp.online;
			this.hooks.status();
		}
		g.match.players = m.players;
		g.match.status = m.status;
		// 0.44.0: žreb pred zápasom a Rudo pre celý zápas
		const preKey = JSON.stringify(m.pre || null);
		g.match.pre = m.pre || null;
		g.match.rudo = m.rudo === true || m.rudo === false ? m.rudo : null; // 0.72.2: null = hráči sa nezhodli
		g.match.rlang = m.rlang === 'sk' || m.rlang === 'en' ? m.rlang : '';
		if (preKey !== this._preKey) {
			this._preKey = preKey;
			if (this.hooks.pre) {
				this.hooks.pre(m.pre || null, m);
			}
		}
		clearTimeout(this._preT);
		if (m.pre && !m.pre.done && m.status === 'active') {
			this._preT = setTimeout(() => this.matchId === m.id && this.poll(), 1500); // kým beží žreb, stav sa obnovuje
		}
		this.syncTurn(m);
		if (m.status === 'finished' && !(m.seq > g.match.seq)) {
			const won = m.winner === m.players[m.me].id;
			this.lastResult = { id: m.id, won, league: !!m.league }; // úspechy: výhra v partii a v lige (0.32.0)
			const ed = m.elo && m.elo[m.me] && m.edel ? m.edel[m.me] : 0;
			const lg = m.league ? ` Liga: ${won ? '+' : '-'}${Math.max(0, m.delta)} bodov.${ed ? ` ELO ${m.elo[m.me] - ed} → ${m.elo[m.me]} (${ed > 0 ? '+' : '−'}${Math.abs(ed)}).` : ''}` : '';
			this.lastLeague = !!m.league;
			this.stopMatchText = lg;
			const wi = m.players.findIndex((p) => p.id === m.winner);
			if (m.league && wi >= 0) {
				// koniec ligového zápasu na štadióne: tabuľa s víťazom a konfety (aj divákom)
				const best = (g.match && g.match.best) || [0, 0];
				this.lastFiesta = {
					winner: m.players[wi].name,
					result: `${m.players[0].name} ${m.scores[0]} : ${m.scores[1]} ${m.players[1].name}`,
					lines: [m.result === 'disq' ? _t('{n} diskvalifikovaný za nešportové správanie', { n: m.players[1 - wi].name }) : m.result === 'resign' ? _t('{n} sa vzdal partie', { n: m.players[1 - wi].name }) : m.result === 'disconnect' ? _t('{n} stratil spojenie', { n: m.players[1 - wi].name }) : m.result === 'timeout' ? _t('rozhodol čas') : _t('Najvyššia séria: {n}', { n: Math.max(best[0] || 0, best[1] || 0) }), _t('Liga: víťaz +{n} bodov', { n: Math.max(0, m.delta || 0) }) + (m.elo && m.elo[wi] ? ` · ELO ${m.elo[wi]} (+${Math.abs(m.edel[wi])})` : '')],
					winId: m.winner,
				};
				this.wsend({ k: 'w-over', f: this.lastFiesta });
			}
			const L = wi < 0 ? null : m.players[1 - wi].name;
			const W = wi < 0 ? null : m.players[wi].name;
			const wtext = wi < 0 ? _t('Zápas skončil.') : m.result === 'disq' ? _t('{l} je diskvalifikovaný, víťaz {w}.', { l: L, w: W }) : m.result === 'disconnect' ? _t('{l} stratil spojenie, víťaz {w}.', { l: L, w: W }) : m.result === 'resign' ? _t('{l} sa vzdáva partie, víťaz {w}.', { l: L, w: W }) : _t('Zápas skončil, víťaz {w}, skóre {a} : {b}.', { w: W, a: m.scores[wi], b: m.scores[1 - wi] });
			const o = { n: opp.name, a: m.scores[m.me], b: m.scores[1 - m.me] };
			this.stopMatch(m.result === 'disq' ? (won ? _t('{n} je diskvalifikovaný za nešportové správanie. Víťazstvo je tvoje!', o) : _t('Rozhodca ťa diskvalifikoval za opakované nešportové správanie. Zápas je prehratý.')) : m.result === 'disconnect' ? (won ? _t('{n} stratil spojenie a zápas prehral. Víťazstvo je tvoje!', o) : _t('Stratil si spojenie so zápasom a zápas je prehratý.')) : m.result === 'resign' ? (won ? _t('{n} sa vzdáva partie. Víťazstvo je tvoje!', o) : _t('Partia je vzdaná.')) : won ? _t('Víťazstvo je tvoje! Skóre {a} : {b}.', o) : _t('Víťaz partie: {n}, skóre {b} : {a}.', o), wtext);
			return;
		}
		if (m.status === 'annulled') {
			if (m.result === 'cheat' || m.result === 'admin') {
				// 0.34.0: zrušené pre podozrenie z podvádzania (alebo správcom)
				this.stopMatch(m.result === 'cheat' ? _t('Zápas je zrušený: kontrola férovej hry zistila údery, ktoré nehrá človek. Body sa nepočítajú.') : _t('Zápas zrušil správca. Body sa nepočítajú.'), _t('Zápas je zrušený.'));
				return;
			}
			this.stopMatch(_t('Ligový zápas je zrušený: obom hráčom vypadlo spojenie. Body sa nepočítajú.'), _t('Zápas je zrušený, obom hráčom vypadlo spojenie.'));
			return;
		}
		if (m.status === 'paused') {
			this.stopMatch(_t('Partia je prerušená ({why}). Dokončiť sa dá v ponuke Poslať výzvu, Rozohrané partie.', { why: this.oppOnline ? _t('súper ju prerušil') : _t('súper dlho neodpovedal') }), _t('Zápas je prerušený.'));
			return;
		}
		if (m.seq > g.match.seq) {
			// nový stav po údere (súperovom, alebo môj z inej karty prehliadača)
			if (g.state === 'moving') {
				this.pendingInfo = m;
				return;
			}
			if (this.queue.length) {
				return; // ešte odosielam vlastný výsledok
			}
			this.aimTarget = null;
			g.applyState(m.state, m.seq);
			this.syncTurn(m);
			this.wsend(this.matchWState());
			if (m.status === 'finished') {
				this.applyInfo(m);
			}
			return;
		}
		if (m.shot && m.shot.seq === g.match.seq + 1 && m.shot.by !== m.me && !this.played.has(m.shot.seq)) {
			this.pendingShot = m.shot; // rozohraný súperov úder uložený na serveri
			this.takeShot();
		}
	}

	/** Liga: aktuálna sezóna, moje miesto, tabuľky štyroch líg, živí hráči z mojej a susedných líg. */
	async league() {
		try {
			return await this.net.call('league?t=' + Date.now(), null, 'GET');
		} catch (e) {
			return null;
		}
	}

	async leagueArchive() {
		try {
			return await this.net.call('league/archive?t=' + Date.now(), null, 'GET');
		} catch (e) {
			return null;
		}
	}

	/** Rebríček o najlepšie skóre. */
	async scores() {
		try {
			return await this.net.call('scores?t=' + Date.now(), null, 'GET');
		} catch (e) {
			return null;
		}
	}

	/**
	 * Tep hry o skóre (0.40.3): vstupy úderov sa priebežne hlásia serveru (každých 8 úderov alebo po minúte),
	 * pri zápise výsledku ich server porovná so zápisom frame-u. force = poslať hneď (pred zápisom výsledku).
	 */
	async soloBeat(so, force) {
		if (!so || !Array.isArray(so.log) || !so.fid || this._beating) {
			return;
		}
		const n = so.log.length;
		const due = n > (so.bn || 0) && (force || !so.bn || n - so.bn >= 8 || Date.now() - (this._beatAt || 0) > 60000);
		if (!due) {
			return;
		}
		this._beating = true;
		try {
			const from = so.bn || 0;
			const r = await this.net.call('solo/beat', { fid: so.fid, from, s: so.log.slice(from).map((e) => e.s) });
			if (r && r.ok) {
				so.bn = n;
				this._beatAt = Date.now();
			}
		} catch (e) {
			if (e.status === 409) {
				so.bn = 0; // server nemá začiatok frame-u: pošle sa celý znova
			}
		}
		this._beating = false;
	}

	/** Uloží dohraný frame; pri výpadku skúsi znova. */
	async saveScore(r) {
		for (let i = 0; i < 5; i++) {
			try {
				return await this.net.call('score', r);
			} catch (e) {
				if (!e.net) {
					return { error: e.message };
				}
				await new Promise((res) => setTimeout(res, 3000));
			}
		}
		return { error: _t('Skóre sa nepodarilo uložiť, spojenie so serverom nefunguje.') };
	}

	/** Text o stave spojenia a súpera pre lištu (prázdny, keď je všetko v poriadku). */
	statusText() {
		if (this.inMatch && this.info && this.info.research) {
			return _t('⚠ Admin v tomto zápase testuje pomocníka (AI) na výskumné účely. Zápas sa nepočíta do ligy ani ELO.');
		}
		if (this.net.down) {
			return _t('Spojenie so serverom sa prerušilo, skúšam znova. Partia je uložená.');
		}
		if (this.inMatch && !this.rtc.supported) {
			return _t('Prehliadač nepodporuje priame spojenie WebRTC, partia so súperom nemôže pokračovať.');
		}
		if (this.inMatch && this.rtcNotOwner) {
			return _t('Zápas máš otvorený aj v inom okne (karta, aplikácia alebo iné zariadenie) – priame spojenie so súperom beží tam. Hrať sa dá aj tu, ale zavri ostatné okná.');
		}
		if (this.inMatch && this.opp && (!this.oppOnline || !this.rtc.isOpen(this.opp, 'match'))) {
			// 0.30.1: priame spojenie vypadlo, ale server súpera vidí: partia ide ďalej cez server (záložné spojenie)
			const inf = this.info;
			const srvOpp = inf && inf.players && inf.players[1 - inf.me];
			if (srvOpp && srvOpp.online && !this.rtc.isOpen(this.opp, 'match')) {
				return this.rtcWasOpen !== this.matchId
					? _t('Nadväzujem priame spojenie so súperom. Partia zatiaľ beží cez server a dá sa hrať, len nevidíte navzájom mierenie.')
					: _t('Priame spojenie so súperom vypadlo. Partia pokračuje na záložnom spojení cez server a dá sa normálne dohrať, len nevidíte navzájom mierenie. Priame spojenie skúšam obnoviť.');
			}
			if (this.oppOnline) {
				return ''; // server ešte nepotvrdil súpera, priame spojenie sa práve nadväzuje
			}
			if (!srvOpp) {
				return _t('Nadväzujem spojenie so súperom.');
			}
			const lg = this.game.match && this.game.match.league;
			return lg
				? _t('Súper stratil spojenie so serverom. Partia na neho čaká; ak sa do 2 minút nevráti, zápas prehrá.')
				: _t('Súper stratil spojenie so serverom. Ak sa nevráti, po 10 minútach sa partia preruší a dá sa v nej pokračovať neskôr.');
		}
		return '';
	}
}
