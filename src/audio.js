/*
 * My Snooker: zvuky. Nahrávky z administrácie (My Snooker → Zvuky, MYSN_CONFIG.sounds) alebo zabudovaný
 * syntetizovaný zvuk, keď slot nemá súbor. Každý zvuk sa pri prehraní upraví podľa situácie: sila vyberie
 * vrstvu (jemný, stredný, tvrdý) a mení hlasitosť a farbu, tón podľa tága, náhodná zmena tónu proti
 * strojovosti. Priestor: zvuk vzniká na mieste v scéne (3D na slúchadlách cez HRTF, inak výrazné stereo),
 * poslucháč je kamera, k tomu dozvuk miestnosti (herňa, kancelária, štadión).
 */

/** Skupina slotu: stôl, miestnosť, diváci (hlasitosti v Nastaveniach). */
export function soundGroup(slot) {
	if (/^(amb-|door-|beep|tension|jingle-|clock-tick|notify|score|tut-|ui-)/.test(slot)) {
		return 'room';
	}
	if (/^(applause|ovation|crowd-|laugh|whistle|cough|shush|player-|rudo-)/.test(slot)) {
		return 'crowd';
	}
	return 'table'; // stôl, rozostavenie aj rozhodca
}

/** Úprava zvuku úderu tága: ťažšie tágo hlbšie, mäkká špica tupšia, tvrdá ostrejšia, bez kriedy ostrejšie, opotrebovaná tupšia a nižšia. */
export function cueMod(o = {}) {
	const wear = Math.max(0, Math.min(1, o.wear || 0));
	return {
		pitch: (o.mass ? -6 * Math.log2(o.mass / 540) : 0) - wear * 0.8,
		color: (o.tip === 'soft' ? -0.25 : o.tip === 'hard' ? 0.2 : 0) + (o.chalk === false ? 0.15 : 0) - wear * 0.35,
	};
}

const DEF = { vol: 100, pitch: 0, color: 0, vary: 4, sens: 100, room: 100 };
const ROOMS = { herna: { len: 0.55, wet: 0.16 }, office: { len: 0.32, wet: 0.08 }, living: { len: 0.4, wet: 0.1 }, stadium: { len: 2.3, wet: 0.34 }, alley: { len: 0.25, wet: 0.05 } }; // ulička vonku: takmer bez dozvuku
const AMB = { herna: 'amb-herna', office: 'amb-office', stadium: 'amb-stadium', alley: 'amb-alley' };

export class Sound {
	/** cfg = MYSN_CONFIG.sounds: slot → { urls, vol, pitch, color, vary, sens, room }. */
	constructor(cfg = {}) {
		this.ctx = null;
		this.enabled = true;
		this.volume = 0.8;
		this.cfg = cfg || {};
		this.bufs = {}; // slot → [AudioBuffer]
		this.gvol = { table: 1, room: 1, crowd: 1, rudo: 1 }; // rudo = komentátor Rudo (0.30.7)
		this.mode = 'hrtf'; // 'hrtf' (slúchadlá, 3D) alebo 'stereo' (reproduktory)
		this.roomName = 'herna';
		this._last = 0;
		this._count = 0;
		this._lastPick = {};
		this.amb = null;
		this.lang = 'sk'; // jazyk hlasov (rozhodca, diváci): súbory s jazykom sk/en, súbory bez jazyka hrajú vždy
		this._gl = {}; // slot → jazyk, v ktorom je načítaný
		this._gp = {}; // slot → sľub načítania
	}

	/** Súbory slotu pre aktuálny jazyk: bez jazyka vždy, s jazykom len zhodné (keď zhodné nie sú, všetky). */
	_pick(slot) {
		const c = this.cfg[slot];
		if (!c || !c.urls || !c.urls.length) {
			return null;
		}
		let idx = c.urls.map((u, i) => i);
		if (this.urlOk) {
			idx = idx.filter((i) => this.urlOk(slot, c.urls[i])); // 0.83.0 (vulgárne repliky Ruda)
			if (!idx.length) {
				return null;
			}
		}
		if (c.lang) {
			const rudo = /^rudo-/.test(slot); // 0.61.0: Rudo podľa jazyka hry (sk / en), bez nahrávky v jazyku mlčí
			const lg = rudo ? this.rudoLang || 'sk' : this.lang;
			const m = idx.filter((i) => (!c.lang[i] && !rudo) || c.lang[i] === lg);
			if (m.length) {
				idx = m;
			} else if (rudo) {
				return null;
			}
		}
		return { urls: idx.map((i) => c.urls[i]), w: idx.map((i) => (c.w || [])[i]) };
	}

	/** Načíta slot (raz pre jazyk); vráti sľub, true = má nahrávku. */
	ensure(slot, gap = 0) {
		const c = this.cfg[slot];
		const l = c && c.lang ? (/^rudo-/.test(slot) ? this.rudoLang || 'sk' : this.lang) : '';
		if (this._gl[slot] !== l || !this._gp[slot]) {
			this._gl[slot] = l;
			const p = this._pick(slot);
			this._gp[slot] = p && this.ctx ? this.load(slot, p.urls, p.w, gap).then((n) => n > 0) : Promise.resolve(false);
		}
		return this._gp[slot];
	}

	/** Zmena jazyka hlasov: sloty so súbormi v jazykoch sa načítajú znova. */
	setLang(l) {
		if (l === this.lang) {
			return;
		}
		this.lang = l;
		for (const slot of Object.keys(this._gl)) {
			if (this._gl[slot]) {
				delete this._gp[slot];
				if (!(this.cfg[slot] && this.cfg[slot].lazy)) {
					this.ensure(slot);
				}
			}
		}
	}

	/** Prehliadače dovolia zvuk až po kliknutí; voláme pri prvom dotyku. */
	unlock() {
		if (this.ctx) {
			if (this.ctx.state === 'suspended') {
				this.ctx.resume();
			}
			return;
		}
		const AC = window.AudioContext || window.webkitAudioContext;
		if (!AC) {
			this.enabled = false;
			return;
		}
		// 0.62.6: na mobile väčšia zvuková vyrovnávacia pamäť (slabší telefón nestíha = praskanie)
		const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
		let c;
		try {
			c = this.ctx = touch ? new AC({ latencyHint: 'playback' }) : new AC();
		} catch (e) {
			c = this.ctx = new AC();
		}
		this.master = c.createGain();
		this.master.gain.value = this.volume;
		// obmedzovač na konci: keď hrá naraz veľa zvukov (gule, publikum, Rudo), výstup nepretečie (chrčanie)
		this.limiter = c.createDynamicsCompressor();
		this.limiter.threshold.value = -3;
		this.limiter.knee.value = 2;
		this.limiter.ratio.value = 20;
		this.limiter.attack.value = 0.003;
		this.limiter.release.value = 0.25;
		this.master.connect(this.limiter).connect(c.destination);
		this.bus = {};
		for (const k of Object.keys(this.gvol)) {
			this.bus[k] = c.createGain();
			this.bus[k].gain.value = this.gvol[k];
			this.bus[k].connect(this.master);
		}
		// dozvuk: jeden konvolver pre miestnosť, do neho idú odbočky jednotlivých zvukov
		this.verb = c.createConvolver();
		this.verbOut = c.createGain();
		this.verb.connect(this.verbOut).connect(this.master);
		this.setRoom(this.roomName, true);
		// krátky šum na „klik“ (generované zvuky)
		const len = Math.floor(c.sampleRate * 0.05);
		this.noise = c.createBuffer(1, len, c.sampleRate);
		const d = this.noise.getChannelData(0);
		for (let i = 0; i < len; i++) {
			d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
		}
		this.loadAll();
	}

	/** Načíta nahrávky všetkých slotov (cesty sú z tej istej adresy ako hra). */
	/**
	 * Načíta nahrávky postupne (jeden súbor za druhým s malou pauzou), aby server nedostal naraz stovku
	 * požiadaviek (odpovedal by 429 Too Many Requests). Najprv zvuky stola, potom miestnosť, diváci a ostatné.
	 */
	async loadAll() {
		const order = (slot) => (/^(cue-|ball-|cushion-|pot-|break|chalk|place|rest|score)/.test(slot) ? 0 : /^(ref-|rudo-)/.test(slot) ? 1 : /^amb-/.test(slot) ? 2 : 3); // rozhodca a Rudo hneď po stole
		const list = Object.entries(this.cfg)
			.filter(([, c]) => c && c.urls && c.urls.length)
			.sort((a, b) => order(a[0]) - order(b[0]));
		for (const [slot, c] of list) {
			if (!c.lazy) {
				await this.ensure(slot, 120); // čísla rozhodcu (lazy) sa načítajú až pri hlásení
			}
		}
	}

	/** Načíta nahrávky slotu; weights = priorita každého súboru (1 zriedka až 5 často). */
	async load(slot, urls, weights = [], gap = 0) {
		const out = [];
		const w = [];
		for (let i = 0; i < urls.length; i++) {
			if (gap) {
				await new Promise((r) => setTimeout(r, gap));
			}
			try {
				let r = await fetch(urls[i], { credentials: 'same-origin' });
				if (r.status === 429) {
					await new Promise((ok) => setTimeout(ok, 3000)); // server chce pauzu: skúsiť ešte raz
					r = await fetch(urls[i], { credentials: 'same-origin' });
				}
				if (r.ok) {
					const data = await r.arrayBuffer();
					// dekódovanie s poistkou: keby sa zaseklo, ďalšie zvuky sa načítajú aj tak
					const buf = await Promise.race([new Promise((ok, no) => this.ctx.decodeAudioData(data, ok, no)), new Promise((ok) => setTimeout(() => ok(null), 8000))]);
					if (!buf) {
						continue;
					}
					out.push(buf);
					w.push(Math.max(1, +weights[i] || 3));
				}
			} catch (e) {
				/* súbor sa nedá načítať: slot ostane na generovanom zvuku */
			}
		}
		this.bufs[slot] = out;
		this.bw = this.bw || {};
		this.bw[slot] = w;
		if (slot === AMB[this.roomName]) {
			this.ambient(this.roomName);
		}
		return out.length;
	}

	/** Prepíše doladenie slotu (skúška v administrácii). */
	tune(slot, p) {
		this.cfg[slot] = { ...(this.cfg[slot] || {}), ...p };
	}

	setVolume(v) {
		this.volume = v;
		if (this.master) {
			this.master.gain.value = v;
		}
	}

	/** Stíši skupinu (napríklad divákov, kým hovorí komentátor) na factor na sec sekúnd, potom ju plynulo vráti. */
	duck(g, factor, sec) {
		const b = this.bus && this.bus[g];
		if (!b) {
			return;
		}
		const t = this.ctx.currentTime;
		const base = this.gvol[g];
		b.gain.cancelScheduledValues(t);
		b.gain.setValueAtTime(b.gain.value, t);
		b.gain.linearRampToValueAtTime(base * factor, t + 0.15);
		b.gain.setValueAtTime(base * factor, t + sec);
		b.gain.linearRampToValueAtTime(base, t + sec + 0.6);
	}

	setGroupVolume(g, v) {
		this.gvol[g] = v;
		if (this.bus && this.bus[g]) {
			this.bus[g].gain.value = v;
		}
	}

	setMode(m) {
		this.mode = m === 'stereo' ? 'stereo' : 'hrtf';
	}

	/** Miestnosť: dĺžka dozvuku a ambient (slučka) sa prepnú. */
	setRoom(name, force = false) {
		if (!ROOMS[name] || (!force && name === this.roomName && this.ctx)) {
			return;
		}
		this.roomName = name;
		if (!this.ctx) {
			return;
		}
		const R = ROOMS[name];
		const c = this.ctx;
		const n = Math.floor(c.sampleRate * R.len);
		const ir = c.createBuffer(2, n, c.sampleRate);
		for (let ch = 0; ch < 2; ch++) {
			const d = ir.getChannelData(ch);
			for (let i = 0; i < n; i++) {
				const t = i / n;
				d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.2) * (i < 40 ? i / 40 : 1);
			}
		}
		this.verb.buffer = ir;
		this.verbOut.gain.value = R.wet;
		this.ambient(name);
	}

	/** Ambient miestnosti: slučka s prelínaním (bez súboru ticho). */
	ambient(name) {
		if (!this.ctx) {
			return;
		}
		const c = this.ctx;
		const t = c.currentTime;
		if (this.amb) {
			const old = this.amb;
			old.g.gain.setTargetAtTime(0, t, 0.6);
			setTimeout(() => old.s.stop(), 3000);
			this.amb = null;
		}
		const slot = AMB[name];
		const b = slot && this.bufs[slot];
		if (!b || !b.length) {
			return;
		}
		const p = this.par(slot);
		const s = c.createBufferSource();
		s.buffer = b[Math.floor(Math.random() * b.length)];
		s.loop = true;
		s.playbackRate.value = Math.pow(2, p.pitch / 12);
		const g = c.createGain();
		g.gain.value = 0;
		g.gain.setTargetAtTime((p.vol / 100) * 0.5, t, 1.2);
		s.connect(g).connect(this.bus.room);
		s.start(t, Math.random() * Math.max(0, s.buffer.duration - 1));
		this.amb = { s, g };
	}

	/** Poslucháč = kamera (poloha a smer pohľadu), volá sa každý snímok. */
	setListener(cam) {
		if (!this.ctx || !cam) {
			return;
		}
		const L = this.ctx.listener;
		const p = cam.position;
		const e = cam.matrixWorld.elements;
		const f = { x: -e[8], y: -e[9], z: -e[10] };
		const u = { x: e[4], y: e[5], z: e[6] };
		if (L.positionX) {
			const t = this.ctx.currentTime;
			L.positionX.setTargetAtTime(p.x, t, 0.02);
			L.positionY.setTargetAtTime(p.y, t, 0.02);
			L.positionZ.setTargetAtTime(p.z, t, 0.02);
			L.forwardX.setTargetAtTime(f.x, t, 0.02);
			L.forwardY.setTargetAtTime(f.y, t, 0.02);
			L.forwardZ.setTargetAtTime(f.z, t, 0.02);
			L.upX.setTargetAtTime(u.x, t, 0.02);
			L.upY.setTargetAtTime(u.y, t, 0.02);
			L.upZ.setTargetAtTime(u.z, t, 0.02);
		} else {
			L.setPosition(p.x, p.y, p.z);
			L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
		}
	}

	par(slot) {
		return { ...DEF, ...(this.cfg[slot] || {}) };
	}

	has(slot) {
		return !!(this.bufs[slot] && this.bufs[slot].length);
	}

	_ok() {
		return this.enabled && this.ctx && this.ctx.state === 'running';
	}

	/** Obmedzí počet zvukov naraz (pri rozbití je nárazov veľa). */
	_allow() {
		const now = this.ctx.currentTime;
		if (now - this._last > 0.03) {
			this._count = 0;
		}
		this._last = now;
		this._count++;
		return this._count <= 5;
	}

	/** Výstup zvuku: priestor (pos = {x, y, z} v scéne) alebo stred, skupina a odbočka do dozvuku. */
	_out(pos, group, room = 1, dist = null) {
		const c = this.ctx;
		const g = c.createGain();
		let head = g;
		if (pos) {
			const pn = c.createPanner();
			pn.panningModel = this.mode === 'hrtf' ? 'HRTF' : 'equalpower';
			pn.distanceModel = 'inverse';
			pn.refDistance = dist ? dist.ref : 1.2;
			pn.rolloffFactor = dist ? dist.roll : 0.8;
			if (pn.positionX) {
				pn.positionX.value = pos.x;
				pn.positionY.value = pos.y;
				pn.positionZ.value = pos.z;
			} else {
				pn.setPosition(pos.x, pos.y, pos.z);
			}
			g.connect(pn);
			g.panner = pn; // poloha sa dá meniť (gúľanie)
			head = pn;
		}
		head.connect(this.bus[group] || this.master);
		if (room > 0) {
			const s = c.createGain();
			s.gain.value = room;
			head.connect(s).connect(this.verb);
		}
		return g;
	}

	/**
	 * Prehrá nahrávku slotu. o = { vel 0..1 (sila), pos, pitch (poltóny navyše), color (−1..1 navyše), gain }.
	 * Vráti false, keď slot nemá nahrávku (volajúci zahrá generovaný zvuk).
	 */
	play(slot, o = {}) {
		if (!this._ok() || !this.has(slot)) {
			return false;
		}
		const c = this.ctx;
		const p = this.par(slot);
		const list = this.bufs[slot];
		// náhodný variant podľa priority (vyššia priorita = častejšie), ten istý nie dvakrát po sebe
		const W = (this.bw && this.bw[slot]) || [];
		const wt = (k) => (k === this._lastPick[slot] && list.length > 1 ? 0 : W[k] || 3);
		let sum = 0;
		for (let k = 0; k < list.length; k++) {
			sum += wt(k);
		}
		let r = Math.random() * sum;
		let i = 0;
		for (; i < list.length - 1; i++) {
			r -= wt(i);
			if (r < 0) {
				break;
			}
		}
		if (typeof o.pick === 'number' && list.length) {
			i = Math.abs(Math.floor(o.pick)) % list.length; // daný variant (u všetkých hráčov a divákov rovnaký)
		}
		this._lastPick[slot] = i;
		const vel = Math.max(0, Math.min(1, o.vel === undefined ? 0.6 : o.vel));
		const sens = p.sens / 100;
		const s = c.createBufferSource();
		s.buffer = list[i];
		if (o.raw) {
			// pôvodný súbor bez úprav (skúška v administrácii): bez tónu, farby, priestoru a dozvuku
			s.connect(this.master);
			s.start();
			return true;
		}
		const semis = p.pitch + (o.pitch || 0) + (Math.random() * 2 - 1) * (p.vary / 100) * 12 * 0.25;
		s.playbackRate.value = Math.pow(2, semis / 12);
		// farba: zápor zatlmí (dolná priepusť), plus zjasní (výšky); tvrdší úder je jasnejší
		const col = Math.max(-1, Math.min(1, p.color / 100 + (o.color || 0) + sens * (vel - 0.6) * 0.7));
		const lp = c.createBiquadFilter();
		lp.type = 'lowpass';
		lp.frequency.value = col < 0 ? 20000 * Math.pow(2, col * 4.5) : 20000;
		lp.Q.value = 0.5;
		const hs = c.createBiquadFilter();
		hs.type = 'highshelf';
		hs.frequency.value = 3200;
		hs.gain.value = col > 0 ? col * 9 : 0;
		const out = this._out(o.pos || null, o.group || soundGroup(slot), (p.room / 100) * (o.room === undefined ? 1 : o.room), o.dist || null);
		out.gain.value = (p.vol / 100) * (o.gain === undefined ? 1 : o.gain) * (1 - sens + sens * Math.pow(Math.max(0.03, vel), 1.2));
		s.connect(lp).connect(hs).connect(out);
		s.start(c.currentTime + (o.delay || 0));
		if (this.onPlay) {
			try {
				this.onPlay(slot, s.buffer.duration / s.playbackRate.value, o.delay || 0); // 0.80.4: diváci tlieskajú so zvukom
			} catch (e) {
				// reakcia divákov nesmie pokaziť zvuk
			}
		}
		return true;
	}

	/**
	 * Zvuk vo vrstvách podľa sily: base-soft, base-medium, base-hard (chýbajúca vrstva sa nahradí susednou),
	 * medzi vrstvami sa plynulo prelína. Vráti false, keď nemá žiadnu nahrávku.
	 */
	layered(base, o = {}) {
		const L = ['soft', 'medium', 'hard'].map((k) => `${base}-${k}`).filter((s) => this.has(s));
		if (!L.length) {
			return false;
		}
		const vel = Math.max(0, Math.min(1, o.vel === undefined ? 0.6 : o.vel));
		if (L.length === 1) {
			return this.play(L[0], o);
		}
		const x = vel * (L.length - 1);
		const a = Math.min(L.length - 2, Math.floor(x));
		const w = x - a;
		const g = o.gain === undefined ? 1 : o.gain;
		if (w < 0.97) {
			this.play(L[a], { ...o, gain: g * Math.cos((w * Math.PI) / 2) });
		}
		if (w > 0.03) {
			this.play(L[a + 1], { ...o, gain: g * Math.sin((w * Math.PI) / 2) });
		}
		return true;
	}

	/* ---------- generované zvuky (náhrada, kým slot nemá nahrávku) ---------- */

	_tone(freq, dur, gain, type = 'sine', drop = 0.5, out = null) {
		const t = this.ctx.currentTime;
		const o = this.ctx.createOscillator();
		const g = this.ctx.createGain();
		o.type = type;
		o.frequency.setValueAtTime(freq, t);
		o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * drop), t + dur);
		g.gain.setValueAtTime(gain, t);
		g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
		o.connect(g).connect(out || this.bus.table);
		o.start(t);
		o.stop(t + dur + 0.02);
	}

	_click(freq, q, gain, rate = 1, out = null) {
		const t = this.ctx.currentTime;
		const s = this.ctx.createBufferSource();
		s.buffer = this.noise;
		s.playbackRate.value = rate;
		const f = this.ctx.createBiquadFilter();
		f.type = 'bandpass';
		f.frequency.value = freq;
		f.Q.value = q;
		const g = this.ctx.createGain();
		g.gain.value = gain;
		s.connect(f).connect(g).connect(out || this.bus.table);
		s.start(t);
	}

	/** Úspech získaný (0.32.0): nahrávka slotu ach, inak generované cinknutie (trojzvuk, vyšší stupeň plnší). */
	ding(tier = 1) {
		if (!this._ok() || this.fx('ach')) {
			return;
		}
		const { out, k } = this._synthOut('ach', null);
		const notes = [1046.5, 1318.5, 1568, 2093].slice(0, Math.max(2, Math.min(4, tier + 1)));
		notes.forEach((f, i) =>
			setTimeout(() => {
				if (this._ok()) {
					this._tone(f * k, 0.5, 0.12, 'sine', 1, out);
					this._tone(f * k * 2.01, 0.25, 0.04, 'sine', 1, out);
				}
			}, i * 90)
		);
	}

	/**
	 * Upozornenie (0.44.1): invite = prišla pozvánka na partiu, chat = nová správa v chate, info = iné (výzva prijatá
	 * alebo odmietnutá, kamarát z pozvánky prišiel). Nahrávka slotu notify-invite, notify-chat, notify-info, inak
	 * generovaný tón (pozvánka zvonček ding-dong, chat jemné pípnutie, info krátky signál).
	 */
	notice(kind = 'info') {
		const slot = 'notify-' + kind;
		if (!this._ok() || this.fx(slot)) {
			return;
		}
		const { out, k } = this._synthOut(slot, null);
		const seq = kind === 'invite' ? [[784, 0.35, 0.2], [659, 0.5, 0.18]] : kind === 'chat' ? [[1175, 0.12, 0.09], [1568, 0.16, 0.08]] : [[880, 0.18, 0.12]];
		seq.forEach(([f, d, g], i) =>
			setTimeout(() => {
				if (this._ok()) {
					this._tone(f * k, d, g, 'sine', 0.98, out);
					this._tone(f * k * 2, d * 0.6, g * 0.25, 'sine', 0.98, out);
				}
			}, i * (kind === 'invite' ? 260 : 110))
		);
	}

	/** 0.52.1 klik na tlačidlo: nahrávka slotu ui-click, inak jemný generovaný „tik“. */
	uiClick() {
		if (!this._ok() || this.fx('ui-click')) {
			return;
		}
		const { out, k } = this._synthOut('ui-click', null);
		this._click(4200 * k, 1.4, 0.22, 1.8, out);
		this._tone(1900 * k, 0.03, 0.035, 'sine', 0.7, out);
	}

	/** 0.55.0 hlas tutoriálu: jedna veta zo súboru (predošlá sa zastaví); hrá v skupine Tutoriál bez priestoru. */
	tutVoice(url) {
		this.tutVoiceStop();
		if (!url || !this._ok()) {
			return;
		}
		const id = (this._tvId = (this._tvId || 0) + 1);
		this._tvBuf = this._tvBuf || {};
		const go = (buf) => {
			if (id !== this._tvId || !buf || !this._ok()) {
				return;
			}
			const src = this.ctx.createBufferSource();
			src.buffer = buf;
			const out = this._out(null, soundGroup('tut-step'), 0);
			out.gain.value = 1.1;
			src.connect(out);
			src.start();
			this._tvSrc = src;
		};
		if (this._tvBuf[url]) {
			go(this._tvBuf[url]);
			return;
		}
		fetch(url, { credentials: 'same-origin' })
			.then((r) => (r.ok ? r.arrayBuffer() : null))
			.then((data) => data && new Promise((ok, no) => this.ctx.decodeAudioData(data, ok, no)))
			.then((buf) => {
				if (buf) {
					this._tvBuf[url] = buf;
				}
				go(buf);
			})
			.catch(() => {});
	}

	tutVoiceStop() {
		this._tvId = (this._tvId || 0) + 1;
		if (this._tvSrc) {
			try {
				this._tvSrc.stop();
			} catch (e) {
				/* už dohral */
			}
			this._tvSrc = null;
		}
	}

	/** 0.49.0 tutoriál: zvuk scény (slot z nastavení); sloty tut-* bez nahrávky zahrajú generovaný tón. */
	tutor(slot) {
		if (!slot || !this._ok() || this.fx(slot) || !/^tut-/.test(slot)) {
			return;
		}
		const { out, k } = this._synthOut(slot, null);
		const seq = {
			'tut-ok': [[784, 0.14, 0.1], [1175, 0.3, 0.1]],
			'tut-done': [[523, 0.25, 0.09], [659, 0.25, 0.09], [784, 0.25, 0.09], [1047, 0.7, 0.1]],
			'tut-fail': [[440, 0.16, 0.07], [349, 0.3, 0.07]],
			'tut-tip': [[1319, 0.12, 0.06], [1568, 0.2, 0.06]],
			'tut-welcome': [[523, 0.18, 0.08], [784, 0.18, 0.08], [1047, 0.5, 0.09]],
			'tut-all': [[523, 0.2, 0.09], [659, 0.2, 0.09], [784, 0.2, 0.09], [1047, 0.3, 0.1], [784, 0.2, 0.08], [1047, 0.9, 0.11]],
		}[slot] || [[988, 0.16, 0.07]];
		seq.forEach(([f, d, g], i) =>
			setTimeout(() => {
				if (this._ok()) {
					this._tone(f * k, d, g, 'sine', 0.98, out);
					this._tone(f * k * 2, d * 0.6, g * 0.2, 'sine', 0.98, out);
				}
			}, i * 130)
		);
	}

	/** Generovaný zvuk so zohľadnením doladenia slotu (hlasitosť, tón) a priestoru. */
	_synthOut(slot, pos) {
		const p = this.par(slot);
		const out = this._out(pos, soundGroup(slot), (p.room / 100) * 0.6);
		out.gain.value = p.vol / 100;
		return { out, k: Math.pow(2, p.pitch / 12) };
	}

	/**
	 * Gúľanie: jedna slučka (nahrávka roll, inak generovaný šum súkna), hlasitosť a výška podľa rýchlosti
	 * gúľajúcich sa gúľ, zvuk ide z miesta, kde sa gúľajú (vážené rýchlosťou). balls = [{ p, v }].
	 */
	roll(balls) {
		if (!this._ok()) {
			return;
		}
		const c = this.ctx;
		let sum = 0;
		let x = 0;
		let z = 0;
		for (const b of balls) {
			const sp = Math.hypot(b.v.x, b.v.z);
			sum += sp;
			x += b.p.x * sp;
			z += b.p.z * sp;
		}
		if (!this.rollV) {
			if (sum < 0.01) {
				return;
			}
			let buf = this.has('roll') ? this.bufs.roll[0] : null;
			if (!buf) {
				// hnedý šum (súkno): náhodná prechádzka, tlmená dolnou priepusťou
				const n = c.sampleRate * 2;
				buf = c.createBuffer(1, n, c.sampleRate);
				const d = buf.getChannelData(0);
				let last = 0;
				for (let i = 0; i < n; i++) {
					last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
					d[i] = last * 3.5;
				}
			}
			const s = c.createBufferSource();
			s.buffer = buf;
			s.loop = true;
			const lp = c.createBiquadFilter();
			lp.type = 'lowpass';
			lp.frequency.value = 900;
			const p = this.par('roll');
			const out = this._out({ x: 0, y: 0.9, z: 0 }, 'table', (p.room / 100) * 0.4);
			out.gain.value = 0;
			s.connect(lp).connect(out);
			s.start();
			this.rollV = { s, lp, out, panner: out.panner || null, vol: p.vol / 100, pitch: p.pitch };
		}
		const R = this.rollV;
		const t = c.currentTime;
		const v = Math.min(1, sum / 2.5);
		R.out.gain.setTargetAtTime(R.vol * 0.08 * Math.pow(v, 1.1), t, 0.06); // tichšie (Robo 7. 11.: gúľanie bolo hlasné)
		R.s.playbackRate.setTargetAtTime(Math.pow(2, R.pitch / 12) * (0.75 + 0.5 * v), t, 0.08);
		R.lp.frequency.setTargetAtTime(500 + 2200 * v, t, 0.08);
		if (sum > 0.01) {
			const P = R.panner;
			if (P && P.positionX) {
				P.positionX.setTargetAtTime(x / sum, t, 0.05);
				P.positionZ.setTargetAtTime(z / sum, t, 0.05);
			}
		}
		if (sum < 0.01 && !this._rollStop) {
			this._rollStop = setTimeout(() => {
				this._rollStop = null;
				if (this.rollV && this.rollV === R) {
					R.out.gain.setTargetAtTime(0, c.currentTime, 0.1);
					setTimeout(() => R.s.stop(), 800);
					this.rollV = null;
				}
			}, 400);
		} else if (sum >= 0.01 && this._rollStop) {
			clearTimeout(this._rollStop);
			this._rollStop = null;
		}
	}

	/* ---------- zvuky hry ---------- */

	/** Guľa do gule. o = { pos, thin (0..1, tenký zásah) }. */
	ball(speed, o = {}) {
		if (!this._ok() || speed < 0.02 || !this._allow()) {
			return;
		}
		const v = Math.min(1, speed / 4);
		const thin = o.thin || 0;
		const opt = { vel: v * (1 - thin * 0.4), pos: o.pos, color: -thin * 0.25 };
		if (v < 0.06 && this.play('ball-kiss', opt)) {
			return;
		}
		if (this.layered('ball', opt)) {
			return;
		}
		const { out, k } = this._synthOut('ball-medium', o.pos);
		this._click((3800 + Math.random() * 600) * k, 6, 0.25 + v * 1.6, 1.2, out);
		this._tone((2600 + Math.random() * 300) * k, 0.04, 0.05 + v * 0.25, 'triangle', 0.8, out);
	}

	cushion(speed, o = {}) {
		if (!this._ok() || speed < 0.05 || !this._allow()) {
			return;
		}
		const v = Math.min(1, speed / 3.5);
		if (this.layered('cushion', { vel: v, pos: o.pos })) {
			return;
		}
		const { out, k } = this._synthOut('cushion-medium', o.pos);
		this._tone(120 * k, 0.12, 0.1 + v * 0.45, 'sine', 0.6, out);
		this._click(700 * k, 2, 0.1 + v * 0.4, 0.6, out);
	}

	/** Guľa v jamke. o = { pos, corner, speed }. */
	pot(o = {}) {
		if (!this._ok()) {
			return;
		}
		const v = Math.min(1, (o.speed || 1.5) / 3);
		if (v > 0.55 && this.has('pot-jaws')) {
			this.play('pot-jaws', { vel: v, pos: o.pos, gain: 0.7 }); // rýchla guľa zadrkoce v čeľustiach
		}
		if (this.play(o.corner === false ? 'pot-middle' : 'pot-corner', { vel: v, pos: o.pos, delay: v > 0.55 ? 0.06 : 0 })) {
			return;
		}
		if (o.corner === false && this.play('pot-corner', { vel: v, pos: o.pos })) {
			return;
		}
		const { out, k } = this._synthOut('pot-corner', o.pos);
		this._tone(90 * k, 0.25, 0.5, 'sine', 0.5, out);
		setTimeout(() => this._ok() && this._click(1200 * k, 3, 0.25, 0.5, out), 90);
		setTimeout(() => this._ok() && this._click(900 * k, 3, 0.18, 0.5, out), 170);
	}

	/**
	 * Úder tága. o = { pos, mass (g, ťažšie tágo hlbšie), tip ('soft' | 'medium' | 'hard'), wear (0..1,
	 * opotrebenie špice), chalk (bool), miscue (bool), brk (rozbitie) }.
	 */
	cue(power, o = {}) {
		if (!this._ok()) {
			return;
		}
		// ťažšie tágo hlbšie; opotrebovaná špica tupšia a nižšia (stlačená koža)
		const { pitch, color } = cueMod(o);
		const opt = { vel: power, pos: o.pos, pitch, color };
		if (o.miscue && this.play('cue-miscue', opt)) {
			return;
		}
		if (o.brk && this.play('break', { ...opt, vel: 1 })) {
			return;
		}
		if (this.layered('cue', opt)) {
			return;
		}
		const { out, k } = this._synthOut('cue-medium', o.pos);
		const kk = k * Math.pow(2, pitch / 12);
		this._click(1800 * kk, 3, 0.3 + power * 1.2, 0.9, out);
		this._tone(600 * kk, 0.05, 0.05 + power * 0.15, 'triangle', 0.6, out);
	}

	/** Dvere: vŕzganie pántov pri pohybe, pri zatvorení buchnutie. */
	doorCreak(pos) {
		if (!this._ok() || this.play('door-creak', { pos })) {
			return;
		}
		const { out } = this._synthOut('door-creak', pos);
		const t = this.ctx.currentTime;
		const o = this.ctx.createOscillator();
		const f = this.ctx.createBiquadFilter();
		const g = this.ctx.createGain();
		o.type = 'sawtooth';
		// kolísavá výška ako vŕzganie pántu
		o.frequency.setValueAtTime(420, t);
		for (let i = 1; i <= 8; i++) {
			o.frequency.linearRampToValueAtTime(380 + Math.random() * 260, t + i * 0.1);
		}
		f.type = 'bandpass';
		f.frequency.value = 900;
		f.Q.value = 6;
		g.gain.setValueAtTime(0.0001, t);
		g.gain.exponentialRampToValueAtTime(0.12, t + 0.08);
		g.gain.setValueAtTime(0.12, t + 0.6);
		g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
		o.connect(f).connect(g).connect(out);
		o.start(t);
		o.stop(t + 0.9);
	}

	doorShut(pos) {
		if (!this._ok() || this.play('door-shut', { pos })) {
			return;
		}
		const { out } = this._synthOut('door-shut', pos);
		this._tone(70, 0.35, 0.9, 'sine', 0.5, out);
		this._click(500, 1.5, 0.8, 0.5, out);
		setTimeout(() => this._ok() && this._click(2500, 4, 0.25, 1, out), 40); // cvaknutie zámku
	}

	/** Body: zvuk pri pripísaní bodov, vyšší tón pri hodnotnejšej guli (1 až 7), bez nahrávky generovaný zvonček. */
	score(value, o = {}) {
		if (!this._ok()) {
			return;
		}
		const v = Math.max(1, Math.min(7, value | 0));
		if (this.play('score', { ...o, vel: 0.5 + v * 0.07, pitch: (v - 1) * 1.2 })) {
			return;
		}
		const { out, k } = this._synthOut('score', o.pos);
		const f = 880 * k * Math.pow(2, ((v - 1) * 1.2) / 12);
		this._tone(f, 0.18, 0.12, 'sine', 1, out);
		setTimeout(() => this._ok() && this._tone(f * 1.5, 0.28, 0.1, 'sine', 1, out), 70);
	}

	/**
	 * Séria: zvuk podľa toho, koľká potopená guľa v sérii je (n = 1, 2, 3…), ako kill zvuky vo Valorante.
	 * cfg = { peak, step, value }: od stupňa peak hrá vrchol; stupeň bez súboru zahrá najbližší nižší so súborom
	 * vyššie o step poltónov za stupeň; value = hodnotnejšia guľa o kúsok vyššie. Bez súborov generovaný cink.
	 */
	streak(n, value, o = {}, cfg = null) {
		if (!this._ok()) {
			return;
		}
		const c = cfg || this.streakCfg || { peak: 8, step: 2, value: 0 };
		const peak = Math.max(2, Math.min(10, c.peak | 0 || 8));
		const lv = Math.max(1, Math.min(peak, n | 0));
		const extra = c.value ? (Math.max(1, Math.min(7, value | 0)) - 1) * 0.35 : 0;
		for (let k = lv; k >= 1; k--) {
			if (this.has('streak-' + k)) {
				const top = lv === peak && k === lv;
				this.play('streak-' + k, { ...o, vel: 0.85, pitch: (lv - k) * (+c.step || 0) + extra, room: top ? 1 : 0.7 });
				return;
			}
		}
		// generovaná náhrada: kovový cink, každý stupeň vyšší a plnší, vrchol s ozvenou akordu
		const { out, k } = this._synthOut('score', o.pos);
		const steps = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16];
		const f = 660 * k * Math.pow(2, (steps[lv - 1] + extra) / 12);
		const g = 0.1 + lv * 0.006;
		this._tone(f, 0.3 + lv * 0.02, g, 'sine', 1, out);
		this._tone(f * 2.76, 0.12, g * 0.35, 'sine', 1, out);
		if (lv >= 3) {
			this._tone(f * 1.5, 0.28, g * 0.5, 'sine', 1, out);
		}
		if (lv >= 5) {
			this._tone(f * 2, 0.25, g * 0.4, 'sine', 1, out);
		}
		if (lv >= 4) {
			setTimeout(() => this._ok() && this._tone(f * 2, 0.22, g * 0.4, 'sine', 1, out), 75);
		}
		if (lv === peak) {
			[1, 1.25, 1.5, 2].forEach((m, i) => setTimeout(() => this._ok() && this._tone(f * m * 2, 0.5, g * 0.3, 'sine', 1, out), 120 + i * 50));
		}
	}

	/** Slučka zo slotu (napätie): on = hrá, inak sa plynulo stíši. */
	loop(slot, on, o = {}) {
		this.loops = this.loops || {};
		const L = this.loops[slot];
		if (!this._ok()) {
			return;
		}
		if (on && !L && this.has(slot)) {
			const c = this.ctx;
			const p = this.par(slot);
			const s = c.createBufferSource();
			s.buffer = this.bufs[slot][0];
			s.loop = true;
			s.playbackRate.value = Math.pow(2, p.pitch / 12);
			const out = this._out(o.pos || null, soundGroup(slot), (p.room / 100) * 0.3);
			out.gain.value = 0;
			out.gain.setTargetAtTime((p.vol / 100) * (o.gain === undefined ? 1 : o.gain), c.currentTime, 0.8);
			s.connect(out);
			s.start();
			this.loops[slot] = { s, out };
		} else if (!on && L) {
			L.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4);
			setTimeout(() => L.s.stop(), 2500);
			delete this.loops[slot];
		}
	}

	/** Jednoduchý zvuk zo slotu bez generovanej náhrady (krieda, diváci, rozhodca...). */
	fx(slot, o = {}) {
		return this._ok() && this.play(slot, o);
	}
}
