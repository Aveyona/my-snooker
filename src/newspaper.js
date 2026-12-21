/*
 * My Snooker: noviny na stolíku v herni. Titulka webu Hedlajner (články z config.news) nakreslená ako
 * otvorené noviny: hlavička, hlavný článok s obrázkom, ďalšie správy v stĺpcoch. Obrázky sa dokreslia,
 * keď sa načítajú (ak to prehliadač dovolí).
 */
import * as THREE from 'three';
import { _t } from './i18n.js';

const W = 2048;
const H = 1448;

function wrap(g, text, x, y, maxW, lh, maxLines) {
	const words = String(text || '').split(/\s+/);
	let line = '';
	let n = 0;
	for (let i = 0; i < words.length; i++) {
		const test = line ? line + ' ' + words[i] : words[i];
		if (g.measureText(test).width > maxW && line) {
			n++;
			if (n >= maxLines) {
				let cut = line;
				while (cut && g.measureText(cut + '…').width > maxW) {
					cut = cut.slice(0, -1);
				}
				g.fillText(cut + '…', x, y);
				return y + lh;
			}
			g.fillText(line, x, y);
			y += lh;
			line = words[i];
		} else {
			line = test;
		}
	}
	if (line) {
		g.fillText(line, x, y);
		y += lh;
	}
	return y;
}

export function buildNewspaper(news, site) {
	const c = document.createElement('canvas');
	c.width = W;
	c.height = H;
	const g = c.getContext('2d');
	const tex = new THREE.CanvasTexture(c);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.anisotropy = 8;
	const items = (news || []).slice(0, 9);
	const imgs = items.map(() => null);
	const ink = '#1d1a16';
	const serif = 'Georgia, "Times New Roman", serif';

	const photo = (i, x, y, w, h) => {
		const im = imgs[i];
		if (im) {
			// orezanie na pomer rámčeka
			const r = w / h;
			let sw = im.width;
			let sh = im.width / r;
			if (sh > im.height) {
				sh = im.height;
				sw = im.height * r;
			}
			g.save();
			g.filter = 'grayscale(0.25) sepia(0.15)';
			g.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, x, y, w, h);
			g.restore();
		} else {
			g.fillStyle = '#cfc6b3';
			g.fillRect(x, y, w, h);
			g.fillStyle = '#a69c87';
			g.font = `bold 40px ${serif}`;
			g.textAlign = 'center';
			g.fillText(site || 'HEDLAJNER', x + w / 2, y + h / 2 + 14);
			g.textAlign = 'left';
		}
	};

	const draw = () => {
		// papier
		g.fillStyle = '#f1ebdd';
		g.fillRect(0, 0, W, H);
		for (let i = 0; i < 2500; i++) {
			g.fillStyle = `rgba(120,100,70,${Math.random() * 0.05})`;
			g.fillRect(Math.random() * W, Math.random() * H, 3, 3);
		}
		// lom v strede (otvorené noviny)
		const grad = g.createLinearGradient(W / 2 - 30, 0, W / 2 + 30, 0);
		grad.addColorStop(0, 'rgba(0,0,0,0)');
		grad.addColorStop(0.5, 'rgba(0,0,0,0.12)');
		grad.addColorStop(1, 'rgba(0,0,0,0)');
		g.fillStyle = grad;
		g.fillRect(W / 2 - 30, 0, 60, H);
		// hlavička
		g.fillStyle = '#c0392b';
		g.fillRect(60, 46, 92, 92);
		g.fillStyle = '#fff';
		g.font = `bold 78px ${serif}`;
		g.fillText('H', 80, 120);
		g.fillStyle = ink;
		g.font = `bold 104px ${serif}`;
		g.fillText(site || 'HEDLAJNER', 172, 128);
		g.font = `italic 34px ${serif}`;
		g.fillStyle = '#5a5246';
		g.fillText(_t('Hlavné správy z domova a zo sveta'), 176, 172);
		const today = new Date();
		g.textAlign = 'right';
		g.font = `30px ${serif}`;
		g.fillText(`${today.getDate()}. ${today.getMonth() + 1}. ${today.getFullYear()}   hedlajner.sk`, W - 60, 128);
		g.textAlign = 'left';
		g.fillStyle = ink;
		g.fillRect(60, 196, W - 120, 5);
		g.fillRect(60, 207, W - 120, 1.5);
		if (!items.length) {
			g.font = `48px ${serif}`;
			g.fillText(_t('Správy sa nepodarilo načítať.'), 80, 320);
			tex.needsUpdate = true;
			return;
		}
		// hlavný článok (ľavá strana)
		const L = items[0];
		photo(0, 60, 240, 920, 520);
		g.fillStyle = '#c0392b';
		g.font = `bold 30px Arial, sans-serif`;
		g.fillText((L.c || '').toUpperCase(), 60, 808);
		g.fillStyle = ink;
		g.font = `bold 62px ${serif}`;
		let y = wrap(g, L.t, 60, 876, 920, 70, 3);
		g.font = `32px ${serif}`;
		g.fillStyle = '#3a342c';
		y = wrap(g, L.e, 60, y + 10, 920, 42, 6);
		g.font = `italic 26px ${serif}`;
		g.fillStyle = '#7a7060';
		g.fillText(L.d || '', 60, Math.min(H - 50, y + 14));
		// pravá strana: dva články s obrázkom, potom zoznam
		let ry = 240;
		for (let k = 1; k <= 2 && k < items.length; k++) {
			const it = items[k];
			photo(k, 1070, ry, 300, 200);
			g.fillStyle = '#c0392b';
			g.font = `bold 24px Arial, sans-serif`;
			g.fillText((it.c || '').toUpperCase(), 1395, ry + 26);
			g.fillStyle = ink;
			g.font = `bold 40px ${serif}`;
			const yy = wrap(g, it.t, 1395, ry + 74, 590, 46, 3);
			g.font = `26px ${serif}`;
			g.fillStyle = '#3a342c';
			wrap(g, it.e, 1395, yy + 4, 590, 32, Math.max(1, Math.floor((ry + 260 - yy) / 32)));
			ry += 300;
			g.fillStyle = 'rgba(29,26,22,0.4)';
			g.fillRect(1070, ry - 40, 915, 2);
		}
		// ďalšie správy v dvoch stĺpcoch
		g.fillStyle = ink;
		g.font = `bold 34px Arial, sans-serif`;
		g.fillText(_t('ĎALŠIE SPRÁVY'), 1070, ry + 8);
		g.fillRect(1070, ry + 22, 915, 3);
		const rest = items.slice(3);
		rest.forEach((it, i) => {
			const col = i % 2;
			const row = Math.floor(i / 2);
			const x = 1070 + col * 470;
			const yy = ry + 80 + row * 200;
			if (yy > H - 80) {
				return;
			}
			g.fillStyle = '#c0392b';
			g.font = `bold 22px Arial, sans-serif`;
			g.fillText((it.c || '').toUpperCase(), x, yy);
			g.fillStyle = ink;
			g.font = `bold 32px ${serif}`;
			wrap(g, it.t, x, yy + 42, 440, 38, 3);
			g.font = `italic 22px ${serif}`;
			g.fillStyle = '#7a7060';
			g.fillText(it.d || '', x, yy + 168);
		});
		tex.needsUpdate = true;
	};
	draw();
	// obrázky článkov (prvé tri); keď sa načítajú, noviny sa prekreslia
	items.slice(0, 3).forEach((it, i) => {
		if (!it.i) {
			return;
		}
		const im = new Image();
		im.crossOrigin = 'anonymous';
		im.onload = () => {
			imgs[i] = im;
			try {
				draw();
			} catch (e) {
				// obrázok z inej domény bez povolenia: noviny ostanú bez neho
				imgs[i] = null;
				draw();
			}
		};
		im.src = it.i;
	});
	return { texture: tex, items };
}

/**
 * Časopis vedľa novín: obálka so správami z RSS kanálov (My RSS). Hlavná správa veľkým písmom,
 * pod ňou zoznam ďalších správ so zdrojom. Obrázky z cudzích webov sa do 3D kresliť nedajú (bezpečnosť
 * prehliadača), preto má obálka farebné pozadie; fotky sú v čítaní na celú obrazovku.
 */
export function buildMagazine(rss, site) {
	const MW = 1024;
	const MH = 1400;
	const c = document.createElement('canvas');
	c.width = MW;
	c.height = MH;
	const g = c.getContext('2d');
	const tex = new THREE.CanvasTexture(c);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.anisotropy = 8;
	const items = (rss || []).slice(0, 12);
	const sans = 'Arial, Helvetica, sans-serif';
	// lesklá obálka
	const bg = g.createLinearGradient(0, 0, MW, MH);
	bg.addColorStop(0, '#0f2a4a');
	bg.addColorStop(1, '#1d5a7a');
	g.fillStyle = bg;
	g.fillRect(0, 0, MW, MH);
	g.fillStyle = 'rgba(255,255,255,0.06)';
	for (let i = 0; i < 14; i++) {
		g.beginPath();
		g.arc(Math.random() * MW, Math.random() * MH, 60 + Math.random() * 160, 0, Math.PI * 2);
		g.fill();
	}
	// hlavička časopisu
	g.fillStyle = '#ffffff';
	g.font = `900 120px ${sans}`;
	g.fillText(_t('SPRÁVY'), 50, 150);
	g.fillStyle = '#ffcf4a';
	g.font = `bold 44px ${sans}`;
	g.fillText('RSS', 560, 150);
	g.fillStyle = '#d6e6f5';
	g.font = `30px ${sans}`;
	g.fillText(site && site !== 'HEDLAJNER' ? _t('My Snooker  |  správy z médií') : _t('Hedlajner  |  správy z médií doma aj vo svete'), 54, 200);
	const today = new Date();
	g.textAlign = 'right';
	g.fillText(`${today.getDate()}. ${today.getMonth() + 1}. ${today.getFullYear()}`, MW - 50, 70);
	g.textAlign = 'left';
	g.fillStyle = '#ffcf4a';
	g.fillRect(50, 226, MW - 100, 6);
	if (!items.length) {
		g.fillStyle = '#fff';
		g.font = `44px ${sans}`;
		g.fillText(_t('Správy z RSS nie sú k dispozícii.'), 60, 330);
		tex.needsUpdate = true;
		return { texture: tex, items };
	}
	// hlavná správa
	const L = items[0];
	g.fillStyle = '#ffcf4a';
	g.font = `bold 30px ${sans}`;
	g.fillText(`${(L.c || '').toUpperCase()}  ${L.s || ''}`, 50, 300);
	g.fillStyle = '#ffffff';
	g.font = `bold 66px ${sans}`;
	let y = wrap(g, L.t, 50, 380, MW - 100, 74, 4);
	g.fillStyle = '#d6e6f5';
	g.font = `32px ${sans}`;
	y = wrap(g, L.e, 50, y + 6, MW - 100, 42, 3);
	// ďalšie správy
	y += 30;
	g.fillStyle = 'rgba(0,0,0,0.25)';
	g.fillRect(36, y - 10, MW - 72, MH - y - 40);
	y += 40;
	items.slice(1).forEach((it) => {
		if (y > MH - 90) {
			return;
		}
		g.fillStyle = '#ffcf4a';
		g.font = `bold 22px ${sans}`;
		g.fillText(`${it.s || ''}${it.n ? '  +' + it.n + _t(' médiá') : ''}`, 60, y);
		g.fillStyle = '#ffffff';
		g.font = `bold 32px ${sans}`;
		y = wrap(g, it.t, 60, y + 38, MW - 130, 38, 2) + 18;
	});
	tex.needsUpdate = true;
	return { texture: tex, items };
}

/**
 * 0.76.0: športové noviny so svetovým snookerom (údaje zo snooker.org cez server, ako televízor v herni).
 * Ležia navrchu na stolíku; prekreslia sa, keď prídu nové údaje (draw). Ružový papier ako športové denníky.
 */
export function buildSnookerPaper() {
	const SW = 1024;
	const SH = 1400;
	const c = document.createElement('canvas');
	c.width = SW;
	c.height = SH;
	const g = c.getContext('2d');
	const tex = new THREE.CanvasTexture(c);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.anisotropy = 8;
	const serif = 'Georgia, "Times New Roman", serif';
	const sans = 'Arial, Helvetica, sans-serif';
	const ink = '#231a18';
	const green = '#0d5a2c';
	let last = '';
	const hm = (t) => {
		const d = new Date(t * 1000);
		return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
	};
	const day = (t) => {
		const d = new Date(t * 1000);
		const n = new Date();
		const k = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
		const diff = Math.round((k(d) - k(n)) / 86400000);
		return diff === 0 ? _t('dnes') : diff === -1 ? _t('včera') : diff === 1 ? _t('zajtra') : `${d.getDate()}. ${d.getMonth() + 1}.`;
	};
	const cut = (t, w) => {
		t = String(t || '?');
		while (t.length > 2 && g.measureText(t).width > w) {
			t = t.slice(0, -2) + '…';
		}
		return t;
	};
	const draw = (w) => {
		const key = JSON.stringify(w || null);
		if (key === last) {
			return;
		}
		last = key;
		// papier
		g.fillStyle = '#f2d3cf';
		g.fillRect(0, 0, SW, SH);
		g.fillStyle = 'rgba(120,60,50,0.05)';
		for (let i = 0; i < 1600; i++) {
			g.fillRect(Math.random() * SW, Math.random() * SH, 2, 2);
		}
		// hlavička
		g.fillStyle = green;
		g.fillRect(0, 0, SW, 190);
		g.fillStyle = '#fff';
		g.font = `900 112px ${sans}`;
		g.fillText('SNOOKER', 44, 128);
		g.fillStyle = '#ffd34d';
		g.font = `italic bold 44px ${serif}`;
		g.fillText(_t('zo sveta'), 640, 126);
		const today = new Date();
		g.fillStyle = '#d8f0df';
		g.font = `26px ${sans}`;
		g.textAlign = 'right';
		g.fillText(`${today.getDate()}. ${today.getMonth() + 1}. ${today.getFullYear()}`, SW - 44, 50);
		g.textAlign = 'left';
		g.fillText(_t('Výsledky profesionálneho snookeru · údaje: snooker.org'), 46, 172);
		let y = 250;
		if (!w || !w.on) {
			g.fillStyle = ink;
			g.font = `bold 48px ${serif}`;
			g.fillText(_t('Údaje sa načítavajú…'), 50, 320);
			tex.needsUpdate = true;
			return;
		}
		if (w.event && w.event.name) {
			g.fillStyle = ink;
			g.font = `bold 62px ${serif}`;
			y = wrap(g, w.event.name, 46, y + 20, SW - 92, 68, 2);
			g.fillStyle = '#6b4a44';
			g.font = `italic 32px ${serif}`;
			g.fillText([w.event.city, w.event.land].filter(Boolean).join(', '), 48, y);
			y += 30;
		}
		const sec = (title, col, list, kind) => {
			if (!list || !list.length || y > SH - 160) {
				return;
			}
			y += 26;
			g.fillStyle = col;
			g.fillRect(44, y, SW - 88, 54);
			g.fillStyle = '#fff';
			g.font = `bold 34px ${sans}`;
			g.fillText(title, 62, y + 39);
			y += 100;
			list.slice(0, kind === 'res' ? 8 : 5).forEach((m) => {
				if (y > SH - 50) {
					return;
				}
				g.font = `${m.w === 1 ? 'bold ' : ''}34px ${serif}`;
				g.fillStyle = ink;
				g.textAlign = 'right';
				g.fillText(cut(m.p1, 360), 452, y);
				g.textAlign = 'left';
				g.font = `${m.w === 2 ? 'bold ' : ''}34px ${serif}`;
				g.fillText(cut(m.p2, 360), 572, y);
				g.textAlign = 'center';
				g.font = `bold 34px ${sans}`;
				g.fillStyle = kind === 'live' ? '#c0201c' : kind === 'next' ? green : ink;
				g.fillText(kind === 'next' ? (m.t ? hm(m.t) : '–') : `${m.s1}:${m.s2}`, 512, y);
				g.textAlign = 'right';
				g.font = `22px ${sans}`;
				g.fillStyle = '#7a5a54';
				const note = kind === 'live' ? (m.brk ? _t('prestávka') : '') : m.t ? day(m.t) : '';
				g.fillText(note, SW - 44, y);
				g.textAlign = 'left';
				g.fillStyle = 'rgba(35,26,24,0.15)';
				g.fillRect(44, y + 16, SW - 88, 2);
				y += 58;
			});
		};
		sec(_t('● NAŽIVO'), '#c0201c', w.live, 'live');
		sec(_t('Výsledky'), ink, w.res, 'res');
		sec(_t('Najbližšie zápasy'), green, w.next, 'next');
		if (!(w.live || []).length && !(w.res || []).length && !(w.next || []).length) {
			g.fillStyle = ink;
			g.font = `40px ${serif}`;
			g.fillText(_t('Dnes sa nehrá žiadny turnaj.'), 50, y + 60);
		}
		tex.needsUpdate = true;
	};
	draw(null);
	return { texture: tex, draw };
}
