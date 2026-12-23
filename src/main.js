/*
 * My Snooker: spustenie hry. Spája moduly: fyzika a tréning (logika), stôl, gule, tágo, kamery,
 * ovládanie, zvuk a rozhranie. Kreslenie beží cez requestAnimationFrame, fyzika v malých krokoch.
 */
import { gameChat } from './gameChat.js';
import * as THREE from 'three';
// 0.63.1: priebeh sťahovania textúr/modelov pre načítavaciu obrazovku
const ldItems = { done: 0, total: 0 };
THREE.DefaultLoadingManager.onProgress = (u, d, t) => {
	ldItems.done = d;
	ldItems.total = t;
};
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildTable, buildRoom } from './table.js';
import { buildRoomShell, ROOM, ROOM_EXTRA } from './room.js';
import { buildRadioCorner, RadioPlayer, RADIO } from './radio.js';
import { buildStadium } from './stadium.js';
import { buildAlley } from './alley.js';
import { BOARD_COUNT, boardTitle } from './board.js';
import { buildOffice } from './office.js';
import { zoomCfg, camLowCfg } from './camZoom.js';
import { Crowd } from './fans.js';
import { COUNTRIES, countryByCode } from './countries.js';
import { BallViews } from './balls.js';
import { Cue, AimGuide, spiderSpot, buildSpider, RESTS } from './cue.js';
import { Hands } from './hands.js';
import { CameraRig } from './camera.js';
import { Controls } from './controls.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { Game, fmtTime, setReferee } from './match.js';
import { Integrity } from './integrity.js';
import { startRealPeople } from './realPerson.js';
import { perfMonitor, perfMark } from './perf.js';
import { tvSlides } from './tvSlides.js';
import { Online } from './online.js';
import { rtcSelfTest } from './rtc.js';
import { remaining } from './ruleText.js';
import { aimTrace, R, L, W, snapshot, restore, createRack, POCKETS, COLOURS, ELEV_MAX, BAULK_X } from './geometry.js';
import { buildRackTriangle, rackLayout } from './rackTriangle.js';
import { Replay } from './replay.js';
import { CHALKS, chalkById } from './chalks.js';
import { ChalkMarks } from './chalkMarks.js';
import { CUES, cueById, ownCueSpec, TIP_COLORS, extInaccuracy, cueGrip, REACH, CUE_EXTS, buildCueMesh } from './cues.js';
import { fpRegister } from './fp.js';
import { Snaps } from './snaps.js';
import { RemotePhysics, setSim, onSimWait } from './remotePhysics.js';
import { setEngine } from './training.js';
import { remoteTimeFoul } from './remotePhysics.js';
import { takeShotData } from './integrity.js';
import { Net } from './online.js';
import { rememberLang, _t, _pts, LANG } from './i18n.js';
import { tutorial } from './tutorial.js';
import { welcome, afterBasics } from './welcome.js';
import { lobbyUi } from './lobbyUi.js';

// 0.40.1: odtlačky dôležitých funkcií pre výzvu zo servera (ešte pred spustením hry)
fpRegister({
	ps: RemotePhysics.prototype.start,
	pa: RemotePhysics.prototype.advance,
	sm: Controls.prototype.strokeMove,
	ss: Controls.prototype.strokeSpeed,
	rs: Controls.prototype.rawStroke,
	rl: Controls.prototype.release,
	it: Integrity.prototype.take,
	ia: Integrity.prototype.arm,
	ip: Integrity.prototype.tamper,
	ts: takeShotData,
	gs: Game.prototype.shoot,
	nc: Net.prototype.call,
	sb: Online.prototype.soloBeat,
});

const STORE = 'mySnookerSettings';
const AIM_AHEAD = 0.5; // posun pohľadu bez mierenej gule: kamera sa pozerá 50 cm pred bielu

/** Strana zostupu kamery popri tágu: -1 vľavo (pravák), 1 vpravo (ľavák); 'hand' podľa ligovej vizitky. */
function lowSideFor(v, user) {
	if (v === 'left') {
		return -1;
	}
	if (v === 'right') {
		return 1;
	}
	return user && user.hand === 'left' ? 1 : -1;
}

function loadSettings() {
	const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
	const def = { tableDetail: 'fine', notifySnd: true, lines: false, quality: mobile ? 'low' : 'high', volume: 0.8, volTable: 1, volRoom: 1, volCrowd: 1, volRudo: 1, rudoOn: 'on', rudoLangPref: 'auto', rudoVulgar: true, rackLed: 'warm', chatMode: 'show', tvOn: true, sound3d: 'hrtf', refLang: 'en', respot: true, contact: true, contactPos: 'topright', camSide: 'hand', afterShot: 'follow', oppCam: 'follow', camera: 'cue', cue: 'club' };
	try {
		const raw = window.localStorage.getItem(STORE);
		if (raw) {
			const s = { ...def, ...JSON.parse(raw) };
			if (!s.contactPos) {
				s.contactPos = s.contact === false ? 'off' : 'topright'; // staré nastavenie: vypnutý detail dotyku
			}
			if ((s.contactPos2 || 0) < 2) {
				s.contactPos2 = 2; // 0.15.1: predvolene vpravo hore (kto mal stred alebo vpravo dole, presunie sa raz hore)
				if (s.contactPos === 'center' || s.contactPos === 'right') {
					s.contactPos = 'topright';
				}
			}
			return s;
		}
	} catch (e) {
		/* úložisko nemusí byť dostupné */
	}
	return def;
}

function saveSettings(s) {
	try {
		window.localStorage.setItem(STORE, JSON.stringify(s));
	} catch (e) {
		/* úložisko nemusí byť dostupné */
	}
}

function webglOk() {
	try {
		const c = document.createElement('canvas');
		return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
	} catch (e) {
		return false;
	}
}

export function start(root, config = {}) {
	const CROWD = config.crowd || {}; // publikum a Rudo: administrácia Publikum a Rudo (pre všetkých rovnako)
	if (!webglOk()) {
		root.innerHTML = _t('<div class="mysn-nogl">Tento prehliadač nepodporuje 3D grafiku (WebGL). Skús aktuálny Chrome, Firefox, Edge alebo Safari.</div>');
		return null;
	}
	const settings = loadSettings();
	if (settings.cueExt) {
		settings.cueExt = 0.3; // 0.70.5: jedno predĺženie 30 cm (staré 15 a 45 cm sa zmenia)
	}
	// pomocné čiary mierenia sú vypnuté pre všetkých, prepínač nebude (16. 11. 2026); staré nastavenia sa ignorujú
	delete settings.guide;
	settings.lines = false;
	// 0.78.0: kvalita grafiky vysoká / stredná / nízka (nízka: bez tieňov, menej postáv a zvierat v miestnostiach)
	if (!['high', 'medium', 'low'].includes(settings.quality)) {
		settings.quality = 'high';
	}
	const high = settings.quality !== 'low';

	const renderer = new THREE.WebGLRenderer({ antialias: settings.quality !== 'low', powerPreference: 'high-performance' });
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, { high: 2, medium: 1.5, low: 1 }[settings.quality]));
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.05;
	renderer.shadowMap.enabled = high;
	renderer.shadowMap.type = THREE.PCFSoftShadowMap;
	renderer.domElement.className = 'mysn-canvas';
	root.appendChild(renderer.domElement);

	const scene = new THREE.Scene();
	const roomBase = buildRoom(scene, settings.quality);
	const preShell = new Set(scene.children);
	const room = buildRoomShell(scene, settings.quality, { news: config.news, rss: config.rss, site: config.site, user: config.user, xmas: config.xmas || null });
	// LED podsvietenie stojana s tágami (farba sa vyberá pri stojane, F2)
	const RACK_LED_HEX = { warm: 0xffd6a0, cool: 0xdfeaff, green: 0x4fd18a, blue: 0x4f9dff, red: 0xff5050, purple: 0xb070ff, orange: 0xff9a40 };
	const applyRackLed = () => room.setRackLed(settings.rackLed === 'off' ? null : RACK_LED_HEX[settings.rackLed] || RACK_LED_HEX.warm);
	applyRackLed();
	room.setTv(settings.tvOn !== false); // obrazovka s reklamou nad mixpultom (0.32.6)
	// svetový snooker na obrazovke (snooker.org cez server, 0.33.0): živé zápasy, výsledky, najbližšie
	const worldLoad = () => {
		if (!config.restUrl || document.hidden) {
			return;
		}
		fetch(config.restUrl + 'world', { credentials: 'same-origin' })
			.then((r) => (r.ok ? r.json() : null))
			.then((d) => {
				room.setWorld(d);
				alley.setWorld(d); // 0.77.0 obrazovka v Uličke
			})
			.catch(() => null);
	};
	setTimeout(worldLoad, 4000);
	setInterval(worldLoad, 60 * 1000); // 0.73.0: každú minútu (server drží pamäť a limit snooker.org)
	room.setWallLamps(settings.wallLamps !== false);
	const shellObjs = scene.children.filter((o) => !preShell.has(o)); // herňa (steny, nábytok, svetlá)
	const table = buildTable(renderer);
	table.setDetail(settings.tableDetail !== 'simple'); // Nastavenia: Vzhľad stola (predvolene podrobný)
	scene.add(table.group);

	// 0.70.0: fyzika je len na serveri – hra úder pošle a prehrá dráhy gúľ, ktoré server vráti
	setSim(config.sim, config.restUrl);
	setEngine((balls) => new RemotePhysics(balls));
	setReferee(null, remoteTimeFoul); // 0.70.2: pravidlá vyhodnocuje server

	const game = new Game();
	const integrity = new Integrity(renderer.domElement, root); // kontrola férovej hry (0.36.0)
	integrity.bind(game);
	// 0.38.4: realistické postavy (rozhodca, Rudo, diváci) sa začnú sťahovať na pozadí, keď je stránka načítaná
	const realGo = () => setTimeout(startRealPeople, 2500);
	if (document.readyState === 'complete') {
		realGo();
	} else {
		window.addEventListener('load', realGo, { once: true });
	}
	const user = config.user || null; // hrať môžu len prihlásení
	game.respot = !!settings.respot;
	// tréning: rozloženie gúľ a štatistika prežijú obnovenie stránky (F5); ukladá sa po údere a po zásahu hráča
	const TRAIN_KEY = 'mySnookerTraining';
	let trainSaveT = 0;
	const saveTraining = () => {
		clearTimeout(trainSaveT);
		trainSaveT = setTimeout(() => {
			if (game.solo || game.match || game.spectating || game.state === 'moving' || (tut && tut.active)) {
				return;
			}
			try {
				window.localStorage.setItem(TRAIN_KEY, JSON.stringify({ balls: snapshot(game.balls), stats: game.stats, place: game.state === 'place', dir: game.dir }));
			} catch (e) {
				/* úložisko nemusí byť dostupné */
			}
		}, 200);
	};
	const restoreTraining = () => {
		let t = null;
		try {
			t = JSON.parse(window.localStorage.getItem(TRAIN_KEY) || 'null');
		} catch (e) {
			t = null;
		}
		if (!t || !Array.isArray(t.balls) || t.balls.length !== game.balls.length) {
			return false;
		}
		restore(game.balls, t.balls);
		game.history = [];
		if (t.stats) {
			game.stats = { ...game.stats, ...t.stats };
		}
		game.dir = Number(t.dir) || 0;
		if (t.place || !game.cue.on) {
			game.startPlace();
		} else {
			game.state = 'aim';
		}
		game.message = _t('Pokračuješ v tréningu tam, kde si skončil.');
		game.emit('change');
		return true;
	};
	game.on((type) => {
		if (type === 'settle' && !game.solo && !game.match && !game.spectating) {
			saveTraining();
		}
	});
	if (!restoreTraining()) {
		game.aimAtNearest();
	}
	// odrazy okolia na guliach (mäkké svetlo zo všetkých strán, spodok gúľ nie je čierny)
	const pmrem = new THREE.PMREMGenerator(renderer);
	const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
	pmrem.dispose();
	const views = new BallViews(scene, game.balls, settings.quality, env);
	// moje tágá (kancelária): 4 vybrané do zápasu a vlastné nastavenia (názov, farby, jemné doladenie)
	const myCues = Object.assign({ selected: ['club', 'short', 'break', 'soft'], def: 'club', custom: {} }, settings.myCues || {});
	// vlastné tágá hráča (tabuľka my_snooker_cues), každé zo šablóny; id 'u' + číslo
	let ownCues = [];
	const tipColors = {}; // farba špice podľa tága (z databázy špíc)
	const tipWears = {}; // opotrebenie špice podľa tága po 5 % (vzhľad špice na modeli)
	const chalkTip = { color: 0, level: 0 }; // krieda na špici tága v ruke (farba a sila podľa zostávajúcich úderov)
	const specFor = (id) => {
		let s = cueById(id);
		if (typeof id === 'string' && id[0] === 'u') {
			const row = ownCues.find((r) => 'u' + r.id === id);
			if (row) {
				s = ownCueSpec(row);
			}
		}
		let t = withTip(s);
		// tágo v ruke: spodná polovica špice vo farbe kriedy, kým krieda vydrží; nasadené predĺženie
		if (t.id === settings.cue) {
			if (chalkTip.level > 0) {
				t = { ...t, chalkTint: chalkTip.color, chalkLevel: chalkTip.level };
			}
			if (settings.cueExt > 0) {
				t = { ...t, ext: settings.cueExt };
			}
		}
		return t;
	};
	/** Tágo s farbou špice z databázy (na ruke, na stojanoch v herni aj na štadióne). */
	function withTip(s) {
		const tc = TIP_COLORS[tipColors[s.id]];
		const w = tipWears[s.id] || 0;
		if ((tc && tc.hex !== s.tipColor) || w !== (s.tipWear || 0)) {
			return { ...s, tipColor: tc ? tc.hex : s.tipColor, tipWear: w };
		}
		return s;
	}
	const allCues = () => [...CUES, ...ownCues.map(ownCueSpec)];
	// stojan: vždy 10 miest, na mieste šablóny môže byť moje vlastné tágo (data.rack)
	const rackList = () =>
		CUES.map((t) => {
			const row = ownCues.find((r) => r.base === t.id && r.data && r.data.rack);
			return withTip(row ? ownCueSpec(row) : t);
		});
	// F2 na štadióne: len tágá vybraté do ligy (max 4, nastavujú sa v kancelárii)
	const rackNow = () => (venue === 'league' && myCues.selected.length ? myCues.selected.map((id) => specFor(id)) : rackList());
	const rackInfoNow = () => (venue === 'league' ? { rack: { ...rackInfo().rack, league: true } } : rackInfo());
	const OWN_MAX = 10;
	const rackInfo = () => ({ rack: { user: !!user, ownCount: ownCues.length, ownMax: OWN_MAX, own: ownCues.map(ownCueSpec), sel: cueSpec } });
	const rackRefresh = () => {
		room.setRackSpecs(rackList());
		room.selectCue(cueSpec.id, cueSpec.base);
	};
	// uloženie vlastného tága (po zmene v paneli s malým oneskorením)
	const ownSaveT = {};
	const saveOwn = (row) => {
		clearTimeout(ownSaveT[row.id]);
		ownSaveT[row.id] = setTimeout(() => online && online.net.call('cues/save', { id: row.id, name: row.name, data: row.data }).catch((e) => ui.toast(e.message)), 600);
	};
	const loadOwn = async () => {
		if (!online) {
			return;
		}
		loadTips();
		const r = await online.net.call('cues', null, 'GET').catch(() => null);
		if (r && Array.isArray(r.cues)) {
			ownCues = r.cues;
			if (settings.cue && settings.cue[0] === 'u' && cueSpec.id !== settings.cue && ownCues.some((x) => 'u' + x.id === settings.cue)) {
				pickCue(settings.cue); // naposledy vybraté vlastné tágo
			} else if (view === 'rack') {
				ui.showView('rack', rackNow(), cueSpec.id, rackInfoNow());
			}
			rackRefresh();
		}
	};
	let cueSpec = specFor(settings.cue);
	const cue = new Cue(scene, cueSpec);
	// --- pavúk (F3 alebo Ctrl a klik pod stolom): na jeden úder, potom sa sám odloží ---
	let restKind = RESTS[settings.restKind] ? settings.restKind : 'spider'; // nádstavec: krížik, pavúk, vysoký pavúk
	let spiderMesh = buildSpider(0.22, 0.16, restKind);
	spiderMesh.visible = false;
	scene.add(spiderMesh);
	const setRest = (kind) => {
		if (kind === restKind) {
			return;
		}
		restKind = kind;
		settings.restKind = kind;
		saveSettings(settings);
		scene.remove(spiderMesh);
		spiderMesh = buildSpider(0.22, 0.16, kind);
		spiderMesh.userData.h = 0;
		spiderMesh.visible = false;
		scene.add(spiderMesh);
	};
	/** Výška osi tága nad miestom (x, z) na stole: vzdialenosť po osi tága so znamienkom, takže pri odtiahnutí
	 *  (špička môže prejsť až za pavúka) ostane výška rovnaká a nádstavec sa nenaťahuje hore. */
	const cueYAt = (x, z) => {
		const tp = cue.pivot.position;
		const t = cue.tilt || 0;
		const b = cue.back;
		const c = Math.cos(t) || 1;
		const s = b ? ((x - tp.x) * b.x + (z - tp.z) * b.z) / c : Math.hypot(x - tp.x, z - tp.z);
		return tp.y + s * Math.tan(t);
	};
	const restSpot = () => spiderSpot(game.cue, game.dir, game.balls, RESTS[restKind].tilt, restKind);
	const REST_KINDS = Object.keys(RESTS);
	/** K mieraniu pre súpera a divákov: nádstavec na stole (druh, poloha, sklon) a kriedovanie (čas animácie). */
	const aimExtra = () => ({
		rest: spiderNow ? [REST_KINDS.indexOf(restKind), +spiderNow.x.toFixed(4), +spiderNow.z.toFixed(4), +(spiderNow.y || 0).toFixed(3), +spiderNow.tilt.toFixed(4)] : 0,
		ch: chalkT >= 0 ? +chalkT.toFixed(2) : -1,
		cc: chalkById(settings.chalk).color, // farba mojej kriedy (stopy na súkne u súpera a divákov)
		el: liftDeg ? +liftDeg.toFixed(1) : 0, // uhol tága (0.30.0)
	});
	let remoteRest = null; // { kind, mesh } nádstavec súpera alebo sledovaného hráča
	/**
	 * O koľko musí tyč nádstavca stúpať (na 1,35 m), aby prešla ponad mantinel a rám stola: od miesta
	 * nádstavca dozadu v smere tyče k vonkajšiemu okraju rámu musí byť nad rámom.
	 */
	const restRise = (x, z, y, h) => {
		const yaw = 0.22;
		const lx = -Math.cos(yaw);
		const lz = -Math.sin(yaw);
		const c = Math.cos(game.dir);
		const sn = Math.sin(game.dir);
		const ux = lx * c - lz * sn;
		const uz = lx * sn + lz * c;
		const hx = L / 2; // už nad nosom mantinelu musí byť tyč nad mantinelom a rámom
		const hz = 1.778 / 2;
		let d = Infinity;
		if (ux > 1e-6) d = Math.min(d, (hx - x) / ux);
		if (ux < -1e-6) d = Math.min(d, (-hx - x) / ux);
		if (uz > 1e-6) d = Math.min(d, (hz - z) / uz);
		if (uz < -1e-6) d = Math.min(d, (-hz - z) / uz);
		d = Math.max(0.05, d);
		const start = y + h * 0.6;
		return Math.min(0.9, Math.max(0.16, ((0.075 - start) / d) * 1.35));
	};
	const HANG_X = L / 2 - 0.05 + 0.012; // čelo skrine stola (pod rámom)
	const spiderHang = buildSpider(0, 0); // zavesený pod stolom na strane baulku (palica vodorovne pozdĺž čela skrine)
	spiderHang.userData.setHeight(0.1);
	spiderHang.rotation.set(0, Math.PI / 2, 0); // palica pozdĺž čela skrine (po z), hlava na jednom konci
	spiderHang.position.set(-HANG_X - 0.03, -0.24, -0.62);
	table.group.add(spiderHang);
	// trojuholník na gule zavesený na druhom konci stola (nové postavenie gúľ): plastový, zvisle na háčiku
	const triangle = new THREE.Group();
	{
		const t = buildRackTriangle();
		t.rotation.z = -Math.PI / 2; // zvisle: vrchol hore, pás sa dotýka čela skrine
		t.position.set(0.02, -0.06, 0);
		triangle.add(t);
		const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 8), new THREE.MeshStandardMaterial({ color: 0xb08a3c, metalness: 0.85, roughness: 0.35 }));
		hook.rotation.z = Math.PI / 2;
		hook.position.set(-0.002, 0.13, 0);
		triangle.add(hook);
	}
	// pri novom rozostavení: trojuholník sa objaví okolo červených, chvíľu stojí a vznesie sa hore a zmizne
	const rackMat = new THREE.MeshStandardMaterial({ color: 0x111215, roughness: 0.35, metalness: 0.05, transparent: true, opacity: 0 });
	const rackAnim = buildRackTriangle(rackMat);
	rackAnim.position.set(rackLayout().cx, 0, 0);
	rackAnim.visible = false;
	table.group.add(rackAnim);
	let rackT = -1; // čas animácie (s), -1 = neprebieha
	let rackWasFresh = false;
	let rackLiftSnd = false;
	const RACK_POS = createRack().filter((b) => b.kind === 'red').map((b) => b.p);
	const rackFresh = () => {
		const reds = game.balls.filter((b) => b.kind === 'red');
		if (reds.length !== RACK_POS.length) {
			return false;
		}
		for (let i = 0; i < reds.length; i++) {
			const b = reds[i];
			if (!b.on || Math.abs(b.p.x - RACK_POS[i].x) > 0.001 || Math.abs(b.p.z - RACK_POS[i].z) > 0.001) {
				return false;
			}
		}
		return true;
	};
	const rackTick = (dt) => {
		const fresh = rackFresh();
		if (fresh && !rackWasFresh && venue === 'league' && (game.match || game.spectating) && view !== 'office') {
			// 0.42.2: v ligovom zápase na štadióne trojuholník zoberie rozhodca a zavesí ho pod stôl
			chalkMarks.clear();
			rackWasFresh = true;
			startRackShow();
			return;
		}
		if (fresh && !rackWasFresh) {
			chalkMarks.clear(); // nový frame alebo nové rozostavenie: čisté súkno
			rackT = 0; // nové rozostavenie: spusti animáciu
			rackLiftSnd = false;
			sound.fx('rack-fill', { pos: { x: 0.9, y: R, z: 0 } });
		}
		rackWasFresh = fresh;
		if (rackT < 0) {
			rackAnim.visible = false;
			triangle.visible = true;
			return;
		}
		rackT += dt;
		const t = rackT;
		triangle.visible = false; // zavesený trojuholník je práve na stole
		rackAnim.visible = true;
		let y = 0;
		let op = 1;
		if (t < 0.35) {
			op = t / 0.35; // objaví sa okolo červených
		} else if (t > 1.15) {
			const k = Math.min(1, (t - 1.15) / 0.8);
			y = k * k * 0.45; // vznesie sa hore
			op = 1 - k;
		}
		if (t > 1.15 && !rackLiftSnd) {
			rackLiftSnd = true;
			sound.fx('rack-lift', { pos: { x: 0.9, y: R + 0.1, z: 0 } }); // trojuholník sa zdvíha
		}
		rackAnim.position.y = y;
		rackMat.opacity = op;
		if (t > 1.95 || !fresh && t < 1.15) {
			rackT = -1; // koniec (alebo sa gule pohli skôr, napríklad rozbitie)
		}
	};
	/**
	 * Štadión: po rozostavení rozhodca zoberie trojuholník zo stola a zavesí ho pod stôl na háčik (začiatok
	 * ligového zápasu a každého ďalšieho frame-u, 0.42.2; ukážka pre admina z mapy M). Príde k čiernemu koncu, trojuholník zdvihne, prenesie cez mantinel,
	 * zvisle ho zavesí pod rám na jeho miesto a vráti sa na svoje stanovište.
	 */
	let rackShow = null;
	const RS_IN = 2.4; // príchod k čiernemu koncu
	const RS_GRIP = 0.6; // chytí trojuholník
	const RS_LIFT = 1.3; // zdvihne a pritiahne k sebe nad mantinel
	const RS_HANG = 1.5; // spustí dole a zavesí pod rám
	const RS_OUT = 2.4; // odchod
	const HANG_POS = { x: HANG_X + 0.008 + 0.02, y: -0.212 - 0.06 }; // poloha modelu na háčiku (ako zavesený trojuholník)
	const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
	const startRackShow = () => {
		const home = stadium.refHome();
		const spot = { x: L / 2 + 0.42, z: 0, yaw: -Math.PI / 2 };
		rackShow = { t: 0, home, spot, lift: false, hung: false };
		rackT = -1;
		triangle.visible = false; // háčik je prázdny, trojuholník leží okolo červených
		rackAnim.visible = true;
		rackMat.opacity = 1;
		rackAnim.position.set(rackLayout().cx, 0, 0);
		rackAnim.rotation.set(0, 0, 0);
		return true;
	};
	const endRackShow = () => {
		rackShow = null;
		stadium.refScript(null);
		rackAnim.visible = false;
		rackAnim.position.set(rackLayout().cx, 0, 0);
		rackAnim.rotation.set(0, 0, 0);
		triangle.visible = true;
		rackWasFresh = rackFresh(); // bez druhej (krátkej) animácie trojuholníka
	};
	const rackShowTick = (dt) => {
		const S = rackShow;
		if (venue !== 'league' || game.state === 'moving') {
			endRackShow();
			return;
		}
		S.t += dt;
		const t = S.t;
		const T1 = RS_IN;
		const T2 = T1 + RS_GRIP;
		const T3 = T2 + RS_LIFT;
		const T4 = T3 + RS_HANG;
		const T5 = T4 + RS_OUT;
		const lerp = (a, b, k) => a + (b - a) * k;
		const walkTo = (a, b, k) => {
			const e = ease(k);
			return { x: lerp(a.x, b.x, e), z: lerp(a.z, b.z, e), yaw: Math.atan2(b.x - a.x, b.z - a.z), walk: k > 0 && k < 1, arm: 0 };
		};
		const cx = rackLayout().cx;
		const OVER = { x: L / 2 + 0.2, y: 0.17 }; // nad mantinelom pri rozhodcovi (vo výške rúk)
		let sc;
		if (t < T1) {
			sc = walkTo(S.home, S.spot, t / T1);
		} else if (t < T2) {
			sc = { ...S.spot, walk: false, arm: ease((t - T1) / RS_GRIP) * 0.95 }; // natiahne ruku k trojuholníku
		} else if (t < T3) {
			// zdvihne trojuholník zo súkna a pritiahne ho k sebe nad mantinel
			const k = ease((t - T2) / RS_LIFT);
			if (!S.lift) {
				S.lift = true;
				sound.fx('rack-lift', { pos: { x: cx, y: R + 0.1, z: 0 } });
			}
			rackAnim.position.set(lerp(cx, OVER.x, k), Math.sin((Math.PI / 2) * Math.min(1, k * 1.8)) * OVER.y, 0);
			sc = { ...S.spot, walk: false, arm: 0.95 - 0.35 * k };
		} else if (t < T4) {
			// spustí ho dole popri čele stola, otočí zvisle a nasunie pod rám na háčik
			const k = (t - T3) / RS_HANG;
			const down = ease(Math.min(1, k / 0.7));
			const slide = ease(Math.max(0, (k - 0.65) / 0.35));
			rackAnim.position.set(lerp(OVER.x, HANG_POS.x, slide), lerp(OVER.y, HANG_POS.y, down), 0);
			rackAnim.rotation.z = -down * (Math.PI / 2);
			sc = { ...S.spot, walk: false, arm: 0.6 - 0.45 * down };
			if (k > 0.97 && !S.hung) {
				S.hung = true;
				sound.fx('place', { pos: { x: HANG_POS.x, y: HANG_POS.y, z: 0 }, gain: 0.35 }); // cvaknutie na háčik
			}
		} else if (t < T5) {
			rackAnim.visible = false;
			triangle.visible = true; // visí na svojom mieste
			sc = walkTo(S.spot, S.home, (t - T4) / RS_OUT);
			if (t - T4 > RS_OUT * 0.97) {
				sc.yaw = S.home.yaw;
			}
		} else {
			endRackShow();
			return;
		}
		stadium.refScript(sc);
	};
	triangle.position.set(HANG_X + 0.008, -0.212, 0); // vrchol pod rámom (nesmie trčať do stola)
	table.group.add(triangle);
	let spiderOn = false; // hráč si vybral pavúka na najbližší úder
	let spiderNow = null; // kde pavúk práve stojí (null = nie je na stole)
	let spiderWarnT = 0;
	let reachBad = false; // pri mierení nedosiahnem na bielu: tágo je zdvihnuté mimo mierenia
	let reachLift = 0; // plynulý prechod zdvihnutia tága (0 až 1)
	// pri mantineli: automaticky vyšší úder (tágo nemusí ísť strmo hore); hráč ho môže doladiť
	let cushAuto = null; // { prev, val } kým platí automatické nastavenie
	let fpsAvg = 60; // snímky za sekundu (Ctrl)
	let fpsT = 0;
	let fpsLast = 0;
	let hands = null; // ruky hráča vo voľnej kamere
	room.selectCue(cueSpec.id, cueSpec.base);
	const guide = new AimGuide(scene);
	const rig = new CameraRig(renderer);
	// kamera je vždy za tágom (staré uložené nastavenie kamery sa ignoruje)
	settings.camera = 'cue';
	rig.setMode('cue');
	rig.zoomCfg = zoomCfg(config.camZoom); // priblíženie na guľu podľa grafu z administrácie
	rig.lowCfg = camLowCfg(config.camLow); // zostup popri tágu (My Snooker → Kamera)
	rig.lowSide = lowSideFor(settings.camSide, config.user);
	const sound = new Sound(config.sounds || {}); // nahrávky a doladenie z administrácie (My Snooker → Zvuky)
	sound.streakCfg = config.streak || null; // zvuky série: vrchol, krok, rozdiel podľa hodnoty gule
	let streakN = 0; // koľká potopená guľa v aktuálnej sérii (zvuk série)
	sound.setVolume(settings.volume);
	sound.setMode(settings.sound3d === 'stereo' ? 'stereo' : 'hrtf');
	for (const [g, k] of [['table', 'volTable'], ['room', 'volRoom'], ['crowd', 'volCrowd'], ['rudo', 'volRudo']]) {
		sound.setGroupVolume(g, settings[k] === undefined ? 1 : +settings[k]);
	}
	const ballPos = (b) => (b ? { x: b.p.x, y: R, z: b.p.z } : null); // stôl je v strede scény, gule = poloha zvuku
	// priebeh úderu pre reakcie divákov: ktoré gule narazili do mantinelu, ktoré spadli
	const shotTrack = { cush: new Set(), pots: [], potAt: {}, lead: 0, brk0: 0, active: false };
	let tensionOn = false; // tlkot srdca pri rozhodujúcom údere
	const winHold = { stop: () => {} }; // víťazná hudba (definovaná nižšie, setVenue ju zastaví pri odchode zo štadióna)

	// rádio v herni: stanice z My Player, priestorový zvuk z dvoch reproduktorov, mixpult (F9)
	const preRadio = new Set(scene.children);
	const radioCorner = buildRadioCorner(scene);
	// herňa (všetko z buildRoomShell, rádio a podlaha) a štadión pre ligu: prepína sa viditeľnosť
	const homeObjs = [...shellObjs, ...scene.children.filter((o) => !preRadio.has(o))];
	for (const o of preShell) {
		if (o.isMesh && o.geometry && o.geometry.type === 'PlaneGeometry' && o.rotation.x < -1) {
			homeObjs.push(o); // podlaha herne
		}
	}
	homeObjs.push(...room.rackObjects()); // tágá stojana v herni na štadióne nevisia vo vzduchu
	const stadium = buildStadium(scene, settings.quality, config.clock || 45);
	const office = buildOffice(scene);
	const alley = buildAlley(scene, settings.quality); // 0.45.0 Ulička
	alley.setPeople(settings.alleyPeople !== false);
	alley.setSound((slot, p) => sound.fx(slot, { pos: { x: p.x, y: p.y + 1, z: p.z } })); // 0.74.0 zvieratá v uličke (len nahraté zvuky)
	office.root.add(new THREE.AmbientLight(0xffe6c8, high ? 0.22 : 0.4)); // herňa je v kancelárii skrytá (aj jej svetlo)
	/*
	 * Všetky miestnosti sú v jednej scéne vedľa seba (herňa, kancelária za ňou, štadión). Kreslí sa len tá,
	 * v ktorej som: ostatné sú skryté (nekreslia sa a ich svetlá sa nepočítajú). Admin v prehliadke vidí všetko.
	 */
	let sceneShown = null;
	const sceneCull = () => {
		const roam = view === 'free' && adminRoam;
		const lg = venue === 'league';
		const al = venue === 'alley';
		const inOffice = view === 'office';
		// prehliadka admina: herňa a štadión stoja okolo toho istého stola, ukáže sa len tá, kam som išiel (kancelária pri herni)
		const showHome = !lg && !al && (roam || !inOffice);
		const showStadium = lg;
		const showAlley = al && !inOffice;
		const showOffice = inOffice || (roam && !lg && !al);
		const key = `${showHome}${showStadium}${showOffice}${showAlley}`;
		if (key === sceneShown) {
			return;
		}
		sceneShown = key;
		for (const o of homeObjs) {
			o.visible = showHome;
		}
		stadium.root.visible = showStadium;
		alley.root.visible = showAlley;
		office.root.visible = showOffice;
		for (const o of roomBase.lampParts) {
			o.visible = !lg && !al; // v uličke visia nad stolom plechové tienidlá // na štadióne svietia na stôl tie isté svetlá, ale tienidlá nahrádza svietidlo s obrazovkami
		}
		table.group.visible = !inOffice || roam;
		room.setRackHidden(!showHome || lg || al); // tágá stojana herne (vybraté tágo sa skryje správne)
	};
	// online diváci: na štadióne sedia na stoličkách, v herni stoja pri stenách
	const crowdLg = new Crowd(stadium.root);
	const crowdHome = new Crowd(scene);
	homeObjs.push(crowdHome.group);
	let lampOn = settings.lamp !== false; // lampa v kancelárii: zhasnutá = nie som online
	office.setLamp(lampOn);
	let officeMode = ''; // '' prehľad, 'edit' údaje hráča, 'cues' moje tágá
	let officeCue = null;
	const officeData = () => ({ office: { league: leagueData, mode: officeMode, countries: COUNTRIES, cues: [...ownCues.map(ownCueSpec), ...CUES], myCues, cue: officeCue, user } }); // moje uložené tágá sú prvé zľava
	const officeRefresh = () => {
		office.setRack(CUES.map((c) => specFor(c.id)), myCues.selected, myCues.selected.includes(myCues.def) ? myCues.def : myCues.selected[0]);
		if (view === 'office') {
			ui.showView('office', allCues(), cueSpec.id, officeData());
		}
	};
	const saveMyCues = (quiet) => {
		settings.myCues = myCues;
		saveSettings(settings);
		if (cueSpec && myCues.custom[cueSpec.id]) {
			cueSpec = specFor(cueSpec.id);
			cue.setSpec(cueSpec);
			controls.setCue(cueSpec);
		rig.cueReach = (cueSpec.len || 1.45) + (settings.cueExt || 0); // kamera pravým tlačidlom najviac na dĺžku tága od bielej
			ui.setCueInfo(cueSpec);
		}
		if (!quiet) {
			officeRefresh();
		} else {
			office.setRack(CUES.map((c) => specFor(c.id)), myCues.selected, myCues.selected.includes(myCues.def) ? myCues.def : myCues.selected[0]);
		}
	};
	/** Liga: tabuľky, mapa a kalendár v kancelárii, nástenka v herni. */
	const refreshLeague = async () => {
		if (!online) {
			return null;
		}
		const d = await online.league();
		if (d) {
			leagueData = d;
			room.setLeague(d);
			office.setBoards(d, []);
			const pc = d.player && countryByCode(d.player.country);
			office.setCard(d, user && user.name, pc ? pc.name : '');
			const pts = [];
			for (const n of [1, 2, 3, 4]) {
				for (const r of (d.leagues && d.leagues[n]) || []) {
					const c = countryByCode(r.country);
					if (c) {
						// na mape je jeden špendlík za krajinu s počtom hráčov
						pts.push({ id: r.user.id, name: r.user.name, league: r.league, points: r.points, rank: r.rank, code: c.code, lat: c.lat, lon: c.lon });
					}
				}
			}
			officePlayers = pts;
			office.setMap(pts, user && user.id);
			officeRefresh();
		}
		return d;
	};
	let officePlayers = [];
	// pohľady, v ktorých sa myšou rozhliada (Ctrl drž = voľná myš)
	const LOOK = new Set(['chair', 'bar', 'office', 'seat', 'free']); // seat = divák na svojom mieste, free = voľná kamera
	let officeFocusNow = '';
	const away = () => view === 'office'; // som mimo herne (kancelária)
	let replay = null; // prehrávač partie na notebooku (F7, detail zápasu)
	/** 0.58.1 pohľad prehrávača partie podľa veľkosti okna a panela vpravo. */
	const replayView = () => {
		const el = ui.histEl;
		const pf = !ui.touchUI && el && el.offsetWidth && window.innerWidth > 700 ? Math.min(0.6, (el.offsetWidth + 16) / window.innerWidth) : 0;
		rig.setViewZoom(1);
		const v = office.notebookPlayView(rig.camera.aspect || window.innerWidth / window.innerHeight, rig.baseFov || 45, pf);
		rig.setView(v.pos, v.look);
	};
	window.addEventListener('resize', () => replay && officeFocusNow === 'notebook' && replayView());
	const replayFree = () => view === 'office' && officeFocusNow === 'notebook'; // 0.59.2: pri notebooku (zoznam zápasov aj prehrávač) myš voľná, pohľad sa za ňou neotáča
	const OFFICE_KEYS = _t('Kancelária: F1 nástenka s klávesmi za tebou, F8 vizitka (registrácia), F9 alebo dvere ŠTADIÓN: vyhľadať zápas, F12 lampa (zhasnutá = nie si online). Ctrl a klik na predmet ho otvorí, Esc menu.');
	let venue = 'home';
	const fadeEl = document.createElement('div');
	fadeEl.className = 'mysn-fade';
	root.appendChild(fadeEl);
	// otvorená partia (dvere herne otvorené): stôl, údery a tágo idú divákom priamo cez WebRTC,
	// server drží len zoznam otvorených partií (dvere, druh hry, krátky popis)
	let homeDoorOpen = false;
	let roomSeq = 0;
	let roomVer = 0; // každá zmena stola (aj bez úderu: biela do D, späť, nové rozostavenie)
	let roomChangeT = 0;
	let roomAimT = 0;
	let roomAimKey = '';
	let roomListT = 0; // posledné odoslanie popisu do zoznamu
	let roomListed = '';
	let watchInfo = null;
	const roomInfo = () => (game.solo ? _t('{p} b., séria {b}', { p: game.soloScore, b: game.solo.rules.brk }) : _t('body {p}, séria {b}', { p: game.stats.points, b: game.stats.run }));
	const roomOpen = () => homeDoorOpen && !game.match && !game.spectating;
	// admin alebo správca hry sleduje moju partiu neviditeľne (aj so zatvorenými dverami)
	const staffWatch = () => !!online && (config.staff || []).length > 0 && online.watchers().some((p) => online.isStaff(p.uid));
	const roomLive = () => (homeDoorOpen || staffWatch()) && !game.match && !game.spectating;
	const roomState = () => ({ k: 'w-state', seq: roomSeq, ver: roomVer, balls: snapshot(game.balls), place: game.state === 'place' ? 1 : 0, info: roomInfo() });
	const roomList = (force) => {
		// zoznam Pozerať hru: pri otvorení a zatvorení dverí hneď, popis (body) najviac raz za 20 s
		const kind = game.solo ? 'solo' : 'training';
		const open = roomOpen();
		const key = open ? 'open:' + kind : 'closed';
		const now = performance.now();
		if (!force && key === roomListed && (!open || now - roomListT < 20000)) {
			return;
		}
		roomListed = key;
		roomListT = now;
		online.roomPost(open ? { door: 1, kind, seq: roomSeq, data: { info: roomInfo() } } : { door: 0, kind, seq: roomSeq });
	};
	const roomBroadcast = (what, d) => {
		if (!online || !user) {
			return;
		}
		if (!roomOpen() || what === 'close') {
			if (roomListed !== 'closed') {
				online.roomPost({ door: 0, kind: game.solo ? 'solo' : 'training', seq: roomSeq });
				roomListed = 'closed';
			}
			if (online.watchers().some((p) => !online.isStaff(p.uid))) {
				online.closeWatchers(_t('Hráč zatvoril dvere, partia už nie je otvorená.'), true); // správcovia sledujú ďalej
			}
			if (!roomLive()) {
				return;
			}
		}
		if (what === 'shot') {
			roomSeq++;
			online.wsend({ k: 'w-shot', seq: roomSeq, before: d.before, shot: d.shot });
		} else {
			roomVer++;
			online.wsend(roomState());
		}
		roomList(what === 'door');
	};
	// farba súkna podľa režimu: liga modrá, tréning červená, Hrať a partia zelená
	let feltNow = '';
	let tut = null; // 0.49.0 tutoriál (zelený stôl v herni)
	const updateFelt = () => {
		const sp = game.spectating;
		const want = tut && tut.active ? 'green' : venue === 'league' ? config.lfelt || 'blue' : venue === 'alley' ? (settings.alleyScribble === false ? 'green' : 'street') : sp ? (sp.kind === 'solo' ? 'green' : 'red') : (!game.match && !game.solo) || (game.match && game.match.training) ? 'red' : 'green';
		if (want !== feltNow) {
			feltNow = want;
			table.setFelt(want);
			ui.feltColor = { green: '#1d6b34', red: '#a1303a', blue: '#2a64bc', street: '#1f6a34' }[want];
		}
	};
	// stojan na štadióne: moje tágá do zápasu, tágo v ruke chýba
	let beamsOn = true; // bodové svetlá na štadióne
	let beamsAuto = false; // po začatí partie (prvý úder) sa raz samy zhasnú
	// moja strana na štadióne: hráč 1 (0) má stoličku a stojan v rohu -x, hráč 2 (1) oproti
	const mySide = () => (game.match && game.match.me ? 1 : 0);
	let oppRack = null; // tágá súpera na jeho stojane (prídu priamo od neho)
	const stadiumRack = () => {
		if (game.spectating) {
			return; // divák vidí stojany hráčov (prídu od nich)
		}
		const specs = myCues.selected.map((id) => specFor(id));
		stadium.setRack(mySide(), specs, view === 'rack' ? null : cueSpec.id, view === 'rack' ? cueSpec.id : null); // F2: vybraté tágo je na stojane zvýraznené
		stadium.setRack(1 - mySide(), oppRack ? oppRack.specs : [], oppRack ? oppRack.inHand : null, null);
		stadium.setRackLight(mySide(), view === 'rack'); // F2: stojan sa rozsvieti
		stadium.setRackLight(1 - mySide(), !!(oppRack && oppRack.lit));
		if (online && game.match && game.match.league) {
			online.sendRack({ side: mySide(), specs, inHand: cueSpec.id, lit: view === 'rack' ? 1 : 0 }); // súper a diváci vidia moje tágá aj podsvietenie stojana
		}
	};
	// --- miesto online diváka: výber zhora (seatPick), potom pohľad zo stoličky alebo z miesta pri stene (seat) ---
	let watchCtx = ''; // m<id zápasu> alebo r<id hráča>, ktorého partiu sledujem
	let mySeat = -1;
	let seatList = []; // obsadené miesta partie (zo servera s pingom)
	let seatHover = -1;
	let seatScore = false; // F4: pohľad zo stoličky na skóre
	const seatCtxNow = () => (game.spectating ? watchCtx : game.match && game.match.league && online && online.matchId ? 'm' + online.matchId : roomOpen() && user ? 'r' + user.id : '');
	const seatStadium = () => specDemo || watchCtx[0] === 'm'; // ukážka od diváka je vždy na štadióne
	const renderCrowd = () => {
		const ctx = seatCtxNow();
		const uid = user ? user.id : 0;
		// rozhodca sa vyhýba dlhej strane, kde sedia skutoční diváci (stolička < 175 je strana +z)
		stadium.setRealSides(ctx[0] === 'm' ? seatList.filter((x) => x.seat < 175).length : 0, ctx[0] === 'm' ? seatList.filter((x) => x.seat >= 175).length : 0);
		if (ctx[0] === 'm') {
			crowdLg.set(seatList, stadium.seatPlace, uid);
			crowdHome.clear();
		} else if (ctx[0] === 'r') {
			crowdHome.set(seatList, room.spotPlace, uid);
			crowdLg.clear();
		} else {
			crowdLg.clear();
			crowdHome.clear();
		}
	};
	const markPick = () => {
		const taken = new Set(seatList.filter((x) => !user || x.uid !== user.id).map((x) => x.seat));
		if (seatStadium()) {
			stadium.markSeats(taken, mySeat, seatHover);
		} else {
			room.markSpots(taken, mySeat, seatHover);
		}
	};
	const pickEnd = () => {
		stadium.markSeats(null);
		room.markSpots(null);
		ui.seatHint(null);
		seatHover = -1;
	};
	const seatPick = () => {
		if (!specDemo && (!game.spectating || !watchCtx)) {
			return;
		}
		ui.showMenu(false);
		ui.showView(null);
		view = 'seatPick';
		controls.blocked = true;
		controls.uncapture();
		const v = seatStadium() ? stadium.views.pick : room.pick;
		rig.noClamp = true;
		rig.minViewZoom = 1;
		rig.setViewZoom(1);
		rig.setView(v.pos.clone(), v.look.clone());
		rig.jump(); // zhora hneď (bez preletu cez tribúny)
		seatHover = -1;
		markPick();
		ui.seatHint(seatStadium() ? _t('Vyber si stoličku: zelené sú voľné, sivé obsadené. Klikni na stoličku a sadneš si.') : _t('Vyber si miesto pri stene: zelené sú voľné, sivé obsadené. Klikni na miesto a postavíš sa tam.'), mySeat >= 0);
	};
	const sit = (seat) => {
		mySeat = seat;
		pickEnd();
		view = 'seat';
		seatScore = false;
		controls.blocked = true;
		const eye = seatStadium() ? stadium.seatEye(seat) : room.spotEye(seat);
		const target = new THREE.Vector3(0, -0.1, 0);
		rig.noClamp = true;
		rig.minViewZoom = 1;
		rig.setViewZoom(1);
		rig.setView(eye, target.clone());
		const d = target.clone().sub(eye);
		chairLook.yaw = Math.atan2(d.z, d.x);
		chairLook.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
		renderCrowd();
		refreshMenu();
		controls.capture();
	};
	const seatClick = async (seat) => {
		const taken = seatList.some((x) => x.seat === seat && (!user || x.uid !== user.id)) || (seatStadium() && stadium.reserved.has(seat));
		if (taken) {
			ui.toast(_t('Toto miesto je obsadené, vyber si iné.'));
			return;
		}
		if (specDemo) {
			sit(seat); // ukážka: bez servera
			controls.capture();
			return;
		}
		try {
			const r = await online.seat(watchCtx, seat);
			if (view !== 'seatPick' || !game.spectating) {
				return;
			}
			seatList = r.seats || seatList;
			sit(seat);
		} catch (e) {
			ui.toast(e.message);
			online.ping(); // obnoví obsadené miesta
		}
	};
	const seatRay = (e) => {
		const r = renderer.domElement.getBoundingClientRect();
		const ray = new THREE.Raycaster();
		ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), rig.camera);
		const hit = ray.intersectObjects(seatStadium() ? stadium.pickMeshes : room.spotMeshes, false)[0];
		return hit ? hit.object.userData.seat : -1;
	};
	renderer.domElement.addEventListener('mousemove', (e) => {
		if (view !== 'seatPick') {
			return;
		}
		const h = seatRay(e);
		if (h !== seatHover) {
			seatHover = h;
			markPick();
			renderer.domElement.style.cursor = h >= 0 ? 'pointer' : '';
		}
	});
	// F4 diváka: rovnaký pohľad zblízka na skóre ako u hráča (štadión: veľká obrazovka, herňa: tabuľa); znova F4 alebo Esc späť na miesto
	const seatLookScore = () => {
		if (seatScore) {
			sit(mySeat);
			return;
		}
		seatScore = true;
		const v = seatStadium() ? stadium.views.score : room.score;
		rig.setView(v.pos.clone(), v.look.clone());
		rig.setViewZoom(1);
	};
	const seatLeave = () => {
		if (online && mySeat >= 0) {
			online.seat('', -1).catch(() => null);
		}
		mySeat = -1;
		watchCtx = '';
		watchScreen = null;
		seatList = [];
		pickEnd();
		renderer.domElement.style.cursor = '';
		if (view === 'seat' || view === 'seatPick') {
			exitView();
		}
		renderCrowd();
	};
	// tiknutie časomiery v posledných sekundách (pri nule dlhší tón)
	const clockTick = (sec) => {
		const ctx = sound.ctx;
		if (!ctx || sound.fx('clock-tick', { gain: sec <= 1 ? 1.3 : 1 })) {
			return; // nahrávka z administrácie (inak generované pípnutie)
		}
		const o = ctx.createOscillator();
		const g = ctx.createGain();
		o.frequency.value = sec <= 1 ? 660 : 990;
		const t = ctx.currentTime;
		g.gain.setValueAtTime(0.0001, t);
		g.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
		g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
		o.connect(g).connect(ctx.destination);
		o.start(t);
		o.stop(t + 0.1);
	};
	// --- voľná kamera (medzerník): z aktuálneho pohľadu, pohyb klávesmi, myšou rozhliadanie ---
	let freeMem = null; // posledná poloha voľnej kamery (v tej istej miestnosti sa k nej vráti)
	const freeVel = new THREE.Vector3();
	const freeCam = (at = null) => {
		if (view) {
			exitView();
		}
		let pos = rig.camera.position.clone();
		const dir = new THREE.Vector3();
		rig.camera.getWorldDirection(dir);
		if (at) {
			// prehliadka admina: kamera na zadané miesto a smer
			pos = at.pos.clone();
			dir.copy(at.look).sub(at.pos).normalize();
		}
		chairLook.yaw = Math.atan2(dir.z, dir.x);
		chairLook.pitch = Math.max(-1.2, Math.min(0.9, Math.asin(Math.max(-1, Math.min(1, dir.y)))));
		if (!at && freeMem && freeMem.venue === venue) {
			pos = freeMem.pos.clone();
			chairLook.yaw = freeMem.yaw;
			chairLook.pitch = freeMem.pitch;
			const c = Math.cos(chairLook.pitch);
			dir.set(Math.cos(chairLook.yaw) * c, Math.sin(chairLook.pitch), Math.sin(chairLook.yaw) * c);
		}
		freeVel.set(0, 0, 0);
		hotCache.clear(); // predmety sa mohli zmeniť (tágá v stojane, miestnosť)
		rig.viewSnap = true;
		view = 'free';
		controls.blocked = true;
		rig.noClamp = true;
		rig.minViewZoom = 1;
		rig.setViewZoom(1);
		rig.setView(pos, pos.clone().add(dir));
		rig.jump();
		ui.showView(null);
		ui.toast(ui.touchUI ? _t('Voľný pohľad: prstom sa rozhliadaš, ovládačom chodíš, ▲ a ▼ hore a dole. Ťukni na predmet (nástenka, stojan, poháre…) a otvorí sa; tlačidlo Voľný pohľad ťa z neho vráti sem.') : _t('Voľná kamera: myš rozhliadanie, šípky alebo W A S D posun, koliesko priblíženie, držané pravé alebo ľavé tlačidlo myši (aj E a Q) hore a dole, Shift rýchlejšie, Ctrl zastaví kameru. Krátky klik na rozsvietený predmet v strede obrazovky ho otvorí, pravé tlačidlo ťa z neho vráti sem. F3 ruky. Medzerník: späť za tágo.'));
	};
	/** Z pohľadu na predmet späť do voľného pohľadu na miesto, odkiaľ bol predmet otvorený. */
	const backToFree = () => {
		viewFromFree = false;
		exitView(true);
		freeCam();
		if (!ui.touchUI) {
			controls.capture();
		}
	};
	/** Odchod z pohľadu na predmet (Esc, Enter, Späť do hry): otvorený z voľného pohľadu = späť doň, inak za tágo. */
	const leaveView = () => {
		ui.achTip(null);
		if (viewFromFree && view && view !== 'free') {
			backToFree();
		} else {
			exitView();
		}
	};
	/** Odchod z voľnej kamery: zapamätá si polohu a smer pohľadu. */
	const freeLeave = () => {
		freeMem = { venue, pos: rig.viewPos.clone(), yaw: chairLook.yaw, pitch: chairLook.pitch };
		rig.viewSnap = false;
		freeVel.set(0, 0, 0);
		freeZoomTo = 1;
		freeUp = 0;
		freeDown = 0;
		adminRoam = false;
	};
	let adminRoam = false; // admin: prehliadka miestností (Nastavenia), voľná kamera bez hraníc miestnosti
	let freeZoomTo = 1; // voľná kamera: priblíženie kolieskom (plynulo k cieľu)
	let freeUp = 0; // voľná kamera: držané tlačidlo myši (pravé = hore, ľavé = dole)
	let freeDown = 0;
	let viewFromFree = false; // pohľad na predmet otvorený z voľného pohľadu: návrat ide späť do voľného pohľadu
	let freeClickT = 0; // PC: čas stlačenia ľavého tlačidla vo voľnom pohľade (krátky klik = otvoriť predmet)
	let freeDownTimer = 0;
	// --- voľná kamera s Ctrl: klikateľné predmety (jemne sa rozsvietia pod kurzorom, klik = ich kláves) ---
	const hotRay = new THREE.Raycaster();
	const hotMouse = new THREE.Vector2();
	let hotMouseOk = false;
	let hotT = 0;
	let hotNow = null; // predmet pod kurzorom
	const hotCache = new Map(); // id miesta → zoznam meshov na rozsvietenie
	const hotLift = new Map(); // mesh → pôvodný materiál
	const below = (v, dy) => v.clone().add(new THREE.Vector3(0, -dy, 0));
	/** Pod stolom: zavesený pavúk (strana baulku) a trojuholník (druhý koniec). */
	const tableSpots = () => [
		{ id: 'spider', act: 'spiderPick', pos: new THREE.Vector3(-HANG_X - 0.03, -0.2, 0.05), r: 0.45 },
		{ id: 'triangle', act: 'rackNew', pos: new THREE.Vector3(HANG_X, -0.212, 0), r: 0.2 },
	];
	/** Klikateľné miesta podľa miestnosti: stred, polomer a kláves, ktorý klik urobí. */
	const wpos = (o) => o.getWorldPosition(new THREE.Vector3());
	const hotSpots = () => {
		if (view === 'office') {
			// kancelária s držaným Ctrl: predmety sa rozsvietia, klik = ich kláves (mapa: klik na špendlík rieši kancelária)
			const v = office.views;
			return [
				{ id: 'of-help', key: 'f1', pos: v.help.look, r: 0.9 },
				{ id: 'of-rack', key: 'f2', pos: v.rack.look, r: 0.8 },
				{ id: 'of-cal', key: 'f3', pos: v.calendar.look, r: 0.18 },
				{ id: 'of-res', key: 'f4', pos: v.results.look, r: 1.8 },
				{ id: 'of-nb', key: 'f7', pos: v.notebook.look, r: 0.24 },
				{ id: 'of-card', key: 'f8', pos: wpos(office.card), r: 0.1 },
				{ id: 'of-door', key: 'f9', pos: wpos(office.door), r: 0.8 },
				{ id: 'of-map', pass: true, pos: v.map.look, r: 1.3 },
				{ id: 'of-lamp', key: 'f12', pos: wpos(office.lamp), r: 0.22 },
			];
		}
		if (venue === 'league') {
			const sd = mySide();
			const v = stadium.views;
			return [
				{ id: 'lg-board', key: 'f1', pos: v.board.look, r: 0.45 },
				{ id: 'lg-score', key: 'f4', pos: v.score.look, r: 2.6 },
				{ id: 'lg-chair' + sd, key: 'f7', pos: below(v['chair' + sd].pos, 0.55), r: 0.7 },
				{ id: 'lg-rack' + sd, key: 'f2', pos: v['rack' + sd].look, r: 0.8 },
				...tableSpots(),
			];
		}
		return [
			{ id: 'board', key: 'f1', pos: room.board.look, r: 0.9 },
			{ id: 'rack', key: 'f2', pos: room.rack.look, r: 0.9 },
			{ id: 'score', key: 'f4', pos: room.score.look, r: 0.8 },
			{ id: 'chair', key: 'f7', pos: below(room.chair.pos, 0.55), r: 0.7 },
			{ id: 'trophies', key: 'f8', pos: room.trophies.look, r: 0.9 },
			{ id: 'bar', key: 'f10', pos: room.bar.look, r: 0.7 },
			{ id: 'leagueBoard', key: 'f12', pos: room.leagueBoard.look, r: 0.9 },
			// rádio na komode aj mixpult robia to isté: F9 (rádio, stanice a hlasitosť)
			{ id: 'radio', key: 'f9', pos: new THREE.Vector3(RADIO.radio.x, RADIO.radio.top + 0.11, RADIO.radio.z), r: 0.3 },
			{ id: 'mixer', key: 'f9', pos: new THREE.Vector3(RADIO.desk.x, RADIO.desk.top + 0.06, RADIO.desk.z), r: 0.45 },
			{ id: 'switch', act: 'wallLamps', pos: room.lightSwitch, r: 0.13 }, // vypínač lámp pri dverách (len myšou)
			...(room.doorSpot && room.doorSpot() ? [{ id: 'door', act: 'homeDoor', pos: room.doorSpot(), r: 1.05 }] : []), // dvere herne (ako F6)
			{ id: 'paintSun', act: 'paintSun', pos: room.paintSun.look, r: 0.55 }, // obrazy (len myšou)
			{ id: 'paintMoon', act: 'paintMoon', pos: room.paintMoon.look, r: 0.55 },
			{ id: 'achBoard', act: 'achBoard', pos: room.achBoard.look, r: 0.75 }, // kriedová tabuľa Úspechy pri bare
			{ id: 'tvPower', act: 'tvPower', pos: room.tvButton, r: 0.12 }, // tlačidlo obrazovky nad mixpultom
			// chodba za dverami (F6): svietiace cedule do kancelárie a obývačky
			...(room.signs.office ? [{ id: 'sign-office', act: 'goOffice', pos: wpos(room.signs.office.mesh), r: 0.2 }] : []),
			...(room.signs.living ? [{ id: 'sign-living', act: 'goLiving', pos: wpos(room.signs.living.mesh), r: 0.2 }] : []),
			...tableSpots(),
		];
	};
	const shown = (o) => {
		for (let x = o; x; x = x.parent) {
			if (!x.visible) {
				return false;
			}
		}
		return true;
	};
	/** Meshe predmetu: stred ich obalu je blízko miesta a nie sú väčšie než predmet (bez stien a podlahy). */
	const hotMeshes = (h) => {
		if (hotCache.has(h.id)) {
			return hotCache.get(h.id);
		}
		const list = [];
		const box = new THREE.Box3();
		const c = new THREE.Vector3();
		const sz = new THREE.Vector3();
		scene.traverse((o) => {
			if (!o.isMesh || !o.material || Array.isArray(o.material) || !('emissive' in o.material) || !shown(o)) {
				return;
			}
			box.setFromObject(o);
			box.getCenter(c);
			box.getSize(sz);
			if (c.distanceTo(h.pos) < h.r && Math.max(sz.x, sz.y, sz.z) < h.r * 2.6) {
				list.push(o);
			}
		});
		hotCache.set(h.id, list);
		return list;
	};
	const hotSet = (h) => {
		if (hotNow === h || (hotNow && h && hotNow.id === h.id)) {
			return;
		}
		for (const [m, mat] of hotLift) {
			m.material = mat;
		}
		hotLift.clear();
		hotNow = h;
		renderer.domElement.style.cursor = h ? 'pointer' : '';
		if (!h) {
			return;
		}
		for (const m of hotMeshes(h)) {
			const glow = m.material.clone();
			glow.emissive = m.material.emissive.clone().add(new THREE.Color(0x2a2418)); // jemné teplé rozsvietenie
			hotLift.set(m, m.material);
			m.material = glow;
		}
	};
	/** Raz za 0,1 s: ktorý predmet je pod kurzorom (len vo voľnej kamere s držaným Ctrl). */
	// predmety svietia s držaným Ctrl za tágom (hráč) aj vo voľnej kamere
	const hotOn = () => view === 'office' || ((view === 'free' || (!view && !game.spectating && user)) && venue !== 'office');
	// PC vo voľnom pohľade (myš zachytená, bez kurzora): predmet v strede obrazovky sa rozsvieti, krátky klik ho otvorí
	const hotCenter = () => view === 'free' && !freeMouse && !ui.touchUI && !adminRoam;
	const HOT_C = new THREE.Vector2(0, 0);
	/** Predmet na mieste obrazovky (ndc), alebo null. */
	const hotPick = (ndc) => {
		hotRay.setFromCamera(ndc, rig.camera);
		hotRay.far = 25;
		const hit = hotRay.intersectObjects(scene.children, true).find((x) => x.object.isMesh && !x.object.userData.hand && shown(x.object));
		let best = null;
		if (hit) {
			for (const h of hotSpots()) {
				const d = hit.point.distanceTo(h.pos);
				if (d < h.r && (!best || d < best.d)) {
					best = { h, d };
				}
			}
		}
		return best ? best.h : null;
	};
	/** Otvorí predmet z voľného pohľadu; návrat (pravé tlačidlo / tlačidlo na mobile) vráti späť do voľného pohľadu. */
	const hotOpen = (h) => {
		if (!h || h.pass) {
			return;
		}
		if (h.act) {
			actions[h.act]();
			return;
		}
		hotSet(null);
		controls.hooks.key(h.key);
		viewFromFree = !!view && view !== 'free';
	};
	const hotTick = (dt) => {
		if (!hotOn() || (!hotCenter() && (!freeMouse || !hotMouseOk))) {
			hotSet(null);
			return;
		}
		hotT -= dt;
		if (hotT > 0) {
			return;
		}
		hotT = 0.1;
		hotSet(hotPick(hotCenter() ? HOT_C : hotMouse));
	};
	renderer.domElement.addEventListener('pointermove', (e) => {
		const r = renderer.domElement.getBoundingClientRect();
		hotMouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
		hotMouseOk = true;
	});
	renderer.domElement.addEventListener('pointerleave', () => {
		hotMouseOk = false;
	});
	const freeKeys = (k) => controls._keys.has(k) || controls._keys.has(k.toUpperCase());
	const freeMove = (dt) => {
		const f = new THREE.Vector3(Math.cos(chairLook.yaw), 0, Math.sin(chairLook.yaw));
		const r = new THREE.Vector3(-f.z, 0, f.x);
		const m = new THREE.Vector3();
		if (freeKeys('w') || controls._keys.has('ArrowUp')) {
			m.add(f);
		}
		if (freeKeys('s') || controls._keys.has('ArrowDown')) {
			m.sub(f);
		}
		if (freeKeys('d') || controls._keys.has('ArrowRight')) {
			m.add(r);
		}
		if (freeKeys('a') || controls._keys.has('ArrowLeft')) {
			m.sub(r);
		}
		if (freeKeys('e') || freeUp) {
			m.y += 1;
		}
		if (freeKeys('q') || freeDown) {
			m.y -= 1;
		}
		// plynulý rozbeh a dobeh (rýchlosť sa mení postupne)
		if (m.lengthSq()) {
			m.normalize().multiplyScalar(controls._keys.has('Shift') ? 6 : 2.2);
		}
		freeVel.lerp(m, 1 - Math.exp(-dt * 9));
		if (freeVel.lengthSq() < 1e-6) {
			return;
		}
		const p = rig.viewPos.clone().addScaledVector(freeVel, dt);
		// kamera ostáva v miestnosti (herňa) alebo v aréne (štadión)
		const lg = venue === 'league';
		// od stien najmenej na dĺžku rúk (ruky ani kamera nevojdú do steny)
		// štadión: len hracia plocha vnútri mantinelov s reklamami (po prvý rad divákov), herňa: po steny
		const bx = lg ? 3.9 : ROOM.x - 0.6;
		const bz = lg ? 2.8 : ROOM.z - 0.6;
		if (!adminRoam) {
			p.x = Math.max(-bx, Math.min(bx, p.x));
			p.z = Math.max(-bz, Math.min(bz, p.z));
		}
		if (!adminRoam) {
			p.y = Math.max(ROOM.floor + 0.25, Math.min(lg ? ROOM.floor + 3.2 : ROOM.ceil - 0.15, p.y));
		}
		const d = rig.viewLook.clone().sub(rig.viewPos);
		rig.viewPos.copy(p);
		rig.viewLook.copy(p).add(d);
		rig.camera.position.copy(p); // bez oneskorenia (pohyb je plynulý sám)
	};
	// krátky dvojtón pri nájdenom ligovom zápase
	let chairBack = null; // pohľad z kresla pred mojím ťahom (liga): po ťahu sa doň vrátim
	/** Pípnutie pri prepnutí kamery medzi kreslom a stolom (mine = idem na ťah: vyšší tón). */
	const turnBeep = (mine) => {
		const ctx = sound.ctx;
		if (!ctx || (mine && sound.fx('beep'))) {
			return;
		}
		(mine ? [660, 990] : [990, 660]).forEach((f, i) => {
			const o = ctx.createOscillator();
			const g = ctx.createGain();
			o.frequency.value = f;
			const t = ctx.currentTime + i * 0.12;
			g.gain.setValueAtTime(0.0001, t);
			g.gain.exponentialRampToValueAtTime(0.22, t + 0.015);
			g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
			o.connect(g).connect(ctx.destination);
			o.start(t);
			o.stop(t + 0.13);
		});
	};
	/** Zvuk upozornenia (0.44.1): pozvánka, chat, iné; vypína sa v Nastaveniach (Zvuky upozornení). */
	let chatSndAt = 0;
	const notice = (k) => {
		if (settings.notifySnd === false) {
			return;
		}
		if (k === 'chat') {
			if (Date.now() - chatSndAt < 4000) {
				return; // pri rýchlej výmene správ nie pri každej
			}
			chatSndAt = Date.now();
		}
		sound.notice(k);
	};
	const foundBeep = () => {
		const ctx = sound.ctx;
		if (!ctx || sound.fx('notify')) {
			return;
		}
		[880, 1320].forEach((f, i) => {
			const o = ctx.createOscillator();
			const g = ctx.createGain();
			o.frequency.value = f;
			const t = ctx.currentTime + i * 0.18;
			g.gain.setValueAtTime(0.0001, t);
			g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
			g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
			o.connect(g).connect(ctx.destination);
			o.start(t);
			o.stop(t + 0.18);
		});
	};
	const setVenue = (v) => {
		if (v === venue) {
			return;
		}
		perfMark('venue:' + v);
		winHold.stop();
		ui.venue = v; // menu: Tréning mimo herne vráti do herne
		setTimeout(() => refreshMenu(), 0);
		if (v === 'league') {
			setTimeout(() => sound.fx('jingle-start'), 900); // znelka pri príchode na štadión
		}
		fadeEl.classList.add('mysn-on');
		if (v !== 'league') {
			stopFiesta();
		}
		setTimeout(() => {
			venue = v;
			const lg = v === 'league';
			ui.setStadium(lg);
			sceneShown = null; // viditeľnosť miestností nastaví sceneCull v najbližšom snímku
			room.setRackHidden(lg || v === 'alley');
			if (lg) {
				oppRack = null;
				if (game.spectating) {
					stadium.setRack(0, [], null, null);
					stadium.setRack(1, [], null, null);
				} else {
					stadiumRack();
				}
				beamsOn = true; // pred partiou svietia, po prvom údere zhasnú
				beamsAuto = true;
				stadium.setBeams(true);
			}
			updateFelt();
			scene.background.setHex(lg ? 0x020306 : v === 'alley' ? 0x000000 : 0x0c0f14);
			ROOM_EXTRA.z = v === 'alley' ? alley.limits.z : 0; // ulička je užšia a pri stole stojí obchodík
			ROOM_EXTRA.solids = v === 'alley' ? alley.limits.solids : [];
			if (lg && view) {
				exitView();
			}
			refreshMenu();
			updateStadiumScreen();
			setTimeout(() => fadeEl.classList.remove('mysn-on'), 60);
		}, 350);
	};
	let watchScreen = null; // divák: skóre sledovaného ligového zápasu (prichádza od hráča)
	let watchRudo = null; // 0.72.0 divák: true/false = hráči sa zhodli (platí pred nastavením diváka), null = podľa nastavenia
	let watchRlang = ''; // 0.72.0 jazyk Ruda, na ktorom sa zhodli hráči
	let preShown = false; // žreb pred zápasom bol na obrazovke (0.44.0)
	let watchPeers = []; // divák: id hráčov sledovaného zápasu (pre menovky)
	let watchFiesta = null; // divák: koniec zápasu prišiel od hráča (čaká na w-end)
	let watchTurnAt = 0; // divák: začiatok ťahu v sledovanom ligovom zápase
	let clockSec = -1; // časomiera: naposledy zobrazená sekunda
	// čas na ťah podľa sezóny ligy (admin, Sezóna ligy): zo zápasu, divák zo skóre sledovaného zápasu, inak z nastavení stránky
	const clockOf = (c) => c || config.clock || 45;
	/** Časomiera ligového zápasu: { left, mine } alebo null (nebeží: úder, koniec, nie liga). */
	const shotClock = () => {
		// čas beží len pri mierení, kladení bielej a čakaní na súpera; po údere (aj kým sa dohráva) nie
		if (game.state !== 'aim' && game.state !== 'place' && game.state !== 'watch') {
			return null;
		}
		const m = game.match;
		if (m && m.pre && !m.pre.done) {
			return null; // 0.44.0: počas žrebu čas na ťah nebeží
		}
		if (m && (m.league || m.clock > 0) && m.rules && !m.rules.over && m.turnAt && !game.spectating) {
			return { left: clockOf(m.clock) - (Date.now() - m.turnAt) / 1000, mine: m.turn === m.me, soft: !!(m.league && m.soft) };
		}
		if (game.spectating && watchScreen && watchTurnAt && watchScreen.turn >= 0 && game.spectating.kind === 'league') {
			return { left: clockOf(watchScreen.clock) - (Date.now() - watchTurnAt) / 1000, mine: false, soft: !!watchScreen.soft };
		}
		return null;
	};
	// koniec ligového zápasu: na štadióne tabuľa s víťazom, konfety zo stropu (stále) a od dvoch divákov (chvíľu)
	let fiesta = null;
	// koniec zápasu: vždy len jedna pevná kamera (z rohu pri +x, tribúna vľavo, tabuľa s víťazom vpravo hore)
	const fiestaCam = () => {
		if (!fiesta || venue !== 'league') {
			return;
		}
		ui.openSpectPhone(false);
		table.group.getWorldPosition(miniPos);
		view = 'fiesta';
		seatScore = false;
		controls.blocked = true;
		rig.noClamp = true;
		rig.minViewZoom = 1;
		rig.setViewZoom(1);
		rig.setView(new THREE.Vector3(3.3, 1.05, -2.05).add(miniPos), new THREE.Vector3(-2.0, 0.12, 0.95).add(miniPos));
		rig.snapNext = true;
	};
	const startFiesta = (f) => {
		fiesta = f;
		stadium.confetti.setRain(true);
		stadium.fanConfetti(12);
		updateStadiumScreen();
		fiestaCam();
	};
	const stopFiesta = () => {
		if (!fiesta) {
			return;
		}
		fiesta = null;
		stadium.confetti.clear();
		updateStadiumScreen();
		if (view === 'fiesta') {
			exitView();
		}
	};
	let confLeft = 3; // divák: konfety F7 najviac 3-krát za zápas
	const confSeen = new Set(); // id dávok konfiet (prídu od oboch hráčov naraz)
	/**
	 * Zvuky od divákov a hráčov: divák F2 potlesk, F3 jooooj, 1 až 7 ďalšie; hráč N napitie, G grgnutie,
	 * H prdnutie (v lige za opakovanie napomenutie a súper +4). Správa ide hráčovi, ten ju prepošle súperovi a svojim divákom,
	 * každý ju zahrá raz (id), zvuk ide z miesta, kde divák alebo hráč sedí.
	 */
	const SPEC_SND = { f2: 'applause-small', f3: 'crowd-ooh', 1: 'crowd-cheer', 2: 'crowd-wow', 3: 'laugh', 4: 'whistle', 5: 'well-done', 6: 'shush', 7: 'cough' };
	const PLAYER_SND = { n: 'player-drink', g: 'player-burp', h: 'player-fart' };
	const SND_OK = new Set([...Object.values(SPEC_SND), ...Object.values(PLAYER_SND)]);
	const sndSeen = new Set();
	const sndLast = {}; // posledný zvuk od používateľa (ochrana proti spamu)
	let sndMine = 0;
	const playSnd = (m) => {
		if (!m || !m.id || !SND_OK.has(m.s) || sndSeen.has(m.id)) {
			return false;
		}
		const uid = String(m.id).split(':')[0];
		const now = performance.now();
		if (now - (sndLast[uid] || 0) < 1500) {
			return false; // ten istý človek najviac raz za 1,5 s
		}
		sndLast[uid] = now;
		sndSeen.add(m.id);
		let pos = null;
		if (m.seat >= 0 && venue === 'league') {
			const e = stadium.seatEye(m.seat);
			pos = { x: e.x, y: e.y, z: e.z };
		} else if (m.p && typeof m.p.x === 'number') {
			pos = { x: m.p.x, y: m.p.y, z: m.p.z };
		}
		const crowd = !String(m.s).startsWith('player-');
		sound.fx(m.s, { pos: crowd && m.seat < 0 ? null : pos, gain: crowd ? 0.9 : 1 });
		if (m.s === 'player-burp' || m.s === 'player-fart') {
			grossReact(m);
			// prdnutie súpera: hráčovi (nie divákovi, nie tomu, kto prdol) sa zavlní obraz
			if (m.s === 'player-fart' && !game.spectating && game.match && !game.match.training && user && uid !== String(user.id)) {
				waveScreen(3000);
			}
		}
		return true;
	};
	/**
	 * Hráč v partii (0.27.0): N napitie sa vody (ďalší úder silnejšia falša, 15x s kriedou), G grgnutie, H prdnutie
	 * (súperovi sa zavlní obraz); v lige G a H: napomenutie, potom súper +4, pri šiestom diskvalifikácia.
	 */
	/** F1 blok na štadióne: ďalšia alebo predošlá strana; v herni ďalší papier nástenky. */
	const padTurn = (d) => {
		if (venue !== 'league') {
			boardFocus(boardIdx < 0 ? (d > 0 ? 0 : BOARD_COUNT - 1) : (boardIdx + d + BOARD_COUNT) % BOARD_COUNT);
			return;
		}
		const p = stadium.padTurn(d);
		ui.padNav(true, p.page, p.count);
	};
	/**
	 * F1 nástenka v herni (0.28.0): i = 0 až 5 priblíži papier (kamera tak, aby bol celý papier vidieť aj na
	 * mobile na výšku), -1 = celá nástenka.
	 */
	let boardIdx = -1;
	// 0.32.2: popis úspechu pri kriedovej tabuli – myš nad riadkom (na mobile ťuk)
	const achHover = (e) => {
		if (view !== 'achBoard') {
			ui.achTip(null);
			return;
		}
		const rr = renderer.domElement.getBoundingClientRect();
		const ray = new THREE.Raycaster();
		ray.setFromCamera(new THREE.Vector2(((e.clientX - rr.left) / rr.width) * 2 - 1, -((e.clientY - rr.top) / rr.height) * 2 + 1), rig.camera);
		const k = room.achAt(ray);
		if (k === '__page') {
			// 0.70.7: ťuk/klik na „strana 1 / 2“ otočí tabuľu (Úspechy, Štatistika)
			ui.achTip(null);
			if (e.type === 'pointerdown') {
				room.achTurn(1);
			}
			return;
		}
		ui.achTip(k, e.clientX, e.clientY, achData);
	};
	renderer.domElement.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && achHover(e));
	renderer.domElement.addEventListener('pointerdown', (e) => (e.pointerType !== 'mouse' || view === 'achBoard') && achHover(e));
	const boardClick = (e) => {
		if (boardIdx >= 0) {
			boardFocus(-1);
			return;
		}
		const rr = renderer.domElement.getBoundingClientRect();
		const ray = new THREE.Raycaster();
		ray.setFromCamera(new THREE.Vector2(((e.clientX - rr.left) / rr.width) * 2 - 1, -((e.clientY - rr.top) / rr.height) * 2 + 1), rig.camera);
		const i = room.boardPaperAt(ray);
		if (i >= 0) {
			boardFocus(i);
		}
	};
	const boardFocus = (i) => {
		if (view !== 'board' || venue === 'league') {
			return;
		}
		boardIdx = i;
		if (i < 0) {
			rig.setView(room.board.pos, room.board.look.clone());
			ui.padNav(true, -1, BOARD_COUNT, ui.touchUI ? _t('Ťukni na papier') : _t('1 až 6 alebo klik: papier'));
			return;
		}
		const v = room.boardPaper(i);
		const cam = rig.camera;
		const vf = (cam.fov * Math.PI) / 180;
		const hf = 2 * Math.atan(Math.tan(vf / 2) * cam.aspect);
		const d = Math.max(0.26 / Math.tan(vf / 2), 0.44 / Math.tan(hf / 2)); // papier 0,81 x 0,47 m s okrajom
		rig.setView(v.look.clone().add(new THREE.Vector3(0, 0, d)), v.look.clone());
		ui.padNav(true, i, BOARD_COUNT, boardTitle(i, ui.touchUI));
	};
	let noMenuUntil = 0; // telefón (T) uvoľnil myš: uvoľnenie kurzora vtedy neotvorí hlavné menu (aj pri rýchlom T T)
	let phoneFromKey = false; // telefón otvorený klávesom T (po zavretí sa myš vráti k tágu)
	let waterNext = false; // napil som sa: ďalší môj úder má silnejšiu falšu (server to vie, inak by úder neprijal)
	const playerSnd = (lk) => {
		if (!PLAYER_SND[lk] || game.spectating || venue === 'office') {
			return;
		}
		const net = !!(game.match && !game.match.training && online && online.matchId); // partia so súperom
		const c = rig.camera.position;
		if (!sendSnd(PLAYER_SND[lk], { x: c.x, y: c.y - 0.15, z: c.z })) {
			return;
		}
		if (lk === 'n') {
			if (!net) {
				// herňa a tréning (0.27.1): voda platí hneď; v hre o skóre (rebríček) by sa nedala overiť, falšu nezvýši
				if (game.solo) {
					ui.toast(_t('V hre o skóre voda falšu nezvýši (výsledok overuje server).'));
				} else {
					waterNext = true;
					ui.setWater(true);
					ui.toast(_t('Napil si sa vody: ďalší úder má silnejšiu falšu (Miesto úderu je modré).'));
				}
			} else if (online.net) {
				online.net
					.call('drink', { id: online.matchId })
					.then((r) => {
						if (r && r.ok) {
							waterNext = true;
							ui.setWater(true);
							ui.toast(_t('Napil si sa vody: ďalší úder má silnejšiu falšu (Miesto úderu je modré).'));
						}
					})
					.catch(() => {});
			}
		} else if (game.match && game.match.league) {
			conductCheck(); // tresty len v lige
		}
		if (lk === 'h' && !net) {
			waveScreen(3000); // herňa a tréning: súper nie je, zavlní sa obraz mne
		}
	};
	/** Prdnutie súpera: obraz sa na 3 s zavlní (ako horúci vzduch), najsilnejšie na začiatku. */
	let waveT = 0;
	const waveScreen = (ms = 3000) => {
		const cv = renderer.domElement;
		let svg = document.getElementById('mysn-wave-svg');
		if (!svg) {
			svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
			svg.id = 'mysn-wave-svg';
			svg.setAttribute('width', '0');
			svg.setAttribute('height', '0');
			svg.style.position = 'absolute';
			svg.innerHTML = '<filter id="mysn-wave" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="turbulence" baseFrequency="0.006 0.02" numOctaves="2" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="0" xChannelSelector="R" yChannelSelector="G"/></filter>';
			document.body.appendChild(svg);
		}
		const turb = svg.querySelector('feTurbulence');
		const disp = svg.querySelector('feDisplacementMap');
		const t0 = performance.now();
		cancelAnimationFrame(waveT);
		cv.style.filter = 'url(#mysn-wave)';
		const step = (t) => {
			const k = (t - t0) / ms;
			if (k >= 1) {
				cv.style.filter = '';
				return;
			}
			const a = Math.sin(Math.min(1, k * 6) * Math.PI * 0.5) * (1 - k); // rýchlo nabehne, potom slabne
			disp.setAttribute('scale', String(Math.round(60 * a)));
			turb.setAttribute('baseFrequency', `${0.006 + 0.002 * Math.sin(t / 180)} ${0.02 + 0.006 * Math.cos(t / 140)}`);
			waveT = requestAnimationFrame(step);
		};
		waveT = requestAnimationFrame(step);
	};
	/** Grgnutie alebo prdnutie na štadióne: diváci pohoršene (fuj, šomranie), Rudo sa ozve. Rovnako u všetkých. */
	const grossReact = (m) => {
		if (venue !== 'league') {
			return;
		}
		let hsh = 0;
		for (const ch of String(m.id)) {
			hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
		}
		setTimeout(() => {
			const g = crowdGain();
			if (g && CROWD.crowdFx !== false && !sound.fx('crowd-disgust', { gain: g * 1.2, pick: hsh })) {
				sound.fx('crowd-ooh', { gain: g * 1.2, pick: hsh }); // kým nie je vygenerovaný zvuk Fuj
			}
		}, 600);
		rudo.gross(hsh);
	};
	/** Môj zvuk: zahrám ho, divák ho pošle hráčom, hráč súperovi a svojim divákom. */
	const sendSnd = (slot, p) => {
		const now = performance.now();
		if (now - sndMine < 2500) {
			ui.toast(_t('Chvíľu počkaj, zvuky sa dajú púšťať najviac raz za 2,5 sekundy.'));
			return;
		}
		sndMine = now;
		const m = { k: 'w-snd', s: slot, seat: game.spectating ? mySeat : -1, p: p || null, id: (user ? user.id : 0) + ':' + Date.now() };
		sndLast[String(m.id).split(':')[0]] = 0;
		playSnd(m);
		if (!online) {
			return true;
		}
		if (game.spectating) {
			online.watchSend(m);
		} else {
			online.sendSnd(m);
		}
		return true;
	};
	/**
	 * Nešportové správanie v lige (G grgnutie, H prdnutie): server počíta prehrešky hráča v zápase,
	 * druhý raz napomenutie rozhodcu, od tretieho súper +4 body. Správa { id, who, level, pts, name } ide súperovi a divákom.
	 */
	/**
	 * Ponuka vzdať sa (0.25.0): keď som na rade a už mi ani všetky body na stole nestačia (potrebujem snookery),
	 * raz za frame ukážem Vzdať frame (zápas na viac framov) alebo Vzdať partiu; Pokračovať alebo úder ju zavrie.
	 */
	const concedeSeen = new Set();
	let concedeNow = null; // { key, seq, info }: práve zobrazená ponuka
	const concedeInfo = () => {
		const m = game.match;
		const myTurn = online && online.matchId && m && !m.training && !game.spectating && m.rules && !m.rules.over && m.turn === m.me && (game.state === 'aim' || game.state === 'place') && !game.choicePending && view !== 'office';
		if (!myTurn) {
			concedeNow = null;
			return null;
		}
		if (concedeNow) {
			return concedeNow.seq === m.seq ? concedeNow.info : null;
		}
		const key = online.matchId + ':' + (m.frames ? m.frames.n : 1);
		if (concedeSeen.has(key)) {
			return null;
		}
		const reds = game.balls.filter((b) => b.on && b.kind === 'red').length;
		const rem = remaining(m.rules, reds);
		const lead = m.rules.scores[1 - m.me] - m.rules.scores[m.me];
		if (lead - rem <= 0) {
			return null;
		}
		concedeSeen.add(key); // len raz za frame
		concedeNow = { key, seq: m.seq, info: { key, lead, rem, frame: !!m.frames } };
		return concedeNow.info;
	};
	const condSeen = new Set();
	const applyConduct = (c) => {
		if (!c || !c.id || condSeen.has(c.id) || !['warning', 'penalty', 'lastwarn', 'disq', 'playon'].includes(c.level)) {
			return false;
		}
		condSeen.add(c.id);
		if (c.level === 'playon') {
			// hráč potrebuje snookery a nevzdal (0.25.1): len na štadióne, rozhodca ohlási a diváci zareagujú
			if (venue !== 'league') {
				return true;
			}
			const who = String(c.name || _t('Hráč')).slice(0, 40);
			refVoice.say('ref-playon', 200);
			let hsh = 0;
			for (const ch of String(c.id)) {
				hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
			}
			const k = hsh % 10; // rovnaká reakcia u všetkých (podľa zápasu a framu)
			// x = o koľko bodov nestačí stôl (koľko treba získať snookermi): do 14 (asi dva snookery) diváci povzbudia,
			// pri väčšom rozdiele sa zasmejú
			const x = Number(c.x) || 0;
			const r = x > 14 ? { s: 'laugh', g: x > 30 ? 1.2 : 1, v: hsh } : k < 5 ? { s: 'applause-small', g: 1.1, v: hsh } : k < 8 ? { s: 'applause-big', n: 'crowd-cheer', v: hsh } : { s: 'crowd-wow', n: 'applause-small', v: hsh };
			setTimeout(() => crowdPlay(r), 1900); // po hlásení rozhodcu
			ui.toast(_t('{n} pokračuje, potrebuje snookery.', { n: who }));
			return true;
		}
		const pos = venue === 'league' ? stadium.refPos() : null;
		const name = String(c.name || _t('Hráč')).slice(0, 40);
		const m = game.match;
		if (c.level === 'warning') {
			refVoice.say('ref-warning', 300);
			ui.toast(_t('Rozhodca: {n}, napomenutie za nešportové správanie. Ďalší prehrešok: súper +4 body.', { n: name }));
			return true;
		}
		if (c.level === 'disq') {
			// šieste nešportové správanie: rozhodca hráča diskvalifikuje, koniec zápasu príde zo servera
			refVoice.say('ref-disq', 300);
			ui.banner(_t('{n} je diskvalifikovaný', { n: name }), _t('Opakované nešportové správanie'));
			ui.toast(_t('Rozhodca: {n} je diskvalifikovaný za opakované nešportové správanie.', { n: name }));
			return true;
		}
		const pts = Math.min(4, Math.max(0, Number(c.pts) || 4));
		if (m && m.rules && m.rules.scores && !game.spectating && (c.who === 0 || c.who === 1)) {
			if (m.rules.fminus) {
				m.rules.scores[c.who] -= pts; // 0.84.0 vianočný turnaj: mínus previnilcovi
			} else {
				m.rules.scores[1 - c.who] += pts;
			}
		}
		refVoice.say(c.level === 'lastwarn' ? 'ref-lastwarn' : 'ref-penalty', 300);
		if (c.level === 'lastwarn') {
			ui.banner(_t('Posledné upozornenie'), _t('{n}: ďalšie nešportové správanie = diskvalifikácia', { n: name }));
		}
		const sc = toScreen(0, R, 0);
		if (sc) {
			ui.scorePop(_t('Nešportové správanie · súper +{p}', { p: pts }), sc.x, sc.y - 40, '#ff6b6b', true);
		}
		ui.toast(_t('Rozhodca: {n}, nešportové správanie, súper dostáva {pts}.', { n: name, pts: _pts(pts) }) + (c.level === 'lastwarn' ? _t(' Posledné upozornenie: ďalšie nešportové správanie znamená diskvalifikáciu.') : ''));
		return true;
	};
	const conductCheck = async () => {
		const m = game.match;
		if (!online || !online.matchId || !m || !m.league) {
			return;
		}
		const r = await online.net.call('conduct', { id: online.matchId }).catch(() => null);
		if (!r || !['warning', 'penalty', 'lastwarn', 'disq'].includes(r.level)) {
			return;
		}
		const me = m.me ? 1 : 0;
		const c = { id: online.matchId + ':' + me + ':' + r.count, who: me, level: r.level, pts: r.points || 0, name: (m.players && m.players[me] && m.players[me].name) || (user && user.name) || '' };
		applyConduct(c);
		online.rtcSendOpp({ k: 'cond', c });
		online.wsend({ k: 'w-cond', c });
		if (r.level === 'disq' && r.match) {
			// diskvalifikácia: server zápas ukončil, súperovi hneď pošlem koniec a u seba ho zobrazím
			setTimeout(() => {
				online.rtcSendOpp({ k: 'info', m: r.match });
				online.applyInfo(r.match);
			}, 2500);
		}
	};
	const playConf = (m) => {
		if (!m || !m.id || confSeen.has(m.id)) {
			return false;
		}
		confSeen.add(m.id);
		if (venue === 'league') {
			stadium.seatConfetti(m.seat, Math.min(15, Number(m.sec) || 15));
		}
		return true;
	};
	const updateStadiumScreen = () => {
		if (fiesta) {
			stadium.setScreen({ title: _t('KONIEC ZÁPASU'), winner: fiesta.winner, result: fiesta.result, lines: fiesta.lines, footer: _t('My Snooker liga') });
			return;
		}
		const m = game.match;
		const ld = leagueData;
		const footer = ld && ld.season ? _t('{s}  ·  do konca {n} dní', { s: ld.season.name, n: ld.season.daysLeft }) : _t('My Snooker liga');
		const clk = shotClock();
		const clkTxt = clk && !(clk.soft && clk.left > 60) ? ` · ${Math.max(0, Math.ceil(clk.left))} s` : '';
		if (game.spectating && watchScreen) {
			const w = watchScreen;
			stadium.setScreen({
				title: _t('LIGOVÁ PARTIA'),
				names: w.names.slice(0, 2).map((n) => String(n).slice(0, 40)),
				scores: [Number(w.scores[0]) || 0, Number(w.scores[1]) || 0],
				turn: w.turn === 0 || w.turn === 1 ? w.turn : -1,
				brk: Number(w.brk) || 0,
				on: String(w.on || '').slice(0, 40) + clkTxt,
				footer,
			});
		} else if (m && m.rules) {
			stadium.setScreen({
				title: m.league ? _t('LIGOVÁ PARTIA') : _t('PARTIA'),
				names: m.players.map((p) => p.name),
				scores: m.rules.scores,
				turn: m.rules.over ? -1 : m.rules.turn,
				brk: m.rules.brk,
				on: game.onText() + clkTxt,
				footer,
			});
		} else {
			if (stAd.k > 0) {
				stadium.setScreen({ ad: stAd.c }); // 0.82.0 reklamy mimo zápasu
				return;
			}
			stadium.setScreen({ title: _t('MY SNOOKER LIGA'), idle: ld && ld.me ? _t('{l}. liga · {r}. miesto · {p} bodov', { l: ld.me.league, r: ld.me.rank, p: ld.me.points }) : _t('Vyzvi hráča z ligy'), idle2: config.xmas ? _t('Vianočný turnaj – čím viac hráš, tým viac máš!') : '', footer });
		}
	};
	let leagueData = null;
	let lastSeqSeen = -1;
	// 0.82.0 (Robo): obrazovky na štadióne mimo zápasu striedajú tabuľu ligy s reklamami (ako televízor v herni)
	const stAd = { k: 0, c: document.createElement('canvas'), sl: null };
	stAd.c.width = 1280;
	stAd.c.height = 720;
	setInterval(() => {
		const idle = venue === 'league' && !fiesta && !(game.spectating && watchScreen) && !(game.match && game.match.rules);
		if (!idle || document.hidden) {
			if (stAd.k) {
				stAd.k = 0;
			}
			return;
		}
		if (!stAd.sl) {
			stAd.sl = tvSlides({ world: () => room.worldItems, xmas: () => config.xmas || null });
		}
		const n = stAd.sl.count;
		for (let t = 0; t <= n; t++) {
			stAd.k = (stAd.k + 1) % (n + 1); // 0 = tabuľa ligy, 1..n = snímky
			if (stAd.k === 0 || stAd.sl.has(stAd.k - 1)) {
				break;
			}
		}
		if (stAd.k > 0) {
			stAd.sl.draw(stAd.k - 1, stAd.c.getContext('2d'));
		}
		updateStadiumScreen();
	}, 8000);
	const radio = new RadioPlayer(config.radio, () => {
		sound.unlock();
		return sound.ctx;
	});
	if (settings.radio && typeof settings.radio === 'object') {
		Object.assign(radio.params, settings.radio.params || {});
		radio.index = Math.min(radio.stations.length - 1, settings.radio.index ?? -1);
		const byName = settings.radio.name ? radio.stations.findIndex((x) => x.name === settings.radio.name) : -1;
		if (byName >= 0) {
			radio.index = byName; // stanica podľa mena (zoznam sa môže posunúť, napríklad pribudne Free Music)
		}
	}
	const radioSync = (kind) => {
		radioCorner.setControls(radio.params, radio.station ? radio.station.name : '', radio.on);
		settings.radio = { params: radio.params, index: radio.index, name: radio.station ? radio.station.name : '', on: !!radio.on }; // on: hrá aj po obnovení (F5)
		saveSettings(settings);
		if (view === 'mixer' && kind !== 'param') {
			ui.showView('mixer', CUES, cueSpec.id, { radio });
		}
	};
	radio.onChange = radioSync;
	if (settings.radio && settings.radio.on && radio.stations.length) {
		// rádio hralo pred obnovením stránky: zapne sa pri prvom kliknutí alebo klávese (prehliadač nedovolí zvuk skôr)
		const resume = () => {
			window.removeEventListener('pointerdown', resume, true);
			window.removeEventListener('keydown', resume, true);
			if (!radio.on) {
				radio.play(radio.index >= 0 ? radio.index : 0);
			}
		};
		window.addEventListener('pointerdown', resume, true);
		window.addEventListener('keydown', resume, true);
	}
	radioCorner.setControls(radio.params, radio.station ? radio.station.name : '', false);

	const overlay = document.createElement('div');
	root.appendChild(overlay);
	let spin = { side: 0, top: 0 };
	let liftDeg = 0; // 0.30.0: uhol tága zvolený hráčom (Shift + koliesko, mobil ťahanie ikony); 0 = najmenší možný
	let trickShot = false; // posledný úder bol swerve, massé alebo skok (diváci jasajú, keď trafí správnu guľu)
	const curElev = () => (cue.tiltTarget ? (cue.tiltTarget * 180) / Math.PI : 0);
	const minElev = () => (cue.minTilt ? (cue.minTilt * 180) / Math.PI : 4);
	/** Nastaví uhol tága (stupne): pod najmenší možný sa nedá, nad 80° tiež nie. */
	const setLift = (deg) => {
		if (cue.tiltLocked) {
			ui.toast(_t('S nádstavcom je uhol tága pevný.'));
			return;
		}
		const mn = minElev();
		liftDeg = deg <= mn + 0.4 ? 0 : Math.min(ELEV_MAX, deg);
	};
	let placeCam = false; // kamera je zhora kvôli kladeniu bielej (po položení späť za tágo)
	let myPlaceWas = false;
	let chatUnlock = false; // chat práve uvoľnil myš (nie Esc)
	let chatRelock = false; // po zatvorení chatu znova zachytiť myš
	let started = false;
	let guestPlay = false; // neprihlásený návštevník trénuje (len tréning, bez ukladania a hry cez internet)
	let escClosedAt = -1e9; // kedy Esc zavrelo menu (vtedy sa menu samo znova neotvorí)
	let freeMouse = false; // Ctrl: myš uvoľnená bez menu
	const finePointer = !!(window.matchMedia && window.matchMedia('(pointer: fine)').matches);

	// pohľad na nástenku (F1), stojan s tágami (F2), kriedovanie tága (F3) alebo tabuľu so skóre (F4)
	let view = null;
	const camHideV = new THREE.Vector3(); // 0.66.5 skrývanie postáv pri kamere
	let tourSet = () => {}; // 0.64.7 prehliadka stola pri texte tutoriálu (nastaví sa nižšie)
	const chairLook = { yaw: 0, pitch: 0 };
	let topView = false; // Tab: pohľad na stôl zhora
	let specDemo = false; // admin: ukážka od diváka (sedí na tribúne bez zápasu)
	const specView = () => game.spectating || specDemo; // pohľad diváka (aj ukážka)
	// divák Tab: malý stôl zhora vpravo hore (druhá kamera nad stolom, kreslí sa do rohu obrazu)
	const miniCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 0.9);
	const miniPos = new THREE.Vector3();
	const miniSize = new THREE.Vector2();
	const miniFrame = document.createElement('div');
	miniFrame.className = 'mysn-minitable mysn-hidden';
	renderer.domElement.parentNode.appendChild(miniFrame);
	// divák F8: kamera hráča (presne to, čo vidí hráč), kreslí sa vpravo hore, malý stôl pod ňou
	const playerCam = { p: new THREE.Vector3(), q: new THREE.Quaternion(), f: 45, l: 1, at: 0, turnAt: 0 };
	const pcCam = new THREE.PerspectiveCamera(45, 16 / 9, 0.01, 40);
	/** Pohľad hráča (od hráča divákovi alebo súperovi): t = posiela hráč na rade. */
	const camIn = (m, t) => {
		const now = performance.now();
		if (!m || !Array.isArray(m.p) || !Array.isArray(m.q) || (!t && now - playerCam.turnAt < 3000)) {
			return;
		}
		if (t) {
			playerCam.turnAt = now;
		}
		playerCam.p.set(+m.p[0] || 0, +m.p[1] || 0, +m.p[2] || 0);
		playerCam.q.set(+m.q[0] || 0, +m.q[1] || 0, +m.q[2] || 0, +m.q[3] || 1).normalize();
		playerCam.f = Math.max(10, Math.min(100, +m.f || 45));
		playerCam.l = (m.l | 0) || 1;
		playerCam.at = now;
	};
	// prepínače štadióna, ktoré mení divák (platia pre všetkých): w-spot zelený reflektor (F12), w-lcd obrazovky nad stolom (F9)
	const FLAG_DEF = { 'w-spot': false, 'w-lcd': true };
	const flags = {};
	const flagsReset = () => {
		for (const k of Object.keys(FLAG_DEF)) {
			flags[k] = { on: FLAG_DEF[k], id: '' };
		}
	};
	flagsReset();
	const flagOn = (k) => !!(flags[k] && flags[k].on);
	const flagApply = (m) => {
		const f = m && flags[m.k];
		if (!f || !m.id || m.id === f.id) {
			return false;
		}
		f.id = m.id;
		f.on = !!m.on;
		return true;
	};
	/** Divák prepol reflektor alebo obrazovky: u mňa a hráčom (tí to pošlú ďalej všetkým). */
	const flagToggle = (k) => {
		const m = { k, on: !flagOn(k), id: (user ? user.id : 0) + ':' + Date.now() };
		flagApply(m);
		if (game.spectating) {
			online.watchSend(m);
		}
		if (ui.spectPhoneOpen()) {
			actions.spectPhone(true);
		}
	};
	// obrazovky nad stolom: pohľad hráča na rade so širším zorným uhlom, kreslí sa do textúry (každý druhý snímok)
	const lcdRT = new THREE.WebGLRenderTarget(960, 540, { samples: 2 });
	lcdRT.texture.colorSpace = THREE.SRGBColorSpace;
	const lcdCam = new THREE.PerspectiveCamera(60, 16 / 9, 0.01, 40);
	const lcdOrbit = new THREE.Object3D(); // krúžiaca kamera, keď nie je koho ukázať (poloha voči stolu)
	let lcdTick = 0;
	let lcdInit = false;
	// svietidlo s obrazovkami nekresliť v pohľadoch zhora (zakrylo by stôl), ako tienidlá lámp v herni
	const lcdBoxVis = () => view !== 'seatPick' && rig.mode !== 'top';
	// raz za minútu: 5 s reklama (striedavo HEDLAJNER a MY SNOOKER), potom 3 s skóre; podľa času, u všetkých naraz
	const lcdCanvas = document.createElement('canvas');
	lcdCanvas.width = 960;
	lcdCanvas.height = 540;
	const lcdCanvasTex = new THREE.CanvasTexture(lcdCanvas);
	lcdCanvasTex.colorSpace = THREE.SRGBColorSpace;
	let lcdCanvasKey = '';
	const lcdScore = () => {
		const w = specView() && watchScreen;
		if (w && Array.isArray(w.names)) {
			return { names: w.names.slice(0, 2).map((n) => String(n)), scores: [Number(w.scores[0]) || 0, Number(w.scores[1]) || 0], turn: w.turn };
		}
		const m = game.match;
		if (m && m.rules) {
			return { names: m.players.map((p) => p.name), scores: m.rules.scores, turn: m.rules.over ? -1 : m.rules.turn };
		}
		return null;
	};
	/** Obsah obrazovky mimo pohľadu hráča: 'ad' alebo 'score' (null = pohľad hráča). */
	const lcdOverlay = () => {
		const t = (Date.now() / 1000) % 60;
		if (t < 5) {
			return { kind: 'ad', text: Math.floor(Date.now() / 60000) % 2 ? 'MY SNOOKER' : 'HEDLAJNER' };
		}
		if (t < 8) {
			const sc = lcdScore();
			return sc ? { kind: 'score', sc } : null;
		}
		return null;
	};
	const lcdDraw = (o) => {
		const key = JSON.stringify(o);
		if (key === lcdCanvasKey) {
			return;
		}
		lcdCanvasKey = key;
		const g = lcdCanvas.getContext('2d');
		const W = 960;
		const H = 540;
		const bg = g.createLinearGradient(0, 0, W, H);
		bg.addColorStop(0, '#0a1a44');
		bg.addColorStop(1, '#1747b5');
		g.fillStyle = bg;
		g.fillRect(0, 0, W, H);
		g.textAlign = 'center';
		g.textBaseline = 'middle';
		if (o.kind === 'ad') {
			g.fillStyle = '#FACC15';
			g.fillRect(0, H - 40, W, 40);
			g.fillStyle = '#ffffff';
			g.font = '900 150px Arial, sans-serif';
			g.fillText(o.text, W / 2, H / 2 - 20, W - 60);
			g.fillStyle = '#0a1a44';
			g.font = '700 26px Arial, sans-serif';
			g.fillText(o.text === 'HEDLAJNER' ? 'hedlajner.sk' : 'mysnooker.in', W / 2, H - 20);
		} else {
			const { names, scores, turn } = o.sc;
			g.fillStyle = '#FACC15';
			g.font = '700 40px Arial, sans-serif';
			g.fillText(_t('SKÓRE'), W / 2, 70);
			for (let i = 0; i < 2; i++) {
				const x = i ? W * 0.75 : W * 0.25;
				g.fillStyle = turn === i ? '#FACC15' : '#ffffff';
				g.font = '700 46px Arial, sans-serif';
				g.fillText(String(names[i] || '').slice(0, 18), x, 200, W / 2 - 40);
				g.font = '900 170px Arial, sans-serif';
				g.fillText(String(scores[i] ?? 0), x, 350);
			}
			g.fillStyle = 'rgba(255,255,255,0.6)';
			g.font = '900 120px Arial, sans-serif';
			g.fillText(':', W / 2, 345);
		}
		lcdCanvasTex.needsUpdate = true;
	};
	const lcdRender = () => {
		stadium.lcdBox.visible = lcdBoxVis();
		const vis = venue === 'league' && stadium.root.visible && flagOn('w-lcd');
		const ov = vis ? lcdOverlay() : null;
		if (ov) {
			lcdDraw(ov);
			lcdInit = false;
			stadium.setLcd(true, lcdCanvasTex);
			return;
		}
		let src = null;
		if (vis) {
			if (!specView() && game.match && game.myTurn) {
				table.group.getWorldPosition(miniPos);
				const c = rig.camera;
				src = { p: c.position.clone().sub(miniPos), q: c.quaternion, f: c.fov, l: c.layers.mask };
			} else if ((specView() || game.match) && playerCam.at && performance.now() - playerCam.at < 15000) {
				src = playerCam;
			}
		}
		if (!src && vis) {
			// nikto na zobrazenie: kamera pomaly krúži okolo stola
			const a = (performance.now() / 1000) * 0.12;
			const c = lcdOrbit;
			c.position.set(Math.cos(a) * 3.4, 1.35, Math.sin(a) * 2.4);
			c.lookAt(0, -0.15, 0);
			src = { p: c.position, q: c.quaternion, f: 46, l: 1 | 2 };
			lcdInit = false;
		}
		if (!src) {
			lcdInit = false;
			stadium.setLcd(false, null);
			return;
		}
		if (lcdTick++ % 2) {
			return;
		}
		table.group.getWorldPosition(miniPos);
		const tp = src.p.clone().add(miniPos);
		if (!lcdInit) {
			lcdCam.position.copy(tp);
			lcdCam.quaternion.copy(src.q);
			lcdInit = true;
		} else {
			lcdCam.position.lerp(tp, 0.5);
			lcdCam.quaternion.slerp(src.q, 0.5);
		}
		lcdCam.fov = Math.min(85, src.f * 1.4); // širší pohľad ako má hráč
		lcdCam.layers.mask = src.l;
		lcdCam.updateProjectionMatrix();
		stadium.lcdBox.visible = false; // obrazovky nesmú byť samy v sebe
		const sh = renderer.shadowMap.autoUpdate;
		renderer.shadowMap.autoUpdate = false;
		renderer.setRenderTarget(lcdRT);
		renderer.render(scene, lcdCam);
		renderer.setRenderTarget(null);
		renderer.shadowMap.autoUpdate = sh;
		stadium.lcdBox.visible = lcdBoxVis();
		stadium.setLcd(true, lcdRT.texture);
	};
	let pcInit = false;
	const pcFrame = document.createElement('div');
	pcFrame.className = 'mysn-minitable mysn-playercam mysn-hidden';
	pcFrame.innerHTML = _t('<span>Pohľad hráča (F8)</span>');
	renderer.domElement.parentNode.appendChild(pcFrame);
	const miniTable = () => {
		renderer.getSize(miniSize);
		let top = 64;
		const sh = renderer.shadowMap.autoUpdate;
		const camOn = !!(settings.specCam !== false && specView() && view !== 'fiesta' && playerCam.at && performance.now() - playerCam.at < 15000);
		pcFrame.classList.toggle('mysn-hidden', !camOn);
		if (!camOn) {
			pcInit = false;
		} else {
			const w = Math.round(Math.min(440, Math.max(220, miniSize.x * 0.27)));
			const h = Math.round((w * 9) / 16);
			const x = miniSize.x - w - 14;
			pcFrame.style.cssText = `width:${w}px;height:${h}px;right:14px;top:${top}px`;
			table.group.getWorldPosition(miniPos);
			const tp = playerCam.p.clone().add(miniPos);
			if (!pcInit) {
				pcCam.position.copy(tp);
				pcCam.quaternion.copy(playerCam.q);
				pcInit = true;
			} else {
				pcCam.position.lerp(tp, 0.35); // plynulo medzi správami (10-krát za sekundu)
				pcCam.quaternion.slerp(playerCam.q, 0.35);
			}
			pcCam.fov = playerCam.f;
			pcCam.aspect = w / h;
			pcCam.layers.mask = playerCam.l;
			pcCam.updateProjectionMatrix();
			renderer.shadowMap.autoUpdate = false;
			renderer.setScissorTest(true);
			renderer.setViewport(x, miniSize.y - top - h, w, h);
			renderer.setScissor(x, miniSize.y - top - h, w, h);
			renderer.render(scene, pcCam);
			renderer.setScissorTest(false);
			renderer.setViewport(0, 0, miniSize.x, miniSize.y);
			renderer.shadowMap.autoUpdate = sh;
			top += h + 10;
		}
		const on = !!((settings.specMini !== false && specView() && view !== 'fiesta') || (settings.freeMini && view === 'free' && venue !== 'office'));
		miniFrame.classList.toggle('mysn-hidden', !on);
		if (!on) {
			return;
		}
		const hw = L / 2 + 0.2; // hracia plocha s mantinelmi a rámom
		const hh = W / 2 + 0.2;
		const w = Math.round(Math.min(380, Math.max(200, miniSize.x * 0.24)));
		const h = Math.round((w * hh) / hw);
		const x = miniSize.x - w - 14;
		miniFrame.style.cssText = `width:${w}px;height:${h}px;right:14px;top:${top}px`;
		table.group.getWorldPosition(miniPos);
		miniCam.left = -hw;
		miniCam.right = hw;
		miniCam.top = hh;
		miniCam.bottom = -hh;
		miniCam.position.set(miniPos.x, miniPos.y + 0.6, miniPos.z); // pod lampami: kamera vidí len stôl, gule a tágo
		miniCam.up.set(0, 0, -1);
		miniCam.lookAt(miniPos.x, miniPos.y, miniPos.z);
		miniCam.updateProjectionMatrix();
		renderer.shadowMap.autoUpdate = false; // tiene sa druhýkrát nepočítajú
		renderer.setScissorTest(true);
		renderer.setViewport(x, miniSize.y - top - h, w, h);
		renderer.setScissor(x, miniSize.y - top - h, w, h);
		renderer.render(scene, miniCam);
		renderer.setScissorTest(false);
		renderer.setViewport(0, 0, miniSize.x, miniSize.y);
		renderer.shadowMap.autoUpdate = sh;
	};
	const CHALK_SHOTS = 3; // nakriedovaná špička vydrží 3 údery
	let chalk = 0;
	let chalkT = -1; // priebeh kriedovania (sekundy), -1 = nekriedi sa
	let chairChalkEnd = 0; // kriedovanie v kresle: kedy skončí (performance.now), 0 = nekriedi sa
	let chalkStart = 0;
	const debug = { chalkFreeze: null }; // na testy: zastaví animáciu kriedovania v danom čase
	// kocka kriedy: zvonku biely obal, na jednej stene štvorcová diera s modrou kriedou na špičku tága
	const CH = { s: 0.022, h: 0.0115, d: 0.009 };
	const chalkBlue = new THREE.MeshStandardMaterial({ color: chalkById(settings.chalk).color, roughness: 0.95 }); // farba vybratej kriedy
	let chalkZoom = false; // F2 v herni: kamera je priblížená na kriedu na poličke
	const chalkMarks = new ChalkMarks(scene); // stopy kriedy na súkne po úderoch
	let remoteChalk = 0x2f6fd6; // farba kriedy súpera alebo sledovaného hráča (z jeho mierenia)
	const chalkMesh = new THREE.Group();
	{
		const white = new THREE.MeshStandardMaterial({ color: 0xf4f2ea, roughness: 0.8 });
		const blue = chalkBlue;
		const box = (w, hh, dd, x, y, z, m) => {
			const b = new THREE.Mesh(new THREE.BoxGeometry(w, hh, dd), m);
			b.position.set(x, y, z);
			chalkMesh.add(b);
		};
		const { s: S, h: Hh, d: D } = CH;
		const fx = -S / 2 + D / 2; // predná vrstva s dierou (os x mieri od špičky ku guli)
		box(S - D, S, S, D / 2, 0, 0, white); // zadná časť
		box(D, (S - Hh) / 2, S, fx, (S + Hh) / 4, 0, white);
		box(D, (S - Hh) / 2, S, fx, -(S + Hh) / 4, 0, white);
		box(D, Hh, (S - Hh) / 2, fx, 0, (S + Hh) / 4, white);
		box(D, Hh, (S - Hh) / 2, fx, 0, -(S + Hh) / 4, white);
		// modrá krieda vnútri diery (dno a steny)
		box(0.0012, Hh, Hh, -S / 2 + D - 0.0006, 0, 0, blue);
		const t = 0.0008;
		box(D, t, Hh, fx, Hh / 2 - t / 2, 0, blue);
		box(D, t, Hh, fx, -Hh / 2 + t / 2, 0, blue);
		box(D, Hh, t, fx, 0, Hh / 2 - t / 2, blue);
		box(D, Hh, t, fx, 0, -Hh / 2 + t / 2, blue);
	}
	chalkMesh.visible = false;
	chalkMesh.rotation.order = 'YXZ'; // pootáčanie okolo osi tága
	const LIFT = { up: 0.1, back: 0.22 }; // pri kriedovaní sa tágo zdvihne nad guľu a odtiahne
	scene.add(chalkMesh);
	// 0.68.6 kriedovanie mimo ťahu: hráč stojí, tágo drží šikmo pred sebou (pred kamerou) a krieda šúcha špičku
	const STAND_T = 2.6;
	const stand = { g: new THREE.Group(), chalk: chalkMesh.clone(), specId: '', t0: -1 };
	stand.g.visible = false;
	stand.chalk.visible = false;
	scene.add(stand.g, stand.chalk);
	const standChalk = () => {
		if (cueSpec && cueSpec.id !== stand.specId) {
			stand.g.clear();
			const m = buildCueMesh(cueSpec, false);
			m.traverse((o) => {
				if (o.isMesh) {
					o.frustumCulled = false;
				}
			});
			stand.g.add(m);
			stand.specId = cueSpec.id;
		}
		stand.t0 = performance.now();
		sound.unlock && sound.unlock();
		setTimeout(() => sound.fx('chalk', { pos: rig.camera.position }), 700);
	};
	const _sv = { f: new THREE.Vector3(), r: new THREE.Vector3(), u: new THREE.Vector3(), ax: new THREE.Vector3(), tip: new THREE.Vector3(), X: new THREE.Vector3(1, 0, 0), Y: new THREE.Vector3(0, 1, 0) };
	const standTick = () => {
		if (stand.t0 < 0) {
			return;
		}
		const t = (performance.now() - stand.t0) / 1000;
		if (t >= STAND_T) {
			stand.t0 = -1;
			stand.g.visible = false;
			stand.chalk.visible = false;
			chalk = CHALK_SHOTS;
			ui.setChalk(chalk);
			updateScore();
			ui.toast(_t('Tágo je nakriedované na ďalšie údery.'));
			return;
		}
		const cam = rig.camera;
		const q = cam.quaternion;
		const { f, r, u, ax, tip } = _sv;
		f.set(0, 0, -1).applyQuaternion(q);
		r.set(1, 0, 0).applyQuaternion(q);
		u.set(0, 1, 0).applyQuaternion(q);
		const ease = (x) => x * x * (3 - 2 * x);
		const show = ease(Math.max(0, Math.min(1, t / 0.4, (STAND_T - t) / 0.4)));
		// špička kúsok vpravo pred očami, tágo šikmo dole k sebe a doprava (ako keď hráč stojí a kriedu)
		tip.copy(cam.position).addScaledVector(f, 0.5).addScaledVector(r, 0.1).addScaledVector(u, -0.02 - (1 - show) * 0.35);
		ax.copy(u).multiplyScalar(-0.9).addScaledVector(f, -0.28).addScaledVector(r, 0.32).normalize(); // od špičky k rukoväti
		stand.g.visible = true;
		stand.g.position.copy(tip);
		stand.g.quaternion.setFromUnitVectors(_sv.Y, ax);
		// krieda: príde zhora na špičku, šúcha (krúživo sa pootáča) a odíde
		const near = ease(Math.max(0, Math.min(1, (t - 0.5) / 0.35, (STAND_T - 0.5 - t) / 0.35)));
		const rub = t > 0.85 && t < STAND_T - 0.85 ? 1 : 0;
		const a = t * 12;
		const up = ax.clone().negate(); // od rukoväti ku špičke
		stand.chalk.visible = near > 0.01;
		stand.chalk.position.copy(tip).addScaledVector(up, CH.s / 2 - CH.d + 0.002 + (1 - near) * 0.09).addScaledVector(r, Math.cos(a) * 0.0015 * rub).addScaledVector(f, Math.sin(a) * 0.0015 * rub);
		stand.chalk.quaternion.setFromUnitVectors(_sv.X, up);
		stand.chalk.rotateX(rub * Math.sin(a * 0.5) * 0.6);
	};
	const updateScore = () => {
		const m = game.match;
		const match =
			m && m.rules
				? {
						names: m.players.map((p) => String(p.name).slice(0, 18)),
						scores: m.rules.scores,
						turn: m.rules.over ? -1 : m.rules.turn,
						brk: m.rules.brk,
						on: game.onText(),
						left: remaining(m.rules, game.balls.filter((b) => b.kind === 'red' && b.on).length),
					}
				: null;
		const so = game.solo;
		const reds = game.balls.filter((b) => b.kind === 'red' && b.on).length;
		const rows =
			so && !m
				? [
						[_t('Body'), game.soloScore],
						[_t('Séria / najvyššia'), `${so.rules.brk} / ${so.best}`],
						[_t('Čas'), fmtTime(so.time)],
						[_t('Hrá sa na'), game.onText()],
						[_t('Zostáva na stole'), remaining(so.rules, reds)],
					]
				: null;
		room.updateScore(game.stats, { cue: cueSpec.name, chalk, mode: match ? _t('Partia cez internet') : so ? _t('O najlepšie skóre') : _t('Tréning'), match, rows });
	};
	const enterView = (name) => {
		rig.fitOff = false; // mobil na výšku: pevný pohľad sa rozšíri (stojan má vlastný bližší záber)
		if (view === name) {
			leaveView(); // ten istý kláves znova: späť (do voľného pohľadu, ak sa predmet otvoril z neho)
			return;
		}
		if (view === 'free') {
			freeLeave(); // z voľnej kamery rovno do pohľadu (klik na predmet): poloha sa zapamätá
			rig.setViewZoom(1);
		}
		if (game.state === 'moving' || chalkT >= 0) {
			return;
		}
		if (name === 'chalk' && game.state !== 'aim') {
			return;
		}
		if (view === 'office' && name !== 'office') {
			radio.setSpeakers(null);
			ui.openHistory(false);
			// z kancelárie rovno do iného pohľadu v herni
			rig.noClamp = false;
			rig.snapNext = true;
			rig.minViewZoom = 1;
			rig.setViewZoom(1);
			ui.openLeague(false);
		}
		view = name;
		// štadión F1 (blok na stolíku): vľavo pravidlá snookeru, vpravo body ligy
		if (venue === 'league' && name === 'board') {
			ui.openSnookerRules(true, config.clock || 45);
			ui.openLeagueRules(true, _t('F1 alebo Esc: späť do hry'));
			const p = stadium.padTurn(0);
			ui.padNav(true, p.page, p.count);
		} else if (ui.snRulesEl && !ui.snRulesEl.classList.contains('mysn-hidden')) {
			ui.openSnookerRules(false);
			ui.openLeagueRules(false);
		}
		if (name === 'board' && venue !== 'league') {
			boardIdx = -1; // herňa: najprv celá nástenka, papier sa priblíži číslom, klikom alebo šípkami
			ui.padNav(true, -1, BOARD_COUNT, ui.touchUI ? _t('Ťukni na papier') : _t('1 až 6 alebo klik: papier'));
		} else if (!(venue === 'league' && name === 'board')) {
			ui.padNav(false);
		}
		room.setRackView(name === 'rack');
		if (venue === 'league') {
			stadiumRack();
		}
		controls.blocked = true;
		// pri kriedovaní a v kresle ostáva myš zachytená (v kresle sa ňou rozhliada)
		if (name !== 'chalk' && !LOOK.has(name)) {
			controls.uncapture();
		}
		ui.showMenu(false);
		if (name === 'chalk') {
			// tágo sa zdvihne nad guľu a odtiahne, pohľad zboku na špičku, krieda sa nasadí a pošúcha špičku
			const dx = Math.cos(game.dir);
			const dz = Math.sin(game.dir);
			const tip = cue.pivot.position.clone().add(new THREE.Vector3(-dx * LIFT.back, LIFT.up, -dz * LIFT.back));
			const pos = tip.clone().add(new THREE.Vector3(-dz * 0.22 - dx * 0.08, 0.09, dx * 0.22 - dz * 0.08));
			rig.setView(pos, tip);
			chalkT = 0;
			chalkStart = performance.now();
			setTimeout(() => sound.fx('chalk', { pos: cue.pivot.position }), 450); // krieda o špicu
			chalkMesh.visible = true;
		} else {
			// na štadióne (liga) majú niektoré pohľady vlastné miesto (F4 skóre na veľkej obrazovke)
			// F7 stolička a F2 stojan na štadióne podľa strany hráča
			const sname = venue === 'league' && (name === 'chair' || name === 'rack') ? name + mySide() : name;
			const v = name === 'mixer' ? radioCorner.view : name === 'office' ? office.seat : venue === 'league' && stadium.views[sname] ? stadium.views[sname] : room[name];
			rig.setView(v.pos, v.look.clone());
			if (venue === 'league' && stadium.views[sname]) {
				rig.noClamp = true; // štadión je väčší ako herňa (kamera sa nesmie obmedziť stenami herne)
			}
			if (v.zoom) {
				rig.minViewZoom = v.zoom; // širší záber (F2: celý stojan so všetkými tágami, v herni aj polička s kriedami)
				rig.setViewZoom(v.zoom);
			}
			if (name === 'office') {
				// kancelária stojí mimo herne: kamera sa presunie hneď (bez letu cez steny)
				rig.noClamp = true;
				rig.jump();
				officeFocusNow = '';
				ui.openLeagueRules(false);
				radio.setSpeakers(office.speakers); // rádio hrá z reproduktorov v strope kancelárie
				rig.minViewZoom = 0.85;
				rig.setViewZoom(0.85); // širší pohľad: stôl s kalendárom aj celá tabuľa
			}
			if (LOOK.has(name)) {
				// počiatočný smer pohľadu z kresla alebo z baru (otáčanie hlavou myšou)
				const d = v.look.clone().sub(v.pos);
				chairLook.yaw = Math.atan2(d.z, d.x);
				chairLook.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
			}
			if (name === 'office') {
				officeTilt();
				setTimeout(hotHint, 700); // mobil: krátko ukáže, na čo sa dá ťuknúť
			}
		}
		if (name === 'trophies') {
			refreshTrophies();
		}
		if ((name === 'chair' || name === 'board') && venue === 'league') {
			ui.showView(null); // štadión: stolička a návod na stolíku bez bočného panela
			return;
		}
		ui.showView(name, name === 'rack' ? rackNow() : allCues(), cueSpec.id, name === 'office' ? officeData() : name === 'rack' ? rackInfoNow() : name === 'mixer' ? { radio } : name === 'magazine' ? room.rssItems : name === 'chair' ? (venue === 'league' ? null : { world: room.worldItems, news: room.newsItems, rss: room.rssItems }) : room.newsItems);
		if (name === 'rack' && venue !== 'league') {
			// herňa F2: vľavo panel s kriedami z poličky nad stojanom
			chalkZoom = false;
			room.selectChalk(CHALKS.indexOf(chalkById(settings.chalk)));
			ui.openChalks(true, chalkById(settings.chalk).id, false);
			rackCamMobile();
		}
	};
	const exitView = (keepFree = false) => {
		ui.achTip(null);
		if (!view) {
			return;
		}
		const was = view;
		viewFromFree = false;
		if (was === 'free') {
			freeLeave();
			rig.snapNext = true; // späť za tágo hneď, bez preletu (rovnako ako skok do voľnej kamery)
		}
		view = null;
		if (was === 'board') {
			ui.openSnookerRules(false);
			ui.openLeagueRules(false);
			ui.padNav(false);
			boardIdx = -1;
		}
		room.setRackView(false);
		if (venue === 'league') {
			stadiumRack();
		}
		controls.blocked = !user && !guestPlay;
		rig.minViewZoom = 1;
		rig.noClamp = false; // pohľady na štadióne kameru neobmedzujú, za tágom už áno
		rig.setViewZoom(1);
		if (was === 'office') {
			radio.setSpeakers(null);
			actions.replayStop();
			ui.openHistory(false);
			ui.openLeagueRules(false);
			officeFocusNow = '';
			rig.noClamp = false;
			rig.snapNext = true; // z kancelárie späť do herne hneď
			ui.openLeague(false);
		}
		ui.toggleReader(null);
		ui.openPhone(false);
		chalkT = -1;
		chalkMesh.visible = false;
		ui.openChalks(false);
		chalkZoom = false;
		rig.setMode(topView ? 'top' : 'cue');
		ui.showView(null);
		if (!keepFree) {
			controls.capture(); // s držaným Ctrl (keepFree) ostáva myš voľná
		}
	};
	/** Kancelária: klik (PC s Ctrl) alebo ťuknutie (mobil) na vizitku, lampu, dvere alebo špendlík na mape. */
	const officeClickAt = (cx, cy) => {
		const r = renderer.domElement.getBoundingClientRect();
		const ray = new THREE.Raycaster();
		const at = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
		ray.setFromCamera(at, rig.camera);
		if (ray.intersectObject(office.card, false).length) {
			actions.officeCard();
			return;
		}
		if (ray.intersectObject(office.lamp, false).length) {
			actions.officeLamp();
			return;
		}
		if (ray.intersectObject(office.door, false).length) {
			actions.officeDoor();
			return;
		}
		const hit = ray.intersectObject(office.map, false)[0];
		if (hit) {
			// klik na špendlík krajiny: zoznam jej hráčov
			const ll = office.mapLonLat(hit.point);
			let best = null;
			let bd = 5;
			for (const p of officePlayers) {
				const dd = Math.hypot(p.lon - ll.lon, p.lat - ll.lat);
				if (dd < bd) {
					bd = dd;
					best = p;
				}
			}
			if (best) {
				const c = countryByCode(best.code);
				const list = officePlayers.filter((p) => p.code === best.code).sort((a, b) => a.league - b.league || a.rank - b.rank);
				ui.toast(`${c ? c.name : best.code} (${list.length}): ` + list.map((p) => `${p.name}, ${p.league}. liga, ${p.rank}. miesto, ${p.points} b.`).join(' · '));
			}
		}
	};
	/** Mobil na výšku v kancelárii: pohľad za stolom sa skloní nadol (stôl a tabuľa ligy namiesto stropu). */
	const officeTilt = () => {
		if (!ui.touchUI || view !== 'office' || officeFocusNow || (rig.camera.aspect || 1) >= 1) {
			return;
		}
		chairLook.pitch = Math.max(-1.2, chairLook.pitch - 0.32);
		const c = Math.cos(chairLook.pitch);
		rig.viewLook.copy(rig.viewPos).add(new THREE.Vector3(Math.cos(chairLook.yaw) * c, Math.sin(chairLook.pitch), Math.sin(chairLook.yaw) * c));
	};
	/** Mobil: pri vstupe do kancelárie sa predmety, na ktoré sa dá ťuknúť, na chvíľu jemne rozsvietia. */
	const hotHint = () => {
		if (!ui.touchUI) {
			return;
		}
		const lit = new Map();
		for (const h of hotSpots()) {
			for (const m of hotMeshes(h)) {
				if (lit.has(m) || !m.material || !m.material.emissive) {
					continue;
				}
				const g = m.material.clone();
				g.emissive = m.material.emissive.clone().add(new THREE.Color(0x3a3220));
				lit.set(m, m.material);
				m.material = g;
			}
		}
		setTimeout(() => {
			for (const [m, mat] of lit) {
				m.material = mat;
			}
		}, 1300);
	};
	/** Mobil F2: kamera bližšie k tágam, na vybratom tágu (na výšku sa celý stojan nezmestí). */
	const rackCamMobile = () => {
		if (!ui.touchUI || view !== 'rack' || venue === 'league' || chalkZoom) {
			return;
		}
		const v = room.rack;
		const x = room.rackCueX(cueSpec.id, cueSpec.base);
		const cx = x === null ? v.look.x : x;
		rig.fitOff = true;
		rig.minViewZoom = 1;
		rig.setViewZoom(1);
		rig.setView(new THREE.Vector3(cx, v.look.y + 0.12, v.look.z + 1.75), new THREE.Vector3(cx, v.look.y + 0.08, v.look.z));
	};
	/** Krieda a pomôcky (nádstavce, predĺženie) len pri stole: prečo teraz nie ('' = dá sa). */
	const tableNo = () => {
		if (game.spectating) {
			return _t('Pri sledovaní partie sa príslušenstvo nepoužíva.');
		}
		if (view && view !== 'chalk') {
			return _t('Príslušenstvo (krieda, nádstavce, predĺženie) je len pri stole: vráť sa do hry za tágo.');
		}
		// 0.68.5: príslušenstvo (hlavne krieda) aj mimo ťahu a kým sa gule kotúľajú; nádstavce sa dajú vziať len pri mierení
		const myTurn = !game.match || game.match.turn === game.match.me;
		if (game.state === 'place' && myTurn) {
			return _t('Najprv polož bielu.');
		}
		if (chalkT >= 0 || chairChalkEnd || stand.t0 >= 0) {
			return _t('Práve kriedeš tágo.');
		}
		return '';
	};
	const pickCue = (id) => {
		cueSpec = specFor(id);
		settings.cue = cueSpec.id;
		cueSpec = specFor(cueSpec.id); // s kriedou na špici (platí pre tágo v ruke)
		saveSettings(settings);
		cue.setSpec(cueSpec);
		stadiumRack();
		controls.setCue(cueSpec);
		rig.cueReach = (cueSpec.len || 1.45) + (settings.cueExt || 0); // kamera pravým tlačidlom najviac na dĺžku tága od bielej
		room.selectCue(cueSpec.id, cueSpec.base);
		ui.showView(view, rackNow(), cueSpec.id, rackInfoNow());
		ui.setCueInfo(cueSpec);
		updateScore();
		rackCamMobile(); // mobil: kamera prejde k novo vybratému tágu
	};

	// špice tág (DB): druh, údery, opotrebenie; server počíta opotrebenie z úderov
	const tipDef = (spec) => (/stredne/.test(spec.tip) ? 'medium' : /mäkk/.test(spec.tip) ? 'soft' : /tvrd/.test(spec.tip) ? 'hard' : 'medium');
	let tipData = { tips: {}, total: 0, replaced: 0 };
	const tipOf = (spec) => tipData.tips[spec.id] || { kind: tipDef(spec), strokes: 0, wear: 0, no: 1 };
	const tipStep = (kind, p) => (kind === 'soft' ? 0.5 + 1.5 * p * p : kind === 'hard' ? 0.85 + 0.25 * p * p : 0.7 + 0.8 * p * p) / 1000;
	/** Farby špíc z databázy do tág (moje tágo v ruke a stojany sa prekreslia). */
	const tipColorsSync = () => {
		let changed = false;
		for (const [id, t] of Object.entries(tipData.tips)) {
			if (t.color && tipColors[id] !== t.color) {
				tipColors[id] = t.color;
				changed = true;
			}
			const w = Math.round((t.wear || 0) * 20) / 20; // po 5 %: model tága sa prekreslí len občas
			if ((tipWears[id] || 0) !== w) {
				tipWears[id] = w;
				changed = true;
			}
		}
		if (changed && cueSpec) {
			cueSpec = specFor(cueSpec.id);
			cue.setSpec(cueSpec);
			stadiumRack();
			rackRefresh(); // stojan v herni: špice v novej farbe
			if (view === 'rack') {
				ui.showView('rack', rackNow(), cueSpec.id, rackInfoNow());
			}
		}
	};
	const tipApply = (r) => {
		if (r && r.cue && r.tip) {
			tipData.tips[r.cue] = r.tip;
			tipColorsSync();
			tipData.total = r.total | 0;
			tipData.replaced = r.replaced | 0;
			ui.renderTip();
		}
	};
	const loadTips = async () => {
		if (!online || !user) {
			return;
		}
		const r = await online.net.call('tips', null, 'GET').catch(() => null);
		if (r && r.tips) {
			tipData = { tips: { ...r.tips }, total: r.total | 0, replaced: r.replaced | 0 };
			tipColorsSync();
			ui.renderTip();
		}
	};
	/** Úder tágom: hneď odhad opotrebenia u mňa, presnú hodnotu vráti server (zapíše ju do DB). */
	const tipStroke = (spec, p, jump = false) => {
		if (!online || !user || game.spectating) {
			return;
		}
		const t = { ...tipOf(spec) };
		const before = t.wear;
		t.strokes++;
		t.wear = Math.min(1, t.wear + tipStep(t.kind, p) + (jump ? 0.05 : 0)); // skokový úder: špica −5 %
		tipData.tips[spec.id] = t;
		tipData.total++;
		if (before < 0.9 && t.wear >= 0.9) {
			ui.toast(_t('Špica na tágu je takmer opotrebovaná, vymeň ju na stojane (F2).'));
		}
		online.net.call('tips/stroke', { cue: spec.id, power: +p.toFixed(3), def: tipDef(spec), jump: jump ? 1 : 0 }).then(tipApply).catch(() => null);
	};
	/** Ako ďaleko je bod od najbližšieho mantinelu (0 = za mantinelom, mimo hracej plochy). */
	const railDist = (x, z) => {
		const ax = L / 2 - Math.abs(x);
		const az = W / 2 - Math.abs(z);
		return ax <= 0 || az <= 0 ? 0 : Math.min(ax, az);
	};
	/**
	 * Dosiahne hráč na bielu? Mostík (30 cm za bielou) najviac 95 cm od mantinelu, rukoväť (3/4 tága za bielou,
	 * s predĺžením ďalej) najviac 55 cm od mantinelu; s nádstavcom len rukoväť (skoro celé tágo za bielou).
	 * Vráti { ok, part: 'bridge' | 'grip', d, max }.
	 */
	const reachInfo = () => {
		const c = game.cue.p;
		const dx = -Math.cos(game.dir);
		const dz = -Math.sin(game.dir);
		const rest = !!spiderOn;
		if (!rest) {
			const b = railDist(c.x + dx * REACH.bridge, c.z + dz * REACH.bridge);
			if (b > REACH.bridgeMax) {
				return { ok: false, part: 'bridge', d: b, max: REACH.bridgeMax };
			}
		}
		const g = cueGrip(cueSpec, rest);
		const gd = railDist(c.x + dx * g, c.z + dz * g);
		const ok = gd <= REACH.gripMax;
		if (!ok && rest) {
			// s nádstavcom mimo dosahu: úder sa dá, ale natiahnutý a nepresný; s predĺžením menej,
			// bez predĺženia extrémne (biela ide celkom krivo)
			const over = gd - REACH.gripMax;
			const ext = settings.cueExt || 0;
			const base = ext >= 0.44 ? 1.5 : ext >= 0.29 ? 2.5 : ext >= 0.14 ? 3.5 : 5;
			return { ok: false, stretch: true, ext, part: 'grip', d: gd, max: REACH.gripMax, deg: +Math.min(base * 2, base + over * 5).toFixed(1) };
		}
		return { ok, part: 'grip', d: gd, max: REACH.gripMax };
	};
	const reachMsg = (r) =>
		r.stretch
			? _t('Natiahnutý úder: s nádstavcom{ext} je ruka {d} cm od mantinelu (najviac {m} cm). Úder sa dá, ale len stredom bielej (bez falše).', { ext: r.ext ? _t(' a predĺžením {n} cm', { n: Math.round(r.ext * 100) }) : _t(' bez predĺženia'), d: Math.round(r.d * 100), m: Math.round(r.max * 100) })
			: r.part === 'bridge'
			? _t('Nedosiahneš: ruka na mostíku by bola {d} cm od mantinelu (najviac {m} cm). Použi nádstavec (F3).', { d: Math.round(r.d * 100), m: Math.round(r.max * 100) })
			: _t('Nedosiahneš: ruka na rukoväti by bola {d} cm od mantinelu (najviac {m} cm). Použi nádstavec alebo predĺženie (F3).', { d: Math.round(r.d * 100), m: Math.round(r.max * 100) });
	const doShoot = (rawPower) => {
		if (tut) {
			tut.onShot(rawPower, { elev: curElev(), side: spin.side }); // 0.68.4: lekcia 10 massé kontroluje uhol a falšu
		}
		if (rackShow && rackShow.t < RS_IN + RS_GRIP + RS_LIFT + RS_HANG) {
			ui.toast(_t('Rozhodca ešte odkladá trojuholník.'));
			return;
		}
		if (!game.spectating && game.cue.on) {
			const r = reachInfo();
			if (!r.ok && !r.stretch) {
				ui.toast(reachMsg(r));
				return;
			}
		}
		const stretchDeg = !game.spectating && game.cue.on ? reachInfo().deg || 0 : 0; // natiahnutý úder (mimo dosahu s nádstavcom a predĺžením)
		// nasadená špica: druh mení silu a falše, opotrebovaná (od 70 %) slabšie drží falše, nad 90 % sa môže šmyknúť
		// 0.70.1: mechaniku úderu (sila podľa tága a špice, krieda, voda, odklon bielej, nepresnosť, šmyk, massé, skok)
		// počíta server; hra pošle len to, čo hráč urobil, a výbavu
		const tip = tipOf(cueSpec);
		const elev = +curElev().toFixed(1);
		const mech = {
			raw: rawPower,
			s: spin.side,
			tp: spin.top,
			elev,
			chalk: chalk > 0 ? 1 : 0,
			water: waterNext ? 1 : 0,
			stretch: stretchDeg,
			ext: settings.cueExt || 0,
			cue: { power: cueSpec.power, grip: cueSpec.grip, squirt: cueSpec.squirt, miscueK: cueSpec.miscueK, tipd: (cueSpec.adj && cueSpec.adj.tipd) || 0 },
			tip: { kind: tip.kind, wear: tip.wear || 0 },
		};
		const achPre = achBefore(); // úspechy: stav pred úderom (skóre, guľa na rade, zasnookrovanie)
		if (controls.lastStroke) {
			integrity.setStroke(controls.lastStroke.k, controls.lastStroke.n, controls.lastStroke.raw);
			controls.lastStroke = null;
		}
		// údaje k úderu pre server (ruka, prekryv, mierenie, surový ťah); m = násobok sily tága
		if (snaps) {
			snaps.onShot();
		}
		integrity.arm({ m: Math.round(cueSpec.power * 1e6) / 1e6, q: 0 }); // m a q upresní server (committed)
		const dir0 = game.dir;
		const shot = game.shoot(Math.min(1, rawPower * cueSpec.power), 0, 0, elev, mech);
		if (shot) {
			controls.touchFine = false; // mobil: jemné mierenie (zameriavač) sa po výstrele vypne, ako pustený Shift
			game.dir = dir0; // smer mierenia ostáva
			trickShot = false;
			pendingShot = { achPre, dir0, spin: { ...spin }, power: rawPower };
			liftDeg = 0; // po údere sa tágo vráti na najmenší uhol
			spiderOn = false; // pavúk platí na jeden úder
			if (waterNext) {
				waterNext = false; // voda platí na jeden úder
				ui.setWater(false);
			}
			ui.setSpin(0, 0); // po údere sa Miesto úderu vráti do stredu
			cushAuto = null;
			ui.spinNote('');
			const hadChalk = chalk > 0;
			if (chalk > 0) {
				chalk--;
			}
			ui.setChalk(chalk);
			updateScore();
			// úder tága: sila, tágo (hmotnosť, druh špice), krieda, rozbitie (šmyk sa ozve až podľa servera)
			sound.cue(Math.min(1, rawPower * cueSpec.power), { pos: ballPos(game.cue), mass: cueSpec.massG, tip: tip.kind, wear: tip.wear || 0, chalk: hadChalk, miscue: false, brk: rackWasFresh && rawPower > 0.55 });
			ui.sync(game, rig.mode);
		}
	};
	// 0.70.1: môj úder podľa servera (smer, sila, šmyk, massé, skok): opotrebenie špice, hlásenia, úspechy
	let pendingShot = null;
	const shotFinal = (k) => {
		const p = pendingShot;
		pendingShot = null;
		if (!p || !k) {
			return;
		}
		const miscue = !!k.miscue;
		const jumped = !!k.jump;
		const masse = !!k.masse;
		trickShot = !miscue && (jumped || (k.e >= 8 && Math.abs(k.side) >= 0.15));
		tipStroke(cueSpec, k.power, jumped || masse);
		if (masse) {
			ui.toast(_t('Massé! Špica −5 %.'));
		}
		if (jumped) {
			ui.toast(_t('Skokový úder! Špica −5 %.'));
		}
		if (miscue) {
			ui.toast(_t('Šmyk tága! Špica je opotrebovaná, vymeň ju na stojane (F2).'));
		}
		if (p.achPre) {
			achCur = { ...p.achPre, dir: p.dir0, top: p.spin.top, side: p.spin.side, elev: k.e || 0, trick: miscue ? '' : jumped ? 'jump' : masse && Math.abs(k.side) >= 0.1 ? 'masse' : trickShot ? 'swerve' : '', contact: null, hits: [], cannon: false };
		}
	};

	const setCamera = (m) => {
		placeCam = false;
		rig.setMode(m);
		settings.camera = m;
		saveSettings(settings);
		ui.sync(game, rig.mode);
	};

	/**
	 * Miestnosti na mape (pribúdať budú ďalšie): id = miesto v hre, map = obdĺžnik na pôdoryse (x, y, w, h v %),
	 * locked = zamknutá pre hráča (štadión sa hrá len v lige, admin ho má otvorený na tréning).
	 */
	const mapRooms = () => {
		const admin = config.role === 'admin';
		const here = view === 'office' ? 'office' : venue;
		return [
			{ id: 'home', name: _t('Herňa'), desc: _t('Tréning, Hrať o najlepšie skóre, partie s priateľmi. Stôl s červeným súknom pri tréningu, zeleným v partii.'), map: [4, 50, 46, 44], here: here === 'home', locked: false, play: _t('Vstúpiť a hrať') },
			{ id: 'office', name: _t('Kancelária'), desc: _t('Liga: registrácia, tabuľky líg, mapa hráčov, moje tágá, vyhľadanie ligového zápasu.'), map: [4, 4, 46, 20], here: here === 'office', locked: !user, lockNote: _t('Kancelária je pre prihlásených hráčov.'), play: _t('Vstúpiť') },
			{ id: 'living', name: _t('Obývačka'), desc: _t('Samostatná hra My Rooms: oddych pri krbe, televízor so zápasmi a YouTube, knižnica. Otvorí sa jej stránka, späť dverami obývačky.'), map: [4, 27, 46, 20], here: here === 'living', locked: !user, lockNote: _t('Obývačka je pre prihlásených hráčov.'), play: _t('Vstúpiť'), notour: true },
			{ id: 'league', name: _t('Štadión'), desc: _t('Ligové zápasy pred divákmi, modré súkno, svetlá na stôl.'), map: [56, 4, 40, 58], here: here === 'league', locked: !admin, lockNote: _t('Štadión sa otvorí, keď nájdeš ligový zápas (Kancelária, Vyhľadať zápas). Hrá sa tu len liga.'), play: admin ? _t('Vstúpiť a trénovať (admin)') : _t('Vstúpiť'), extra: admin ? [{ label: _t('Rozhodca odkladá trojuholník (admin)'), act: 'rackDemo', title: _t('Ukážka: rozhodca zoberie trojuholník zo stola a zavesí ho pod stôl') }, { label: _t('Ukážka konca zápasu (admin)'), act: 'fiestaDemo', title: _t('Tabuľa s víťazom a konfety na kontrolu') }, { label: _t('Ukážka od diváka (admin)'), act: 'spectDemo', title: _t('Sedíš na tribúne ako divák: LCD, malý stôl, konfety') }] : [] },
			{ id: 'alley', name: _t('Ulička'), desc: _t('Stôl vonku v indickej uličke, večer pod lampami. Súkno popísané fixkou a grafitmi. Voľný tréning, neskôr partie s priateľmi a 21 kôl cez prekážky na čas.'), map: [56, 66, 40, 28], here: here === 'alley', locked: !user, lockNote: _t('Ulička je pre prihlásených hráčov.'), play: _t('Vstúpiť a trénovať'), notour: true },
		]
			.filter((r) => admin || r.id !== 'alley') // 0.67.1: ulička (India) zatiaľ len pre admina
			.map((r) => ({ ...r, tour: admin && !r.notour }));
	};

	/** Zásah zo Správy hry: pošle na server a prehľad sa obnoví. */
	const staffDo = async (path, d, ok) => {
		try {
			await online.net.call(path, d);
			ui.toast(ok);
		} catch (e) {
			ui.toast(e.message || 'Nepodarilo sa.');
		}
		actions.staff();
	};
	/** Z kancelárie do herne (prechod cez stmavnutie), potom fn: Tréning, Hrať a Pokračovať z menu v kancelárii. */
	const fromOffice = (fn) => {
		ui.showMenu(false);
		ui.openLeague(false);
		fadeEl.classList.add('mysn-on');
		setTimeout(() => {
			if (away()) {
				exitView();
			}
			escClosedAt = performance.now(); // uvoľnenie myši pri prechode neotvorí znova menu
			fn();
			setTimeout(() => fadeEl.classList.remove('mysn-on'), 80);
		}, 300);
	};
	const actions = {
		unlock: () => sound.unlock(),
		camera: (m) => setCamera(m),
		undo: () => {
			game.undo();
			saveTraining();
		},
		hand: () => {
			game.ballInHand();
			saveTraining();
		},
		fine: (d) => {
			if (game.state === 'aim') {
				game.dir += (d * 0.05 * Math.PI) / 180;
			}
		},
		skip: () => {
			for (const e of game.finish()) {
				if (e.type === 'pot') {
					sound.pot();
				}
			}
		},
		reset: () => {
			rackWasFresh = false; // trojuholník sa ukáže aj pri opakovanom novom rozostavení
			if (game.match) {
				ui.toast(_t('V partii sa gule nanovo nestavajú.'));
				return;
			}
			if (game.solo) {
				actions.soloNew(); // hra o skóre: nový frame, čas a body od nuly
				return;
			}
			game.reset();
			game.aimAtNearest();
			saveTraining();
		},
		place: () => {
			game.confirmPlace();
			game.aimAtNearest();
			saveTraining();
		},
		// neprihlásený návštevník: voľný tréning
		guestTraining: () => {
			guestPlay = true;
			controls.blocked = false;
			ui.showMenu(false);
			game.aimAtNearest();
			controls.capture();
		},
		resume: () => {
			if (away()) {
				return fromOffice(() => actions.resume()); // Tréning z menu v kancelárii: späť do herne
			}
			if (game.solo && game.solo.done) {
				actions.training();
				return;
			}
			ui.showMenu(false);
			ui.openLobby(false);
			controls.capture();
		},
		solo: () => (away() ? fromOffice(() => startSolo(false)) : startSolo(false)),
		soloNew: () => (away() ? fromOffice(() => startSolo(true)) : startSolo(true)),
		training: () => {
			if (away()) {
				return fromOffice(() => actions.training());
			}
			if (tut && tut.active) {
				tut.stop();
			}
			game.stopSolo();
			if (venue !== 'home' && !game.match) {
				setVenue('home'); // 0.45.10: Tréning z menu vráti do herne k červenému stolu (aj z Uličky); 0.30.5: po ligovom zápase Tréning z menu vráti do herne (admin trénuje na štadióne cez mapu)
			}
			if (!restoreTraining()) {
				game.aimAtNearest();
			}
			refreshMenu();
			ui.showMenu(false);
			controls.capture();
		},
		// rebríček: F8 pošle kameru k polici s pohármi a tabuľke 4. až 10. miesta
		// Liga v menu: kancelária hráča (registrácia, tabuľky líg, mapa hráčov, moje tágá); zápasy z kancelárie
		league: async () => {
			if (!online) {
				return;
			}
			ui.showMenu(false);
			ui.openLobby(false);
			ui.openLeague(false);
			fadeEl.classList.add('mysn-on');
			setTimeout(() => {
				enterView('office');
				controls.capture();
				ui.toast(OFFICE_KEYS);
				setTimeout(() => fadeEl.classList.remove('mysn-on'), 80);
			}, 300);
			await refreshLeague();
		},
		leagueTables: () => {
			ui.openLeague(true);
			ui.renderLeague(leagueData);
		},
		// chodba: svietiace cedule (Ctrl a klik) a mapa M: kancelária a obývačka (len prihlásení)
		goOffice: () => {
			if (!user || !online) {
				ui.toast(_t('Kancelária je pre prihlásených hráčov.'));
				return;
			}
			hotSet(null);
			freeMouse = false;
			ui.setFree(false);
			actions.league();
		},
		// obývačka je samostatná hra My Rooms (myrooms.hedlajner.sk): cedula v chodbe a mapa M vedú tam
		goLiving: () => {
			if (!user) {
				ui.toast(_t('Obývačka je pre prihlásených hráčov.'));
				return;
			}
			if (game.match || game.spectating) {
				ui.toast(_t('Počas partie alebo sledovania sa miestnosť meniť nedá.'));
				return;
			}
			if (!config.roomsUrl) {
				ui.toast(_t('Obývačka (My Rooms) teraz nie je dostupná.'));
				return;
			}
			hotSet(null);
			fadeEl.classList.add('mysn-on');
			setTimeout(() => {
				location.href = config.roomsUrl;
			}, 250);
		},
		officeLeave: () => {
			fadeEl.classList.add('mysn-on');
			setTimeout(() => {
				exitView();
				setTimeout(() => fadeEl.classList.remove('mysn-on'), 80);
			}, 300);
		},
		register: async (form) => {
			const r = await online.net.call('league/register', form).catch((e) => ({ error: e.message }));
			if (r && !r.error) {
				leagueData = r;
				if (user) {
					user.name = String(form.nick || '').trim().slice(0, 24) || user.account || user.name; // prezývka hneď všade (inak meno účtu)
				}
				ui.toast(form.edit ? _t('Údaje hráča sú uložené.') : _t('Vitaj v lige! Začínaš so 147 bodmi.'));
				officeMode = '';
				actions.officeLook();
				await refreshLeague(); // tabuľa, mapa, kalendár a nástenka F12 s novým hráčom
			} else {
				ui.toast((r && r.error) || _t('Registrácia sa nepodarila.'));
			}
		},
		officeEdit: () => {
			officeMode = 'edit';
			freeMouse = true;
			controls.uncapture();
			officeRefresh();
		},
		// červená vizitka na stole: registrácia do ligy (registrovaný hráč: moje údaje)
		officeCard: () => {
			officeMode = leagueData && leagueData.registered ? 'edit' : 'card';
			freeMouse = true;
			controls.uncapture();
			officeRefresh();
		},
		// F2 v kancelárii: kamera ku stojanu s tágami, dole pás tág do ligového zápasu (ako stojan v herni)
		myCues: () => {
			officeMode = officeMode === 'cues' ? '' : 'cues';
			if (officeMode) {
				officeCue = officeCue || myCues.selected[0] || CUES[0].id;
				ui.openChalks(true, chalkById(settings.chalk).id, false, true); // kancelária: výber kriedy do ligy
				if (officeFocusNow !== 'rack') {
					actions.officeFocus('rack');
				}
				freeMouse = true;
				controls.uncapture();
			} else {
				ui.openChalks(false);
				if (officeFocusNow === 'rack') {
					actions.officeFocus('rack');
				}
				actions.officeLook();
			}
			officeRefresh();
		},
		officeKeys: () => ui.toast(OFFICE_KEYS),
		// Pozerať hru: otvorené partie (tréning a Hrať s otvorenými dverami, ligové zápasy)
		rooms: async () => {
			if (!online) {
				return;
			}
			ui.openLobby(false);
			ui.openRooms(true, null);
			ui.openRooms(true, await online.rooms());
		},
		roomsClose: () => ui.openRooms(false),
		watchStart: (r) => {
			if (!online || game.match) {
				return;
			}
			ui.openRooms(false);
			ui.showMenu(false);
			exitView();
			if (game.spectating) {
				online.watchStop();
				game.spectateEnd();
				seatLeave();
			}
			roomBroadcast('close'); // kým sledujem, moja partia nie je otvorená
			watchInfo = { key: '', seq: -1, played: -1, pending: null };
			online.aimTarget = null;
			game.spectateBegin({ type: r.type, id: r.id, title: r.title, kind: r.kind, info: r.info || '' });
			setVenue(r.type === 'match' && r.kind === 'league' ? 'league' : 'home'); // priateľskú partiu (sleduje len správa hry) v herni
			rig.setMode('cue');
			online.watchStart(r.type, r.id, r.peers || [r.id]);
			watchPeers = r.peers || [r.id];
			confLeft = 3; // konfety F7: 3-krát za zápas
			flagsReset(); // reflektor a obrazovky: stav pošle hráč
			watchFiesta = null;
			stopFiesta();
			watchCtx = (r.type === 'match' ? 'm' : 'r') + r.id;
			seatList = [];
			refreshMenu();
			online.ping(); // obsadené miesta
			if (r.hidden) {
				// admin alebo správca hry: neviditeľne, bez miesta v hľadisku; Medzerník voľná kamera
				ui.toast(_t('Sleduješ neviditeľne (Správa hry). Hráči ťa nevidia. Medzerník: voľná kamera.'));
				return;
			}
			setTimeout(seatPick, 420); // po prechode na štadión (alebo hneď v herni) výber miesta zhora
		},
		seatChange: () => seatPick(),
		watchStop: (keepVenue = false) => {
			ui.openSpectPhone(false);
			if (!game.spectating) {
				return;
			}
			online.watchStop();
			online.aimTarget = null;
			game.spectateEnd();
			seatLeave();
			if (keepVenue !== true) {
				setVenue('home');
			}
			refreshMenu();
			ui.showMenu(false);
			controls.capture();
			roomBroadcast('door');
		},
		// späť k rozhliadaniu myšou (po zatvorení tág, vizitky alebo registrácii)
		officeLook: () => {
			freeMouse = false;
			ui.setFree(false);
			if (view === 'office') {
				controls.capture();
			}
		},
		// dvere herne: klik alebo ťuknutie na krídlo urobí to isté ako F6
		homeDoor: () => {
			if (controls.hooks.key) {
				controls.hooks.key('f6');
			}
		},
		officeWindow: () => {
			const open = office.toggleWindow();
			sound.unlock();
			sound.doorCreak();
			ui.toast(open ? _t('Okno je otvorené.') : _t('Okno je zatvorené.'));
		},
		// pohľad na predmet v kancelárii; druhé stlačenie (alebo Esc) vráti pohľad za stôl
		officeFocus: (name) => {
			const v = officeFocusNow === name ? office.seat : office.views[name];
			officeFocusNow = officeFocusNow === name ? '' : name;
			rig.setView(v.pos.clone(), v.look.clone());
			const d = v.look.clone().sub(v.pos);
			chairLook.yaw = Math.atan2(d.z, d.x);
			chairLook.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
			rig.setViewZoom(officeFocusNow ? 1 : 0.85);
			officeTilt(); // mobil: späť za stolom zas sklonený pohľad
			ui.openLeagueRules(officeFocusNow === 'results'); // F4: vpravo pravidlá bodovania
			// F7 notebook: vpravo panel Moje zápasy v lige (myš voľná na klikanie)
			if (name === 'notebook' || ui.historyOpen()) {
				const on = officeFocusNow === 'notebook';
				ui.openHistory(on);
				if (on) {
					controls.uncapture();
					freeMouse = true;
					ui.setFree(true);
					actions.historyLoad();
				} else {
					actions.replayStop();
					actions.officeLook();
				}
			}
		},
		// prehrávač partie: údery sa prehrajú na obrazovke notebooku, šípky ← → na klávesnici, medzerník prehrávanie
		replayStart: async (id) => {
			const d = await online.net.call('history/replay?id=' + id, null, 'GET').catch((e) => ({ error: e.message }));
			if (!ui.historyOpen()) {
				return;
			}
			if (!d || d.error || !d.moves) {
				ui.toast((d && d.error) || _t('Záznam partie sa nedá načítať.'));
				return;
			}
			if (!d.moves.length) {
				ui.toast(_t('V partii nie je zaznamenaný žiadny úder.'));
				return;
			}
			replay = new Replay(d);
			office.notebookKeys(true);
			// 0.58.1: celá obrazovka notebooku v strede voľnej časti vľavo od panela; myš ostáva voľná, pohľad sa za ňou neotáča
			replayView();
			controls.uncapture();
			freeMouse = true;
			ui.setFree(true);
			ui.replayBar(true, false);
			replay.toggle();
			ui.replayBar(true, replay.playing);
		},
		replayStop: () => {
			if (!replay) {
				return;
			}
			replay = null;
			office.notebookDraw(null);
			office.notebookKeys(false);
			ui.replayBar(false);
			if (officeFocusNow === 'notebook') {
				const v = office.views.notebook;
				rig.setView(v.pos.clone(), v.look.clone());
			}
		},
		replayKey: (k) => {
			if (!replay) {
				return false;
			}
			if (k === 'prev') {
				replay.prev();
				office.notebookKeys(true, 'left');
			} else if (k === 'next') {
				replay.next();
				office.notebookKeys(true, 'right');
			} else if (k === 'first') {
				replay.first();
			} else if (k === 'last') {
				replay.last();
			} else if (k === 'toggle') {
				replay.toggle();
			} else if (k === 'speed') {
				replay.speed = replay.speed >= 2 ? 0.5 : replay.speed * 2;
				ui.toast(_t('Rýchlosť prehrávania {s}×', { s: LANG !== 'sk' ? String(replay.speed) : String(replay.speed).replace('.', ',') }));
			}
			ui.replayBar(true, replay.playing, replay.speed);
			return true;
		},
		historyLoad: async () => {
			const d = online ? await online.net.call('history', null, 'GET').catch((e) => ({ error: e.message })) : null;
			if (!ui.historyOpen()) {
				return;
			}
			if (!d || d.error) {
				ui.toast((d && d.error) || _t('História zápasov sa nedá načítať.'));
				return;
			}
			ui.renderHistory(d, false);
		},
		historyMore: async () => {
			const d = await online.net.call('history?before=' + (ui.histLast || 0), null, 'GET').catch(() => null);
			if (d && ui.historyOpen()) {
				ui.renderHistory(d, true);
			}
		},
		historyMatch: async (id) => {
			const d = await online.net.call('history/match?id=' + id, null, 'GET').catch((e) => ({ error: e.message }));
			if (!ui.historyOpen()) {
				return;
			}
			if (!d || d.error) {
				ui.toast((d && d.error) || _t('Detail zápasu sa nedá načítať.'));
				return;
			}
			ui.renderHistoryMatch(d);
		},
		historyBack: () => {
			actions.replayStop();
			actions.historyLoad();
		},
		// vyhľadávanie ligového zápasu: ✕ v pásiku, okno nájdeného zápasu
		seekCancel: async () => {
			if (online && online.queueing) {
				if (online.found) {
					await online.accept(false);
				} else {
					await online.seek(false);
				}
				office.setDoor('');
				ui.toast(_t('Vyhľadávanie ligového zápasu je zrušené.'));
			}
		},
		foundAccept: () => online && online.accept(true),
		playerSnd: (k) => (k === 't' ? actions.phoneKey() : playerSnd(k)), // mobil: tlačidlo hráčskych zvukov (aj telefón)
		padPage: (d) => padTurn(d), // F1 blok na štadióne: listovanie tlačidlami
		concede: (yes) => {
			const frame = !!(concedeNow && concedeNow.info && concedeNow.info.frame);
			const concedeKey = concedeNow && concedeNow.info ? concedeNow.info.key : '';
			const concedeX = concedeNow && concedeNow.info ? concedeNow.info.lead - concedeNow.info.rem : 0;
			concedeNow = { key: '', seq: -1, info: null }; // zavrieť (do konca ťahu sa neukáže)
			if (freeMouse) {
				freeMouse = false;
				ui.setFree(false);
			}
			const m = game.match;
			if (!yes && online && m && venue === 'league' && concedeKey) {
				// pokračujem: rozhodca a diváci na štadióne (súperovi a divákom ide správa ako pri nešportovom správaní)
				const me = m.me ? 1 : 0;
				const c = { id: concedeKey + ':playon', who: me, level: 'playon', x: concedeX, name: (m.players && m.players[me] && m.players[me].name) || (user && user.name) || '' };
				applyConduct(c);
				online.rtcSendOpp({ k: 'cond', c });
				online.wsend({ k: 'w-cond', c });
			}
			if (yes && online) {
				if (frame) {
					online.concedeFrame();
				} else {
					online.leave('resign');
				}
			}
		},
		// 0 hrám ja, 1 nech hrá súper znova z miesta, 2 vrátiť gule (len pri foul and a miss) a nech hrá znova
		foulChoice: (v) => {
			if (online) {
				online.foulChoice(v >= 1, v === 2);
			}
			if (freeMouse) {
				freeMouse = false;
				ui.setFree(false);
			}
			controls.capture();
		},
		foundCancel: async () => {
			ui.foundPopup(null);
			if (online) {
				await online.accept(false);
			}
			office.setDoor('');
			ui.toast(_t('Zápas je zrušený a vyhľadávanie vypnuté.'));
		},
		foundTimeout: async () => {
			if (online && online.found && !online.found.mine) {
				ui.foundPopup(null);
				await online.accept(false);
				office.setDoor('');
				ui.toast(_t('Zápas si nepotvrdil do 60 sekúnd, vyhľadávanie je vypnuté.'));
			}
		},
		// lampa na stole (F12 alebo klik): zhasnutá = nie som online (nevidia ma, nedá sa hľadať zápas)
		officeLamp: async () => {
			lampOn = !lampOn;
			settings.lamp = lampOn;
			saveSettings(settings);
			office.setLamp(lampOn);
			if (online) {
				online.away = !lampOn;
				if (!lampOn && online.queueing) {
					await online.seek(false);
					office.setDoor('');
				}
				online.ping();
			}
			ui.toast(lampOn ? _t('Lampa svieti: si online, ostatní ťa vidia a môžeš hľadať zápas.') : _t('Lampa zhasnutá: nie si online, ostatní ťa nevidia a zápas sa hľadať nedá. F12 ju rozsvieti.'));
		},
		// dvere ŠTADIÓN (alebo F9): vyhľadanie ligového zápasu, druhý klik ho zruší
		officeDoor: async () => {
			if (!online) {
				return;
			}
			if (!leagueData || !leagueData.registered) {
				ui.toast(_t('Ligu hrajú len registrovaní hráči. Najprv vyplň červenú vizitku na stole (F8).'));
				actions.officeCard();
				return;
			}
			if (online.queueing) {
				await online.seek(false);
				office.setDoor('');
				ui.toast(_t('Vyhľadávanie zápasu je zrušené.'));
				return;
			}
			if (!lampOn) {
				ui.toast(_t('Lampa je zhasnutá, nie si online. Rozsvieť ju (F12 alebo klik na lampu) a potom vyhľadaj zápas.'));
				return;
			}
			if (!myCues.selected.length) {
				// bez tága do zápasu sa nedá: otvorí sa výber tág (F2)
				ui.toast(_t('Najprv si vyber aspoň jedno tágo do ligového zápasu (F2, Moje tágá).'));
				if (officeMode !== 'cues') {
					actions.myCues();
				}
				return;
			}
			office.setDoor('wait');
			ui.toast(_t('Vyhľadávam zápas… Môžeš odísť z kancelárie a hrať tréning, hľadanie beží ďalej (pásik hore, ✕ ho zruší).'));
			await online.seek(true);
			ui.setSeek(online.seekSince);
		},
		// menu: Vyhľadať zápas / Zrušiť vyhľadávanie (rovnako ako dvere Štadión)
		leagueSeek: async () => {
			await actions.officeDoor();
			refreshMenu();
		},
		officeHome: () => {
			officeMode = '';
			officeRefresh();
			actions.officeLook();
		},
		cueSelect: (id) => {
			const sel = myCues.selected;
			const i = sel.indexOf(id);
			if (i >= 0) {
				sel.splice(i, 1);
			} else if (sel.length < 4) {
				sel.push(id);
			} else {
				ui.toast(_t('Do zápasu si môžeš zobrať najviac 4 tágá. Najprv jedno odober.'));
			}
			saveMyCues();
		},
		// predvolené tágo z vybratých 4 (s ním sa začína ligový zápas)
		cueDefault: (id) => {
			if (myCues.selected.includes(id)) {
				myCues.def = id;
				saveMyCues();
			}
		},
		cueEdit: (id) => {
			officeCue = id;
			officeRefresh();
		},
		cueCustom: ({ id, k, v }) => {
			const c = (myCues.custom[id] = myCues.custom[id] || {});
			c[k] = v;
			saveMyCues(true);
		},
		leagueTab: (n) => {
			ui._leagueTab = n;
			ui.renderLeague(leagueData);
		},
		leagueInvite: async (id) => {
			if (!myCues.selected.length) {
				ui.toast(_t('Najprv si vyber aspoň jedno tágo do ligového zápasu (F2, Moje tágá).'));
				return;
			}
			await online.invite(id, true);
			ui.renderLeague(leagueData);
		},
		leagueArchive: async () => {
			ui.openLeague(true);
			const a = await online.leagueArchive();
			ui.renderLeague(leagueData, a || { seasons: [] });
		},
		leagueClose: () => {
			ui.openLeague(false);
			if (view !== 'office') {
				ui.showMenu(true, true);
			}
		},
		leagueHome: () => {
			ui.openLeague(false);
			if (view === 'office') {
				return; // z kancelárie sa do herne ide tlačidlom Späť do herne
			}
			if (!game.match) {
				setVenue('home');
			}
			ui.showMenu(false);
			controls.capture();
		},
		leaderboard: () => {
			ui.showMenu(false);
			if (view !== 'trophies') {
				enterView('trophies');
			}
		},
		trophies: () => {
			ui.showLeaderboard(null);
			enterView('trophies');
			loadTrophies();
		},
		partyNext: () => {
			ui.celebrate(null);
			ui.showMenu(false);
			controls.capture();
		},
		partyBoard: () => {
			ui.celebrate(null);
			actions.leaderboard();
		},
		leaderboardClose: () => {
			ui.showLeaderboard(null);
			if (!ui.menuOpen()) {
				controls.capture();
			}
		},
		lobby: () => {
			if (online) {
				online.lobbyOpen = true;
				ui.openLobby(true);
				online.ping();
			}
		},
		install: async () => {
			const ev = window.mysnInstall;
			if (ev) {
				ev.prompt();
				const r = await ev.userChoice.catch(() => null);
				if (r && r.outcome === 'accepted') {
					window.mysnInstall = null;
					ui.installable = false;
					refreshMenu();
				}
				return;
			}
			ui.toast(
				isIOS
					? _t('iPhone a iPad: v Safari ťukni na Zdieľať (štvorček so šípkou) a potom na Pridať na plochu. My Snooker sa potom spúšťa z ikony na celú obrazovku.')
					: _t('V menu prehliadača (⋮) vyber Nainštalovať aplikáciu alebo Pridať na plochu.')
			);
		},
		lobbyClose: () => {
			if (online) {
				online.lobbyOpen = false;
			}
			ui.openLobby(false);
		},
		einvite: async (email) => {
			if (!online || !email) {
				ui.toast(_t('Zadaj e-mail kamaráta.'));
				return;
			}
			try {
				await online.net.call('einvite', { email, frames: ui.inviteFrames || 1 });
				ui._einvMail = '';
				ui.toast(_t('Pozvánka odoslaná na {e}. Keď kamarát klikne na odkaz, príde ti výzva na partiu.', { e: email }));
				if (online.lastLobby) {
					ui.renderLobby(online.lastLobby);
				}
			} catch (e) {
				ui.toast(e.message || _t('Pozvánku sa nepodarilo odoslať.'));
			}
		},
		invite: (id) => online && online.invite(id, false, false, ui.inviteFrames || 1),
		inviteTraining: (id) => online && online.invite(id, false, true),
		cancelInvite: () => online && online.cancelInvite(),
		accept: (id) => {
			ui.hideToast();
			if (online) {
				online.answer(id, true);
			}
		},
		decline: (id) => {
			ui.hideToast();
			if (online) {
				online.answer(id, false);
			}
		},
		resumeMatch: (id) => online && online.resume(id),
		pauseMatch: () => online && online.leave('pause'),
		resign: () => online && online.leave('resign'),
		home: () => {
			window.location.href = config.homeUrl || '/';
		},
		// 0.44.0: žreb pred zápasom (kameň, papier, nožnice, kto rozbíja, Rudo)
		prematch: (d) => online && online.prematch(d),
		// 0.43.0: jazyk hry – uloží sa v prehliadači aj k účtu a stránka sa znova načíta (rozohraná hra pokračuje)
		lang: async (id) => {
			rememberLang(id);
			game.saveSoloTime && game.saveSoloTime();
			if (config.user && online && online.net) {
				await Promise.race([online.net.call('lang', { lang: id }).catch(() => null), new Promise((r) => setTimeout(r, 1500))]);
			}
			window.location.reload();
		},
		settings: () => {
			if (ui.accountPanel) {
				ui.accountPanel.classList.add('mysn-hidden');
			}
			ui.toggle(ui.panel);
		},
		// menu Účet: údaje účtu hráča, liga, partie a skóre
		account: async () => {
			if (!online) {
				return;
			}
			ui.showAccount(null);
			try {
				ui.showAccount(await online.net.call('account', null, 'GET'));
			} catch (e) {
				ui.showAccount(null, e.message || _t('Účet sa nepodarilo načítať.'));
			}
		},
		// Správa hry (admin a správca hry): prehľad a zásahy; server práva overí znova
		staff: async () => {
			if (!online || !config.role) {
				return;
			}
			ui.showMenu(false);
			ui.openStaff(true, null);
			try {
				ui.openStaff(true, await online.net.call('staff/overview', null, 'GET'));
			} catch (e) {
				ui.openStaff(true, null, e.message || _t('Prehľad sa nepodarilo načítať.'));
			}
		},
		staffClose: () => ui.openStaff(false),
		staffWatch: (r) => {
			ui.openStaff(false);
			if (game.match) {
				ui.toast(_t('Počas vlastnej partie sa sledovať nedá.'));
				return;
			}
			actions.watchStart(r);
		},
		staffNick: (d) => staffDo('staff/nick', d, _t('Prezývka je zmenená.')),
		staffMatch: (d) => staffDo('staff/match', d, d.do === 'annul' ? _t('Zápas je zrušený.') : _t('Zápas je ukončený.')),
		staffBan: (d) => staffDo('staff/ban', d, d.on ? _t('Hráč má zakázanú ligu.') : _t('Hráč môže znova hrať ligu.')),
		staffReset: (d) => staffDo('staff/reset', d, _t('Body hráča sú vynulované.')),
		// šúpatko Otáčanie myšou (Ctrl): rýchlosť otáčania kamery a mierenia myšou
		mouseSens: (v) => {
			settings.mouseSens = Math.min(3, Math.max(0.3, Number(v) || 1));
			controls.sens = settings.mouseSens;
			saveSettings(settings);
		},
		// šúpatko Ťahanie tága (Ctrl): rýchlosť ťahania tága myšou hore a dole
		strokeSens: (v) => {
			settings.strokeSens = Math.min(3, Math.max(0.3, Number(v) || 1));
			controls.strokeSens = settings.strokeSens;
			saveSettings(settings);
		},
		// tágo so Shift: jemné mierenie vždy zapnuté (Shift potom prepne na rýchle mierenie)
		fineAlways: (v) => {
			if (!v || !v.id) {
				return;
			}
			settings.fineCues = settings.fineCues || {};
			settings.fineCues[v.id] = v.on ? 1 : 0; // predvolene zapnuté (0 = hráč ho vypol)
			controls.fineMap = settings.fineCues;
			saveSettings(settings);
			controls.setCue(cueSpec);
		rig.cueReach = (cueSpec.len || 1.45) + (settings.cueExt || 0); // kamera pravým tlačidlom najviac na dĺžku tága od bielej
			ui.toast(v.on ? _t('Jemné mierenie je pri tomto tágu vždy zapnuté. So Shift mieriš rýchlo.') : _t('Jemné mierenie len so Shift.'));
		},
		// mobil: hlavné menu ☰ – dlaždica urobí to isté ako kláves na desktope
		menuKey: (k) => {
			sound.unlock();
			if (controls.hooks.key) {
				controls.hooks.key(k);
			}
		},
		// mobil: tlačidlá hore a dole vo voľnom pohľade (ako E a Q), d = 1 hore, -1 dole, 0 pustené
		freeUpDown: (d) => {
			freeUp = d > 0 ? 1 : 0;
			freeDown = d < 0 ? 1 : 0;
		},
		// mobil: ovládač chôdze vo voľnom pohľade (W A S D)
		freeKeys: (k) => {
			for (const c of ['w', 'a', 's', 'd']) {
				if (String(k || '').includes(c)) {
					controls._keys.add(c);
				} else {
					controls._keys.delete(c);
				}
			}
		},
		menuGame: () => {
			controls.uncapture();
			ui.showMenu(true, true);
		},
		menuWeb: () => {
			window.location.href = config.homeUrl || '/';
		},
		// mobil: Späť k stolu (z pohľadu na nástenku, stojan, rebríček… alebo zo stola zhora)
		menuBack: () => {
			if (view === 'office' && (officeFocusNow || officeMode === 'cues')) {
				// mobil: Späť za stôl (ako pravé tlačidlo na PC)
				if (officeMode === 'cues') {
					actions.myCues();
				} else {
					actions.officeFocus(officeFocusNow);
				}
				return;
			}
			if (viewFromFree && view && view !== 'free') {
				backToFree();
				return;
			}
			if (controls.hooks.key) {
				controls.hooks.key(rig.mode === 'top' && !view ? 'Tab' : 'Escape');
			}
		},
		// mobil: zameriavač – jemné mierenie prstom zap/vyp (ako Shift)
		touchFine: () => {
			controls.touchFine = !controls.touchFine;
			ui.toast(controls.touchFineOn() ? _t('Jemné mierenie zapnuté.') : _t('Jemné mierenie vypnuté.'));
		},
		// mobil: šúpatká pre prst (ukladajú sa zvlášť od myšacích)
		touchAimSens: (v) => {
			settings.touchAimSens = Math.min(3, Math.max(0.3, Number(v) || 1));
			controls.touchAimSens = settings.touchAimSens;
			saveSettings(settings);
		},
		touchStrokeSens: (v) => {
			settings.touchStrokeSens = Math.min(3, Math.max(0.3, Number(v) || 1));
			controls.touchStrokeSens = settings.touchStrokeSens;
			saveSettings(settings);
		},
		touchPanSens: (v) => {
			settings.touchPanSens = Math.min(3, Math.max(0.3, Number(v) || 1));
			controls.touchPanSens = settings.touchPanSens;
			saveSettings(settings);
		},
		// šúpatko Pravé tlačidlo (Ctrl): citlivosť pohľadu pravým tlačidlom vo všetkých smeroch
		// 0.46.3 šúpatko Priblíženie (užší záber kamery pri hre); mobil a PC sa ukladajú zvlášť
		playZoom: (v) => {
			settings.playZoom = Math.min(1.6, Math.max(1, Number(v) || 1));
			rig.playZoom = settings.playZoom;
			saveSettings(settings);
		},
		touchPlayZoom: (v) => {
			settings.touchPlayZoom = Math.min(1.6, Math.max(1, Number(v) || 1));
			rig.playZoom = settings.touchPlayZoom;
			saveSettings(settings);
		},
		panSens: (v) => {
			settings.panSens = Math.min(3, Math.max(0.3, Number(v) || 1));
			controls.panSens = settings.panSens;
			saveSettings(settings);
		},
		// Mapa miestností (M alebo menu): výber miestnosti; štadión len počas ligy, admin kedykoľvek
		/** Menu Pomocník: nástenka s nápovedou v aktuálnej miestnosti (herňa, kancelária, štadión), ako F1. */
		// 0.49.0 tutoriál: zoznam lekcií, počas tutoriálu tlačidlo v menu tutoriál ukončí
		tutorial: () => {
			if (!tut) {
				return;
			}
			if (tut.active) {
				tut.stop();
				return;
			}
			if (away()) {
				return fromOffice(() => actions.tutorial());
			}
			ui.showMenu(false);
			controls.uncapture();
			tut.openList(true);
		},
		gameLobby: () => {
			if (!makeLobby()) {
				ui.toast(_t('Lobby je pre prihlásených hráčov.'));
				return;
			}
			if (game.match || game.spectating) {
				ui.toast(_t('Počas partie alebo sledovania sa lobby otvoriť nedá.'));
				return;
			}
			ui.showMenu(false);
			controls.uncapture();
			lobby.show(true);
		},
		helper: () => {
			ui.showMenu(false);
			controls.hooks.key('f1');
		},
		roomMap: () => {
			if (!user) {
				return; // 0.45.0: neprihlásený mapu miestností nevidí
			}
			if (ui.roomMapOpen()) {
				ui.openRoomMap(false);
				if (!freeMouse) {
					controls.capture();
				}
				return;
			}
			ui.showMenu(false);
			controls.uncapture();
			ui.openRoomMap(true, mapRooms());
		},
		// 0.45.2 Rooms: miestnosti s vlastnými hrami (menu Rooms)
		gameRooms: () => {
			if (!user || config.role !== 'admin') {
				return; // 0.67.1: Rooms zatiaľ len pre admina
			}
			ui.showMenu(false);
			controls.uncapture();
			const here = view === 'office' ? 'office' : venue;
			ui.openGameRooms(true, [
				{ id: 'alley', name: _t('Indická ulička'), icon: '🛺', bg: 'linear-gradient(135deg,#1b1640 0%,#7a2d5a 55%,#e8913a 100%)', here: here === 'alley', desc: _t('Stôl vonku v blatistej uličke v Indii, v noci pod šnúrami žiaroviek. Súkno popísané fixkou a grafitmi, pri stole stánok s čajom.'), modes: [{ label: _t('Tréning'), mode: 'play', title: _t('Voľný tréning v uličke') }, { label: _t('Prekážky'), soon: true }], opts: [{ key: 'alleyPeople', label: _t('Ľudia v uličke'), on: settings.alleyPeople !== false }, { key: 'alleyScribble', label: _t('Čmáranice a grafity na súkne'), on: settings.alleyScribble !== false }] },
				{ id: 'soon', name: _t('Ďalšie miestnosti'), icon: '🚪', bg: 'linear-gradient(135deg,#1c2330,#3a4456)', soon: true, desc: _t('Pripravujeme ďalšie miestnosti s vlastnými hrami.') },
			]);
		},
		// ⚙ v karte miestnosti a jej voľby (0.45.11)
		gameRoomOpts: ({ id }) => ui.toggleRoomOpts(id),
		roomOpt: ({ key, on }) => {
			if (!['alleyPeople', 'alleyScribble'].includes(key)) {
				return;
			}
			settings[key] = !!on;
			saveSettings(settings);
			alley.setPeople(settings.alleyPeople !== false);
			updateFelt();
		},
		gameRoomsClose: () => {
			ui.openGameRooms(false);
			if (!freeMouse) {
				controls.capture();
			}
		},
		roomMapClose: () => {
			ui.openRoomMap(false);
			if (!freeMouse) {
				controls.capture();
			}
		},
		roomGo: ({ id, mode }) => {
			const r = mapRooms().find((x) => x.id === id);
			if (!r || (r.locked && mode !== 'tour')) {
				return;
			}
			if (game.match || game.spectating) {
				ui.toast(_t('Počas partie alebo sledovania sa miestnosť meniť nedá.'));
				return;
			}
			ui.openRoomMap(false);
			ui.openGameRooms(false);
			if (mode === 'tour') {
				actions.adminTour(id);
				return;
			}
			if (id === 'living') {
				actions.goLiving();
				return;
			}
			if (id === 'office') {
				if (venue === 'alley') {
					setVenue('home'); // kancelária je za herňou
				}
				actions.league(); // kancelária ligy
				return;
			}
			if (view) {
				exitView();
			}
			if (id === 'alley' && mode === 'play') {
				// Tréning v uličke: koniec hry o skóre, voľný tréning (aj keď tu hráč už je)
				game.stopSolo();
				if (!restoreTraining()) {
					game.aimAtNearest();
				}
				refreshMenu();
			}
			if (venue !== id) {
				setVenue(id);
				ui.toast(id === 'league' ? _t('Štadión: tréning pri ligovom stole (admin).') : id === 'alley' ? _t('Ulička: voľný tréning.') : _t('Herňa.'));
			}
			ui.showMenu(false);
			controls.capture();
		},
		// admin (Nastavenia, Prehliadka): voľná kamera v herni, na štadióne alebo v kancelárii, bez hraníc miestností
		adminTour: (where) => {
			if (config.role !== 'admin') {
				return;
			}
			if (game.match || game.spectating) {
				ui.toast(_t('Počas partie alebo sledovania sa prehliadka nedá.'));
				return;
			}
			ui.closeSettings && ui.closeSettings();
			ui.showMenu(false);
			const go = () => {
				adminRoam = true;
				const at = where === 'office' ? office.seat : where === 'league' ? { pos: new THREE.Vector3(-6, ROOM.floor + 2.2, 4.5), look: new THREE.Vector3(0, ROOM.floor + 0.8, 0) } : { pos: new THREE.Vector3(-3.8, ROOM.floor + 1.7, 2.6), look: new THREE.Vector3(0, ROOM.floor + 0.8, 0) };
				freeCam(at);
				controls.capture();
				ui.toast(_t('Prehliadka (admin): voľná kamera bez hraníc. M: mapa miestností. Medzerník: späť za tágo.'));
			};
			const want = where === 'league' ? 'league' : 'home';
			if (venue !== want) {
				setVenue(want);
				setTimeout(go, 450); // po prechode (stmavnutie)
			} else {
				go();
			}
		},
		// vypínač pri dverách (Ctrl a klik): nástenné lampy zhasnúť alebo rozsvietiť, pamätá sa
		wallLamps: () => {
			settings.wallLamps = settings.wallLamps === false;
			room.setWallLamps(settings.wallLamps);
			saveSettings(settings);
			sound.cue && sound.cue(0.05); // krátke cvaknutie
		},
		// F3: ponuka kriedy, pavúka a nového postavenia gúľ
		tools: () => {
			if (view === 'chair' && venue === 'league' && !game.spectating) {
				actions.chairChalk(); // F3 v kresle: nakriedovať tágo na ďalší ťah
				return;
			}
			if (ui.toolsOpen()) {
				ui.openTools(false);
				if (!freeMouse) {
					controls.capture();
				}
				return;
			}
			const why = tableNo();
			if (why) {
				ui.toast(why); // krieda a pomôcky len pri stole
				return;
			}
			const mine = game.state === 'aim' && !game.spectating;
			const sp = mine && game.cue.on;
			controls.uncapture(); // kurzor na výber v ponuke (alebo klávesy 1 až 3)
			const can = {};
			for (const k of Object.keys(RESTS)) {
				can[k] = sp && !!spiderSpot(game.cue, game.dir, game.balls, RESTS[k].tilt, k);
			}
			ui.openTools(true, {
				chalk: !game.spectating, // 0.68.5: kriedovať aj mimo ťahu
				rests: Object.keys(RESTS).map((k) => ({ kind: k, name: RESTS[k].name, ok: can[k], on: spiderOn && restKind === k })),
				restNote: !mine ? _t('Nádstavec sa dá vziať, keď mieriš.') : Object.values(can).some(Boolean) ? '' : _t('Za bielou nie je miesto na nádstavec (mantinel alebo guľa tesne za bielou).'),
				rack: !game.match ? (game.solo ? _t('Nový frame') : _t('Nové postavenie gúľ')) : '',
				ext: Math.round((settings.cueExt || 0) * 100),
				reach: mine && game.cue.on ? (() => { const r = reachInfo(); return { ok: r.ok || !!r.stretch, text: r.ok ? _t('Dosiahneš na bielu (mostík do 95 cm, rukoväť do 55 cm od mantinelu).') : reachMsg(r) }; })() : null,
			});
		},
		// predĺženie tága (F3, 6 nasadiť, 7 dole): jedno, 30 cm (0.70.5); ostáva nasadené, kým ho nedáš dole
		cueExt: (off) => {
			settings.cueExt = off === true ? 0 : CUE_EXTS[1];
			saveSettings(settings);
			cueSpec = specFor(cueSpec.id);
			controls.setCue(cueSpec);
		rig.cueReach = (cueSpec.len || 1.45) + (settings.cueExt || 0); // kamera pravým tlačidlom najviac na dĺžku tága od bielej
			ui.openTools(false);
			if (!freeMouse) {
				controls.capture();
			}
			ui.toast(settings.cueExt ? _t('Predĺženie tága {n} cm je nasadené (dosah ďalej, ťahanie dlhšie).', { n: Math.round(settings.cueExt * 100) }) : _t('Predĺženie tága je dole.'));
		},
		cueExtOff: () => actions.cueExt(true),
		// farba špice (F2 stojan): niekoľko základných farieb, ukladá sa do databázy
		tipColor: async (v) => {
			if (!online || !user || !v || !v.cue || !TIP_COLORS[v.color]) {
				return;
			}
			const r = await online.net.call('tips/color', { cue: v.cue, color: v.color, def: tipDef(specFor(v.cue)) }).catch((e) => ({ error: e.message }));
			if (!r || r.error) {
				ui.toast((r && r.error) || _t('Farba špice sa nedá zmeniť.'));
				return;
			}
			tipApply(r);
		},
		// výmena špice na tágu (F2 stojan): druh mäkká, stredná alebo tvrdá; údery starej sa pripočítajú do celku
		tipReplace: async (v) => {
			if (!online || !user || !v || !v.cue) {
				return;
			}
			const r = await online.net.call('tips/replace', { cue: v.cue, kind: v.kind }).catch((e) => ({ error: e.message }));
			if (!r || r.error) {
				ui.toast((r && r.error) || _t('Špica sa nedá vymeniť.'));
				return;
			}
			tipApply(r);
			ui.toast(_t('Nová špica ({k}) je nasadená.', { k: { soft: _t('mäkká'), medium: _t('stredná'), hard: _t('tvrdá') }[v.kind] }));
		},
		// F2 v herni: výber kriedy z poličky (kamera sa na ňu priblíži), druhý klik alebo Späť na stojan vráti pohľad
		chalkPick: (i) => {
			const ch = CHALKS[i];
			if (ch && officeMode === 'cues') {
				// kancelária: vždy je vybratá jedna krieda (do ligového zápasu)
				settings.chalk = ch.id;
				saveSettings(settings);
				chalkBlue.color.setHex(ch.color);
				ui.openChalks(true, ch.id, false, true);
				ui.toast(_t('Krieda do zápasu: {n}.', { n: ch.name }));
				return;
			}
			if (!ch || view !== 'rack') {
				return;
			}
			if (chalkZoom && settings.chalk === ch.id) {
				actions.chalkBack();
				return;
			}
			settings.chalk = ch.id;
			saveSettings(settings);
			chalkBlue.color.setHex(ch.color);
			room.selectChalk(i);
			const v = room.chalkView(i);
			rig.setView(v.pos, v.look);
			rig.minViewZoom = 1;
			rig.setViewZoom(1);
			chalkZoom = true;
			ui.openChalks(true, ch.id, true);
		},
		chalkBack: () => {
			if (view !== 'rack') {
				return;
			}
			const v = room.rack;
			rig.setView(v.pos.clone(), v.look.clone());
			if (v.zoom) {
				rig.minViewZoom = v.zoom;
				rig.setViewZoom(v.zoom);
			}
			chalkZoom = false;
			ui.openChalks(true, chalkById(settings.chalk).id, false);
			rackCamMobile();
		},
		// kriedovanie v kresle: animácia pri kresle (vidia ju súper aj diváci), potom má tágo kriedu na ďalšie údery
		chairChalk: () => {
			if (chairChalkEnd) {
				return;
			}
			stadium.chairChalk(mySide(), cueSpec, chalkById(settings.chalk).color);
			chairChalkEnd = performance.now() + stadium.CHALK_T * 1000;
			sound.unlock && sound.unlock();
			if (online && game.match && game.match.league) {
				online.sendChalk({ side: mySide(), spec: cueSpec, color: chalkById(settings.chalk).color });
			}
		},
		// mobil ☰ Nakriedovať a ťuk na Krieda v paneli: hneď nakriedovať (len pri stole)
		chalkNow: () => {
			const why = tableNo();
			if (why) {
				ui.toast(why);
				return;
			}
			actions.toolChalk();
		},
		toolChalk: () => {
			ui.openTools(false);
			if (!freeMouse) {
				controls.capture();
			}
			if (game.state === 'aim' && !game.spectating) {
				enterView('chalk');
				return;
			}
			// 0.68.5: nakriedovať sa dá aj mimo ťahu – krieda platí na ďalšie údery
			if (game.spectating) {
				return;
			}
			if (view === 'chair' && venue === 'league') {
				actions.chairChalk();
				return;
			}
			standChalk(); // tágo a krieda pred kamerou, krieda platí po skončení animácie
		},
		spiderPick: (kind) => {
			ui.openTools(false);
			if (typeof kind === 'string' && RESTS[kind] && !(spiderOn && kind === restKind)) {
				spiderOn = false;
				setRest(kind);
			}
			if (spiderOn) {
				spiderOn = false; // druhé vybratie: pavúk späť pod stôl
				ui.toast(RESTS[restKind].name + _t(' je odložený.'));
				return;
			}
			if (game.state !== 'aim' || game.spectating || !game.cue.on) {
				ui.toast(_t('Pavúk sa dá vziať, keď mieriš.'));
				return;
			}
			if (!restSpot()) {
				ui.toast(RESTS[restKind].name + _t(' sa sem nedá položiť: biela je pri mantineli alebo je tesne za ňou guľa.'));
				return;
			}
			spiderOn = true;
			sound.fx('rest', { pos: ballPos(game.cue) });
			if (!freeMouse) {
				controls.capture();
			}
			ui.toast(RESTS[restKind].name + _t(': tágo leží vždy v rovnakom sklone nad bielou. Po údere sa sám odloží.'));
		},
		rackNew: () => {
			ui.openTools(false);
			if (game.match) {
				ui.toast(_t('V partii sa gule nanovo nestavajú.'));
				return;
			}
			actions.reset();
			if (!freeMouse) {
				controls.capture();
			}
		},
		// divák F7: dávka konfiet zo svojho miesta (najviac 3-krát za zápas, 15 sekúnd); vidia ju všetci
		spectConfetti: () => {
			if (!specView() || venue !== 'league') {
				ui.toast(_t('Konfety sa dajú púšťať na štadióne pri sledovaní ligového zápasu.'));
				return;
			}
			if (mySeat < 0) {
				ui.toast(_t('Najprv si vyber miesto (F6).'));
				return;
			}
			if (confLeft <= 0) {
				ui.toast(_t('Konfety si v tomto zápase už minul (3-krát).'));
				return;
			}
			confLeft--;
			const m = { k: 'w-conf', seat: mySeat, sec: 15, id: (user ? user.id : 0) + ':' + Date.now() };
			playConf(m);
			if (game.spectating) {
				online.watchSend(m);
			}
			ui.toast(_t('Konfety! Zostáva ešte {n}×.', { n: confLeft }));
			if (ui.spectPhoneOpen()) {
				actions.spectPhone(true);
			}
		},
		// divák F9: obrazovky nad stolom zapne alebo vypne (pre všetkých)
		spectLcd: () => {
			if (!specView() || venue !== 'league') {
				ui.toast(_t('Obrazovky sú len na štadióne pri ligovom zápase.'));
				return;
			}
			flagToggle('w-lcd');
			ui.toast(flagOn('w-lcd') ? _t('Obrazovky nad stolom sú zapnuté, vidia to všetci.') : _t('Obrazovky nad stolom sú vypnuté pre všetkých.'));
		},
		// divák F12: otočný zelený reflektor zapne alebo vypne (pre všetkých)
		spectSpot: () => {
			if (!specView() || venue !== 'league') {
				ui.toast(_t('Reflektor je len na štadióne pri ligovom zápase.'));
				return;
			}
			flagToggle('w-spot');
			ui.toast(flagOn('w-spot') ? _t('Zelený reflektor svieti a krúži po hale, vidia ho všetci.') : _t('Reflektor je zhasnutý pre všetkých.'));
		},
		// divák F1: telefón s pomocníkom (klávesy) a tlačidlami
		spectPhone: (refresh) => {
			if (ui.spectPhoneOpen() && refresh !== true) {
				ui.openSpectPhone(false);
				controls.capture();
				return;
			}
			controls.uncapture();
			ui.openSpectPhone(true, { confLeft, spot: flagOn('w-spot'), lcd: flagOn('w-lcd'), demo: specDemo, stadium: venue === 'league' });
		},
		spectPhoneClose: () => {
			ui.openSpectPhone(false);
			controls.capture();
		},
		// admin: ukážka konca zápasu na štadióne (tabuľa s víťazom a konfety) na kontrolu
		// admin: ukážka od diváka, sedí na tribúne (rad 3, stred) bez zápasu; Esc ukážku ukončí
		spectDemo: () => {
			if (config.role !== 'admin' || game.match || game.spectating) {
				return;
			}
			ui.openRoomMap(false);
			const go = () => {
				specDemo = true;
				ui.demoWatch = true;
				ui.root.classList.add('mysn-watching');
				flagsReset();
				confLeft = 3;
				const seat = 2 * 25 + 12; // strana +z, 3. rad, stred
				mySeat = seat;
				view = 'seat';
				seatScore = false;
				controls.blocked = true;
				const eye = stadium.seatEye(seat);
				const target = new THREE.Vector3(0, -0.1, 0);
				rig.noClamp = true;
				rig.minViewZoom = 1;
				rig.setViewZoom(1);
				rig.setView(eye, target.clone());
				const d = target.clone().sub(eye);
				chairLook.yaw = Math.atan2(d.z, d.x);
				chairLook.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
				controls.capture();
				ui.toast(_t('Ukážka od diváka: sedíš na tribúne. F1 telefón, F7 konfety, F8 pohľad hráča, F9 obrazovky, F12 reflektor, Tab malý stôl. Esc ukážku ukončí.'));
			};
			if (venue !== 'league') {
				setVenue('league');
				setTimeout(go, 450);
			} else {
				go();
			}
		},
		spectDemoEnd: () => {
			if (!specDemo) {
				return;
			}
			specDemo = false;
			ui.demoWatch = false;
			ui.root.classList.remove('mysn-watching');
			mySeat = -1;
			ui.openSpectPhone(false);
			exitView();
			ui.toast(_t('Ukážka od diváka skončila.'));
		},
		// admin z mapy (M): ukážka, ako rozhodca na štadióne zoberie trojuholník a zavesí ho pod stôl
		rackDemo: () => {
			if (config.role !== 'admin' || game.match || game.spectating) {
				return;
			}
			ui.openRoomMap(false);
			const go = () => {
				actions.reset(); // nové rozostavenie gúľ (tréning)
				rackWasFresh = true;
				setTimeout(() => {
					if (startRackShow()) {
						ui.toast(_t('Ukážka: rozhodca odkladá trojuholník pod stôl.'));
					}
				}, 100);
			};
			if (venue !== 'league') {
				setVenue('league');
				setTimeout(go, 450);
			} else {
				go();
			}
			controls.capture();
		},
		fiestaDemo: () => {
			if (config.role !== 'admin' || game.match || game.spectating) {
				return;
			}
			ui.openRoomMap(false);
			const go = () => {
				startFiesta({ winner: user ? user.name : 'Admin', result: `${user ? user.name : 'Admin'} 76 : 40 ${_t('Súper')}`, lines: [_t('Najvyššia séria: 54'), _t('Liga: víťaz +12 bodov (ukážka)')] });
				ui.toast(_t('Ukážka konca zápasu: tabuľa s víťazom a konfety. Späť do herne v menu ich vypne.'));
			};
			if (venue !== 'league') {
				setVenue('league');
				setTimeout(go, 450);
			} else {
				go();
			}
			controls.capture();
		},
		help: () => enterView('board'),
		board: () => enterView('board'),
		rack: () => enterView('rack'),
		score: () => enterView('score'),
		chair: () => enterView('chair'),
		news: () => enterView('news'),
		magazine: () => enterView('magazine'),
		reader: () => ui.toggleReader(view === 'magazine' ? 'rss' : 'news', view === 'magazine' ? room.rssItems : room.newsItems),
		readerRss: () => ui.toggleReader('rss', room.rssItems),
		chalk: () => enterView('chalk'),
		mixer: () => enterView('mixer'),
		bar: () => enterView('bar'),
		leagueBoard: async () => {
			if (venue === 'league') {
				return; // nástenka Liga je v domácej herni
			}
			enterView('leagueBoard');
			if (online) {
				leagueData = (await online.league()) || leagueData;
				room.setLeague(leagueData);
			}
		},
		phone: () => ui.openPhone(true),
		/** 0.70.7: karta so štatistikou hráča (id = 0: moja). */
		playerStats: async (id) => {
			if (!online) {
				ui.showStats(null, _t('Štatistika je len pre prihlásených.'));
				return;
			}
			ui.showStats(null);
			try {
				ui.showStats(await online.net.call('stats' + (id ? '?u=' + Number(id) : ''), null, 'GET'));
			} catch (e) {
				ui.showStats(null, e.message || _t('Štatistiku sa nepodarilo načítať.'));
			}
		},
		/** Telefón Môj účet: údaje účtu (REST account), zmena mena a hesla. */
		phoneLoad: async () => {
			if (!online) {
				ui.phoneData(null, user ? _t('Účet sa nepodarilo načítať.') : _t('Môj účet je len pre prihlásených.'));
				return;
			}
			try {
				const [d, hi, ach, stats] = await Promise.all([online.net.call('account', null, 'GET'), online.net.call('history', null, 'GET').catch(() => null), online.net.call('ach', null, 'GET').catch(() => null), online.net.call('stats', null, 'GET').catch(() => null)]);
				d.ach = ach || achData; // 0.32.0: Skúsenosti a Úspechy
				d.stats = stats; // 0.70.7: podrobná štatistika
				// 0.29.2: moje tágo a príslušenstvo (z hry) a posledné zápasy (Moje zápasy)
				const tip = tipOf(cueSpec);
				d.cue = { name: cueSpec.name, power: cueSpec.power, grip: cueSpec.grip, len: cueSpec.len, tipKind: tip.kind, tipWear: tip.wear || 0, tipNo: tip.no || 1, chalk, ext: settings.cueExt || 0 };
				d.hist = hi && Array.isArray(hi.list) ? hi.list.slice(0, 5) : [];
				ui.phoneData(d);
			} catch (e) {
				ui.phoneData(null, e.message || _t('Účet sa nepodarilo načítať.'));
			}
		},
		/** Tlačidlo v telefóne: zavrie telefón a otvorí nastavenia, pomocníka, mapu alebo stojan. */
		phoneAct: (a) => {
			phoneFromKey = false;
			ui.openPhone(false);
			if (a === 'settings') {
				controls.uncapture();
				ui.showMenu(true);
				ui.panel.classList.add('mysn-hidden');
				actions.settings(); // nastavenia hry sa otvoria nad menu
			} else if (a === 'helper') {
				actions.helper();
			} else if (a === 'roomMap') {
				actions.roomMap();
			} else if (a === 'rack') {
				controls.hooks.key('f2');
			}
		},
		phoneName: async (name) => {
			try {
				const r = await online.net.call('account/name', { name });
				if (user && r && r.name) {
					user.name = r.name;
				}
				await actions.phoneLoad();
				ui.phoneNote(_t('Meno je zmenené.'), true);
			} catch (e) {
				ui.phoneNote(e.message || _t('Meno sa nepodarilo zmeniť.'), false);
			}
		},
		phonePass: async (d) => {
			try {
				const r = await online.net.call('account/password', d);
				if (r && r.nonce) {
					online.net.nonce = r.nonce; // nové prihlásenie: ďalšie volania hry s novým kľúčom
					config.nonce = r.nonce;
				}
				ui.phoneNote(_t('Heslo je zmenené. Ostávaš prihlásený.'), true);
			} catch (e) {
				ui.phoneNote(e.message || _t('Heslo sa nepodarilo zmeniť.'), false);
			}
		},
		phoneClose: () => {
			noMenuUntil = performance.now() + 1500; // oneskorené uvoľnenie kurzora po rýchlom T T menu neotvorí
			ui.openPhone(false);
			if (view === 'bar' || (phoneFromKey && !view && !freeMouse)) {
				controls.capture(); // späť na rozhliadanie myšou (bar) alebo k tágu (otvorené klávesom T)
			}
			phoneFromKey = false;
		},
		/** T (0.28.11): telefón Môj účet (ten zo stolíka pri bare) na celú obrazovku odkiaľkoľvek; znova T zavrie. */
		phoneKey: () => {
			if (ui.phoneOpen()) {
				actions.phoneClose();
				return;
			}
			phoneFromKey = true;
			noMenuUntil = performance.now() + 1500;
			controls.uncapture();
			ui.openPhone(true);
		},
		radioToggle: () => radio.toggle(),
		radioPick: (i) => radio.play(i),
		radioSet: ({ k, v }) => radio.set(k, v),
		top: () => {
			if (view === 'free') {
				// voľná kamera: Tab zapne alebo vypne malý náhľad stola zhora v rohu (gule vidno, aj keď sa pozeráš inam)
				settings.freeMini = !settings.freeMini;
				saveSettings(settings);
				ui.toast(settings.freeMini ? _t('Náhľad stola zapnutý (Tab ho vypne).') : _t('Náhľad stola vypnutý.'));
				return;
			}
			if (view) {
				return;
			}
			if (placeCam && rig.mode === 'top') {
				// kladenie bielej zhora: Tab prepne za tágo (kladie sa ďalej odtiaľ)
				placeCam = false;
				topView = false;
				rig.setMode('cue');
				return;
			}
			topView = !topView;
			placeCam = false;
			rig.setMode(topView ? 'top' : 'cue');
		},
		back: () => leaveView(), // Späť do hry: z predmetu otvoreného vo voľnom pohľade späť do voľného pohľadu
		paintSun: () => {
			hotSet(null);
			freeMouse = false;
			ui.setFree(false);
			enterView('paintSun');
		},
		tvPower: () => {
			settings.tvOn = settings.tvOn === false;
			saveSettings(settings);
			room.setTv(settings.tvOn);
			ui.toast(settings.tvOn ? _t('Obrazovka zapnutá.') : _t('Obrazovka vypnutá.'));
		},
		achBoard: () => {
			hotSet(null);
			freeMouse = false;
			ui.setFree(false);
			enterView('achBoard');
			achRefresh();
		},
		paintMoon: () => {
			hotSet(null);
			freeMouse = false;
			ui.setFree(false);
			enterView('paintMoon');
		},
		cuePick: (id) => pickCue(id),
		rackLed: (k) => {
			settings.rackLed = k;
			saveSettings(settings);
			applyRackLed();
		},
		// vlastné tágo zo šablóny (stojan F2): nové, úprava, zmazanie
		cueNew: async (baseId) => {
			if (!online) {
				ui.toast(_t('Vlastné tágá majú len prihlásení hráči.'));
				return;
			}
			if (ownCues.length >= OWN_MAX) {
				ui.toast(_t('Môžeš mať najviac {n} vlastných tág. Najprv jedno zmaž.', { n: OWN_MAX }));
				return;
			}
			const base = cueById(baseId);
			const r = await online.net.call('cues/save', { base: base.id, name: base.name + ' (moje)', data: {} }).catch((e) => ({ error: e.message }));
			if (r.error) {
				ui.toast(r.error);
				return;
			}
			ownCues.push({ id: r.id, base: base.id, name: base.name + ' (moje)', data: { shaft: '', butt: '', power: 0, len: 0, grip: 0 } });
			pickCue('u' + r.id);
			rackRefresh();
			ui.toast(_t('Vlastné tágo je vytvorené. Vpravo mu nastav názov, farby a herné vlastnosti.'));
		},
		cueOwnSet: ({ id, k, v }) => {
			const row = ownCues.find((x) => x.id === id);
			if (!row) {
				return;
			}
			if (k === 'name') {
				row.name = String(v).slice(0, 30);
			} else if (k === 'adj') {
				row.data = { ...(row.data || {}), ...v }; // viac úprav naraz (rozpočet: ostatné sa znížili)
			} else {
				row.data = { ...(row.data || {}), [k]: v };
			}
			saveOwn(row);
			if (cueSpec.id === 'u' + id) {
				cueSpec = specFor(cueSpec.id);
				cue.setSpec(cueSpec);
				controls.setCue(cueSpec);
		rig.cueReach = (cueSpec.len || 1.45) + (settings.cueExt || 0); // kamera pravým tlačidlom najviac na dĺžku tága od bielej
				ui.setCueInfo(cueSpec);
				ui.updateCueCard(cueSpec);
			}
			if (row.data && row.data.rack && k !== 'name') {
				room.setRackSpecs(rackList()); // farby a dĺžka aj na 3D stojane
			}
		},
		// vlastné tágo na stojan namiesto jeho šablóny (na jednom mieste len jedno), druhý klik ho vráti do zoznamu
		cueOwnRack: (id) => {
			const row = ownCues.find((x) => x.id === id);
			if (!row) {
				return;
			}
			const on = !(row.data && row.data.rack);
			for (const o of ownCues) {
				if (o.base === row.base && o.data && o.data.rack && o !== row) {
					o.data = { ...o.data, rack: 0 };
					saveOwn(o);
				}
			}
			row.data = { ...(row.data || {}), rack: on ? 1 : 0 };
			saveOwn(row);
			rackRefresh();
			ui.toast(on ? _t('{a} je na stojane namiesto šablóny {b}.', { a: row.name, b: cueById(row.base).name }) : _t('{a} je späť len v zozname Moje tágá, na stojane je znova {b}.', { a: row.name, b: cueById(row.base).name }));
			ui.showView('rack', rackNow(), cueSpec.id, rackInfoNow());
		},
		cueOwnDelete: async (id) => {
			const row = ownCues.find((x) => x.id === id);
			if (!row || !online) {
				return;
			}
			await online.net.call('cues/delete', { id }).catch(() => null);
			ownCues = ownCues.filter((x) => x.id !== id);
			const sel = myCues.selected.indexOf('u' + id);
			if (sel >= 0) {
				myCues.selected.splice(sel, 1);
				saveMyCues(true);
			}
			rackRefresh();
			ui.toast(_t('Tágo {n} je zmazané.', { n: row.name }));
			pickCue(cueSpec.id === 'u' + id ? row.base : cueSpec.id);
		},
		setting: ({ k, v }) => {
			settings[k] = v;
			if (k === 'volume') {
				sound.setVolume(v);
			}
			if (k === 'chatMode' && chat.setMode) {
				chat.setMode(v);
			}
			if (k === 'volTable' || k === 'volRoom' || k === 'volCrowd' || k === 'volRudo') {
				sound.setGroupVolume({ volTable: 'table', volRoom: 'room', volCrowd: 'crowd', volRudo: 'rudo' }[k], +v);
			}
			if (k === 'sound3d') {
				sound.setMode(v);
			}
			if (k === 'refLang') {
				refVoice.warm();
				refVoice.say('ref-foul', 600); // ukážka hlasu
			}
			if (k === 'respot') {
				game.respot = !!v;
			}
			if (k === 'tableDetail') {
				table.setDetail(v !== 'simple');
			}
			if (k === 'rudoVulgar') {
				for (const s of Object.keys(sound._gp || {})) {
					if (/^rudo-/.test(s)) {
						delete sound._gp[s]; // 0.83.0: repliky Ruda sa načítajú znova (s vulgárnymi alebo bez)
					}
				}
			}
			if (k === 'quality') {
				ui.toast(_t('Kvalita grafiky sa zmení po obnovení stránky (F5).'));
			}
			if (k === 'camSide') {
				rig.lowSide = lowSideFor(v, config.user);
			}
			if (k === 'contactPos') {
				settings.contact = v !== 'off';
				ui.setContactPos(v);
			}
			saveSettings(settings);
		},
	};

	const ui = new UI(overlay, {
		homeUrl: config.homeUrl,
		user,
		role: user ? config.role || '' : '', // admin alebo mod (správca hry): v menu tlačidlo Správa hry
		loginUrl: config.loginUrl,
		auth: config.auth || null,
		privacyUrl: config.privacy || '',
		accountUrl: config.accountUrl,
		venue: () => venue,
		// tlačidlo Vyhľadať zápas pod Ligou: len registrovaný hráč s vybranými tágami
		leagueSeek: () => {
			try {
				// menu sa stavia už v konštruktore UI, keď online ešte nie je deklarované
				const reg = leagueData ? leagueData.registered : !!config.league; // 0.67.8: registrácia hneď zo stránky, bez čakania na údaje ligy
				return user && reg && myCues.selected.length ? (online && online.queueing ? 'on' : 'off') : null;
			} catch (e) {
				return null;
			}
		},
		settings,
		netTest: async () => {
			if (!online) {
				return rtcSelfTest(); // neprihlásený: bez TURN, len STUN
			}
			return online.selfTest();
		},
		onAction: (name, value) => {
			sound.unlock();
			if (actions[name]) {
				actions[name](value);
			}
			ui.sync(game, rig.mode);
		},
		onPower: (p, charging) => controls.setPower(p, charging),
		onRelease: () => controls.release(),
		onSpin: (side, top) => (spin = { side, top }),
		onElev: (deg) => setLift(deg),
	});
	ui.lmode = config.lmode || 'transfer'; // 0.81.0 počítanie bodov ligy v aktuálnej sezóne (pravidlá v kancelárii)
	// 0.70.0: server s fyzikou dlhšie neodpovedá (úder čaká)
	onSimWait((on) => {
		if (on) {
			ui.toast(_t('Čakám na server s fyzikou…'));
		}
	});

	const controls = new Controls(renderer.domElement, rig, game, {
		unlock: () => sound.unlock(),
		shoot: doShoot,
		// dosah tága: keď hráč nedosiahne na bielu, tágo sa neodtiahne (upozornenie je pri mierení)
		canStroke: () => game.spectating || !game.cue.on || reachInfo().ok || !!reachInfo().stretch,
		spinReset: () => ui.setSpin(0, 0),
		elev: (d) => setLift(Math.round(curElev()) + d),
		spin: (dx, dy) => ui.setSpin(Math.max(-1, Math.min(1, ui.side + dx)), Math.max(-1, Math.min(1, ui.top + dy))),
		lock: (on) => {
			ui.setLock(on);
			// myš sa uvoľnila (Esc): zobraz hlavné menu
			if (on && !user && !guestPlay) {
				controls.uncapture();
				return;
			}
			if (!on && chatUnlock) {
				chatUnlock = false; // písanie v chate uvoľnilo myš (aby sa dalo kliknúť na ✕ a posúvať históriu)
				return;
			}
			if (!on && chat.isOpen()) {
				chat.close(); // Esc pri písaní v chate: zavrie len chat, menu sa neotvorí
				escClosedAt = performance.now();
				return;
			}
			if (on) {
				started = true;
				freeMouse = false;
				ui.setFree(false);
				ui.showMenu(false);
			} else if (finePointer && (!view || view === 'seat' || view === 'free') && !freeMouse && !ui.partyOpen() && !ui.toolsOpen() && !ui.roomMapOpen() && !ui.gameRoomsOpen() && !ui.phoneOpen() && performance.now() > noMenuUntil && performance.now() - escClosedAt > 1500) {
				ui.showMenu(true, started);
			}
		},
		stroke: (on) => ui.setStroke(on),
		openChat: () => chat && chat.open(), // mobil: ťuknutie vľavo hore (časť 1)
		// prvé dotknutie prstom za tágom: krátky návod (raz na zariadení)
		touchHint: () => {
			try {
				if (localStorage.getItem('mysn_touch_hint2')) {
					return;
				}
				localStorage.setItem('mysn_touch_hint2', '1');
			} catch (e) {
				return;
			}
			ui.toast(_t('Horná polovica obrazovky: ťahaj = rýchle obzeranie sa, vľavo dole ťahaj = presné mierenie, vpravo dole prst dole = odtiahneš tágo, rýchlo hore = úder. Chat je na ikonke vľavo. Dvoma prstami priblížiš.'));
		},
		look: (dx, dy) => {
			if (ui.touchUI && view && !LOOK.has(view)) {
				rig.panView(dx, dy); // mobil: pevné pohľady (nástenka, stojan, skóre…) sa prstom posúvajú ako mapa
				return;
			}
			if (!LOOK.has(view) || freeMouse || replayFree() || (view === 'seat' && seatScore)) {
				return;
			}
			const k = (0.0025 * (settings.mouseSens || 1)) / (rig.viewZoom || 1); // pri priblížení jemnejšie; šúpatko Otáčanie myšou
			chairLook.yaw += dx * k;
			chairLook.pitch = Math.max(-1.2, Math.min(0.9, chairLook.pitch - dy * k));
			const c = Math.cos(chairLook.pitch);
			rig.viewLook.copy(rig.viewPos).add(new THREE.Vector3(Math.cos(chairLook.yaw) * c, Math.sin(chairLook.pitch), Math.sin(chairLook.yaw) * c));
		},
		viewWheel: (steps) => {
			if (view === 'free') {
				freeZoomTo = Math.min(5, Math.max(1, freeZoomTo * Math.pow(0.85, steps))); // koliesko: plynulé priblíženie a oddialenie
				return;
			}
			if (LOOK.has(view)) {
				rig.setViewZoom((rig.viewZoom || 1) * Math.pow(0.85, steps));
			} else if (ui.touchUI && view) {
				// mobil: dva prsty v pevnom pohľade približujú a odďaľujú (aj trochu viac ako pôvodný záber)
				rig.minViewZoom = 0.6;
				rig.setViewZoom((rig.viewZoom || 1) * Math.pow(0.85, steps));
			}
		},
		// Ctrl + klik na rozsvietený predmet (za tágom aj vo voľnej kamere): to isté ako jeho kláves
		hotClick: (e) => {
			if (view === 'office' && e.button === 2 && (officeFocusNow || officeMode === 'cues')) {
				// kancelária: pravé tlačidlo (aj bez Ctrl) zruší priblíženie na predmet, späť za písací stôl ako v herni za tágo
				if (officeMode === 'cues') {
					actions.myCues();
				} else if (officeFocusNow) {
					actions.officeFocus(officeFocusNow);
				}
				return true;
			}
			if (view === 'free' && freeMouse && e.button === 2) {
				freeZoomTo = 1; // Ctrl + pravé tlačidlo: zruší priblíženie (plynulo späť)
				return true;
			}
			if (!hotNow || !freeMouse || e.button !== 0 || !hotOn()) {
				return false;
			}
			if (hotNow.pass) {
				return false; // mapa hráčov: klik na špendlík spracuje kancelária
			}
			const k = hotNow.key;
			const act = hotNow.act;
			if (act) {
				actions[act](); // vypínač a podobne: myš ostáva voľná (Ctrl je stále stlačený)
				return true;
			}
			hotSet(null);
			freeMouse = false;
			ui.setFree(false);
			controls.hooks.key(k);
			return true;
		},
		viewUp: (e) => {
			if (e.button === 2) {
				freeUp = 0;
			}
			if (e.button === 0) {
				freeDown = 0;
				clearTimeout(freeDownTimer);
				const short = freeClickT && performance.now() - freeClickT < 200;
				freeClickT = 0;
				if (short && view === 'free' && hotCenter() && hotNow) {
					hotOpen(hotNow);
				}
			}
		},
		// mobil: ťuknutie vo voľnom pohľade na predmet ho otvorí
		viewTap: (e) => {
			if (view === 'board' && venue !== 'league') {
				boardClick(e); // mobil: ťuk na papier nástenky ho priblíži
				return;
			}
			if (view === 'office') {
				// mobil, kancelária: ťuknutie na predmet ho otvorí (ako Ctrl + klik na PC); mapa: ťuk na špendlík
				const rr = renderer.domElement.getBoundingClientRect();
				const h = hotPick(new THREE.Vector2(((e.clientX - rr.left) / rr.width) * 2 - 1, -((e.clientY - rr.top) / rr.height) * 2 + 1));
				if (h && !h.pass && h.key) {
					controls.hooks.key(h.key);
				} else {
					officeClickAt(e.clientX, e.clientY);
				}
				return;
			}
			if (view === 'rack' && venue !== 'league') {
				// mobil F2: ťuknutie na tágo v stojane ho vyberie
				const rr = renderer.domElement.getBoundingClientRect();
				const ray = new THREE.Raycaster();
				ray.setFromCamera(new THREE.Vector2(((e.clientX - rr.left) / rr.width) * 2 - 1, -((e.clientY - rr.top) / rr.height) * 2 + 1), rig.camera);
				const id = room.rackCueAt(ray);
				if (id && id !== cueSpec.id) {
					pickCue(id);
				}
				return;
			}
			if (view !== 'free' || adminRoam) {
				return;
			}
			const r = renderer.domElement.getBoundingClientRect();
			const h = hotPick(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1));
			if (h) {
				hotOpen(h);
			}
		},
		viewDown: (e) => {
			if (view === 'board' && venue !== 'league' && e.button === 0 && e.pointerType !== 'touch') {
				boardClick(e); // klik na papier nástenky ho priblíži (na celej nástenke), druhý klik späť
				return;
			}
			if (e.button === 2 && viewFromFree && view && !['free', 'office'].includes(view) && !game.spectating) {
				backToFree(); // predmet otvorený z voľného pohľadu: pravé tlačidlo vráti späť do voľného pohľadu
				return;
			}
			if (e.button === 2 && view && !['free', 'seat', 'seatPick', 'office', 'chalk'].includes(view) && !game.spectating) {
				exitView(!!e.ctrlKey); // pravé tlačidlo v pohľade na predmet (stojan, nástenka, skóre, kreslo...): späť za tágo
				if (e.ctrlKey) {
					// Ctrl je stále stlačený: myš ostáva voľná (kurzor, rozsvietenie predmetov), nezachytí sa na tágo
					freeMouse = true;
					ui.setFree(true, false);
				}
				return;
			}
			if (view === 'free' && !freeMouse && e.pointerType !== 'touch' && (e.button === 2 || e.button === 0)) {
				// voľná kamera: drž pravé tlačidlo = hore, ľavé = dole (s Ctrl fungujú tlačidlá normálne, klik na predmety);
				// prst na mobile sa hlási ako ľavé tlačidlo – tam len otáča pohľad, hore a dole sú tlačidlá ▲ ▼
				if (e.button === 2) {
					freeUp = 1;
				} else {
					// krátky klik otvorí predmet v strede obrazovky; až držanie dlhšie než 0,2 s posúva kameru dole
					freeClickT = performance.now();
					clearTimeout(freeDownTimer);
					freeDownTimer = setTimeout(() => {
						if (freeClickT && view === 'free') {
							freeDown = 1;
						}
					}, 200);
				}
				return;
			}
			if (view === 'seatPick' && e.button === 0) {
				const sseat = seatRay(e);
				if (sseat >= 0) {
					seatClick(sseat);
				}
				return;
			}
			if (view === 'seat' && e.button === 0 && !controls.captured) {
				ui.showMenu(false);
				controls.capture();
				return;
			}
			if (view === 'chair' && e.button === 0) {
				controls.capture();
			}
			if (view === 'office' && e.button === 0) {
				// v kancelárii klik bez Ctrl nerobí nič; s podržaným Ctrl (voľná myš) vizitka, dvere a mapa hráčov
				if (!freeMouse) {
					if (!controls.captured) {
						controls.capture(); // myš uvoľnená inak (Esc): klik ju znova zachytí na rozhliadanie
					}
					return;
				}
				officeClickAt(e.clientX, e.clientY);
			}
			if (view === 'bar' && e.button === 0) {
				// klik na telefón na barovom stolíku zväčší Môj účet; so zachytenou myšou sa mieri stredom obrazovky
				const r = renderer.domElement.getBoundingClientRect();
				const ray = new THREE.Raycaster();
				const at = controls.captured ? new THREE.Vector2(0, 0) : new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
				ray.setFromCamera(at, rig.camera);
				if (ray.intersectObject(room.phone, false).length) {
					controls.uncapture();
					ui.openPhone(true);
				} else if (!controls.captured) {
					controls.capture();
				}
			}
		},
		key: (k) => {
			const lk = k.toLowerCase();
			if (lk === 'enter' && ui.tutActive && ui.tutActive()) {
				return true; // 0.57.3 tutoriál: Enter patrí tlačidlu Ďalej (v kancelárii neodchádza do herne)
			}
			if (ui.root.classList.contains('mysn-tut-tour') && lk !== 'escape') {
				return true; // 0.64.7 text tutoriálu: na stole sa nič nerobí, len Ďalej (Esc ostáva pre menu)
			}
			if (ui.phoneOpen() && lk === 't') {
				actions.phoneClose(); // T znova: telefón sa zavrie
				return true;
			}
			if (ui.phoneOpen() && lk === 'escape' && !(view === 'bar')) {
				// Esc: telefón sa zavrie a ukáže sa hlavné menu
				phoneFromKey = false;
				ui.openPhone(false);
				controls.uncapture();
				ui.showMenu(true);
				return true;
			}
			if (view === 'fiesta') {
				// koniec zápasu: jedna pevná kamera, medzerník ani iné pohľady sa nepoužívajú; Esc menu, M mapa
				if (lk === 'escape') {
					controls.uncapture();
					ui.showMenu(true, true);
					return true;
				}
				if (lk !== 'm' && lk !== 'f5' && lk !== 'f11') {
					return true;
				}
			}
			if (replay && view === 'office' && officeFocusNow === 'notebook') {
				// prehrávač partie na notebooku: ← → úder, medzerník prehrávať, Home a End začiatok a koniec, R rýchlosť
				const rk = { arrowleft: 'prev', arrowright: 'next', space: 'toggle', home: 'first', end: 'last', r: 'speed' }[lk];
				if (rk) {
					return actions.replayKey(rk);
				}
			}
			if (ui.toolsOpen()) {
				// ponuka F3: 1 krieda, 2 pavúk, 3 nové postavenie, Esc alebo F3 zavrie
				const pick = { 1: ['toolChalk'], 2: ['spiderPick', 'cross'], 3: ['spiderPick', 'spider'], 4: ['spiderPick', 'high'], 6: ['cueExt'], 7: ['cueExtOff'], 8: ['rackNew'] }[lk]; // 0.68.7: nový frame je 8 (samostatne dole)
				if (pick && ui.toolEnabled(pick[1] || pick[0])) {
					actions[pick[0]](pick[1]);
					return true;
				}
				if (lk === 'escape' || lk === 'f3') {
					ui.openTools(false);
					if (!freeMouse) {
						controls.capture(); // späť do hry: myš sa znova zachytí na tágo
					}
					return true;
				}
			}
			if (ui.choiceOpen() && (lk === '1' || lk === '2' || (lk === '3' && ui.choiceMiss)) && !ui.toolsOpen()) {
				actions.foulChoice(Number(lk) - 1); // po súperovom faule: 1 hrám ja, 2 nech hrá súper, 3 vrátiť gule (miss)
				return true;
			}
			if (ui.preOpen() && game.match && game.match.pre) {
				// 0.44.0: žreb pred zápasom – 1 až 3 kameň, papier, nožnice; víťaz 1 rozbíjam, 2 nech rozbíja súper
				const pre = game.match.pre;
				if (pre.win < 0 && !pre.mine && ['1', '2', '3'].includes(lk)) {
					actions.prematch({ rps: 'rps'[+lk - 1] });
					return true;
				}
				if (pre.win === game.match.me && (lk === '1' || lk === '2')) {
					actions.prematch({ pick: lk === '1' ? 'break' : 'pass' });
					return true;
				}
			}
			if (ui.foundOpen()) {
				// okno nájdeného ligového zápasu: Enter prijme, Esc zruší (aj vyhľadávanie)
				if (lk === 'enter') {
					actions.foundAccept();
					return true;
				}
				if (lk === 'escape') {
					actions.foundCancel();
					return true;
				}
				return lk !== 'f5' && lk !== 'f11';
			}
			if (!user && !guestPlay) {
				return true; // neprihlásený: len menu s tlačidlami Tréning a Prihlásiť sa
			}
			if (lk === 'ctrl-down' || lk === 'ctrl-up') {
				// Ctrl drž: voľná myš (kurzor, dá sa klikať); po pustení Ctrl sa myš znova zachytí na tágo
				// v kresle Ctrl uvoľní myš na klikanie na správy, inde v pohľadoch sa nepoužíva
				if (view && !LOOK.has(view)) {
					return true;
				}
				if (lk === 'ctrl-down' && controls.captured) {
					hotCache.clear(); // predmety sa mohli zmeniť (tágá v stojane)
					freeMouse = true;
					controls.uncapture();
				} else if (lk === 'ctrl-up' && freeMouse && (ui.phoneOpen() || ui.cardOpen())) {
					freeMouse = false; // nad telefónom ostáva myš voľná
				} else if (lk === 'ctrl-up' && freeMouse && document.activeElement && /input|select|textarea/i.test(document.activeElement.tagName)) {
					freeMouse = false; // píše sa do formulára: myš ostáva voľná
				} else if (lk === 'ctrl-up' && freeMouse) {
					freeMouse = false;
					ui.showMenu(false);
					controls.capture();
				}
				ui.setFree(freeMouse, view === 'free');
				return true;
			}
			if (specView() && (view === 'seat' || view === 'seatPick')) {
				if (specDemo && lk === 'escape' && !(view === 'seatPick' && mySeat >= 0)) {
					actions.spectDemoEnd();
					return true;
				}
				// divák: len zo svojho miesta (otáčanie myšou, koliesko približuje); F4 skóre, F6 zmena miesta
				if (lk === 'escape') {
					if (ui.menuOpen() && performance.now() - (ui._menuAt || 0) < 300) {
						return true; // Esc práve uvoľnil myš a otvoril menu
					}
					if ((view === 'seatPick' && mySeat >= 0) || (view === 'seat' && seatScore)) {
						sit(mySeat);
					} else if (ui.menuOpen()) {
						ui.showMenu(false);
						ui.toast(_t('Klikni do hry, myš sa zachytí.'));
					} else {
						controls.uncapture();
						ui.showMenu(true, true);
					}
					return true;
				}
				if (lk === 'f6') {
					seatPick();
					return true;
				}
				if (lk === 'f4' && view === 'seat') {
					seatLookScore();
					return true;
				}
				if (lk === 'f7') {
					actions.spectConfetti();
					return true;
				}
				if (SPEC_SND[lk] && !(document.activeElement && /input|select|textarea/i.test(document.activeElement.tagName))) {
					sendSnd(SPEC_SND[lk]); // divák: F2 potlesk, F3 jooooj, 1 až 7 ďalšie zvuky
					return true;
				}
				if (lk === 'f1') {
					actions.spectPhone();
					return true;
				}
				if (lk === 'f9') {
					actions.spectLcd();
					return true;
				}
				if (lk === 'f12') {
					actions.spectSpot();
					return true;
				}
				if (lk === 'f8') {
					settings.specCam = settings.specCam === false; // kamera hráča vpravo hore (predvolene zapnutá)
					saveSettings(settings);
					if (ui.spectPhoneOpen()) {
						actions.spectPhone(true);
					}
					return true;
				}
				if (lk === 'tab') {
					settings.specMini = settings.specMini === false; // malý stôl zhora vpravo hore (predvolene zapnutý)
					saveSettings(settings);
					if (ui.spectPhoneOpen()) {
						actions.spectPhone(true);
					}
					return true;
				}
				return lk !== 'f5' && lk !== 'f11'; // F5 obnoví stránku, F11 celá obrazovka; ostatné klávesy divák nepoužíva
			}
			if (lk === 'space') {
				// medzerník: voľná kamera zapnúť a vypnúť (tam a späť s pohľadom za tágo)
				if (view === 'free') {
					exitView();
				} else if (venue !== 'office' && !away()) {
					freeCam();
				}
				return true;
			}
			const typing = document.activeElement && /input|select|textarea/i.test(document.activeElement.tagName);
			if (lk === 't' && !typing && !game.spectating && !ui.menuOpen()) {
				actions.phoneKey(); // T: telefón Môj účet na celú obrazovku (znova T zavrie)
				return true;
			}
			if (PLAYER_SND[lk] && !typing && venue !== 'office' && !game.spectating && !ui.menuOpen() && !ui.toolsOpen()) {
				playerSnd(lk);
				return true;
			}
			if (lk === 'm' && !typing && (!view || view === 'free' || (view === 'office' && !officeMode)) && !game.spectating && !ui.menuOpen()) {
				actions.roomMap(); // mapa miestností
				return true;
			}
			if (ui.gameRoomsOpen() && lk === 'escape') {
				actions.gameRoomsClose();
				return true;
			}
			if (ui.roomMapOpen() && lk === 'escape') {
				actions.roomMapClose();
				return true;
			}
			if (view === 'free' && lk === 'f3') {
				// F3 vo voľnej kamere: ruky s tágom zapnúť a vypnúť (predvolene vypnuté, pamätá sa)
				settings.freeHands = !settings.freeHands;
				saveSettings(settings);
				ui.toast(settings.freeHands ? _t('Ruky s tágom zapnuté (F3).') : _t('Ruky s tágom vypnuté (F3).'));
				return true;
			}
			if (view === 'free' && /^(w|a|s|d|q|e|arrowup|arrowdown|arrowleft|arrowright|shift)$/.test(lk)) {
				return true; // pohyb voľnej kamery rieši snímok
			}
			if (lk === 'f6' && view === 'office') {
				actions.officeWindow(); // v kancelárii F6 otvorí alebo zatvorí okno
				return true;
			}
			if (lk === 'f6' && venue === 'league') {
				return true; // 0.37.4: na štadióne dvere nie sú
			}
			if (lk === 'f6') {
				// dvere herne: otvoriť alebo zatvoriť (so zvukom); otvorené dvere = partiu môžu sledovať iní (Pozerať hru)
				sound.unlock();
				homeDoorOpen = room.toggleDoor();
				roomBroadcast('door');
				if (online && !game.match && !game.spectating) {
					ui.toast(homeDoorOpen ? _t('Dvere sú otvorené: tvoju partiu môžu sledovať iní hráči (Pozerať hru v menu).') : _t('Dvere sú zatvorené: tvoja partia nie je v zozname otvorených partií.'));
				}
				sound.doorCreak();
				return true;
			}
			if (lk === 'escape' && ui.menuOpen() && !view && performance.now() - (ui._menuAt || 0) > 300) {
				// Esc pri otvorenom menu: menu sa zavrie a pokračuje sa v hre (otvorené Poslať výzvu sa zavrie najprv)
				if (ui.lobbyOpen()) {
					ui.openLobby(false);
				} else if (ui.roomsOpen()) {
					ui.openRooms(false);
				} else {
					// menu sa len zavrie; myš sa zachytí prvým klikom do hry (prehliadač hneď po Esc zachytenie odmietne)
					if (game.solo && game.solo.done) {
						actions.training();
					}
					escClosedAt = performance.now();
					ui.showMenu(false);
					ui.openLobby(false);
					ui.toast(_t('Klikni do hry, myš sa zachytí.'));
				}
				return true;
			}
			if ((lk === 'escape' || lk === 'enter') && ui.partyOpen()) {
				ui.opts.onAction('partyNext');
				return true;
			}
			if (lk === 'escape' && ui.leaderboardOpen()) {
				ui.opts.onAction('leaderboardClose');
				return true;
			}
			if (view === 'office') {
				// kancelária má vlastné klávesy (bez bočného panela)
				const okeys = { f12: ['officeLamp'], f1: ['officeFocus', 'help'], f2: ['myCues'], f3: ['officeFocus', 'calendar'], f4: ['officeFocus', 'results'], f6: ['officeWindow'], f10: ['officeFocus', 'map'], f7: ['officeFocus', 'notebook'], f8: ['officeCard'], f9: ['officeDoor'] };
				if (okeys[lk]) {
					ui.opts.onAction(okeys[lk][0], okeys[lk][1]);
					return true;
				}
				if (/^f\d+$/.test(lk) && lk !== 'f5' && lk !== 'f11') {
					return true; // ostatné F klávesy v kancelárii nič nerobia (F5 obnoví stránku, F11 celá obrazovka)
				}
				if (lk === 'escape') {
					if (officeMode === 'cues') {
						actions.myCues();
					} else if (officeMode) {
						officeMode = '';
						officeRefresh();
						actions.officeLook();
					} else if (officeFocusNow) {
						actions.officeFocus(officeFocusNow);
					} else if (ui.leagueOpen()) {
						ui.openLeague(false);
					} else if (ui.menuOpen()) {
						if (performance.now() - (ui._menuAt || 0) > 300) {
							ui.showMenu(false); // druhé Esc menu zavrie, ostáva sa v kancelárii
							ui.toast(_t('Klikni do hry, myš sa zachytí.'));
						}
					} else {
						controls.uncapture(); // Esc v kancelárii: menu (do herne sa ide dverami alebo z menu)
						ui.showMenu(true, true);
					}
					return true;
				}
			}
			if (lk === 'f12' && game.spectating) {
				return true; // divák bodové svetlá neprepína
			}
			if (lk === 'f12' && venue === 'league') {
				// štadión: F12 zapne alebo vypne bodové svetlá, len keď som na ťahu
				if (game.match && !(game.match.turn === game.match.me && (game.state === 'aim' || game.state === 'place'))) {
					ui.toast(_t('Svetlá reflektorov môžeš zapnúť alebo vypnúť, keď si na ťahu.'));
					return true;
				}
				beamsOn = !beamsOn;
				beamsAuto = false;
				stadium.setBeams(beamsOn);
				if (online && game.match) {
					online.sendLights(beamsOn); // súper a diváci vidia rovnaké svetlá
				}
				return true;
			}
			if (venue === 'league' && (lk === 'f8' || lk === 'f9' || lk === 'f10')) {
				return true; // na štadióne zatiaľ nič nerobia
			}
			const fkeys = { f1: 'board', f2: 'rack', f3: 'tools', f4: 'score', f7: 'chair', f8: 'trophies', f9: 'mixer', f10: 'bar', f12: 'leagueBoard' };
			if (fkeys[lk]) {
				ui.opts.onAction(fkeys[lk]);
				return true;
			}
			if (lk === 'tab') {
				ui.opts.onAction('top');
				return true;
			}
			if (view) {
				// v pohľade na nástenku alebo stojan: Esc a Enter späť do hry, šípky vyberajú tágo
				if (lk === 'escape' && ui.phoneOpen()) {
					actions.phoneClose();
					return true;
				}
				if (view === 'bar' && lk === 'm') {
					if (ui.phoneOpen()) {
						actions.phoneClose();
					} else {
						controls.uncapture();
						ui.openPhone(true);
					}
					return true;
				}
				if (view === 'mixer') {
					// mixpult: šípky stanica a hlasitosť, P zapnúť alebo vypnúť
					if (lk === 'arrowleft' || lk === 'arrowright') {
						radio.next(lk === 'arrowleft' ? -1 : 1);
						return true;
					}
					if (lk === 'arrowup' || lk === 'arrowdown') {
						radio.set('vol', radio.params.vol + (lk === 'arrowup' ? 0.05 : -0.05));
						return true;
					}
					if (lk === 'p') {
						radio.toggle();
						return true;
					}
				}
				if (view === 'chair' && lk === 'v') {
					ui.opts.onAction('readerRss'); // správy z RSS na celú obrazovku
					return true;
				}
				if (view === 'achBoard' && (lk === 'arrowleft' || lk === 'arrowright' || lk === 's')) {
					room.achTurn(lk === 'arrowleft' ? -1 : 1); // 0.70.7: Úspechy a Štatistika
					return true;
				}
				if ((view === 'news' || view === 'magazine' || view === 'chair') && lk === 'c') {
					ui.opts.onAction('reader');
					return true;
				}
				if (lk === 'escape' && ui.readerOpen()) {
					ui.toggleReader(null);
					return true;
				}
				if (lk === 'escape' && view === 'free') {
					// voľná kamera: Esc pohľad neprepína, len uvoľní myš a otvorí menu (späť za tágo je medzerník)
					if (ui.menuOpen() && performance.now() - (ui._menuAt || 0) > 300) {
						ui.showMenu(false);
						ui.toast(_t('Klikni do hry, myš sa zachytí.'));
					} else if (!ui.menuOpen()) {
						controls.uncapture();
						ui.showMenu(true);
					}
					return true;
				}
				if (view === 'board' && /^[1-6]$/.test(lk)) {
					// F1: číslo papiera (herňa 1 až 6) alebo strany bloku (štadión 1 až 3)
					if (venue === 'league') {
						const p = stadium.padGo(Number(lk) - 1);
						ui.padNav(true, p.page, p.count);
					} else {
						boardFocus(Number(lk) - 1);
					}
					return true;
				}
				if (view === 'board' && venue !== 'league' && boardIdx >= 0 && (lk === 'escape' || lk === 'backspace')) {
					boardFocus(-1); // z papiera späť na celú nástenku
					return true;
				}
				if ((lk === 'escape' || lk === 'enter') && view !== 'chalk') {
					leaveView(); // predmet otvorený z voľného pohľadu: späť do voľného pohľadu
					return true;
				}
				if (view === 'board' && (lk === 'arrowleft' || lk === 'arrowright')) {
					padTurn(lk === 'arrowleft' ? -1 : 1); // F1 blok na štadióne: listovanie
					return true;
				}
				if (view === 'rack' && (lk === 'arrowleft' || lk === 'arrowright')) {
					const list = rackNow();
					const i = Math.max(0, list.findIndex((c) => c.id === cueSpec.id || c.id === cueSpec.base));
					pickCue(list[(i + (lk === 'arrowleft' ? list.length - 1 : 1)) % list.length].id);
					return true;
				}
				return false;
			}
			const act = { z: 'undo', backspace: 'undo', b: 'hand', r: 'reset', s: 'skip', h: 'help' }[lk];
			if (act && game.spectating && act !== 'help') {
				return true; // divák nemení stôl
			}
			if (act) {
				ui.opts.onAction(act);
				return true;
			}
			return false;
		},
	});
	// 0.49.0 tutoriál: len prihlásený, hrá sa v herni na zelenom stole, postup sa ukladá pri účte
	if (user && config.tutorial) {
		tut = tutorial(overlay, config.tutorial, {
			game,
			rig,
			root,
			state: () => ({ chalk, lift: liftDeg }),
			// 0.51.0: predmety herne a kancelárie (lekcie 11 až 14): je otvorený? a otvorenie (scéna s textom)
			objOpen: (k) => {
				if (k === 'tools') {
					return ui.toolsOpen();
				}
				if (k === 'roommap') {
					return ui.roomMapOpen();
				}
				if (k === 'back') {
					return view === 'office' ? !officeFocusNow && !officeMode : !view && !ui.toolsOpen() && !ui.roomMapOpen();
				}
				if (k === 'o_cues') {
					return view === 'office' && officeMode === 'cues';
				}
				if (k === 'o_card') {
					return view === 'office' && (officeMode === 'card' || officeMode === 'edit');
				}
				if (k.startsWith('o_')) {
					return view === 'office' && officeFocusNow === k.slice(2);
				}
				return view === k;
			},
			objShow: (k) => {
				if (k === 'o_cues') {
					if (officeMode !== 'cues') {
						actions.myCues();
					}
				} else if (k === 'o_card') {
					actions.officeCard();
				} else if (k.startsWith('o_')) {
					if (view === 'office' && officeFocusNow !== k.slice(2)) {
						actions.officeFocus(k.slice(2));
					}
				} else if (k === 'tools' || k === 'roommap') {
					if (!(k === 'tools' ? ui.toolsOpen() : ui.roomMapOpen())) {
						actions[k === 'tools' ? 'tools' : 'roomMap']();
					}
				} else if (view !== k && actions[k]) {
					actions[k]();
				}
			},
			// 0.59.4 tlačidlo v tutoriáli: späť z predmetu (ako Esc)
			objBack: () => {
				if (ui.toolsOpen()) {
					actions.tools();
				} else if (ui.roomMapOpen()) {
					actions.roomMap();
				} else if (view === 'office') {
					if (officeMode === 'cues') {
						actions.myCues();
					} else if (officeMode) {
						officeMode = '';
						officeRefresh();
						actions.officeLook();
					} else if (officeFocusNow) {
						actions.officeFocus(officeFocusNow);
					}
				} else if (view) {
					leaveView();
				}
			},
			goOffice: () => {
				if (view !== 'office') {
					actions.league();
				}
			},
			goHome: () => {
				if (view === 'office') {
					officeMode = '';
					officeFocusNow = '';
					exitView();
				} else if (view && view !== 'office') {
					leaveView();
				}
			},
			chalkZero: () => {
				chalk = 0;
				ui.setChalk(0);
				updateScore();
			},
			controls,
			touchUI: () => !!ui.touchUI,
			sound: (slot) => sound.tutor(slot),
			voice: (url) => (url ? sound.tutVoice(url) : sound.tutVoiceStop()),
			tour: (on) => tourSet(on),
			viewFree: () => view === 'free', // 0.65.0 mobil: voľný pohľad panáčikom
			capture: (on) => {
				if (on) {
					controls.capture();
				} else {
					noMenuUntil = performance.now() + 800; // 0.57.1: tutoriál uvoľní myš na tlačidlá – hlavné menu sa neotvára
					controls.uncapture();
				}
			},
			post: (b) =>
				fetch(config.restUrl + 'tutorial/progress', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': (online && online.net && online.net.nonce) || config.nonce }, body: JSON.stringify(b) })
					.then((r) => r.json())
					.then((r) => r && r.progress),
			onStart: () => {
				// 0.62.8: tutoriál vždy začína pri stole v herni – zavrie každý pohľad (rádio, kreslo, nástenka, voľný
				// pohľad, kancelária), okná a pohľad zhora, aby hráč neostal zaseknutý pri predmete
				if (view) {
					officeMode = '';
					officeFocusNow = '';
					topView = false;
					exitView();
				}
				if (ui.toolsOpen()) {
					actions.tools();
				}
				if (ui.roomMapOpen()) {
					actions.roomMap();
				}
				ui.toggleReader(null);
				ui.openPhone(false);
				if (rig.mode === 'top' || rig.mode === 'free') {
					topView = false;
					rig.setMode('cue');
				}
				game.stopSolo();
				if (venue !== 'home') {
					setVenue('home');
				}
				game.reset();
				game.confirmPlace(); // biela je položená, lekcia môže hneď mieriť
				// 0.62.9: biela v D medzi hnedou a žltou, mieri na najbližšiu červenú (nie na hnedú tesne pred ňou)
				game.cue.p.x = BAULK_X - 0.1;
				game.cue.p.z = 0.2;
				{
					const c = game.cue.p;
					const red = game.balls.filter((b) => b.on && b.kind === 'red').sort((a, b) => Math.hypot(a.p.x - c.x, a.p.z - c.z) - Math.hypot(b.p.x - c.x, b.p.z - c.z))[0];
					if (red) {
						game.dir = Math.atan2(red.p.z - c.z, red.p.x - c.x);
					} else {
						game.aimAtNearest();
					}
				}
				updateFelt();
				refreshMenu();
				ui.showMenu(false);
				controls.blocked = false;
			},
			onEnd: () => {
				if (view === 'office') {
					officeMode = '';
					officeFocusNow = '';
					exitView();
				}
				updateFelt();
				if (!restoreTraining()) {
					game.reset();
					game.aimAtNearest();
				}
				refreshMenu();
				controls.uncapture();
				ui.showMenu(true);
			},
			onListClose: () => ui.showMenu(true),
			onMust: (next) =>
				afterBasics(overlay, {
					next,
					online: !!online,
					sound: (slot) => sound.tutor(slot),
					go: (a) => {
						if (a === 'tutorial' && next) {
							ui.showMenu(false);
							tut.start(next);
						} else if (a === 'training' || a === 'solo' || a === 'league') {
							actions[a]();
						}
					},
				}),
		});
		ui.tutActive = () => tut.active;
		setTimeout(() => refreshMenu(), 0); // menu s tlačidlom Tutoriál (0.53.3: patrí k tutoriálu, nie k uvítaniu)
	}
	// 0.52.1 jemný klik pri každom tlačidle (menu, okná, tutoriál, mobil); zvuk Rozhranie → Klik na tlačidlo
	let uiClickAt = 0;
	root.addEventListener(
		'click',
		(e) => {
			const b = e.target && e.target.closest && e.target.closest('button, a.mysn-btn, [role="button"], summary, .mysn-news-item');
			if (!b || b.disabled || performance.now() - uiClickAt < 90) {
				return; // mobilné menu ☰ kliká na pôvodné tlačidlo – zvuk len raz
			}
			uiClickAt = performance.now();
			sound.unlock();
			sound.uiClick();
		},
		true
	);
	// 0.53.0 vlastné lobby (zoznam, založenie, chat lobby, Pripravený, Začať hru)
	let lobby = null;
	// 0.53.1: vytvorí sa až pri prvom otvorení (online sa nastavuje nižšie – pri štarte hry by bol ešte neinicializovaný)
	const makeLobby = () => {
		if (lobby || !user || !online) {
			return lobby;
		}
		lobby = lobbyUi(overlay, {
			call: (p, b) => online.net.call(p, b),
			toast: (t) => ui.toast(t),
			sound: () => sound.notice('chat'),
			name: () => user.name,
			uid: () => user.id,
			league: () => {
				actions.league();
				setTimeout(() => actions.officeDoor(), 1600); // ako F9 v kancelárii: hľadanie ligového súpera
			},
			started: () => online.ping(),
			closed: () => {},
		});
		return lobby;
	};
	controls.noCapture = replayFree; // 0.58.1 prehrávač partie: myš sa nezachytáva
	// 0.59.0 aplikácia (PWA): tlačidlo Nainštalovať aplikáciu v menu (Chrome, Edge, Android; na iPhone návod)
	const pwaRunning = () => window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || window.navigator.standalone === true;
	const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
	const pwaSync = () => {
		const on = !pwaRunning() && !!(window.mysnInstall || (isIOS && /mysnooker\./i.test(location.host)));
		if (ui.installable !== on) {
			ui.installable = on;
			refreshMenu();
		}
	};
	window.addEventListener('beforeinstallprompt', (e) => {
		e.preventDefault();
		window.mysnInstall = e;
		pwaSync();
	});
	window.addEventListener('appinstalled', () => {
		window.mysnInstall = null;
		pwaSync();
		ui.toast(_t('My Snooker je nainštalovaný. Nájdeš ho medzi aplikáciami a na ploche.'));
	});
	setTimeout(pwaSync, 0);
	// 0.59.1 po prihlásení z hry: rovno tréning (nový hráč má uvítanie a povinné základy tutoriálu)
	let loginGo = 0;
	try {
		loginGo = +localStorage.getItem('mysn_login_go') || 0;
		localStorage.removeItem('mysn_login_go');
	} catch (e) {
		loginGo = 0;
	}
	if (user && loginGo && Date.now() - loginGo < 30 * 60000 && !config.welcome && !(tut && tut.mustNext())) {
		setTimeout(() => {
			if (!game.match && !game.spectating && !(tut && tut.active)) {
				actions.training();
			}
		}, 1300);
	}
	// 0.57.0 rádio pri otvorenom hlavnom menu (Esc) hrá tlmene ako v sude a tichšie
	setInterval(() => radio.muffle(ui.menuOpen()), 150);
	// 0.52.0 uvítacie okno nového hráča (raz na účet)
	if (user && config.welcome) {
		setTimeout(() => {
			controls.uncapture();
			welcome(overlay, config.welcome, {
				name: user.name,
				online: !!online,
				touchUI: () => !!ui.touchUI,
				sound: (slot) => sound.tutor(slot),
				seen: () =>
					fetch(config.restUrl + 'welcome/seen', { method: 'POST', credentials: 'same-origin', headers: { 'X-WP-Nonce': (online && online.net && online.net.nonce) || config.nonce } }).catch(() => {}),
				must: !!(tut && tut.mustNext()),
				go: (a) => {
					if (a === 'tutorial' && tut) {
						ui.showMenu(false);
						const m = tut.mustNext();
						tut.start(m || tut.lessons[0].id, !!m); // 0.56.0 novému hráčovi najprv 3 povinné lekcie
					} else if (a === 'training' || a === 'solo' || a === 'league') {
						actions[a]();
					} else {
						ui.showMenu(false); // Rovno hrať: k stolu v herni
					}
				},
			});
		}, 1200);
	}
	// 0.56.0 nový hráč, ktorý nedokončil povinné základy (napr. obnovil stránku): tutoriál pokračuje sám
	if (user && !config.welcome && tut && tut.mustNext()) {
		setTimeout(() => {
			if (!tut.active && !game.match && !game.spectating) {
				ui.showMenu(false);
				tut.start(tut.mustNext(), true);
			}
		}, 1500);
	}
	// chat v hre (miestnosť Snooker z My Chat): Enter píše, správy vľavo
	const chat = gameChat(overlay, config.chat ? Object.assign({ nonce: config.nonce }, config.chat) : null, {
		onNew: () => notice('chat'), // 0.44.1: zvuk novej správy v chate
		canWrite: () => !!user,
		myName: () => user && user.name,
		// chat zápasu: partia, ktorú hrám (aj mimo ligy), sledujem alebo moja otvorená herňa
		ctx: () => (!user ? '' : game.spectating ? watchCtx : game.match && online && online.matchId ? 'm' + online.matchId : roomOpen() ? 'r' + user.id : ''),
		// 0.68.3 chat hráčov: len hráč ligovej partie (nie divák)
		pctx: () => (user && !game.spectating && game.match && game.match.league && online && online.matchId ? 'p' + online.matchId : ''),
		mrest: config.restUrl,
		league: () => !!((game.match && game.match.league) || (game.spectating && venue === 'league')), // 0.47.0 ligová partia: chat sa ukladá
		nonce: () => (online && online.net && online.net.nonce) || config.nonce,
		// Enter inde: biela do ruky, pohľady (kreslo, noviny, stojan...), nájdený zápas, koniec partie; divák na svojom mieste píše normálne
		// PC: pri písaní sa myš uvoľní (✕, posuvník histórie); po zatvorení sa znova zachytí do hry
		onOpen: () => {
			if (!ui.touchUI && controls.captured) {
				chatUnlock = true;
				chatRelock = true;
				controls.uncapture();
			}
		},
		onClose: () => {
			chatUnlock = false;
			if (chatRelock) {
				chatRelock = false;
				if (!ui.menuOpen() && (!view || view === 'free')) {
					controls.capture();
				}
			}
		},
		needShift: () => !!(ui.tutActive && ui.tutActive()), // 0.55.4 tutoriál: Enter = Ďalej, chat Shift+Enter
		canOpen: () => !!(user || guestPlay) && (game.spectating || game.state !== 'place') && (!view || ((game.spectating || specDemo) && view === 'seat')) && !ui.menuOpen() && !ui.foundOpen() && !ui.partyOpen() && !ui.cardOpen() && !ui.phoneOpen(),
	});
	if (chat.setMode) {
		chat.setMode(settings.chatMode); // Nastavenia: Chat v hre (0.31.7)
	}
	let zoomSaveT = 0;
	controls.sens = settings.mouseSens || 1; // šúpatko Otáčanie myšou
	controls.strokeSens = settings.strokeSens || 1; // šúpatko Ťahanie tága
	controls.panSens = settings.panSens || 1; // šúpatko Pravé tlačidlo
	rig.playZoom = ui.touchUI ? settings.touchPlayZoom || 1.25 : settings.playZoom || 1; // šúpatko Priblíženie (0.46.3)
	ui.menuCtx = () => ({ venue, office: view === 'office', table: !tableNo() }); // mobil: hlavné menu ☰ vie, kde hráč je (herňa, kancelária, štadión)
	controls.touchAimSens = settings.touchAimSens || 1; // mobil: Otáčanie prstom
	controls.touchStrokeSens = settings.touchStrokeSens || 1; // mobil: Ťahanie tága prstom
	controls.touchPanSens = settings.touchPanSens || 1; // mobil: Oko
	// mobil: oko pri zameranej guli – drž a ťahaj prstom = pravé tlačidlo myši (priblíženie ku guli, krúženie, zostup)
	{
		const eye = ui.eyeBtn;
		let ep = null;
		const stop = (e) => e.stopPropagation();
		for (const t of ['mousedown', 'touchstart', 'touchmove', 'touchend', 'click', 'wheel']) {
			eye.addEventListener(t, stop);
		}
		eye.addEventListener('pointerdown', (e) => {
			e.stopPropagation();
			e.preventDefault();
			if (ep) {
				// 0.63.7: predošlé držanie neskončilo (stratené pustenie prsta) – uvoľniť, inak sa oko zasekne
				ep = null;
				ui._eyeHeld = false;
				eye.classList.remove('mysn-eye-held');
				controls.eyePanEnd();
			}
			if (!controls.eyePanStart()) {
				return;
			}
			ep = { id: e.pointerId, x: e.clientX, y: e.clientY };
			ui._eyeHeld = true;
			eye.classList.add('mysn-eye-held');
			try {
				eye.setPointerCapture(e.pointerId);
			} catch (err) {
				/* nie je podstatné */
			}
		});
		eye.addEventListener('pointermove', (e) => {
			e.stopPropagation();
			if (!ep || e.pointerId !== ep.id) {
				return;
			}
			controls.eyePanMove(e.clientX - ep.x, e.clientY - ep.y);
			ep.x = e.clientX;
			ep.y = e.clientY;
		});
		const end = (e) => {
			e.stopPropagation();
			if (!ep || e.pointerId !== ep.id) {
				return;
			}
			ep = null;
			ui._eyeHeld = false;
			eye.classList.remove('mysn-eye-held');
			controls.eyePanEnd();
		};
		eye.addEventListener('pointerup', end);
		eye.addEventListener('pointercancel', end);
		eye.addEventListener('lostpointercapture', end); // 0.63.7: aj keď prehliadač stratí prst (zmena scény tutoriálu)
	}
	if (settings.fineVer !== 2) {
		settings.fineCues = {}; // 8. 11. 2026: nové predvolené (presné mierenie len Citlivé tágo), staré voľby všetkým zrušené
		settings.fineVer = 2;
		saveSettings(settings);
	}
	settings.fineCues = settings.fineCues || {}; // tágá s jemným mierením vždy zapnutým (1) alebo vypnutým (0)
	controls.fineMap = settings.fineCues;
	controls.setCue(cueSpec);
		rig.cueReach = (cueSpec.len || 1.45) + (settings.cueExt || 0); // kamera pravým tlačidlom najviac na dĺžku tága od bielej
	// priblíženie kolieskom za tágom sa pamätá (pri držanom pravom tlačidle platí koliesko len počas držania)
	rig.zoom = Math.min(6, Math.max(0.3, Number(settings.zoom) || 1));
	controls.hooks.zoomed = (z, pz) => {
		settings.zoom = +z.toFixed(3);
		clearTimeout(zoomSaveT);
		zoomSaveT = setTimeout(() => saveSettings(settings), 400);
	};


	if (!user) {
		controls.blocked = true;
	}

	// hra cez internet (len prihlásení): živí hráči, pozvánky, partia
	let online = null;
	let snaps = null; // snímky obrazovky pri podozrení (0.41.0)
	const menuKind = () => {
		if (!user) {
			return ['guest'];
		}
		if (game.spectating) {
			return ['watch', game.spectating.title];
		}
		const m = game.match;
		return m ? ['match', m.players[1 - m.me].name] : game.solo && !game.solo.done ? ['solo'] : ['training'];
	};
	const refreshMenu = () => ui.setMenu(...menuKind());
	// jeden hráč o najlepšie skóre
	const startSolo = (fresh) => {
		if (game.match) {
			return;
		}
		ui.trainingFirst = false;
		exitView();
		if (venue !== 'home') {
			setVenue('home'); // o najlepšie skóre sa hrá v herni (aj z uličky)
		}
		ui.showLeaderboard(null);
		topView = false;
		game.startSolo(fresh);
		if (snaps && game.solo && game.solo.fid) {
			snaps.ensure('f' + game.solo.fid).then((ok) => {
				if (!ok) {
					ui.toast(_t('Bez snímok obrazovky sa výsledok tejto hry o skóre nezapíše (overenie férovej hry).'));
				}
			});
		}
		if (game.state === 'place') {
			game.dir = 0; // biela v ruke: pohľad spoza baulku smerom k červeným
		}
		rig.setMode('cue'); // aj biela v ruke sa kladie z pohľadu za tágom
		refreshMenu();
		ui.showMenu(false);
		controls.capture();
		ui.sync(game, rig.mode);
		updateScore();
		ui.banner(_t('Hráš sám o najlepšie skóre za najkratší čas'), _t('Fauly sa odčítajú'));
	};
	// rebríček aj na stene herne (poháre a tabuľka)
	const loadTrophies = async (d) => {
		const data = d || (online ? await online.scores() : null);
		if (data && data.top) {
			room.setTrophies(data.top);
		}
		return data;
	};
	const openBoard = async (result) => {
		controls.uncapture();
		ui.showLeaderboard(undefined, result); // hneď prázdny rebríček, údaje dočítame
		const d = online ? await online.scores() : null;
		loadTrophies(d);
		if (ui.leaderboardOpen()) {
			ui.showLeaderboard(d, result);
		}
	};
	// poháre a tabuľka rebríčka v herni (po načítaní, pri F8 a po každom dohranom frame)
	const refreshTrophies = async (d) => {
		const data = d || (online ? await online.scores() : null);
		if (data && data.top) {
			room.setTrophies(data.top);
		}
	};
	refreshTrophies();
	game.onBeat = () => {
		if (online) {
			online.soloBeat(game.solo);
		}
	};
	game.onSolo = async (r) => {
		achAdd(0, { solo: 1, frames: 1 }); // dohraná hra o najlepšie skóre
		// slávnostné ukončenie: skóre za čas, zápis do rebríčka, potom sa hneď začne nový frame
		if (online) {
			const so = game.solo && game.solo.fid === r.fid ? game.solo : { log: r.log, fid: r.fid, bn: 0 };
			await online.soloBeat(so, true); // posledné údery frame-u serveru pred zápisom (0.40.3)
		}
		const res = online ? await online.saveScore(r) : { error: _t('Skóre sa zapisuje len prihláseným.') };
		const ok = res && !res.error;
		// overenie serverom (0.11.0): platí výsledok servera
		let vnote = '';
		let vbad = false;
		if (ok && res.ver === 1 && res.verified) {
			const v = res.verified;
			vnote = Number(v.points) !== r.points ? _t('✓ Overené serverom. Server napočítal {a} b. (v hre {b} b.), do rebríčka ide výsledok servera.', { a: v.points, b: r.points }) : _t('✓ Overené serverom');
			r = { ...r, points: Number(v.points), shots: Number(v.shots), fouls: Number(v.fouls), brk: Number(v.brk) };
		} else if (ok && res.ver === 2) {
			vnote = _t('⏳ Výsledok čaká na overenie serverom, do rebríčka pôjde po overení.');
		} else if (ok && res.ver === 3) {
			vnote = _t('Server výsledok nepotvrdil, do rebríčka nejde. ') + (res.rejected || '').replace(/^Zamietnuté: /, '');
			vbad = true;
		} else if (ok && res.ver === 0) {
			vnote = _t('Frame sa začal pred overovaním serverom, výsledok je v rebríčku označený ako neoverený.');
		}
		if (ok) {
			loadTrophies(res);
		}
		const best = ok && res.mine && res.mine.points === r.points && res.mine.seconds === r.seconds;
		controls.uncapture();
		ui.showLeaderboard(null);
		ui.showMenu(false);
		if (ok) {
			refreshTrophies(res);
		}
		ui.celebrate({ ...r, rank: ok && res.ver !== 3 && res.ver !== 2 ? res.rank : 0, players: ok ? res.players : 0, best, vnote, vbad, error: ok ? '' : res && res.error });
		sound.unlock();
		if (sound.pot) {
			sound.pot();
		}
		game.startSolo(true);
		rig.setMode('cue'); // aj biela v ruke sa kladie z pohľadu za tágom
		refreshMenu();
		ui.sync(game, rig.mode);
		updateScore();
	};
	if (!user && config.einv && config.einv.valid && config.restUrl) {
		// 0.42.0: pozvaný bez účtu – zadá meno a hrá ako dočasný hosť (alebo sa prihlási)
		try {
			localStorage.setItem('mysn_einv', config.einv.token);
		} catch (e) {
			/* bez úložiska */
		}
		const box = document.createElement('div');
		box.className = 'mysn-choice mysn-einv-guest';
		box.style.zIndex = '70';
		box.innerHTML = _t('<div class="mysn-choice-t"></div><div class="mysn-choice-b" style="flex-wrap:wrap"><input type="text" maxlength="24" placeholder="Tvoje meno" style="min-width:180px;padding:8px 10px;border-radius:8px;border:1px solid #555;background:#111;color:#fff"><button type="button" data-a="g">Hrať ako hosť</button><button type="button" data-a="l">Mám účet – prihlásiť sa</button></div><div class="mysn-choice-n">Hosť hrá priateľské partie bez registrácie. Účet hosťa sa zmaže po 30 dňoch bez hrania.</div>');
		box.querySelector('.mysn-choice-t').textContent = _t('{n} ťa pozýva na partiu snookeru{f}.', { n: config.einv.from, f: config.einv.frames > 1 ? _t(' na {n} framy', { n: config.einv.frames }) : '' });
		const inp = box.querySelector('input');
		inp.addEventListener('keydown', (e) => e.stopPropagation());
		box.addEventListener('click', async (e) => {
			const b = e.target.closest('button');
			if (!b) {
				return;
			}
			if (b.dataset.a === 'l') {
				box.remove();
				if (config.loginUrl) {
					location.href = config.loginUrl;
				}
				return;
			}
			b.disabled = true;
			try {
				const r = await fetch(config.restUrl + 'einvite/guest', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: config.einv.token, name: inp.value }) });
				const j = await r.json().catch(() => null);
				if (!r.ok) {
					throw new Error((j && j.message) || _t('Hosťa sa nepodarilo vytvoriť.'));
				}
				location.reload(); // prihlásený hosť: hra sa otvorí a pošle výzvu
			} catch (err) {
				b.disabled = false;
				ui.toast(err.message);
			}
		});
		ui.root.appendChild(box);
	}
	if (user && config.restUrl) {
		online = new Online(config, game, {
			lobby: async (d) => {
				ui.renderLobby(d);
				if (ui.leagueOpen()) {
					leagueData = (await online.league()) || leagueData;
					ui.renderLeague(leagueData);
				}
				ui.showInvites(game.match ? [] : d.invites);
			},
			invite: (inv) => !ui.menuOpen() && ui.toast(_t('Boli ste vyzvaný! {n} ťa vyzýva {w}.', { n: inv.from.name, w: inv.training ? _t('na spoločný tréning') : inv.league ? _t('na ligovú partiu') : _t('na partiu') }) + (controls.captured ? _t(' Esc alebo Ctrl uvoľní myš.') : ''), inv),
			toast: (t) => ui.toast(t),
			notice: (k) => notice(k), // 0.44.1: zvuky upozornení
			// 0.44.0: žreb pred zápasom; po skončení hlásenie, kto rozbíja
			pre: (pre, m) => {
				ui.prematch(pre, { me: m.me, mid: m.id, names: m.players.map((p) => p.name), league: !!m.league, clock: config.clock || 45 });
				if (pre && !pre.done) {
					preShown = true;
					controls.uncapture();
				} else if (pre && pre.done && preShown) {
					preShown = false;
					const n = m.players.map((p) => p.name);
					const w = pre.win >= 0 ? n[pre.win] : '';
					ui.toast((w ? _t('{w} vyhral žreb, rozbíja {b}.', { w, b: n[pre.brk] }) : _t('Rozbíja {b}.', { b: n[pre.brk] })) + (m.league && m.rudo === false ? ' ' + _t('Komentátor Rudo je v tomto zápase vypnutý.') : m.league && m.rudo === true ? ' ' + _t('Komentátor Rudo hovorí ({l}).', { l: m.rlang === 'en' ? 'English' : m.rlang === 'sk' ? 'slovenčina' : _t('jazyk podľa nastavenia') }) : '') + (m.league ? ' ' + (m.soft ? _t('Hrá sa bez časového limitu.') : _t('Hrá sa na čas: {n} s na úder.', { n: clockOf(m.clock) })) : ''));
					if (m.league && refVoice.on() && m.players[pre.brk]) {
						refVoice.say('ref-start', 600); // rozhodca ohlási začiatok a hráča, ktorý po žrebe rozbíja
						refVoice.sayName(m.players[pre.brk].id, 600);
					}
				}
			},
			// tágá súpera na jeho stojane na štadióne
			chalk: (d) => {
				if (game.match && d && d.spec) {
					stadium.chairChalk(1 - mySide(), d.spec, d.color); // súper kriedi v kresle (jeho kriedou)
				}
			},
			rack: (d) => {
				if (!game.match || !d || !Array.isArray(d.specs)) {
					return;
				}
				oppRack = { specs: d.specs.slice(0, 4), inHand: d.inHand, lit: !!d.lit };
				stadium.setRack(1 - mySide(), oppRack.specs, oppRack.inHand, null);
				stadium.setRackLight(1 - mySide(), oppRack.lit); // súper vyberá tágo (F2): jeho stojan svieti
			},
			// súper zapol alebo zhasol bodové svetlá na štadióne
			lights: (on) => {
				beamsOn = on;
				beamsAuto = false;
				stadium.setBeams(on);
			},
			// divák: správy od hráča sledovanej partie (priamo cez WebRTC)
			watch: (m) => {
				const sp = game.spectating;
				if (!sp || !watchInfo) {
					return;
				}
				if (m.k === 'w-over') {
					watchFiesta = m.f || null; // koniec zápasu: tabuľa s víťazom a konfety
					return;
				}
				if (m.k === 'w-conf') {
					playConf(m);
					return;
				}
				if (m.k === 'w-snd') {
					playSnd(m);
					return;
				}
				if (m.k === 'w-cond') {
					applyConduct(m.c);
					return;
				}
				if (m.k === 'w-end') {
					if (watchFiesta && venue === 'league') {
						// divák ostáva na štadióne, kým sa oslavuje (Späť do herne v menu)
						const f = watchFiesta;
						watchFiesta = null;
						actions.watchStop(true);
						startFiesta(f);
						ui.showMenu(true, true);
						ui.menuNote(m.text || _t('Zápas skončil.'));
						controls.uncapture();
						return;
					}
					actions.watchStop();
					ui.toast(m.text || _t('Partia už nie je otvorená.'));
					return;
				}
				const moving = game.state === 'moving';
				if (m.k === 'w-state') {
					sp.info = m.info || sp.info;
					sp.scr = m.scr && Array.isArray(m.scr.names) ? m.scr : sp.scr || null; // 0.84.2 kto je na ťahu (žltou v hornom riadku)
					watchRudo = m.rudo === true || m.rudo === false ? m.rudo : null; // 0.72.0 zhoda hráčov o Rudovi
					watchRlang = m.rlang === 'sk' || m.rlang === 'en' ? m.rlang : '';
					if (m.scr && Array.isArray(m.scr.names)) {
						if (typeof m.scr.left === 'number') {
							watchTurnAt = Date.now() - (clockOf(m.scr.clock) - m.scr.left) * 1000; // časomiera sledovaného ligového zápasu (0.84.2: podľa času zápasu, predtým pevne 30 s)
						}
						watchScreen = m.scr; // veľká obrazovka na štadióne ukazuje skóre sledovanej partie
						updateStadiumScreen();
					}
					const key = m.seq + ':' + (m.ver || 0);
					if (key === watchInfo.key || m.seq < watchInfo.seq) {
						return;
					}
					if (moving) {
						watchInfo.pending = m; // úder ešte beží: stav hráča sa použije po jeho dobehnutí
						return;
					}
					online.aimTarget = null;
					game.spectateSet(m.balls || null);
					watchInfo.key = key;
					watchInfo.seq = m.seq;
					// hlásenie rozhodcu a Ruda k úderu: divák ho počuje raz, keď gule dobehnú (rovnako ako hráči)
					if (watchInfo.callSeq === undefined) {
						watchInfo.callSeq = m.seq; // práve som prišiel: staré hlásenie sa neopakuje
					} else if (m.call && m.seq > watchInfo.callSeq && sp.type === 'match') {
						watchInfo.callSeq = m.seq;
						crowdPlay(m.call.crowd);
						refCall(m.call);
						rudo.fetchCall(sp.id, m.seq); // Rudo: rozhodnutie zo servera
					}
				} else if (m.k === 'w-shot') {
					watchTurnAt = 0; // hráč vystrelil: časomiera sa zastaví do ďalšieho ťahu
					if (m.seq <= watchInfo.played || !m.before || !m.shot) {
						return;
					}
					watchInfo.played = m.seq;
					watchInfo.pending = null;
					online.aimTarget = null;
					game.spectateSet(m.before);
					game.playRemote(m.shot, false);
					watchInfo.seq = m.seq;
				} else if (m.k === 'w-chalk') {
					if (m.spec) {
						stadium.chairChalk(m.side ? 1 : 0, m.spec, m.color); // hráč kriedi v kresle
					}
				} else if (m.k === 'w-rack') {
					if (Array.isArray(m.specs)) {
						stadium.setRack(m.side ? 1 : 0, m.specs.slice(0, 4), m.inHand, null); // stojan hráča
						stadium.setRackLight(m.side ? 1 : 0, !!m.lit); // hráč vyberá tágo (F2)
					}
				} else if (m.k === 'w-spot' || m.k === 'w-lcd') {
					flagApply(m);
				} else if (m.k === 'w-cam') {
					// kamera hráča (F8): prednosť má hráč na rade, druhý hráč len keď ten na rade dlho nič neposlal
					camIn(m, !!m.t);
				} else if (m.k === 'w-lights') {
					beamsOn = !!m.on; // hráč zapol alebo zhasol bodové svetlá
					beamsAuto = false;
					stadium.setBeams(beamsOn);
				} else if (m.k === 'w-aim') {
					online.setRemoteCue(m.a && m.a.cue); // tágo hráča, ktorý mieri
				if (m.a && typeof m.a.cc === 'number') {
					remoteChalk = m.a.cc; // farba kriedy hráča (stopy na súkne)
				}
					if (!moving && m.a && m.a.seq === watchInfo.seq) {
						online.aimTarget = m.a; // tágo hráča pri mierení
					}
				}
				ui.sync(game, rig.mode);
			},
			// môj nový divák (otvorené dvere): hneď dostane stav stola
			watcherOpen: (p) => {
				if (roomLive()) {
					online.wsendTo(p, roomState());
				}
			},
			acceptWatch: () => roomOpen(),
			queue: (st, info) => {
				office.setDoor(online.queueing && st !== 'started' ? 'wait' : '');
				if (st === 'off' || st === 'started' || st === 'error') {
					refreshMenu(); // tlačidlo Zrušiť vyhľadávanie späť na Vyhľadať zápas
				}
				ui.setSeek(online.queueing && st !== 'started' ? online.seekSince : 0);
				if (st === 'found') {
					// výrazné okno: Prijať alebo Zrušiť do 60 sekúnd (súper sa neukazuje)
					controls.uncapture();
					ui.foundPopup(info);
					foundBeep();
				} else if (st === 'accepted') {
					ui.foundPopup(info);
				} else if (st === 'started') {
					ui.foundPopup(null);
				} else if (st === 'gone') {
					ui.foundPopup(null);
					ui.toast(info ? _t('Súper zápas nepotvrdil. Hľadám ďalej.') : _t('Zápas nebol potvrdený, vyhľadávanie je vypnuté.'));
				} else if (st === 'off') {
					ui.foundPopup(null);
				} else if (st === 'error') {
					ui.foundPopup(null);
					ui.toast(info || _t('Vyhľadávanie zápasu sa nepodarilo.'));
				}
			},
			started: (m) => {
				flagsReset(); // reflektor zhasnutý, obrazovky zapnuté
				stopFiesta();
				if (!m.league && online.watchers().length) {
					online.closeWatchers(_t('Hráč začal partiu so súperom.')); // ligový zápas sa sledovať dá, ostatné nie
				}
				exitView();
				ui.openLeague(false);
				setVenue(m.league ? 'league' : 'home');
				lastSeqSeen = -1;
				ui.openLobby(false);
				online.lobbyOpen = false;
				ui.hideToast();
				ui.showInvites([]);
				topView = false;
				rig.setMode('cue'); // aj biela v ruke sa kladie z pohľadu za tágom
				refreshMenu();
				ui.showMenu(false);
				ui.toast(_t('Partia s hráčom {name}', { name: m.players[1 - m.me].name }) + '. ' + (m.turn === m.me ? _t('Si na rade.') : _t('Na rade je súper.')));
				if (snaps && !m.training) {
					snaps.ensure('m' + m.id).then((ok) => {
						if (!ok) {
							ui.toast(_t('Bez snímok obrazovky sa partia po 4. údere zruší (overenie férovej hry).'));
						}
					});
				}
				if (m.league) {
					setTimeout(() => rudo.start(), 500); // komentátor Rudo na štadióne
				}
				// rozhodca: začiatok zápasu a meno hráča, ktorý rozbíja – len v lige na štadióne (0.44.2: v herni ticho);
				// pri žrebe pred zápasom až po žrebe (hook pre), keď je jasné, kto rozbíja
				if (m.league && !(m.pre && !m.pre.done) && !(m.pre && m.pre.done) && refVoice.on() && m.players[m.turn]) {
					refVoice.say('ref-start', 900);
					refVoice.sayName(m.players[m.turn].id, 900);
				}
				ui.sync(game, rig.mode);
				updateScore();
			},
			ended: async (text) => {
				if (snaps) {
					snaps.stop(false);
				}
				const lr = online && online.lastResult;
				if (lr && lr.won && lr.id !== achWonSeen) {
					achWonSeen = lr.id;
					achAdd(0, lr.league ? { wins: 1, league: 1 } : { wins: 1 });
				}
				exitView();
				// po ligovom zápase: ostávam na štadióne, tabuľa s víťazom a konfety (Späť do herne v menu);
				// inak späť doma v herni, v menu je vybraný Tréning
				ui.trainingFirst = true;
				const fz = online && online.lastFiesta;
				if (online) {
					online.lastFiesta = null;
				}
				if (fz && venue === 'league') {
					startFiesta(fz);
				} else {
					setVenue('home');
				}
				if (online && online.lastLeague) {
					online.lastLeague = false;
					leagueData = (await online.league()) || leagueData;
					room.setLeague(leagueData);
					if (fiesta && user && fz && fz.winId === user.id && leagueData && leagueData.me) {
						fiesta.lines = [fiesta.lines[0], _t('Výhry v sezóne: {w} · {l}. liga, {r}. miesto', { w: leagueData.me.wins, l: leagueData.me.league, r: leagueData.me.rank }) + (leagueData.me.elo ? ` · ELO ${leagueData.me.elo}` : '')];
					}
					updateStadiumScreen();
				}
				refreshMenu();
				ui.showMenu(true, true);
				ui.menuNote(text);
				controls.uncapture();
				game.aimAtNearest();
				ui.sync(game, rig.mode);
				updateScore();
			},
			status: () => ui.setNet(online ? online.statusText() : ''),
			// konfety od môjho diváka: zahrám a pošlem všetkým divákom (aj súper ich dostane priamo od diváka)
			// reflektor prepol divák: u mňa, súperovi a mojim divákom (opakovanú správu preskočím)
			// pohľad súpera na rade (obrazovky nad stolom)
			cam: (m) => camIn(m, true),
			// reflektor alebo obrazovky prepol divák: u mňa, súperovi a mojim divákom (opakovanú správu preskočím)
			flag: (m) => {
				if (flagApply(m)) {
					online.sendFlag(m);
				}
			},
			watcherConf: (m) => {
				if (playConf(m)) {
					online.wsend(m);
				}
			},
			// zvuk od môjho diváka alebo od súpera: zahrám, pošlem svojim divákom (a súperovi, ak je od diváka)
			snd: (m, fromOpp) => {
				if (playSnd(m)) {
					online.wsend(m);
					if (!fromOpp) {
						online.rtcSendOpp({ k: 'snd', m });
					}
				}
			},
			// nešportové správanie súpera v lige: napomenutie alebo +4 pre mňa, pošlem aj svojim divákom
			cond: (c) => {
				if (applyConduct(c)) {
					online.wsend({ k: 'w-cond', c });
				}
			},
			stats: (st) => {
				office.setNotes(st);
				ui.setOnline(st && st.online != null ? st.online : null); // 0.52.2 vpravo hore
			},
			// obsadené miesta divákov partie, ktorú hrám alebo sledujem
			seats: (ctx, list) => {
				if (ctx !== seatCtxNow()) {
					return;
				}
				seatList = list || [];
				if (game.spectating && mySeat >= 0 && user && !seatList.some((x) => x.uid === user.id && x.seat === mySeat) && view === 'seat') {
					online.seat(watchCtx, mySeat).catch(() => null); // miesto sa stratilo (výpadok): obsadiť znova
				}
				renderCrowd();
				if (view === 'seatPick') {
					markPick();
				}
			},
		});
		snaps = new Snaps(online.net, ui.root, (t) => ui.toast(t));
		// snímka patrí aktuálnej partii alebo frame-u hry o skóre (nový frame po dohraní má nové id)
		snaps.refFn = () => (online.matchId ? 'm' + online.matchId : game.solo && game.solo.fid && !game.match ? 'f' + game.solo.fid : '');
		if (game.solo && game.solo.fid && !game.match) {
			snaps.ensure('f' + game.solo.fid);
		}
		// 0.42.0: pozvánka e-mailom – pozvaný (s účtom alebo hosť) pošle pozývajúcemu výzvu na partiu
		{
			let tok = config.einv && config.einv.valid ? config.einv.token : '';
			try {
				tok = tok || localStorage.getItem('mysn_einv') || '';
				localStorage.removeItem('mysn_einv');
			} catch (e) {
				/* bez úložiska */
			}
			if (config.einv && !config.einv.valid) {
				ui.toast(_t('Pozvánka na partiu už neplatí (platí 7 dní).'));
			}
			if (/[?&]pozvanka=/.test(location.search)) {
				history.replaceState(null, '', location.pathname);
			}
			if (tok) {
				setTimeout(async () => {
					try {
						const r = await online.net.call('einvite/accept', { token: tok });
						if (r.status === 'sent') {
							ui.toast(_t('Výzva odoslaná hráčovi {n}. Keď ju prijme, partia sa začne.', { n: r.from }));
							notice('info');
						} else {
							ui.toast(_t('{n} teraz nie je v hre. Poslali sme mu e-mail, že si prišiel – kým príde, môžeš trénovať. V zozname hráčov (výzvy) ho potom vyzveš.', { n: r.from }));
						}
					} catch (e) {
						ui.toast(e.message || _t('Pozvánku sa nepodarilo prijať.'));
					}
				}, 1500);
			}
		}
		online.seatCtx = seatCtxNow;
		online.away = !lampOn; // zhasnutá lampa v kancelárii: nie som online
		// 0.28.6: nástenka Liga (F12), tabule v kancelárii a karta hráča sa načítajú hneď po štarte (chvíľu po
		// načítaní hry, aby nebrzdili štart), nie až po otvorení nástenky alebo kancelárie
		setTimeout(() => refreshLeague().then(() => refreshMenu()).catch(() => {}), 2500); // 0.67.5: menu ukáže Vyhľadať zápas
	}
	// výzva z webového chatu (profil v My Chat → 🎱 Vyzvať na partiu): ?challenge=<id hráča> pošle pozvánku
	const chq = new URLSearchParams(location.search);
	const chUid = +chq.get('challenge');
	if (chUid) {
		chq.delete('challenge');
		history.replaceState(null, '', location.pathname + (chq.toString() ? '?' + chq : '') + location.hash);
		if (!online) {
			ui.toast(_t('Na výzvu na partiu sa najprv prihlás.'));
		} else {
			setTimeout(async () => {
				if (game.match) {
					ui.toast(_t('Práve hráš partiu, výzvu pošli po jej konci.'));
					return;
				}
				await online.invite(chUid, false, false, 1);
				if (online._waitFor) {
					ui.toast(_t('Výzva na partiu odoslaná, čakáš, kým ju súper prijme (platí minútu).'));
				}
			}, 2000);
		}
	}
	// z My Rooms (televízor, Sledovať): adresa #watch=typ:id otvorí sledovanie partie
	const wm = /^#watch=([a-z]+):(\d+)$/.exec(decodeURIComponent(location.hash || ''));
	if (wm && online) {
		history.replaceState(null, '', location.pathname + location.search);
		setTimeout(async () => {
			const list = await online.rooms();
			const r = list.find((x) => String(x.type) === wm[1] && String(x.id) === wm[2]);
			if (r) {
				ui.showMenu(false);
				actions.watchStart(r);
			} else {
				ui.toast(_t('Táto partia sa už nehrá.'));
			}
		}, 1500);
	}
	loadTrophies();
	ui.setTipSource((spec) => ({ ...tipOf(spec), total: tipData.total, replaced: tipData.replaced, guest: !user || !online })); // špice v paneli tága (F2)
	loadOwn();

	controls.setCue(cueSpec);
		rig.cueReach = (cueSpec.len || 1.45) + (settings.cueExt || 0); // kamera pravým tlačidlom najviac na dĺžku tága od bielej
	ui.setCueInfo(cueSpec);
	ui.setChalk(chalk);
	updateScore();

	// pri kladení bielej do D sa kamera za tágom dočasne prepne zhora (bielu je tak lepšie vidieť)
	// víťazná hudba: označené skladby rádia Hedlajner - Free Music (administrácia Zvuky), hrá jedna náhodná
	const winTracks = (config.radio || []).flatMap((st) => st.tracks || []).filter((t) => t.win);
	let winAudio = null;
	const winMusicStop = () => {
		if (!winAudio) {
			return;
		}
		const a = winAudio;
		winAudio = null;
		const t0 = performance.now();
		const v0 = a.volume;
		const fade = () => {
			const k = 1 - (performance.now() - t0) / 1500;
			a.volume = Math.max(0, v0 * k);
			if (k > 0) {
				requestAnimationFrame(fade);
			} else {
				a.pause();
			}
		};
		fade();
	};
	winHold.stop = winMusicStop;
	const winMusic = () => {
		if (!winTracks.length && venue === 'league') {
			sound.fx('jingle-win'); // bez označenej víťaznej skladby: znelka víťazstva
			return;
		}
		if (!winTracks.length || winAudio || venue !== 'league') {
			return;
		}
		const tr = winTracks[Math.floor(Math.random() * winTracks.length)];
		const a = new Audio(tr.url);
		const vol = Math.min(1, (settings.volume ?? 0.8) * (settings.volCrowd ?? 1) * 0.7);
		a.volume = 0;
		a.play().catch(() => null);
		winAudio = a;
		const t0 = performance.now();
		const fade = () => {
			if (winAudio !== a) {
				return;
			}
			const k = Math.min(1, (performance.now() - t0) / 2000);
			a.volume = vol * k;
			if (k < 1) {
				requestAnimationFrame(fade);
			}
		};
		fade();
		a.onended = () => {
			if (winAudio === a) {
				winAudio = null;
			}
		};
		ui.toast(_t('Hrá: {t}', { t: tr.title }));
	};
	/** Bod v scéne → miesto v okne hry (px), null keď je za kamerou. */
	const toScreen = (x, y, z) => {
		const v = new THREE.Vector3(x, y, z).project(rig.camera);
		if (v.z > 1) {
			return null;
		}
		const r = renderer.domElement.getBoundingClientRect();
		const root = ui.root.getBoundingClientRect();
		return { x: r.left - root.left + ((v.x + 1) / 2) * r.width, y: r.top - root.top + ((1 - v.y) / 2) * r.height };
	};
	/**
	 * Body po údere: pri každej potopenej guli vyskočí +hodnota vo farbe gule nad jamkou a zaznie zvuk bodov
	 * (vyšší pri hodnotnejšej guli); pri faule Faul a body pre súpera.
	 */
	/**
	 * Hneď pri páde gule: ak je podľa toho, čo sa zatiaľ stalo, zjavne platná (biela nespadla, prvý zásah aj
	 * potopená guľa sú tie, ktoré sú na rade), body vyskočia a zaznie zvuk série hneď; inak až po zastavení gúľ.
	 */
	const POP_DELAY = 1000; // 0.31.6: body a zvuk série sa ukážu 1 s po páde gule
	const popWait = (id) => Math.max(0, ((shotTrack.potT && shotTrack.potT[id]) || performance.now()) + POP_DELAY - performance.now());
	const potPopNow = (id) => {
		const b = game.balls[id];
		if (!b || !shotTrack.popped) {
			return;
		}
		if (b.kind === 'white') {
			shotTrack.whiteIn = true;
			return;
		}
		const isRed = b.kind === 'red';
		if (!isRed) {
			shotTrack.colIn = (shotTrack.colIn || 0) + 1;
		}
		if (shotTrack.whiteIn || shotTrack.foul) {
			return;
		}
		const rules = game.match ? game.match.rules : game.solo ? game.solo.rules : null;
		if (rules) {
			const on = rules.on;
			const fitsOn = (k) => (on === 'red' ? k === 'red' : on === 'colour' ? k && k !== 'red' && k !== 'white' : k === on);
			if (!fitsOn(b.kind) || !fitsOn(shotTrack.first) || (on !== 'red' && shotTrack.colIn > 1)) {
				return; // nejasné (voľná guľa, viac farieb, iný prvý zásah): body sa ukážu až po zastavení gúľ
			}
		}
		shotTrack.popped.add(id);
		const pk = POCKETS[shotTrack.potAt[id]];
		const val = COLOURS[b.kind].value;
		const n = ++streakN;
		setTimeout(() => {
			const c = pk ? toScreen(pk.x, R + 0.05, pk.z) : null;
			if (c) {
				ui.scorePop('+' + val, c.x, c.y, '#' + COLOURS[b.kind].color.toString(16).padStart(6, '0'));
			}
			sound.streak(n, val, { pos: pk ? { x: pk.x, y: R, z: pk.z } : null });
		}, popWait(id));
	};
	const scorePops = (points) => {
		const popped = shotTrack.popped || new Set();
		const pots = shotTrack.pots.filter((id) => game.balls[id] && game.balls[id].kind !== 'white' && !popped.has(id));
		const css = (k) => '#' + COLOURS[k].color.toString(16).padStart(6, '0');
		if (shotTrack.foul) {
			const c = toScreen(0, R, 0);
			if (c) {
				ui.scorePop(_t('Faul · súper +{p}', { p: shotTrack.foul }), c.x, c.y - 40, '#ff6b6b', true);
			}
			return;
		}
		if (points !== null && points <= 0) {
			return;
		}
		let t = 0;
		for (const id of pots) {
			t = Math.max(t, popWait(id)); // najskôr 1 s po páde gule
			const b = game.balls[id];
			const pk = POCKETS[shotTrack.potAt[id]];
			const val = pots.length === 1 && !popped.size && points ? points : COLOURS[b.kind].value;
			const n = ++streakN;
			setTimeout(() => {
				const c = pk ? toScreen(pk.x, R + 0.05, pk.z) : null;
				if (c) {
					ui.scorePop('+' + val, c.x, c.y, css(b.kind)); // čierna má biely obrys, je čitateľná
				}
				sound.streak(n, val, { pos: pk ? { x: pk.x, y: R, z: pk.z } : null });
			}, t);
			t += 260;
		}
	};

	/* ---------- Skúsenosti (XP) a Úspechy (0.32.0) ---------- */
	let achCur = null; // môj práve bežiaci úder: stav pred úderom a priebeh (prvý zásah, ďalšie nárazy)
	let achSafety = false; // čakám, či súper po mojom safety niečo potopí
	let achFrameSeen = null;
	let achWonSeen = 0;
	let achData = null; // posledný stav zo servera (telefón, Úspechy)
	const achQ = { xp: 0, ev: {}, t: 0 };
	const achOn = () => !!(user && online && !game.spectating);
	/** Moje body teraz: partia, hra o skóre (bez trestných bodov), tréning. */
	const achScore = () => {
		const m = game.match;
		if (m && m.rules) {
			return m.rules.scores[m.me] || 0;
		}
		if (game.solo && game.solo.rules) {
			return game.solo.rules.scores[0] || 0;
		}
		return game.stats.points || 0;
	};
	const achRules = () => (game.match ? game.match.rules : game.solo ? game.solo.rules : null);
	const achBrk = () => {
		const r = achRules();
		return r ? r.brk || 0 : game.stats.run || 0;
	};
	/** Gule na rade pre hráča (red, colour = všetky farby, alebo jedna farba); bez pravidiel všetky. */
	const achTargets = (on) => game.balls.filter((b) => b.on && b.kind !== 'white' && (!on || (on === 'red' ? b.kind === 'red' : on === 'colour' ? b.kind !== 'red' : b.kind === on)));
	const achBefore = () => {
		if (!achOn() || (game.match && game.match.training)) {
			return achOn() ? { score0: achScore(), brk0: achBrk(), on: null, snook: false } : null;
		}
		const r = achRules();
		const on = r && !r.free ? r.on : null;
		return { score0: achScore(), brk0: achBrk(), on, snook: false, needSnook: !!on }; // zasnookrovanie pred úderom zistí server (rozhodca)
	};
	/** Náraz gúľ počas môjho úderu: prvý zásah bielej, plant (guľa → guľa), cannon (biela → ďalšia guľa). */
	const achBall = (ia, ib) => {
		const c = achCur;
		const w = game.cue.id;
		if (!c.contact) {
			if (ia === w || ib === w) {
				const o = game.balls[ia === w ? ib : ia];
				c.contact = { x: game.cue.p.x, z: game.cue.p.z, id: o.id, kind: o.kind, vx: o.v.x, vz: o.v.z };
			}
			return;
		}
		if (ia === w || ib === w) {
			const o = ia === w ? ib : ia;
			if (o !== c.contact.id) {
				c.cannon = true;
			}
		} else {
			c.hits.push([ia, ib]);
		}
	};
	const fitsOn = (on, kind) => !on || (on === 'red' ? kind === 'red' : on === 'colour' ? kind && kind !== 'red' && kind !== 'white' : kind === on);
	/** Po zastavení gúľ môjho úderu: XP a udalosti úspechov. */
	const achSettle = (c) => {
		const ev = {};
		const add = (k, n = 1) => (ev[k] = (ev[k] || 0) + n);
		const xp = Math.max(0, achScore() - c.score0);
		const pots = shotTrack.pots.filter((id) => game.balls[id] && game.balls[id].kind !== 'white');
		const whiteIn = shotTrack.pots.some((id) => game.balls[id] && game.balls[id].kind === 'white');
		const legalFirst = !!c.contact && fitsOn(c.on, c.contact.kind) && !whiteIn;
		const legalPot = legalFirst && xp > 0 && pots.length > 0;
		if (legalPot) {
			add('pots', pots.length);
			const blacks = pots.filter((id) => game.balls[id].kind === 'black').length;
			if (blacks) {
				add('blacks', blacks);
			}
		}
		const b1 = achBrk();
		for (const [k, v] of [['brk20', 20], ['brk50', 50], ['century', 100], ['max147', 147]]) {
			if (c.brk0 < v && b1 >= v) {
				add(k);
			}
		}
		if (legalFirst && c.trick) {
			add(c.trick); // swerve, massé, skok: biela trafila správnu guľu
		}
		if (c.needSnook && game.lastJudge && game.lastJudge.s0) {
			c.snook = true; // 0.70.2: strelec bol pred úderom zasnookrovaný (rozhodca na serveri)
		}
		if (legalFirst && c.snook) {
			add('escape'); // bol som zasnookrovaný a trafil som správnu guľu
		}
		if (legalPot) {
			const ct = c.contact;
			const aPotted = pots.includes(ct.id);
			if (aPotted) {
				const dx = Math.cos(c.dir);
				const dz = Math.sin(c.dir);
				const disp = (game.cue.p.x - ct.x) * dx + (game.cue.p.z - ct.z) * dz;
				const ol = Math.hypot(ct.vx, ct.vz) || 1;
				const straight = Math.abs((ct.vx * dx + ct.vz * dz) / ol) > 0.99; // do 8°
				if (Math.abs(c.top) <= 0.35 && straight && Math.abs(disp) < 0.06 && game.cue.on) {
					add('stop');
				} else if (c.top >= 0.3 && disp >= 0.3 && game.cue.on) {
					add('follow');
				} else if (c.top <= -0.3 && disp <= -0.3 && game.cue.on) {
					add('screw');
				}
			}
			if (Math.abs(c.side) >= 0.3 && shotTrack.cush.has(game.cue.id)) {
				add('side');
			}
			if (c.hits.some(([a, b]) => (a === ct.id && pots.includes(b) && b !== ct.id) || (b === ct.id && pots.includes(a) && a !== ct.id))) {
				add('plant');
			}
			if (c.cannon) {
				add('cannon');
			}
			if (pots.some((id) => shotTrack.cush.has(id))) {
				add('double');
			}
		}
		// partia: úder bez potopenia a faulu, súper je na rade
		const m = game.match;
		if (m && m.rules && !m.training && legalFirst && !pots.length && m.rules.turn !== m.me && !m.rules.over) {
			achSafety = true;
			if (game.lastJudge && game.lastJudge.s1) {
				add('snooker');
			}
		}
		achAdd(xp, ev);
	};
	/** Pripočíta XP a udalosti, na server ich pošle naraz po chvíli (rýchle údery v tréningu). */
	const achAdd = (xp, ev = {}) => {
		if (!achOn()) {
			return;
		}
		achQ.xp += xp;
		for (const [k, v] of Object.entries(ev)) {
			achQ.ev[k] = (achQ.ev[k] || 0) + v;
		}
		if (!achQ.xp && !Object.keys(achQ.ev).length) {
			return;
		}
		clearTimeout(achQ.t);
		achQ.t = setTimeout(achFlush, 1200);
	};
	/** Stav úspechov zo servera pre tabuľu pri bare (pri štarte a pri otvorení tabule). */
	const achRefresh = async () => {
		if (!user || !online) {
			return;
		}
		try {
			achData = await online.net.call('ach', null, 'GET');
			room.setAch(achData);
			online.net
				.call('stats', null, 'GET')
				.then((st) => room.setStats(st))
				.catch(() => {});
		} catch (e) {
			// tabuľa ostane, ako bola
		}
	};
	setTimeout(achRefresh, 2500);
	const achFlush = async () => {
		if (!achOn() || (!achQ.xp && !Object.keys(achQ.ev).length)) {
			return;
		}
		const body = { xp: Math.min(160, achQ.xp), ev: achQ.ev };
		achQ.xp = Math.max(0, achQ.xp - 160);
		achQ.ev = {};
		try {
			const r = await online.net.call('ach/add', body);
			achData = r;
			room.setAch({ ...r, last: r && r.new && r.new.length ? r.new[r.new.length - 1] : null });
			for (const n of (r && r.new) || []) {
				ui.achPop(n.k, n.t);
				sound.ding(n.t);
			}
			if (r && r.up) {
				ui.achPop('', 0, r.up);
				sound.ding(4);
			}
		} catch (e) {
			// výpadok: XP z tohto úderu sa nezapočíta, ďalšie áno
		}
		if (achQ.xp) {
			achQ.t = setTimeout(achFlush, 1500);
		}
	};
	/** Hlasitosť publika: štadión vždy, herňa len keď sedia skutoční diváci, inak ticho. */
	const crowdGain = () => (venue === 'league' ? 1 : seatList.length ? 0.45 : 0);
	/**
	 * Hlas rozhodcu (0.12.0 – 0.12.2): zvuky rozhodcu zo Zvukov (nahrané alebo vygenerované cez ElevenLabs),
	 * súbory v jazyku podľa nastavenia Hlas rozhodcu (sk/en), Vypnutý = rozhodca mlčí. Repliky idú za sebou
	 * (fronta), čísla série sa načítajú až pri hlásení, mená hráčov z REST refvoice/name.
	 */
	const refVoice = (() => {
		const queue = [];
		let busy = 0;
		const lang = () => (settings.refLang === 'off' ? 'off' : 'en'); // rozhodca a diváci len po anglicky (medzinárodný zápas)
		sound.lang = 'en';
		sound.rudoLang = LANG === 'sk' ? 'sk' : 'en'; // 0.61.0 Rudo po anglicky pre angličtinu a hindčinu
		const dur = (slot) => {
			const b = sound.bufs && sound.bufs[slot] && sound.bufs[slot][0];
			return b ? b.duration : 0.8;
		};
		const pump = () => {
			if (busy || !queue.length) {
				return;
			}
			const it = queue.shift();
			busy = 1;
			Promise.race([it.ready, new Promise((ok) => setTimeout(() => ok(false), 5000))]).then((ok) => {
				const pos = venue === 'league' ? stadium.refPos() : null;
				// hlasnejší a zreteľnejší (0.22.4): slabšie tlmenie vzdialenosťou, menej dozvuku, diváci sa stíšia
				const len = ok && sound.fx(it.slot, { pos, room: 0.35, dist: { ref: 3, roll: 0.35 }, gain: 1.6 * (CROWD.refVol ?? 1) }) ? dur(it.slot) : 0;
				if (len) {
					sound.duck('crowd', 0.2, len + 0.2);
				}
				setTimeout(() => {
					busy = 0;
					pump();
				}, len ? len * 1000 + 220 : 0);
			});
		};
		const push = (it, delay) =>
			setTimeout(() => {
				queue.push(it);
				pump();
			}, delay);
		/** Povie zvuk rozhodcu (slot zo Zvukov), delay = najskôr o toľko ms. */
		const say = (slot, delay = 0) => {
			if (lang() !== 'off') {
				push({ slot, ready: sound.ensure(slot) }, delay);
			}
		};
		/** Meno hráča (vygeneruje sa na serveri pri prvom použití, hlasom rozhodcu). */
		const names = {};
		const sayName = (uid, delay = 0) => {
			if (lang() === 'off' || !uid || !config.restUrl || !user) {
				return;
			}
			const l = lang();
			const slot = 'name-' + uid + '-' + l;
			if (!names[slot]) {
				names[slot] = fetch(config.restUrl + 'refvoice/name?u=' + uid + '&lang=' + l, { credentials: 'same-origin', headers: { 'X-WP-Nonce': (online && online.net && online.net.nonce) || config.nonce } })
					.then((r) => (r.ok ? r.json() : null))
					.then((d) => (d && d.url && sound.ctx ? sound.load(slot, [d.url]).then((n) => n > 0) : false))
					.catch(() => false);
			}
			push({ slot, ready: names[slot] }, delay);
		};
		/** Body v sérii; zároveň dopredu načíta ďalšie čísla. */
		const sayBreak = (n, delay = 0) => {
			n = n | 0;
			if (n < 1 || n > 147 || lang() === 'off') {
				return;
			}
			say('ref-n' + n, delay);
			for (let k = n + 1; k <= Math.min(147, n + 8); k++) {
				sound.ensure('ref-n' + k);
			}
		};
		/** Zmena jazyka: zvuky sa načítajú v novom jazyku. */
		const warm = () => {
			if (lang() !== 'off') {
				sound.setLang(lang());
			}
		};
		return { say, sayName, sayBreak, warm, on: () => lang() !== 'off', lang, busy: () => !!busy || queue.length > 0 };
	})();
	/**
	 * Komentátor Rudo (0.13.0): divák na tribúne štadióna, po slovensky a s humorom komentuje ligový zápas.
	 * Bežné situácie zo zvukov skupiny Komentátor Rudo (náhodný variant), stovku a koniec zápasu naživo cez AI
	 * (REST rudo/live, pri chybe náhradný zvuk). Hovorí najviac raz za 6 s, po rozhodcovi. Vypína sa v Nastaveniach.
	 */
	/** Do kedy ešte tlieska publikum (Rudo počká, kým potlesk dozneje). */
	const crowdBusy = { until: 0 };
	let camFollow = null; // 0.62.0 guľa, ktorú kamera sleduje po údere
	const quietDir = { dir: null, until: 0 }; // 0.61.3 posledný smer tága (hlásenia sa pri otáčaní skryjú)
	const crowdMark = (slot, pick) => {
		const list = sound.bufs && sound.bufs[slot];
		if (!list || !list.length) {
			return;
		}
		const b = typeof pick === 'number' ? list[Math.abs(Math.floor(pick)) % list.length] : list.reduce((a, x) => (x.duration > a.duration ? x : a), list[0]);
		crowdBusy.until = Math.max(crowdBusy.until, Date.now() + Math.min(12, b.duration) * 1000 - 600);
	};
	// 0.83.0: vulgárne hlášky Ruda (súbory …-vulg.mp3) len s nastavením „Rudo: aj vulgárne hlášky“
	sound.urlOk = (slot, u) => !/^rudo-/.test(slot) || settings.rudoVulgar !== false || !/-vulg\./i.test(u);
	const rudo = (() => {
		let last = 0;
		const pos = () => (stadium.rudoPos ? stadium.rudoPos() : { x: 0, y: 1.2, z: 3 }); // 3. rad v strede na strane rozhodcu
		const GOOD = /^rudo-(live-)?(nice|50|break50|century|frame|match|start|pot|in|hang|won)/;
		/** Násobok, ako často Rudo hovorí: menej 0,5, normálne 1, viac 1,7. */
		const rf = () => ({ low: 0.5, high: 1.7 })[CROWD.rudoFreq] || 1;
		/**
		 * 0.72.0: keď sa hráči pred zápasom zhodli (Rudo áno/nie, jazyk), platí to pre všetkých, aj pred nastavením
		 * diváka; keď sa nezhodli, každý počuje podľa svojich Nastavení (Komentátor Rudo, Jazyk Ruda).
		 */
		const forced = () => {
			const v = game.match ? game.match.rudo : game.spectating ? watchRudo : null;
			return v === true || v === false ? v : null;
		};
		const agreedLang = () => {
			const v = game.match ? game.match.rlang : game.spectating ? watchRlang : '';
			return v === 'sk' || v === 'en' ? v : '';
		};
		const langOf = (lg) => agreedLang() || (settings.rudoLangPref === 'sk' || settings.rudoLangPref === 'en' ? settings.rudoLangPref : lg || sound.rudoLang || 'sk');
		let volFix = false;
		const on = () => {
			if (CROWD.rudo === false || venue !== 'league' || !(game.match || game.spectating)) {
				if (volFix) {
					volFix = false;
					sound.setGroupVolume('rudo', +settings.volRudo); // po zápase späť hlasitosť diváka
				}
				return false;
			}
			const f = forced();
			// 0.80.1: hráč, ktorý má Ruda v Nastaveniach vypnutého, ho nepočuje nikdy (zhoda hráčov platí pre divákov)
			const meOff = !game.spectating && settings.rudoOn === 'off';
			const ok = !meOff && (f === true || (f === null && settings.rudoOn !== 'off'));
			// hráči ho chcú obaja: počuť ho aj u diváka so stlmeným Rudom
			const fix = ok && f === true && !(+settings.volRudo > 0.05);
			if (fix !== volFix) {
				volFix = fix;
				sound.setGroupVolume('rudo', fix ? 1 : +settings.volRudo);
			}
			if (ok) {
				sound.rudoLang = langOf(sound.rudoLang);
			}
			return ok;
		};
		/** Rudo prehovorí: hlas z jeho miesta a gesto (pri dobrom vstane a tlieska, pri chybe sa chytí za hlavu). */
		/**
		 * Rudo prehovorí, keď dohovorí rozhodca; kým hovorí, diváci (potlesk, zvuky divákov) sú stíšení, aby
		 * sa neprekrývali. Hlas ide mimo skupiny divákov (stíšenie divákov ho neovplyvní).
		 */
		let talking = 0;
		const talk = (slot, tries = 0, pick = undefined) => {
			// počká na rozhodcu a na vlastnú predošlú vetu (najviac 6 s); na potlesk publika najviac 1,2 s – potom
			// hovorí ponad stíšené publikum (0.84.1, predtým čakal, kým potlesk dozneje, aj 10 s)
			if (((refVoice.busy() || Date.now() < talking) && tries < 15) || (Date.now() < crowdBusy.until && tries < 3)) {
				setTimeout(() => talk(slot, tries + 1, pick), 400);
				return;
			}
			// pick = číslo variantu repliky, rovnaké u všetkých (inak by každý počul inú vetu)
			if (sound.fx(slot, { pos: pos(), room: 0.25, dist: { ref: 3, roll: 0.35 }, group: 'rudo', gain: 1.8 * (CROWD.rudoVol ?? 1), pick })) {
				const b = sound.bufs[slot] && sound.bufs[slot][0];
				const sec = b ? b.duration : 2;
				talking = Date.now() + sec * 1000 + 300;
				sound.duck('crowd', 0.15, sec + 0.2);
				if (stadium.rudoTalk) {
					stadium.rudoTalk(GOOD.test(slot) ? 'stand' : 'facepalm');
				}
			}
		};
		const play = (slot, delay = 1800, force = false, pick = undefined) => {
			const now = Date.now();
			if (!on() || (!force && (now - last < (CROWD.rudoGap || 4) * 1000 || CROWD.rudoFreq === 'key'))) {
				return; // Len dôležité chvíle: bežné repliky vynechá
			}
			last = now;
			sound.ensure(slot).then((ok) => ok && setTimeout(() => talk(slot, 0, pick), delay));
		};
		/** Živý komentár (stovka, koniec zápasu); keď nevyjde do 9 s, zahrá náhradný zvuk. */
		const live = (ev, data, fb, delay, force = true, mid = 0) => {
			if (!on() || (!force && (Date.now() - last < (CROWD.rudoGap || 4) * 1000 || CROWD.rudoFreq === 'key'))) {
				return;
			}
			if (CROWD.rudoLive === false) {
				play(fb, Math.min(delay, 2500), true, Number(data.k) || 0); // bez živých komentárov: pripravená replika
				return;
			}
			last = Date.now();
			let done = false;
			// náhradná replika po 11 s (0.84.1, predtým 20 s; živý komentár trvá 4 až 10 s); keď náhrada nie je, čaká sa ďalej na živý
			const fallback = setTimeout(() => {
				const c = sound.cfg[fb];
				if (c && c.urls && c.urls.length) {
					done = true;
					play(fb, 0, true, Number(data.k) || 0);
				}
			}, 11000);
			const fd = new FormData();
			fd.append('m', mid);
			fd.append('ev', ev);
			fd.append('lang', sound.rudoLang || 'sk'); // server rozhodne: zhoda hráčov, inak voľba poslucháča (lp), inak krajina
			if (!agreedLang() && (settings.rudoLangPref === 'sk' || settings.rudoLangPref === 'en')) {
				fd.append('lp', '1');
			}
			for (const [k, v] of Object.entries(data)) {
				fd.append(k, v);
			}
			const t0 = Date.now();
			fetch(config.restUrl + 'rudo/live', { method: 'POST', body: fd, credentials: 'same-origin', headers: { 'X-WP-Nonce': (online && online.net && online.net.nonce) || config.nonce } })
				.then((r) => (r.ok ? r.json() : null))
				.then((d) => {
					if (done || !d || !d.url) {
						return;
					}
					const slot = 'rudo-live-' + ev;
					return sound.load(slot, [d.url]).then((n) => {
						if (done || !n) {
							return;
						}
						done = true;
						clearTimeout(fallback);
						setTimeout(() => talk(slot), Math.max(0, delay - (Date.now() - t0)));
					});
				})
				.catch(() => {});
		};
		/** Prehrá rozhodnutie Ruda (hráči aj diváci): mid = zápas, seq = úder (jeden živý komentár pre všetkých). */
		const exec = (r, mid, seq) => {
			if (!on() || !mid) {
				return;
			}
			if (r && (r.lg === 'sk' || r.lg === 'en')) {
				sound.rudoLang = langOf(r.lg); // 0.72.0: zhoda hráčov, inak voľba v Nastaveniach, inak krajina zápasu
			}
			if (r && r.p) {
				play(r.p, r.t || 1800, false, r.v);
			} else if (r && r.l) {
				live(r.l, { k: String(seq) }, r.f, r.t || 2000, !!r.x, mid); // mená a čísla si server vezme sám
			}
			clearTimeout(layoutT);
			if (r && r.y && r.y.p) {
				// po chvíli: zaujímavé rozloženie gúľ na stole (rozhodol server), keď Rudo práve nehovoril
				layoutT = setTimeout(() => {
					if (on() && game.state !== 'moving' && Date.now() - last >= 4000) {
						play(r.y.p, 0, false, r.y.v);
					}
				}, 5500);
			}
		};
		/**
		 * Rudo podľa servera (0.23.0): rozhodnutie k úderu (a výkrik pri ďalšom údere) si hráči aj diváci stiahnu
		 * zo servera, ktorý ho vybral zo svojho overeného stavu. Kým server úder neuloží, skúša sa znova.
		 */
		let nx = null; // výkrik „Je tam!“ pri ďalšom údere: { on, v } od servera
		let callKey = '';
		const fetchCall = (mid, seq) => {
			nx = null;
			if (!on() || !mid || !(seq > 0) || !config.restUrl) {
				return;
			}
			const key = mid + ':' + seq;
			callKey = key;
			const t0 = Date.now();
			const get = (n) => {
				// 0.66.8: s cookies (kontrola prehliadača hostingu inak požiadavku odmietne a Rudo mlčí) a pri chybe znova
				fetch(config.restUrl + 'rudo/call?m=' + mid + '&k=' + seq, { cache: 'no-store', credentials: 'same-origin' })
					.then((r) => (r.ok ? r.json() : { retry: true }))
					.then((d) => {
						if (callKey !== key) {
							return; // medzitým prišiel ďalší úder
						}
						if (d && d.retry) {
							if (n < 8) {
								setTimeout(() => get(n + 1), 1200);
							}
							return;
						}
						if (d && d.pending && n < 18) {
							setTimeout(() => get(n + 1), 700);
							return;
						}
						if (d && !d.pending) {
							nx = d.nx || null;
							const r = d.rudo;
							if (r && r.t) {
								r.t = Math.max(300, r.t - (Date.now() - t0)); // čakanie na server sa odráta z oneskorenia
							}
							exec(r, mid, seq);
						}
					})
					.catch(() => n < 5 && setTimeout(() => get(n + 1), 1500));
			};
			get(0);
		};
		/** Počas úderu: guľa práve spadla, Rudo vykríkne (ak to server pre tento úder určil). */
		const potNow = (id) => {
			const b = game.balls[id];
			if (!on() || !b || b.kind === 'white' || !nx || !nx.on || Date.now() - last < 4000) {
				return;
			}
			const v = nx.v;
			nx = null; // len raz za úder
			play('rudo-in', 150, false, v);
		};
		let layoutT = 0;
		const start = () => {
			play('rudo-start', 4500, true, game.match ? game.match.id : 0);
		};
		/** Grgnutie alebo prdnutie hráča: pohoršená replika (rovnaký variant u všetkých). */
		const gross = (v) => play('rudo-gross', 1900, true, v);
		// 0.83.0 (Robo): pomalá hra – hráč mieri dlho (pri hre na čas po 30 s, bez času po 60 s), Rudo zahučí;
		// raz za úder a len pri polovici úderov (podľa čísla úderu, rovnako u všetkých)
		let slowKey = '';
		setInterval(() => {
			const m = game.match;
			const sp = game.spectating;
			const ta = m ? m.turnAt : sp ? watchTurnAt : 0;
			const mid = m ? m.id : sp ? sp.id : 0;
			const seq = m ? m.seq : watchScreen ? watchScreen.seq || 0 : 0;
			if (!ta || !mid || game.state === 'moving' || !(m ? m.league : sp && sp.kind === 'league') || (m && m.rules && m.rules.over)) {
				return;
			}
			const soft = m ? !!m.soft : !!(watchScreen && watchScreen.soft);
			const key = mid + ':' + ta;
			if (key === slowKey || (Date.now() - ta) / 1000 < (soft ? 60 : 30)) {
				return;
			}
			slowKey = key;
			const h = (Math.floor(ta / 1000) * 7919 + mid) % 2;
			if (h === 0 && Date.now() - last > 8000) {
				play('rudo-slow', 0, false, Math.floor(ta / 1000) + seq);
			}
		}, 1000);
		return { exec, fetchCall, start, potNow, gross };
	})();
	game.decorateCall = (c, st) => {
		const cr = crowdDecide(st, c.foul, c);
		if (cr) {
			cr.v = Math.floor(Math.random() * 1e6); // rovnaká nahrávka potlesku u všetkých
			c.crowd = cr; // reakcia publika: rovnaká pre súpera aj divákov
		}
	};
	/** Kto koľko krát počul frame ball a snookery v tomto frame (hlási sa raz za frame). */
	const refSaid = new Set();
	/** Hlásenie rozhodcu: vygenerovaný hlas (SK/EN), inak nahrávky zo Zvukov. Hlas ide z miesta rozhodcu na štadióne. */
	const refCall = (c) => {
		const say = (id, delay = 0) => refVoice.say(id, delay);
		let t = 350;
		if (c.time) {
			say('ref-time', t);
		}
		const has = (id) => !!(sound.cfg[id] && sound.cfg[id].urls && sound.cfg[id].urls.length);
		if (c.foul) {
			// 0.68.1: foul and a miss má vlastný hlas (s bodmi, bez bodov, inak obyčajný faul)
			const mi = 'ref-miss-' + c.foul;
			const id = 'ref-foul-' + c.foul;
			say(c.miss && has(mi) ? mi : c.miss && has('ref-miss') ? 'ref-miss' : has(id) ? id : 'ref-foul', t);
		}
		if (c.mfw) {
			say('ref-misswarn', t);
		}
		if (c.brk && !c.foul) {
			refVoice.sayBreak(c.brk, t);
		}
		if (c.free) {
			say('ref-freeball', t);
		}
		if (c.again) {
			say('ref-again', t);
		}
		if (c.respot) {
			say('ref-respot', t);
		}
		const m = game.match;
		const fkey = m ? m.id + ':' + (m.frames ? m.frames.n : 1) + ':' : '';
		if (c.fb !== undefined && m && !refSaid.has(fkey + 'fb' + c.fb)) {
			refSaid.add(fkey + 'fb' + c.fb);
			say('ref-frameball', t);
		}
		if (c.snk !== undefined && m && !refSaid.has(fkey + 'snk' + c.snk)) {
			refSaid.add(fkey + 'snk' + c.snk);
			say('ref-snookers', t);
		}
		if (c.over) {
			say('ref-match', t + 200);
		} else if (c.frame) {
			say('ref-frame', t + 200);
		}
		if (c.over && venue === 'league') {
			setTimeout(winMusic, t + 2500); // koniec zápasu na štadióne: víťazná pieseň z rádia Hedlajner
		}
		if ((c.over || c.frame) && crowdGain() && CROWD.applause !== 'off') {
			setTimeout(() => {
				if (sound.fx('ovation', { gain: crowdGain() })) {
					crowdMark('ovation');
				}
			}, t + 900);
		}
	};
	/**
	 * Diváci reagujú sami po údere: potlesk po potopenej guli (silnejší pri dlhej sérii), ovácie pri stovke,
	 * óóó pri ťažkom údere (guľa po mantineli do jamky), jooooj keď guľa ostane na hrane jamky, smiech keď
	 * vedúci hráč nič netrafí alebo zafauluje bez potopenia.
	 */
	/**
	 * Reakcia publika na úder: { s: zvuk, g: hlasitosť, n: ďalší zvuk po 0,7 s } alebo null. V partii ju určí
	 * strelec a ide so stavom zápasu (call.crowd), takže súper aj diváci počujú to isté v rovnakej chvíli.
	 */
	const crowdDecide = (st, foul, c = {}) => {
		const m = game.match;
		const pots = shotTrack.pots.filter((id) => game.balls[id] && game.balls[id].kind !== 'white');
		const whitePot = shotTrack.pots.some((id) => game.balls[id] && game.balls[id].kind === 'white');
		const rules = (st && st.rules) || (m && m.rules) || null;
		const brk = rules ? rules.brk : game.stats.run || 0;
		const turnKept = rules ? rules.turn === shotTrack.shooter : true;
		const trick = trickShot;
		trickShot = false;
		if (c.frame || c.over) {
			return null; // koniec framu: veľké ovácie po hlásení rozhodcu
		}
		// 0.30.0: swerve, massé alebo skok, ktorý trafil správnu guľu: na štadióne diváci jasajú a tlieskajú
		if (trick && venue === 'league' && !foul && !shotTrack.foul && game.physics.firstContact) {
			return { s: 'crowd-cheer', g: 1, n: 'applause-big' };
		}
		if (c.won !== undefined) {
			return { s: 'applause-big', g: 0.9 }; // rozhodujúci náskok: súper už potrebuje snookery
		}
		// ako v skutočnom snookri: po červenej sa netlieska, po farebnej zdvorilo, po skončení série veľký potlesk
		if (pots.length && turnKept && !whitePot) {
			if (shotTrack.brk0 < 100 && brk >= 100) {
				return { s: 'ovation', g: 1 };
			}
			const colour = pots.some((id) => game.balls[id].kind !== 'red');
			if (pots.some((id) => shotTrack.cush.has(id))) {
				return colour ? { s: 'crowd-wow', g: 0.9, n: 'applause-small' } : { s: 'crowd-wow', g: 0.8 };
			}
			return colour ? { s: 'applause-small', g: brk >= 30 ? 0.7 : 0.55 } : null;
		}
		// séria skončila (hráč prestal byť na rade): veľký potlesk za sériu, za päťdesiatku a viac ovácie
		if (!turnKept && shotTrack.brk0 >= (CROWD.brkClap || 20)) {
			return shotTrack.brk0 >= 50 ? { s: 'ovation', g: 0.9 } : { s: 'applause-big', g: 0.85 };
		}
		// guľa ostala na hrane jamky
		const edge = game.balls.some((b) => b.on && b.kind !== 'white' && POCKETS.some((p) => Math.hypot(b.p.x - p.x, b.p.z - p.z) < (p.corner ? 0.085 : 0.075)));
		if (!pots.length && edge) {
			return { s: 'crowd-ooh', g: 1 };
		}
		// somarina vedúceho hráča: faul bez potopenia, keď vedie aspoň o 20 bodov
		if (m && !pots.length && shotTrack.lead >= 20 && (foul || shotTrack.foul)) {
			return { s: 'laugh', g: 0.8 };
		}
		return null;
	};
	/** Smie publikum zahrať zvuk podľa nastavení (Potlesk, Reakcie publika)? */
	const crowdOk = (slot) => (/^(applause|ovation)/.test(slot) ? CROWD.applause !== 'off' : /^(crowd-|laugh|cough)/.test(slot) ? CROWD.crowdFx !== false : true);
	// 0.80.4 (Robo): keď hrá potlesk alebo ovácie, diváci v miestnosti tlieskajú, kým zvuk trvá
	sound.onPlay = (slot, dur, delay) => {
		if (!/^(applause|ovation)/.test(slot)) {
			return;
		}
		const d = Math.min(14, Math.max(1.2, dur - 0.3));
		setTimeout(() => {
			if (venue === 'league') {
				stadium.react('clap', d);
				crowdLg.react('clap', d);
			} else if (venue === 'alley') {
				alley.react('clap', d);
			} else {
				crowdHome.react('clap', d);
			}
		}, delay * 1000);
	};
	const crowdPlay = (r) => {
		const g = crowdGain();
		if (!r || !g || !r.s) {
			return;
		}
		if (!crowdOk(r.s)) {
			if (r.n && crowdOk(r.n)) {
				setTimeout(() => sound.fx(r.n, { gain: g, pick: r.v }), 700);
			}
			return;
		}
		if (sound.fx(r.s, { gain: g * (r.g || 1), pick: r.v }) && /^(applause|ovation)/.test(r.s)) {
			crowdMark(r.s, r.v);
		}
		if (r.n && crowdOk(r.n)) {
			setTimeout(() => sound.fx(r.n, { gain: g, pick: r.v }), 700);
		}
	};
	/** Mimo partie (tréning, herňa s divákmi): reakcia hneď po údere u mňa. */
	const crowdReact = () => {
		if (!game.match) {
			crowdPlay(crowdDecide(null, 0));
		}
	};
	// občasné zakašľanie na štadióne, keď je ticho
	setInterval(() => {
		if (venue === 'league' && game.state === 'aim' && CROWD.crowdFx !== false && Math.random() < 0.35) {
			sound.fx('cough', { gain: 0.5, pos: { x: (Math.random() * 2 - 1) * 6, y: 2.5, z: (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 3) } });
		}
	}, 45000);
	game.on((type, d) => {
		if (type === 'call' && d) {
			shotTrack.foul = d.foul || 0;
			if ((d.frame || d.over) && game.match && !game.spectating && !game.match.training && (!achFrameSeen || achFrameSeen !== game.match.seq)) {
				achFrameSeen = game.match.seq;
				achAdd(0, { frames: 1 }); // dohraný frejm v partii
			}
			crowdPlay(d.crowd); // publikum (rozhodol strelec)
			refCall(d);
			if (game.match) {
				rudo.fetchCall(game.match.id, game.match.seq); // komentátor Rudo (rozhodol server)
			}
		}
		if (type === 'settle') {
			ui.msgShow(); // 0.61.5: hlásenie skryté ťuknutím sa vráti po dohraní úderu
		}
		if (type === 'shot') {
			if (d && d.remote) {
				trickShot = false; // úder súpera
			} else if (d && d.mech) {
				shotFinal(d.mech); // 0.70.1: môj úder, ako ho vypočítal server
			}
			shotTrack.remote = !!(d && d.remote) || !!game.spectating;
			if (!shotTrack.remote) {
				achSafety = false; // ďalší môj úder: safety sa už nevyhodnocuje
			}
			shotTrack.cush.clear();
			shotTrack.popped = new Set(); // gule, ktorým sa body ukázali hneď pri páde
			shotTrack.first = null; // prvá guľa, ktorú biela trafila
			shotTrack.whiteIn = false;
			shotTrack.colIn = 0; // koľko farieb už spadlo (pri farbe na rade smie len jedna)
			shotTrack.pots = [];
			shotTrack.potAt = {};
			shotTrack.potT = {};
			shotTrack.foul = 0;
			shotTrack.active = true;
			const m = game.match;
			const me = m ? m.rules.turn : 0;
			shotTrack.lead = m && m.rules ? m.rules.scores[me] - m.rules.scores[1 - me] : 0; // náskok hráča na ťahu
			shotTrack.brk0 = m && m.rules ? m.rules.brk : game.stats.run || 0;
			shotTrack.solo0 = game.solo ? game.solo.rules.brk : game.stats.run || 0;
			shotTrack.shooter = me;
			// séria pokračuje len vtedy, keď hráč na ťahu už má body v sérii; inak sa zvuk série začne od 1
			if (!(m && m.rules ? m.rules.brk : game.solo ? game.solo.rules.brk : game.stats.run || 0)) {
				streakN = 0;
			}
		}
		if (type === 'settle' && shotTrack.active) {
			if (achCur && !achCur.done) {
				const cur = achCur;
				cur.done = true;
				setTimeout(() => achSettle(cur), 0); // skóre a pravidlá sú už vyhodnotené
			} else if (achSafety && game.match && shotTrack.remote) {
				// súperov úder po mojom safety: nič nepotopil = safety sa podarilo
				const potted = shotTrack.pots.some((id) => game.balls[id] && game.balls[id].kind !== 'white');
				if (!potted) {
					achAdd(0, { safety: 1 });
				}
				achSafety = false;
			}
			shotTrack.active = false;
			// sólo frame: rozhodca hlási body v sérii (v zápase ich hlási pri hlásení rozhodcu)
			const run = game.solo ? game.solo.rules.brk : game.stats.run || 0;
			if (!game.match && !game.spectating && run > (shotTrack.solo0 || 0)) {
				refVoice.sayBreak(run, 300);
			}
			setTimeout(crowdReact, 250);
			scorePops(d && typeof d.points === 'number' ? d.points : null);
		}
		if ((type === 'spot' || type === 'placed') && d && d.p) {
			sound.fx('place', { pos: ballPos(d), delay: type === 'spot' ? 0.15 + Math.random() * 0.25 : 0 }); // guľa položená na súkno
		}
		if (type === 'shot' && d && d.shot && typeof d.shot.cx === 'number') {
			// stopa kriedy na súkne pod bielou: moja krieda, pri súperovi a sledovanom hráčovi jeho krieda
			const remote = !!d.remote || !!game.spectating;
			chalkMarks.add(d.shot.cx, d.shot.cz, d.shot.dir, remote ? (game.spectating ? remoteChalk : (online && online.remoteChalk) || remoteChalk) : chalkById(settings.chalk).color, remote ? 0.7 : chalk / CHALK_SHOTS);
		}
		if (!game.spectating && !game.match && homeDoorOpen && (type === 'shot' || type === 'settle')) {
			roomBroadcast(type, d);
		} else if (!game.spectating && !game.match && homeDoorOpen && type === 'change' && game.state !== 'moving') {
			// zmena stola bez úderu: odošle sa o chvíľu (viac zmien naraz = jedno odoslanie)
			clearTimeout(roomChangeT);
			roomChangeT = setTimeout(() => {
				if (game.state !== 'moving') {
					roomBroadcast('change');
				}
			}, 150);
		}
		if (view) {
			// v pohľade na nástenku alebo stojan kameru nemeníme
		} else if (topView) {
			// Tab: pohľad zhora ostáva
		} else if (game.state !== 'place' && placeCam) {
			placeCam = false;
			if (rig.mode === 'top') {
				rig.setMode('cue');
			}
		}
		if (type === 'change' || type === 'settle') {
			ui.sync(game, rig.mode);
			updateScore();
		}
	});

	const resize = () => {
		const w = root.clientWidth || window.innerWidth;
		const hh = root.clientHeight || window.innerHeight;
		renderer.setSize(w, hh);
		rig.resize(w, hh);
	};
	window.addEventListener('resize', resize);
	// pri obnovení alebo zatvorení stránky uložiť čas rozohraného framu
	window.addEventListener('pagehide', () => game.saveSoloTime());
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') {
			game.saveSoloTime();
		} else if (online && game.match && online.inMatch) {
			// návrat z inej karty alebo okna: hneď ping a stav partie zo servera (v pozadí prehliadač spomaľuje
			// časovače a zastaví vykresľovanie, súperov úder sa mohol stratiť alebo prísť neskoro)
			online.ping();
			online.poll();
			online.matchPeer();
		}
	});
	resize();
	ui.sync(game, rig.mode);
	if (finePointer || !user) {
		ui.showMenu(true, false);
	}

	const aimPoint = new THREE.Vector3();
	let last = performance.now();
	let lastReal = last;
	// čas hrania pre hodiny na stene: pamätá sa v prehliadači, po obnovení stránky pokračuje
	let playTime = 0;
	try {
		playTime = parseFloat(window.localStorage.getItem('mySnookerPlayTime') || '0') || 0;
	} catch (e) {
		playTime = 0;
	}
	const savePlayTime = () => {
		try {
			window.localStorage.setItem('mySnookerPlayTime', String(Math.round(playTime)));
		} catch (e) {
			/* úložisko nemusí byť dostupné */
		}
	};
	window.addEventListener('pagehide', savePlayTime);
	let lastSoloT = last;
	let pull = 0;
	let wasMyTurn = false; // F7: pri príchode na rad sa pohľad vráti zo stoličky k stolu
	let wasOppTurn = false; // súper práve prišiel na rad (Kamera keď hrá súper)
	let oppTop = false; // pohľad zhora počas súperovho ťahu
	let followSeen = false; // po údere kamera sledovala bielu (pozri frame)
	let shotTop = false; // po údere je pohľad zhora (Nastavenia, Kamera po údere)
	// 0.63.1: načítavacia obrazovka – zmizne po prvých snímkach, keď sa dotiahnu textúry a modely (najviac 12 s)
	let ldWait = typeof window.mysnLdDone === 'function';
	let ldFrames = 0;
	const ldT0 = performance.now();
	let ldStep = false;
	const ldTick = () => {
		ldFrames++;
		const tot = ldItems.total;
		const part = tot ? ldItems.done / tot : 1;
		if (window.mysnLdP) {
			window.mysnLdP(40 + 55 * part);
		}
		if (!ldStep) {
			ldStep = true;
			const s = document.querySelector('#mysn-loading .ld-s');
			if (s && s.dataset.step) {
				s.textContent = s.dataset.step;
			}
		}
		if (ldFrames > 3 && ((ldItems.done >= tot && performance.now() - ldT0 > 400) || performance.now() - ldT0 > 12000)) {
			ldWait = false;
			window.mysnLdDone();
			// 0.79.0: shadery všetkých miestností (štadión, ulička, kancelária) sa pripravia hneď po načítaní –
			// inak sa skompilujú až pri prvom vstupe do miestnosti a hra na chvíľu zamrzne
			setTimeout(() => {
				try {
					const roots = [stadium.root, alley.root, office.root];
					const was = roots.map((r) => r.visible);
					roots.forEach((r) => (r.visible = true));
					const pr = renderer.compileAsync(scene, rig.camera);
					roots.forEach((r, i) => (r.visible = was[i]));
					perfMark('precompile');
					pr.catch(() => null);
				} catch (e) {
					// staršie prehliadače: shadery sa skompilujú ako doteraz
				}
			}, 1500);
		}
	};
	// 0.64.7 tutoriál: pri texte s tlačidlom Ďalej sa na stole nedá nič robiť a kamera pomaly krúži okolo stola
	let tourOn = false;
	let tourA = 0;
	const tourC = new THREE.Vector3();
	const tourAt = (a, out) => out.set(tourC.x + Math.cos(a) * 3.1, tourC.y + 1.25, tourC.z + Math.sin(a) * 2.3);
	tourSet = (on) => {
		on = !!on && !view && venue === 'home' && !game.spectating;
		if (on === tourOn) {
			return;
		}
		tourOn = on;
		ui.root.classList.toggle('mysn-tut-tour', on);
		if (on) {
			if (controls.stroking) {
				controls.endStroke();
			}
			controls.blocked = true;
			table.group.getWorldPosition(tourC);
			const cp = rig.camera.position;
			tourA = Math.atan2((cp.z - tourC.z) / 2.3, (cp.x - tourC.x) / 3.1);
			rig.setView(tourAt(tourA, new THREE.Vector3()), tourC.clone().add(new THREE.Vector3(0, -0.15, 0)));
		} else if (!view) {
			controls.blocked = false;
			rig.setMode('cue');
		}
	};
	// 0.79.0: meranie sekania (snímky nad 70 ms s okolnosťami) – súhrn na server každé 2 minúty
	const perfMon = config.user
		? perfMonitor({
				renderer,
				quality: settings.quality,
				ctx: () => `${venue}/${view || '-'}/${game.state}`,
				send: (pl, beacon) => {
					const body = JSON.stringify(pl);
					const nonce = (online && online.net && online.net.nonce) || config.nonce;
					fetch(config.restUrl + 'perf', { method: 'POST', credentials: 'same-origin', keepalive: !!beacon, headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': nonce }, body }).catch(() => null);
				},
			})
		: null;
	const frame = (now) => {
		if (perfMon) {
			perfMon.frame(now);
		}
		const dt = Math.min(0.05, (now - last) / 1000);
		last = now;
		controls.update(dt);
		if (tourOn) {
			if (view) {
				tourOn = false; // otvoril sa iný pohľad (predmet, kancelária) – prehliadka končí
				ui.root.classList.remove('mysn-tut-tour');
			} else if (rig.viewPos) {
				tourA += dt * 0.07;
				tourAt(tourA, rig.viewPos);
			}
		}
		integrity.frame(game.dir, game.state === 'aim' && !game.spectating);
		sound.setListener(rig.camera); // poslucháč = kamera (3D zvuk)
		sound.setRoom(view === 'office' ? 'office' : venue === 'league' ? 'stadium' : venue === 'alley' ? 'alley' : 'herna');
		// napätie: na štadióne pri rozhodujúcom údere (na stole už len čierna), kým sa mieri
		const decider = venue === 'league' && game.match && game.match.rules && !game.match.rules.over && game.match.rules.on === 'black' && (game.state === 'aim' || game.state === 'watch');
		if (decider !== tensionOn) {
			tensionOn = decider;
			sound.loop('tension', decider, { gain: 0.8 });
			if (decider) {
				sound.fx('crowd-whisper', { gain: 0.8 });
			}
		}
		sound.roll(game.state === 'moving' ? game.balls.filter((b) => b.on && b.moving) : []); // šuchot gúľajúcich sa gúľ
		if (game.state === 'moving') {
			for (const e of game.tick(dt)) {
				if (tut) {
					tut.onEvent(e);
				}
				if (e.type === 'cushion') {
					shotTrack.cush.add(e.a);
				} else if (e.type === 'pot') {
					shotTrack.pots.push(e.a);
					shotTrack.potAt[e.a] = e.pocket;
					(shotTrack.potT || (shotTrack.potT = {}))[e.a] = performance.now(); // čas pádu: body sa ukážu o POP_DELAY neskôr
					rudo.potNow(e.a); // Rudo vykríkne hneď, keď guľa spadne
					potPopNow(e.a); // body a zvuk série hneď pri páde (ak je guľa zjavne platná)
				}
				if (e.type === 'ball' && achCur && !achCur.done) {
					achBall(e.a, e.b);
				}
				if (e.type === 'ball' && !shotTrack.first) {
					const a = game.balls[e.a];
					const b = game.balls[e.b];
					if (a && b && (a.kind === 'white' || b.kind === 'white')) {
						shotTrack.first = a.kind === 'white' ? b.kind : a.kind;
					}
				}
				if (e.type === 'ball') {
					const a = game.balls[e.a];
					const b = game.balls[e.b];
					sound.ball(e.speed, { pos: a && b ? { x: (a.p.x + b.p.x) / 2, y: R, z: (a.p.z + b.p.z) / 2 } : null });
				} else if (e.type === 'cushion') {
					sound.cushion(e.speed, { pos: ballPos(game.balls[e.a]) });
				} else if (e.type === 'bounce') {
					sound.cushion(e.speed * 0.8, { pos: ballPos(game.balls[e.a]) }); // dopad skákajúcej gule na súkno
				} else if (e.type === 'pot' && e.off) {
					sound.cushion(Math.max(1, e.speed), { pos: ballPos(game.balls[e.a]) }); // guľa vyletela zo stola
					// 0.28.9: dopadne na zem kúsok za stolom (herňa koberec, štadión tvrdá podlaha)
					const ob = game.balls[e.a];
					if (ob && ob.potted) {
						const k = 1 + 0.35 / Math.max(0.3, Math.hypot(ob.potted.x, ob.potted.z));
						const fp = { x: ob.potted.x * k, y: -0.78, z: ob.potted.z * k };
						const fs = venue === 'league' ? 'ball-floor-hard' : 'ball-floor-carpet';
						const t0 = performance.now();
						sound.ensure(fs).then((ok) => ok && setTimeout(() => sound.fx(fs, { pos: fp }), Math.max(0, 380 - (performance.now() - t0))));
					}
					ui.toast(game.balls[e.a] && game.balls[e.a].kind === 'white' ? _t('Biela vyletela zo stola!') : _t('Guľa vyletela zo stola!'));
				} else if (e.type === 'pot') {
					const pk = POCKETS[e.pocket];
					sound.pot({ pos: pk ? { x: pk.x, y: R, z: pk.z } : null, corner: pk ? !!pk.corner : true, speed: e.speed });
					// 0.80.4: diváci tlieskajú so zvukom potlesku (sound.onPlay); bez potlesku (vypnutý) aspoň krátko pri potopenej guli
					if (CROWD.applause === 'off' && venue === 'league' && game.balls[e.a] && game.balls[e.a].kind !== 'white') {
						stadium.react('clap');
						crowdLg.react('clap');
					} else if (CROWD.applause === 'off' && venue !== 'league' && game.balls[e.a] && game.balls[e.a].kind !== 'white') {
						crowdHome.react('clap');
					}
				}
			}
		}
		if (venue === 'league') {
			const m = game.match;
			if (m && m.seq !== lastSeqSeen) {
				// nový stav partie: faul = chytia sa za hlavu, veľká séria = jeden divák vstane
				if (lastSeqSeen >= 0 && m.last) {
					if (m.last.foul) {
						stadium.react('facepalm');
						crowdLg.react('facepalm');
					} else if ((m.last.brk || 0) >= 30 && m.last.points > 0) {
						stadium.react('stand');
						crowdLg.react('stand');
					}
				}
				lastSeqSeen = m.seq;
				updateStadiumScreen();
			}
			// rozhodca uhýba tágu: smer mierenia (aj súpera a sledovaného hráča), kým sa gule nehýbu
			// a pomaly kráča ku guli, na ktorú sa mieri (zvyčajne červená)
			const refDir = game.state === 'aim' || game.state === 'watch' || game.state === 'place' ? game.dir : null;
			const refTr = refDir !== null && game.state !== 'place' && game.cue.on ? aimTrace(game.balls, game.cue, game.dir) : null;
			// kladenie bielej (aj súperovo): hráč stojí pri D, rozhodca tam nechodí
			const refPlace = game.state === 'place' || (game.state === 'watch' && !!(game.match && game.match.inHand));
			stadium.update(dt, game.cue, refDir, game.state === 'moving', refTr && refTr.ball ? refTr.ball : null, refPlace);
			crowdLg.update(dt, game.cue);
		} else {
			alley.update(dt, game.cue);
			crowdHome.update(dt, game.cue);
		}
		// 0.66.5: postava (divák, hráč, rozhodca), do ktorej vojde kamera, sa skryje – inak sa obraz pozerá zvnútra
		// jej tela (šedý ovál v strede, svetlé okraje)
		{
			const cp = rig.camera.position;
			const hideNear = (o) => {
				if (!o) {
					return;
				}
				o.getWorldPosition(camHideV);
				const inside = Math.hypot(cp.x - camHideV.x, cp.z - camHideV.z) < 0.5 && cp.y > camHideV.y - 0.2 && cp.y < camHideV.y + 2.1;
				if (o.visible === inside) {
					o.visible = !inside;
				}
			};
			for (const f of crowdHome.fans) {
				hideNear(f.f);
			}
			for (const f of crowdLg.fans) {
				hideNear(f.f);
			}
			if (stadium.refObj) {
				hideNear(stadium.refObj);
			}
			if (stadium.camInBeams && stadium.root.visible) {
				stadium.camInBeams(cp);
			}
		}
		const aiming = game.state === 'aim' && !view;
		// 0.45.7: pri mierení (drží sa pravé tlačidlo myši, na tablete oko) sa skryjú hlásenia hore, nápovedy,
		// výzvy a správy chatu; po pustení sa hneď vrátia
		// 0.61.3: aj pri otáčaní tága (myš, prst, šípky) – hlásenia sa vrátia 0,8 s po poslednom pohybe
		if (aiming && game.dir !== quietDir.dir) {
			if (quietDir.dir !== null) {
				quietDir.until = performance.now() + 1000; // 0.69.4: hlásenia a chat sa vrátia 1 s po poslednom pohybe tága (predtým 5 s)
			}
			quietDir.dir = game.dir;
		} else if (!aiming) {
			quietDir.dir = null;
		}
		const quiet = aiming && !game.spectating && (!!rig.panActive || performance.now() < quietDir.until);
		if (quiet !== ui._quiet) {
			ui._quiet = quiet;
			ui.root.classList.toggle('mysn-aiming', quiet);
		}
		// súper je na rade: jeho tágo podľa mierenia z priameho spojenia (plynulo)
		const watchAim = game.state === 'watch' && online && online.aimTarget;
		if (watchAim) {
			const a = online.aimTarget;
			let d = a.dir - game.dir;
			d = Math.atan2(Math.sin(d), Math.cos(d));
			// mierenie chodí priamo asi 20-krát za sekundu, stačí krátke dorovnanie medzi správami
			game.dir += d * Math.min(1, dt * 18);
			if (game.cue.on) {
				game.cue.p.x += (a.cx - game.cue.p.x) * Math.min(1, dt * 18);
				game.cue.p.z += (a.cz - game.cue.p.z) * Math.min(1, dt * 18);
			}
		}
		if (online && roomLive() && (game.state === 'aim' || game.state === 'place') && online.watchers().length) {
			// otvorená partia: mierenie tága divákom priamo asi 20-krát za sekundu (len keď sa zmenilo)
			roomAimT += dt;
			if (roomAimT >= 0.05) {
				const a = { seq: roomSeq, dir: +game.dir.toFixed(4), cx: +game.cue.p.x.toFixed(4), cz: +game.cue.p.z.toFixed(4), pull: +(controls.stroking ? Math.max(0, controls.strokePull) : controls.power || 0).toFixed(3), side: +spin.side.toFixed(2), top: +spin.top.toFixed(2), place: game.state === 'place' ? 1 : 0, ...aimExtra() };
				const key = JSON.stringify(a);
				if (key !== roomAimKey) {
					roomAimT = 0;
					roomAimKey = key;
					online.wsend({ k: 'w-aim', a });
				}
			}
		}
		if (watchInfo && watchInfo.pending && game.spectating && game.state !== 'moving') {
			const m = watchInfo.pending;
			watchInfo.pending = null;
			online.hooks.watch(m);
		}
		if (online) {
			online.update(dt, game.myTurn ? { dir: game.dir, cx: game.cue.p.x, cz: game.cue.p.z, pull: controls.stroking ? Math.max(0, controls.strokePull) : 0, side: spin.side, top: spin.top, ...aimExtra(), cue: cueSpec } : null);
		}
		if (controls.stroking) {
			pull = Math.max(0, controls.strokePull); // tágo ide presne s rukou
		} else {
			const target = aiming ? controls.power : 0;
			pull += (target - pull) * Math.min(1, dt * (controls.charging ? 30 : 12));
		}
		ui.showPower(controls.power, controls.stroking ? controls.strokePull : 0);
		views.update(dt);
		// hodiny na stene: čas hrania od otvorenia hry (skrytá karta prehliadača sa nepočíta)
		const before = Math.floor(playTime);
		playTime += Math.min(1, Math.max(0, (now - lastReal) / 1000));
		if (Math.floor(playTime) !== before && Math.floor(playTime) % 2 === 0) {
			savePlayTime();
		}
		lastReal = now;
		const lev = radio.update(rig.camera);
		radioCorner.update(lev[0], lev[1]);
		if ((!game.match && !game.solo) || (game.match && game.match.training)) {
			// tréning: hodiny na stene ukazujú skutočný miestny čas
			const d = new Date();
			room.setClock(d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds(), true);
		} else {
			room.setClock(game.solo && !game.solo.done ? game.solo.time : playTime); // pri hre o skóre čas framu
		}
		// čas framu o najlepšie skóre (beží, kým je frame rozohraný a menu je zavreté)
		const so = game.solo;
		// v kresle (F7) sa pri hre o skóre čas framu aj hodiny zastavia (v partii s priateľom bežia ďalej, ťahá súper)
		if (so && !so.done && !LOOK.has(view) && view !== 'leagueBoard' && !ui.menuOpen() && !ui.leaderboardOpen() && !ui.partyOpen()) {
			const before = Math.floor(so.time);
			so.time += Math.min(1, Math.max(0, (now - lastSoloT) / 1000));
			if (Math.floor(so.time) !== before) {
				if (Math.floor(so.time) % 2 === 0) {
					game.saveSoloTime(); // čas framu prežije obnovenie stránky (F5)
				}
				ui.sync(game, rig.mode);
				updateScore(); // tabuľa so skóre na stene ukazuje aktuálny čas framu
			}
		}
		lastSoloT = now;
		if (room.update(dt)) {
			sound.doorShut();
		}
		if (watchAim) {
			pull += ((watchAim.pull || 0) - pull) * Math.min(1, dt * 18);
		}
		// pavúk: stojí za bielou na najbližšom voľnom mieste, kým mierim (po údere sa odloží)
		spiderNow = spiderOn && aiming && game.cue.on ? restSpot() : null;
		if (spiderOn && aiming && !spiderNow && performance.now() - spiderWarnT > 4000) {
			spiderWarnT = performance.now();
			ui.toast(RESTS[restKind].name + _t(' sa v tomto smere nedá položiť (mantinel alebo guľa tesne za bielou).'));
		}
		spiderMesh.visible = !!spiderNow;
		spiderHang.visible = !spiderOn;
		if (spiderNow) {
			spiderMesh.position.set(spiderNow.x, spiderNow.y || 0, spiderNow.z); // krížik pri mantineli stojí na ráme
			spiderMesh.rotation.set(0, -game.dir, 0);
		}
		// (0.22.2) automatické zvýšenie miesta úderu pri mantineli je zrušené: bod ostáva, kde ho hráč nechal
		// nádstavec súpera alebo sledovaného hráča (prichádza s mierením)
		let restRemote = null;
		const ra = watchAim && Array.isArray(watchAim.rest) ? watchAim.rest : null;
		if (ra && REST_KINDS[ra[0]]) {
			const kind = REST_KINDS[ra[0]];
			if (!remoteRest || remoteRest.kind !== kind) {
				if (remoteRest) {
					scene.remove(remoteRest.mesh);
				}
				remoteRest = { kind, mesh: buildSpider(0.22, 0.16, kind) };
				remoteRest.mesh.userData.h = 0;
				scene.add(remoteRest.mesh);
			}
			restRemote = { x: ra[1], z: ra[2], y: ra[3], tilt: ra[4] };
			remoteRest.mesh.visible = true;
			remoteRest.mesh.position.set(ra[1], ra[3], ra[2]);
			remoteRest.mesh.rotation.set(0, -game.dir, 0);
		} else if (remoteRest) {
			remoteRest.mesh.visible = false;
		}
		// tágo na stole: pri mojom ťahu moje, pri ťahu súpera (a u diváka) model, ktorý poslal hráč na rade
		const remoteTurn = !!(online && (game.spectating || (game.match && !game.myTurn)) && online.remoteCue);
		const wantCue = remoteTurn ? online.remoteCue : cueSpec;
		if (cue.spec !== wantCue) {
			try {
				cue.setSpec(wantCue);
			} catch (e) {
				if (online) {
					online.remoteCue = null;
				}
				// poškodený model od súpera: ostane moje tágo
				cue.setSpec(cueSpec);
			}
		}
		cue.place(game.cue, game.dir, pull, watchAim ? watchAim.side || 0 : spin.side, watchAim ? watchAim.top || 0 : spin.top, (aiming || view === 'chalk' || (watchAim && !watchAim.place)) && game.cue.on, game.balls, spiderNow || restRemote, (((watchAim ? watchAim.el || 0 : liftDeg) || 0) * Math.PI) / 180);
		if (!watchAim && cue.pivot.visible) {
			ui.setElev(curElev(), minElev(), !!cue.tiltLocked);
		}
		// nedosiahneš na bielu: tágo sa plynulo vytočí do strany okolo ruky na rukoväti (rukoväť ostáva pri hráčovi,
		// špička mieri vedľa bielej, mimo mierenia); uhol pre kameru (cue.tilt) sa nemení
		reachLift += ((reachBad ? 1 : 0) - reachLift) * Math.min(1, dt * 6);
		if (reachLift > 0.002 && cue.pivot.visible && cue.back) {
			const e = reachLift * reachLift * (3 - 2 * reachLift);
			const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.32 * e);
			const grip = cue.pivot.position.clone().addScaledVector(cue.back, 0.95); // ruka na rukoväti
			const toTip = cue.pivot.position.clone().sub(grip).applyQuaternion(q);
			cue.pivot.position.copy(grip.add(toTip));
			cue.pivot.position.y += 0.02 * e; // špička tesne nad súknom
			cue.pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), cue.back.clone().applyQuaternion(q));
		}
		if (restRemote) {
			const hh = cueYAt(restRemote.x, restRemote.z) - restRemote.y;
			const rr = restRise(restRemote.x, restRemote.z, restRemote.y, hh);
			if (Math.abs(hh - remoteRest.mesh.userData.h) > 0.0005 || Math.abs(rr - (remoteRest.mesh.userData.r || 0)) > 0.005) {
				remoteRest.mesh.userData.h = hh;
				remoteRest.mesh.userData.r = rr;
				remoteRest.mesh.userData.setHeight(hh, rr);
			}
		}
		if (spiderNow) {
			// výška drážky podľa skutočnej polohy tága (miesto úderu hore a dole mení výšku špičky), aby tágo
			// ležalo v drážke a neprechádzalo cez nádstavec; model sa prestavia len pri zmene o viac ako 0,5 mm
			const hh = cueYAt(spiderNow.x, spiderNow.z) - (spiderNow.y || 0);
			const rr = restRise(spiderNow.x, spiderNow.z, spiderNow.y || 0, hh); // tyč ponad mantinel a rám
			if (Math.abs(hh - (spiderMesh.userData.h || 0)) > 0.0005 || Math.abs(rr - (spiderMesh.userData.r || 0)) > 0.005) {
				spiderMesh.userData.h = hh;
				spiderMesh.userData.r = rr;
				spiderMesh.userData.setHeight(hh, rr);
			}
		}
		if (!hands) {
			hands = new Hands(scene, rig.camera);
		}
		hands.updateFree(view === 'free' && !!settings.freeHands, dt, freeVel.length(), cueSpec);
		// kriedovanie súpera alebo sledovaného hráča: rovnaká animácia podľa času, ktorý posiela
		const chRemote = chalkT < 0 && watchAim && watchAim.ch >= 0 && !watchAim.place ? watchAim.ch : -1;
		if (chalkT < 0) {
			chalkMesh.visible = chRemote >= 0;
		}
		if (chalkT >= 0 || chRemote >= 0) {
			// kriedovanie: tágo sa zdvihne a odtiahne, krieda sa nasadí dierou na špičku, pootáča sa a odíde
			const local = chalkT >= 0;
			const chalkT2 = local ? (debug.chalkFreeze !== null ? debug.chalkFreeze : (performance.now() - chalkStart) / 1000) : chRemote; // podľa skutočného času
			if (local) {
				chalkT = chalkT2;
			}
			const dx = Math.cos(game.dir);
			const dz = Math.sin(game.dir);
			const T = 2.8;
			const ease = (x) => x * x * (3 - 2 * x);
			const lift = ease(Math.min(1, chalkT2 / 0.45, Math.max(0, (T - chalkT2) / 0.45)));
			cue.pivot.position.x -= dx * LIFT.back * lift;
			cue.pivot.position.z -= dz * LIFT.back * lift;
			cue.pivot.position.y += LIFT.up * lift;
			const tip = cue.pivot.position;
			const near = ease(Math.min(1, Math.max(0, (chalkT2 - 0.45) / 0.35), Math.max(0, (T - 0.45 - chalkT2) / 0.35)));
			const rub = chalkT2 > 0.8 && chalkT2 < T - 0.8 ? 1 : 0;
			const a = chalkT2 * 12;
			const r = 0.0012 * rub;
			// diera kriedy sedí na špičke: stred kocky je pol kocky mínus hĺbka diery pred špičkou
			const ahead = CH.s / 2 - CH.d + (1 - near) * 0.1;
			chalkMesh.position.set(
				tip.x + dx * ahead - dz * Math.cos(a) * r,
				tip.y + Math.sin(a) * r + (1 - near) * 0.05,
				tip.z + dz * ahead + dx * Math.cos(a) * r
			);
			// krieda sa pri šúchaní pootáča okolo osi tága
			chalkMesh.rotation.set(rub * Math.sin(a * 0.5) * 0.5, -game.dir, 0);
			if (local && chalkT >= T) {
				chalk = CHALK_SHOTS;
				ui.setChalk(chalk);
				updateScore();
				exitView();
			}
		}
		const tr = guide.update(game.balls, game.cue, game.dir, aiming && game.cue.on, settings.lines ? 2 : 0);
		const showContact = aiming && game.cue.on && settings.contactPos !== 'off';
		const trace = tr || (aiming && game.cue.on ? aimTrace(game.balls, game.cue, game.dir) : null);
		ui.drawContact(showContact ? trace : null, game.dir, showContact, settings.lines);
		views.highlight(trace && aiming ? trace.ball : null, dt, trace ? trace.ghost : null);
		if (trace) {
			// pri posune pohľadu sa kamera pozerá na mierenú guľu, a keď sa nemieri na žiadnu, na bod pred bielou
			// v smere mierenia (AIM_AHEAD metrov)
			const tp = trace.ball
				? trace.ball.p
				: { x: game.cue.p.x + Math.cos(game.dir) * AIM_AHEAD, z: game.cue.p.z + Math.sin(game.dir) * AIM_AHEAD };
			aimPoint.set(tp.x, R, tp.z);
			rig.aimPoint = aimPoint;
			rig.aimBall = !!trace.ball;
		} else {
			rig.aimPoint = null;
			rig.aimBall = false;
		}
		ui.showEye(rig.aimBall && aiming && rig.mode === 'cue' && !game.spectating);
		ui.showFine(cueSpec.fine > 0, controls.touchFineOn());
		ui.showFree(ui.touchUI && (!view || view === 'free') && venue !== 'office' && !game.spectating && !ui.mainMenuOpen(), view === 'free');
		ui.showSnd(ui.touchUI && !game.spectating && !view && venue !== 'office' && !ui.mainMenuOpen());
		ui.showTop(ui.touchUI && !view && venue !== 'office' && !game.spectating && !ui.mainMenuOpen() && (rig.mode === 'cue' || rig.mode === 'top'), rig.mode === 'top', game.state === 'place');
		// pohľady (nástenka, stojan, rebríček…) majú vlastné Späť do hry; mobil potrebuje tlačidlo len pri stole zhora (Tab)
		// biela v ruke (moja): kamera sa raz presunie zhora na stôl; po položení sa vráti za tágo (udalosť change)
		const myPlace = game.state === 'place' && !game.spectating && !specView() && (!game.match || game.match.turn === game.match.me) && game.cue.on;
		if (myPlace && !myPlaceWas && !view && !topView && rig.mode !== 'top') {
			placeCam = true;
			rig.setMode('top');
			ui.sync(game, rig.mode);
		}
		myPlaceWas = myPlace;
		const offBack = view === 'office' && !!(officeFocusNow || officeMode === 'cues');
		ui.showBack(ui.touchUI && !ui.mainMenuOpen() && !ui.menuOpen() && ((viewFromFree && view && view !== 'free') || offBack), viewFromFree ? 'free' : offBack ? 'office' : '');
		if (ui.touchUI && ui._mmAsMenu && !ui.mainMenuOpen() && !ui.anyPanelOpen()) {
			ui.openMainMenu(true); // mobil: po zavretí okna (Nastavenia, Účet…) sa vráti hlavné menu, ako menu hry na desktope
		}
		updateFelt();
		office.updateWindow(dt);
		office.notebookTick(dt);
		// dosah: pri mierení upozornenie, keď hráč nedosiahne na bielu (dĺžka tága, predĺženie, nádstavec)
		if (game.state === 'aim' && !game.spectating && game.cue.on && !view) {
			const r = reachInfo();
			reachBad = !r.ok && !r.stretch;
			ui.reachNote(r.ok ? '' : reachMsg(r), !!r.stretch);
			ui.spinLock(r.stretch ? r.deg : 0); // natiahnutý úder: Miesto úderu je zamknuté v strede, nepresnosť pri tágu
		} else {
			reachBad = false;
			ui.reachNote('');
			ui.spinLock(0);
		}
		ui.foulChoice(game.choicePending && view !== 'office' ? game.match.players[1 - game.match.me].name : null, !!(game.match && game.match.rules && game.match.rules.miss && game.match.prev)); // po súperovom faule: Hrám ja alebo Nech hrá súper
		ui.concede(concedeInfo()); // potrebné snookery: ponuka vzdať frame alebo partiu
		// krieda na špici: po nakriedovaní, údere alebo zmene kriedy sa tágo v ruke prekreslí (súper ho vidí tiež)
		const lvl = chalk >= 3 ? 1 : chalk === 2 ? 0.75 : chalk === 1 ? 0.45 : 0;
		if (cueSpec) {
			const tw = tipOf(cueSpec);
			const tc = TIP_COLORS[tipColors[cueSpec.id]] || TIP_COLORS.blue;
			ui.tipState({ ext: Math.round((settings.cueExt || 0) * 100), extDeg: extInaccuracy(settings.cueExt || 0), wear: +(tw.wear || 0).toFixed(3), strokes: tw.strokes | 0, tip: tc.hex, chalk: Math.min(1, chalk / CHALK_SHOTS), shots: chalk, max: CHALK_SHOTS, chalkHex: '#' + chalkById(settings.chalk).color.toString(16).padStart(6, '0') });
		}
		const ccol = chalkById(settings.chalk).color;
		if (lvl !== chalkTip.level || (lvl > 0 && ccol !== chalkTip.color)) {
			chalkTip.level = lvl;
			chalkTip.color = ccol;
			if (cueSpec) {
				cueSpec = specFor(cueSpec.id);
			}
		}
		standTick();
		if (chairChalkEnd && performance.now() >= chairChalkEnd) {
			chairChalkEnd = 0;
			chalk = CHALK_SHOTS; // nakriedované v kresle: platí na ďalšie údery
			ui.setChalk(chalk);
			updateScore();
			ui.toast(_t('Tágo je nakriedované.'));
		}
		if (replay) {
			replay.tick(dt);
			office.notebookDraw((g, w, h) => replay.draw(g, w, h));
			ui.replayBar(true, replay.playing, replay.speed);
		}
		rig.cueTilt = cue.pivot.visible ? Math.min(cue.tilt || 0, 0.7) : 0; // kamera nejde vyššie ako pri 40° (massé až 80°)
		rig.cueAxis = cue.pivot.visible && cue.back ? { tip: cue.pivot.position, back: cue.back } : null; // zostup kamery obchádza tágo
		// po údere: keď gule zastanú a som na rade, mierim zo smeru, z ktorého sa kamera práve pozerá na bielu
		// (kamera sa neotáča, len sa plynulo spustí za tágo); v partii aj po súperovom údere
		sceneCull(); // kreslí sa len miestnosť, v ktorej som
		if (venue === 'league') {
			// menovky na stolíkoch pri kreslách: mená hráčov zápasu; admin má pod menom ADMIN
			const adm = (id) => ((config.admins || []).includes(id) ? 'ADMIN' : '');
			if (game.match && game.match.players) {
				const pl = game.match.players;
				stadium.setNames([pl[0] && pl[0].name, pl[1] && pl[1].name], [adm(pl[0] && pl[0].id), adm(pl[1] && pl[1].id)], [pl[0] && pl[0].elo, pl[1] && pl[1].elo]);
			} else if (game.spectating) {
				const nm = (watchScreen && watchScreen.names) || [];
				stadium.setNames(nm, [adm(watchPeers[0]), adm(watchPeers[1])], (watchScreen && watchScreen.elos) || []);
			} else if (user) {
				// tréning na štadióne (admin): moja menovka, druhý stolík prázdny
				stadium.setNames([user.name, ''], [config.role === 'admin' ? 'ADMIN' : '', ''], [leagueData && leagueData.me ? leagueData.me.elo : 0, 0]);
			}
			// mantinel s nápisom LIGA: číslo ligy zápasu (1. LIGA)
			stadium.setLeague(game.spectating ? (watchScreen && watchScreen.tier) || 0 : (game.match && game.match.tier) || 0);
		}
		if (rackShow) {
			rackShowTick(dt); // rozhodca stavia gule do trojuholníka (štadión)
		} else {
			rackTick(dt); // trojuholník pri novom rozostavení
		}
		room.setSign('office', !!user);
		room.setSign('living', !!user); // cedule svietia len prihláseným
		hotTick(dt); // Ctrl: rozsvietenie klikateľných predmetov pod kurzorom
		// FPS: priemer za posledné snímky, ukáže sa pri držanom Ctrl
		const fpsNow = performance.now();
		const fdt = Math.max(1, fpsNow - (fpsLast || fpsNow - 16)) / 1000; // skutočný čas snímky (dt je obmedzené)
		fpsLast = fpsNow;
		fpsAvg += (1 / fdt - fpsAvg) * 0.05;
		fpsT += fdt;
		if (fpsT > 0.25) {
			fpsT = 0;
			ui.setFps(fpsAvg);
		}
		if (view === 'free') {
			if (freeMouse) {
				freeVel.set(0, 0, 0); // Ctrl: kamera stojí
				freeUp = 0;
				freeDown = 0;
			} else {
				freeMove(Math.min(0.05, dt));
			}
			// priblíženie kolieskom: plynulo k cieľu
			const zt = freeZoomTo;
			const zc = rig.viewZoom || 1;
			if (Math.abs(zt - zc) > 0.002) {
				rig.setViewZoom(zc + (zt - zc) * (1 - Math.exp(-Math.min(0.05, dt) * 6)));
			}
		}
		// časomiera ligového zápasu: čas na ťah podľa sezóny (predvolene 45 s), posledných 5 s veľký odpočet, potom faul za čas
		const clk = shotClock();
		// 0.71.0: zápas bez času – poistka (3 min) sa ukáže až v posledných 60 s
		const clkHid = clk && clk.soft && clk.left > 60;
		if (clk && clk.soft && clk.left <= 60 && clockSec > 60 && clk.mine) {
			ui.toast(_t('Zostáva 60 s na úder, potom faul za čas.'));
		}
		if (clkHid) {
			if (clockSec > 0 && clockSec <= 60) {
				ui.setClock(null);
			}
			clockSec = Math.ceil(clk.left);
		} else if (clk) {
			const sec = Math.max(0, Math.ceil(clk.left));
			if (sec !== clockSec) {
				clockSec = sec;
				ui.setClock(sec, clk.mine);
				if (sec <= 5 && sec > 0 && (clk.mine || game.match)) {
					clockTick(sec);
				}
				if (venue === 'league') {
					updateStadiumScreen();
				}
			}
			if (online && game.match && !game.spectating) {
				if (clk.mine && clk.left <= 0 && (game.state === 'aim' || game.state === 'place')) {
					online.timeout(); // nestihol som: faul za čas
				} else if (!clk.mine && clk.left <= -3 && game.state === 'watch') {
					online.timeout(); // súper nereaguje (zatvorená hra): server overí čas a zapíše faul
				}
			}
		} else if (clockSec !== -1) {
			clockSec = -1;
			ui.setClock(null);
		}
		// partia: keď prídem na rad a sedím na stoličke (F7), pohľad sa sám vráti k stolu
		const myTurnNow = !!(game.match && game.match.turn === game.match.me && (game.state === 'aim' || game.state === 'place'));
		if (myTurnNow && !wasMyTurn && (view === 'chair' || view === 'free')) {
			if (view === 'chair' && venue === 'league' && game.match && game.match.league) {
				// zapamätá sa pohľad z kresla: po mojom ťahu si hráč znova sadne a pozerá sa rovnako
				chairBack = { yaw: chairLook.yaw, pitch: chairLook.pitch, zoom: rig.viewZoom || 1 };
				turnBeep(true);
			}
			exitView();
		}
		if (myTurnNow && oppTop) {
			// súperov ťah skončil: z pohľadu zhora späť za tágo
			oppTop = false;
			followSeen = false;
			if (!view && !topView && rig.mode === 'top') {
				rig.setMode('cue'); // aj biela v ruke sa kladie z pohľadu za tágom
			}
		}
		wasMyTurn = myTurnNow;
		// Nastavenia, Kamera keď hrá súper (ligový štadión): zhora alebo zo stoličky (F7) počas celého súperovho ťahu
		const oppTurnNow = !!(venue === 'league' && game.match && game.match.league && game.match.rules && !game.match.rules.over && game.match.turn !== game.match.me && game.state === 'watch');
		if (!game.match || (game.match.rules && game.match.rules.over)) {
			chairBack = null;
		}
		if (oppTurnNow && !wasOppTurn && chairBack && (!view || view === 'free') && !topView) {
			// môj ťah skončil: späť do kresla s rovnakým pohľadom ako predtým (pípnutie)
			const back = chairBack;
			chairBack = null;
			if (view === 'free') {
				exitView();
			}
			enterView('chair');
			if (view === 'chair') {
				chairLook.yaw = back.yaw;
				chairLook.pitch = back.pitch;
				const c = Math.cos(back.pitch);
				rig.setView(rig.viewPos.clone(), rig.viewPos.clone().add(new THREE.Vector3(Math.cos(back.yaw) * c, Math.sin(back.pitch), Math.sin(back.yaw) * c)));
				rig.setViewZoom(back.zoom);
			}
			turnBeep(false);
		} else if (oppTurnNow && !wasOppTurn && !view && !topView) {
			if (settings.oppCam === 'top') {
				oppTop = true;
				rig.setMode('top');
			} else if (settings.oppCam === 'chair') {
				enterView('chair');
			}
		}
		wasOppTurn = oppTurnNow;
		if (game.state === 'moving' && beamsAuto && venue === 'league') {
			beamsAuto = false; // partia sa začala: bodové svetlá zhasnú (F12 na ťahu ich zapne)
			beamsOn = false;
			stadium.setBeams(false);
		}
		// Nastavenia, Kamera po údere: pohľad zhora na stôl počas pohybu gúľ (môj aj súperov úder)
		if (game.state === 'moving' && !shotTop && settings.afterShot === 'top' && !view && !topView && rig.mode === 'cue') {
			shotTop = true;
			rig.setMode('top');
		} else if (game.state !== 'moving' && shotTop) {
			shotTop = false;
			followSeen = false; // smer mierenia ostáva ako pred úderom
			if (!view && !topView && rig.mode === 'top') {
				rig.setMode('cue'); // aj biela v ruke sa kladie z pohľadu za tágom
			}
		}
		if (game.state === 'moving') {
			followSeen = !shotTop;
		} else if (followSeen) {
			if (game.state === 'aim') {
				followSeen = false;
				if (rig.mode === 'cue' && !view && !game.spectating) {
					game.dir = Math.atan2(Math.sin(rig.followYaw), Math.cos(rig.followYaw));
				}
			} else if (game.state !== 'watch') {
				followSeen = false; // biela do D (pohľad zhora), koniec partie
			}
		}
		if (fiesta && venue === 'league' && !view) {
			fiestaCam(); // koniec zápasu: vždy len pevná kamera
		}
		if (tut) {
			tut.update(dt);
		}
		// 0.62.0 kamera po údere: biela, po prvom zásahu zasiahnutá guľa; keď zastane (alebo spadne), znova biela, ak sa ešte hýbe
		let camBall = game.cue;
		if (game.state === 'moving') {
			const fc = game.physics && game.physics.firstContact;
			if (fc) {
				if (fc.on && fc.moving) {
					camFollow = fc;
				} else if (game.cue.on && game.cue.moving) {
					camFollow = game.cue;
				}
				camBall = camFollow && camFollow.p ? camFollow : game.cue;
			} else {
				camFollow = game.cue;
			}
		} else {
			camFollow = null;
		}
		rig.update(dt, camBall, game.dir, game.state === 'moving');
		if (online && game.match && !game.spectating) {
			// diváci vidia (F8) presne to, čo ja: kamera voči stolu
			table.group.getWorldPosition(miniPos);
			const c = rig.camera;
			const f = (v) => +v.toFixed(3);
			online.sendCam({ p: [f(c.position.x - miniPos.x), f(c.position.y - miniPos.y), f(c.position.z - miniPos.z)], q: [f(c.quaternion.x), f(c.quaternion.y), f(c.quaternion.z), f(c.quaternion.w)], f: f(c.fov), l: c.layers.mask });
		}
		stadium.setSpot(flagOn('w-spot') && venue === 'league');
		lcdRender();
		Cue.fadeFrom(rig.camera.position, cue.pivot.position); // tágo blízko kamery sa stratí (massé)
		renderer.render(scene, rig.camera);
		if (ldWait) {
			ldTick();
		}
		if (snaps) {
			snaps.afterRender(renderer.domElement);
		}
		miniTable();
		requestAnimationFrame(frame);
	};
	requestAnimationFrame(frame);

	debug.setFree = (on) => { freeMouse = !!on; ui.setFree(freeMouse); }; // na testy: voľná myš ako pri držanom Ctrl
	return { game, rig, renderer, scene, settings, controls, debug, actions, cue, sound, get online() {
		return online;
	} };
}

// Automatické spustenie na stránke hry
const boot = () => {
	const root = document.getElementById('mysn-app');
	if (root && !root.dataset.started) {
		root.dataset.started = '1';
		const cfg = window.MYSN_CONFIG || {};
		if (window.mysnLdP) {
			window.mysnLdP(40);
		}
		// bez WebGL alebo pri chybe sa prvá snímka nevykreslí – obrazovku aj tak schovať
		setTimeout(() => window.mysnLdDone && window.mysnLdDone(), 15000);
		let app;
		try {
			app = start(root, cfg);
		} catch (e) {
			if (window.mysnLdDone) {
				window.mysnLdDone();
			}
			throw e;
		}
		// 0.34.0: hra nie je verejne dostupná z konzoly (ochrana proti AI hráčom); len admin na ladenie
		if (cfg.role === 'admin') {
			window.MySnooker = app;
		}
	}
};
if (document.readyState === 'loading') {
	document.addEventListener('DOMContentLoaded', boot);
} else {
	boot();
}
