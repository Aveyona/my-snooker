/*
 * 0.82.0: snímky televízora (reklamy a svetový snooker) – spoločné pre televízor v herni a obrazovky
 * na štadióne mimo zápasu. Plátno 1280 × 720. Vianočná sezóna má vlastnú snímku (prvá v poradí).
 */
import { leagueTimes } from './leagueTime.js';
import { _t, LANG } from './i18n.js';

/** o.world() = údaje svetového snookera (alebo null), o.xmas() = { ends, leader } počas vianočnej sezóny (alebo null). */
export function tvSlides(o) {
	const getWorld = o.world || (() => null);
	const getXmas = o.xmas || (() => null);
	let tvWorld = null;
	const BALLS = ['#c4161c', '#f2c418', '#0f7a3a', '#6b3a1e', '#1747b5', '#f08aa8', '#111'];
	const ball = (g, x, y, r, col) => {
	const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
		gr.addColorStop(0, '#ffffffcc');
		gr.addColorStop(0.3, col);
		gr.addColorStop(1, col);
		g.fillStyle = gr;
		g.beginPath();
		g.arc(x, y, r, 0, Math.PI * 2);
		g.fill();
	};
	const bg = (g, a, b) => {
	const gr = g.createLinearGradient(0, 0, 1280, 720);
		gr.addColorStop(0, a);
		gr.addColorStop(1, b);
		g.fillStyle = gr;
		g.fillRect(0, 0, 1280, 720);
	};
	const txt = (g, t, x, y, size, col, w = 700, align = 'center') => {
		g.fillStyle = col;
		g.textAlign = align;
		g.font = `${w} ${size}px "Segoe UI", Arial, sans-serif`;
		g.fillText(t, x, y);
	};
	const loc = LANG === 'en' ? 'en-GB' : LANG === 'hi' ? 'en-IN' : 'sk-SK';
	const hm = (t) => new Date(t * 1000).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
	const dayOf = (t) => {
	const d = new Date(t * 1000);
	const today = new Date();
	const y = new Date(Date.now() - 864e5);
		if (d.toDateString() === today.toDateString()) {
			return _t('dnes');
		}
		if (d.toDateString() === y.toDateString()) {
			return _t('včera');
		}
		return d.toLocaleDateString(loc, { day: 'numeric', month: 'numeric' });
	};
	const worldSlide = (g, kind) => {
	const w = tvWorld || { live: [], res: [], next: [] };
		bg(g, '#101826', '#04070c');
		txt(g, _t('Svetový snooker'), 640, 100, 70, '#ffd34d', 800);
		if (w.event) {
			txt(g, w.event.name + (w.event.city ? ` · ${w.event.city}` : ''), 640, 155, 36, '#e8eefc', 600);
		}
	const head = { live: [_t('● NAŽIVO'), '#ff5a5a'], res: [_t('Výsledky'), '#7CFC8A'], next: [_t('Najbližšie zápasy'), '#7fb6ff'] }[kind];
		txt(g, head[0], 640, 228, 40, head[1], 800);
	const cut = (t) => (t.length > 20 ? t.slice(0, 19) + '…' : t);
		(w[kind] || []).slice(0, 5).forEach((m, i) => {
		const y = 305 + i * 76;
		const c1 = kind === 'res' ? (m.w === 1 ? '#ffd34d' : '#9fb0c6') : '#fff';
		const c2 = kind === 'res' ? (m.w === 2 ? '#ffd34d' : '#9fb0c6') : '#fff';
			txt(g, cut(m.p1), 555, y, 40, c1, m.w === 1 ? 800 : 600, 'right');
			txt(g, cut(m.p2), 725, y, 40, c2, m.w === 2 ? 800 : 600, 'left');
			if (kind === 'next') {
				txt(g, m.t ? hm(m.t) : '–', 640, y, 36, '#ffd34d', 700);
				if (m.t) {
					txt(g, dayOf(m.t), 1230, y, 26, '#8fa3bd', 500, 'right');
				}
			} else {
				txt(g, `${m.s1} : ${m.s2}`, 640, y, 42, kind === 'live' ? '#ffd34d' : '#fff', 800);
				if (kind === 'live' && m.brk) {
					txt(g, _t('prestávka'), 1230, y, 26, '#8fa3bd', 500, 'right');
				} else if (kind === 'res' && m.t) {
					txt(g, dayOf(m.t), 1230, y, 26, '#8fa3bd', 500, 'right');
				}
			}
		});
		// podmienka snooker.org: zdroj výrazne uvedený
		txt(g, _t('Údaje: snooker.org'), 640, 698, 30, '#c9d6e8', 700);
	};
	const SLIDES = [
		(g) => {
			bg(g, '#0b2a4d', '#05101f');
			BALLS.forEach((col, i) => ball(g, 220 + i * 140, 520, 46, col));
			txt(g, 'My Snooker', 640, 260, 150, '#ffd34d', 800);
			txt(g, _t('3D snooker v prehliadači · PC aj mobil'), 640, 345, 46, '#e8eefc', 500);
			txt(g, 'mysnooker.in', 640, 660, 44, '#7fb6ff', 600);
		},
		(g) => {
			// liga: denne od 15:00 UTC 4 hodiny (src/leagueTime.js), prepočet na miestny čas hráča
			bg(g, '#0d3a1f', '#04140a');
		const lt = leagueTimes();
			txt(g, _t('LIGA'), 640, 180, 150, '#7CFC8A', 900);
			txt(g, _t('Hrá sa denne {t} UTC', { t: lt.utc }), 640, 290, 54, '#fff', 700);
			txt(g, _t('U teba: {t}', { t: lt.local }), 640, 400, 84, '#ffd34d', 800);
			txt(g, lt.tz ? _t('miestny čas ({tz})', { tz: lt.tz }) : _t('miestny čas'), 640, 455, 34, '#cfe8d6', 500);
			txt(g, _t('Štadión, diváci, rozhodca a Rudo · registrácia v kancelárii'), 640, 590, 36, '#cfe8d6', 500);
		},
		(g) => {
			bg(g, '#2a1b05', '#0e0902');
			for (const [i, col] of ['#c9874a', '#b8c2cc', '#e8b923', '#7fe3e0'].entries()) {
				g.fillStyle = col;
				g.beginPath();
				g.arc(370 + i * 180, 470, 62, 0, Math.PI * 2);
				g.fill();
				g.fillStyle = '#1d2738';
				g.beginPath();
				g.arc(370 + i * 180, 470, 50, 0, Math.PI * 2);
				g.fill();
			}
			txt(g, _t('Zbieraj úspechy'), 640, 200, 110, '#ffd34d', 800);
			txt(g, _t('Skúsenosti za každú guľu · swerve, massé, stovka, maximum…'), 640, 290, 40, '#f4e6d0', 500);
			txt(g, _t('Telefón (T) → Úspechy'), 640, 640, 40, '#e8eefc', 600);
		},
		(g) => {
			bg(g, '#3a0a12', '#120206');
			txt(g, 'HEDLAJNER', 640, 300, 150, '#fff', 900);
			txt(g, _t('Správy, videá a komunita'), 640, 390, 52, '#ffb3be', 500);
			txt(g, 'hedlajner.sk', 640, 600, 56, '#ffd34d', 700);
		},
		// 0.73.0: svetový snooker (snooker.org) – tri snímky: naživo, výsledky (dnes a včera), najbližšie zápasy
		(g) => worldSlide(g, 'live'),
		(g) => worldSlide(g, 'res'),
		(g) => worldSlide(g, 'next'),
	];

	// 0.82.0 (Robo 23. 12.): Vianočný turnaj (0.82.2: predtým Liga Vianoce) – čím viac hráš, tým viac máš
	const xmasSlide = (g) => {
		const x = getXmas();
		bg(g, '#0a1f3d', '#02060f');
		// sneh
		let seed = 7;
		const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
		g.fillStyle = 'rgba(255,255,255,0.85)';
		for (let i = 0; i < 140; i++) {
			g.beginPath();
			g.arc(rnd() * 1280, rnd() * 720, 1.5 + rnd() * 3.5, 0, Math.PI * 2);
			g.fill();
		}
		// zelené súkno s guľami dole
		g.fillStyle = '#145c2c';
		g.fillRect(0, 600, 1280, 120);
		BALLS.forEach((col, i) => ball(g, 250 + i * 130, 640, 30, col));
		txt(g, _t('VIANOČNÝ TURNAJ'), 640, 140, 120, '#ff4d4d', 900);
		txt(g, _t('Čím viac hráš, tým viac máš!'), 640, 220, 60, '#ffd34d', 800);
		txt(g, _t('Začínaš na 0 bodoch · každá výhra = body, ktoré nahráš · prehra ťa nič nestojí'), 640, 300, 31, '#e8eefc', 600);
		if (x) {
			const days = Math.max(0, Math.ceil((x.ends * 1000 - Date.now()) / 864e5));
			txt(g, _t('do konca ešte {n} dní', { n: days }), 640, 395, 50, '#fff', 800);
			if (x.leader) {
				txt(g, _t('Vedie: {n} · {p} bodov', { n: x.leader.name, p: x.leader.points }), 640, 480, 50, '#7CFC8A', 800);
			} else {
				txt(g, _t('Buď prvý na čele!'), 640, 480, 50, '#7CFC8A', 800);
			}
		}
		txt(g, 'mysnooker.in', 640, 560, 36, '#9fc3ff', 700);
	};
	if (getXmas()) {
		SLIDES.unshift(xmasSlide);
	}
	const WORLD = SLIDES.length - 3;
	const worldKind = ['live', 'res', 'next'];
	return {
		count: SLIDES.length,
		/** Môže sa snímka ukázať? (svetový snooker len s údajmi) */
		has(i) {
			tvWorld = getWorld();
			const k = worldKind[i - WORLD];
			return !k || !!(tvWorld && tvWorld.on && tvWorld[k] && tvWorld[k].length);
		},
		draw(i, g) {
			tvWorld = getWorld();
			g.clearRect(0, 0, 1280, 720);
			SLIDES[i](g);
		},
	};
}
