/*
 * 0.79.0: meranie sekania hry. Každý snímok dlhší ako 70 ms (keď je karta viditeľná) sa zapíše aj s tým, čo sa
 * v hre práve dialo: miestnosť a pohľad, nové shadery (programy), nové textúry a geometrie, upratovanie pamäte
 * (GC) a značky z hry (výmena snímky na TV, načítaný model postavy, …). Raz za 2 minúty (a pri zatvorení
 * karty) sa súhrn pošle na server – admin ho vidí v My Snooker → Výkon.
 */
const marks = [];
/** Značka udalosti (napr. 'tv', 'model:ind3'); pri sekaní sa ukáže, čo sa stalo tesne pred ním. */
export function perfMark(name) {
	marks.push([performance.now(), name]);
	if (marks.length > 60) {
		marks.splice(0, 20);
	}
}

export function perfMonitor({ renderer, ctx, send, quality }) {
	const t0 = performance.now();
	let last = 0;
	let hiddenAt = 0;
	let frames = 0;
	let slow = 0; // snímky 34 – 70 ms (drobné trhanie)
	let sum = 0;
	let hitches = [];
	let total = 0;
	let prev = null;
	let heap = 0;
	let gpu = '';
	try {
		const gl = renderer.getContext();
		const ext = gl.getExtension('WEBGL_debug_renderer_info');
		gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).slice(0, 120);
	} catch (e) {
		gpu = '';
	}
	document.addEventListener('visibilitychange', () => {
		hiddenAt = performance.now();
	});
	const info = () => {
		const i = renderer.info;
		return { p: (i.programs && i.programs.length) || 0, t: i.memory.textures, g: i.memory.geometries };
	};
	const flush = (beacon) => {
		if (!frames || (!hitches.length && !beacon)) {
			return;
		}
		const pl = {
			q: quality,
			gpu,
			dpr: Math.round((window.devicePixelRatio || 1) * 100) / 100,
			scr: `${window.innerWidth}x${window.innerHeight}`,
			ua: navigator.userAgent.slice(0, 160),
			up: Math.round((performance.now() - t0) / 1000),
			fps: Math.round(frames / Math.max(0.001, sum / 1000)),
			n: frames,
			slow,
			total,
			h: hitches.slice(0, 40),
		};
		frames = 0;
		slow = 0;
		sum = 0;
		hitches = [];
		send(pl, beacon);
	};
	setInterval(() => flush(false), 120000);
	window.addEventListener('pagehide', () => flush(true));
	return {
		frame(now) {
			const dt = last ? now - last : 0;
			last = now;
			const cur = info();
			const mem = performance.memory ? performance.memory.usedJSHeapSize : 0;
			if (!dt || document.hidden || now - hiddenAt < 1500 || now - t0 < 15000) {
				prev = cur; // načítavanie hry a návrat na kartu sa nerátajú
				heap = mem;
				return;
			}
			frames++;
			sum += dt;
			if (dt > 34 && dt <= 70) {
				slow++;
			}
			if (dt > 70) {
				total++;
				const c = ctx();
				const m = marks.filter(([t]) => now - t < dt + 300).map(([, n]) => n);
				if (mem && heap - mem > 8e6) {
					m.push('gc ' + Math.round((heap - mem) / 1e6) + ' MB');
				}
				if (hitches.length < 60) {
					hitches.push({
						s: Math.round((now - t0) / 1000),
						ms: Math.round(dt),
						v: c,
						p: prev ? cur.p - prev.p : 0,
						tx: prev ? cur.t - prev.t : 0,
						g: prev ? cur.g - prev.g : 0,
						m: [...new Set(m)].slice(0, 8),
					});
				}
			}
			prev = cur;
			heap = mem;
		},
	};
}
