/*
 * My Snooker: herňa okolo stola. Klasická snookerová miestnosť: drevené obloženie stien, tmavozelená tapeta,
 * lišty, tmavý strop s trámami, nástenné svietidlá, otvorené dvere do chodby a vybavenie: nástenka s nápovedou
 * (F1), stojan s tágami (F2), tabuľa na skóre, komoda, barový stolík so stoličkami, kreslá, obrazy a kvetina.
 */
import { ACH, TIERS } from './achievements.js';
import { leagueTimes } from './leagueTime.js';
import * as THREE from 'three';
import { _t, LANG } from './i18n.js';
import { boardTexture, BOARD_TEX, BOARD_BOXES } from './board.js';
import { lemonInGlass } from './lemon.js';
import { sansevieria, cactus } from './plants.js';
import { CUES, buildCueMesh } from './cues.js';
import { CHALKS } from './chalks.js';
import { perfMark } from './perf.js';
import { buildNewspaper, buildMagazine, buildSnookerPaper } from './newspaper.js';

export const ROOM = {
	x: 5, // polovica dĺžky miestnosti (10 m)
	z: 3.75, // polovica šírky (7,5 m)
	floor: -0.815, // podlaha (súkno je vo výške 0, stôl v turnajovej výške)
	ceil: -0.815 + 3, // strop 3 m nad podlahou
};
/** Obmedzenia podľa miesta (nastavuje main.js pri zmene miesta): užšia šírka a pevné prekážky {x0,x1,z0,z1,y}. */
export const ROOM_EXTRA = { z: 0, solids: [] };
export const PANEL_H = 1.0; // výška dreveného obloženia

/** Obloženie: tmavé drevo s rámovanými výplňami (jedna textúra = 1,2 m šírky steny). */
function panelTexture() {
	const W = 512;
	const H = 426; // pomer 1,2 : 1
	const c = document.createElement('canvas');
	c.width = W;
	c.height = H;
	const g = c.getContext('2d');
	g.fillStyle = '#4e2914';
	g.fillRect(0, 0, W, H);
	// letokruhy
	for (let i = 0; i < 120; i++) {
		g.strokeStyle = `rgba(${20 + Math.random() * 30},${8 + Math.random() * 10},2,${0.12 + Math.random() * 0.2})`;
		g.lineWidth = 0.6 + Math.random() * 1.4;
		g.beginPath();
		const x0 = Math.random() * W;
		g.moveTo(x0, 0);
		for (let y = 0; y <= H; y += 30) {
			g.lineTo(x0 + Math.sin(y / 50 + i) * 4, y);
		}
		g.stroke();
	}
	// dve výplne s rámom (tieň a svetlá hrana)
	for (const px of [0, W / 2]) {
		const x = px + 26;
		const y = 40;
		const w = W / 2 - 52;
		const h = H - 80;
		g.fillStyle = 'rgba(0,0,0,0.25)';
		g.fillRect(x, y, w, h);
		g.strokeStyle = 'rgba(0,0,0,0.55)';
		g.lineWidth = 6;
		g.strokeRect(x, y, w, h);
		g.strokeStyle = 'rgba(255,190,120,0.18)';
		g.lineWidth = 2;
		g.strokeRect(x + 5, y + 5, w - 10, h - 10);
	}
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	t.wrapS = THREE.RepeatWrapping;
	return t;
}

/** Tapeta: tmavozelená s jemným vzorom (jedna textúra = 0,6 x 0,6 m). */
function wallpaperTexture() {
	const S = 256;
	const c = document.createElement('canvas');
	c.width = c.height = S;
	const g = c.getContext('2d');
	g.fillStyle = '#1a4a32';
	g.fillRect(0, 0, S, S);
	// jemné zvislé pruhy
	for (let x = 0; x < S; x += 32) {
		g.fillStyle = 'rgba(255,255,255,0.025)';
		g.fillRect(x, 0, 14, S);
	}
	// vzor: kosoštvorce s ornamentom
	const motif = (cx, cy) => {
		g.save();
		g.translate(cx, cy);
		g.fillStyle = 'rgba(190,170,110,0.16)';
		g.beginPath();
		g.moveTo(0, -38);
		g.quadraticCurveTo(14, -10, 0, 0);
		g.quadraticCurveTo(-14, -10, 0, -38);
		g.moveTo(0, 38);
		g.quadraticCurveTo(14, 10, 0, 0);
		g.quadraticCurveTo(-14, 10, 0, 38);
		g.moveTo(-30, 0);
		g.quadraticCurveTo(-8, 10, 0, 0);
		g.quadraticCurveTo(-8, -10, -30, 0);
		g.moveTo(30, 0);
		g.quadraticCurveTo(8, 10, 0, 0);
		g.quadraticCurveTo(8, -10, 30, 0);
		g.fill();
		g.beginPath();
		g.arc(0, 0, 5, 0, Math.PI * 2);
		g.fill();
		g.restore();
	};
	motif(S / 2, S / 2);
	for (const [x, y] of [[0, 0], [S, 0], [0, S], [S, S]]) {
		motif(x, y);
	}
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	return t;
}

/** Obraz zatmenia: kind 'sun' = úplné zatmenie Slnka nad krajinou, 'moon' = červený Mesiac pri zatmení. */
function eclipseTexture(kind) {
	const c = document.createElement('canvas');
	c.width = 512;
	c.height = 370;
	const g = c.getContext('2d');
	const sun = kind === 'sun';
	const sky = g.createLinearGradient(0, 0, 0, 300);
	sky.addColorStop(0, sun ? '#0b1026' : '#05070f');
	sky.addColorStop(1, sun ? '#3a3f63' : '#1b1a33');
	g.fillStyle = sky;
	g.fillRect(0, 0, 512, 370);
	// hviezdy
	for (let i = 0; i < (sun ? 40 : 140); i++) {
		g.fillStyle = `rgba(255,255,255,${0.3 + Math.random() * 0.6})`;
		g.fillRect(Math.random() * 512, Math.random() * 230, 1.6, 1.6);
	}
	const cx = sun ? 300 : 210;
	const cy = 110;
	if (sun) {
		// koróna okolo tmavého Mesiaca a diamantový prsteň
		const cor = g.createRadialGradient(cx, cy, 36, cx, cy, 120);
		cor.addColorStop(0, 'rgba(255,250,235,0.95)');
		cor.addColorStop(0.25, 'rgba(255,236,190,0.45)');
		cor.addColorStop(1, 'rgba(255,220,160,0)');
		g.fillStyle = cor;
		g.beginPath();
		g.arc(cx, cy, 120, 0, Math.PI * 2);
		g.fill();
		g.strokeStyle = 'rgba(255,245,220,0.35)';
		for (let i = 0; i < 26; i++) {
			const a = (i / 26) * Math.PI * 2;
			const l = 60 + Math.random() * 55;
			g.lineWidth = 1 + Math.random() * 2;
			g.beginPath();
			g.moveTo(cx + Math.cos(a) * 38, cy + Math.sin(a) * 38);
			g.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l);
			g.stroke();
		}
		g.fillStyle = '#05060a';
		g.beginPath();
		g.arc(cx, cy, 37, 0, Math.PI * 2);
		g.fill();
		const ring = g.createRadialGradient(cx + 28, cy - 24, 0, cx + 28, cy - 24, 16);
		ring.addColorStop(0, 'rgba(255,255,255,1)');
		ring.addColorStop(1, 'rgba(255,255,255,0)');
		g.fillStyle = ring;
		g.beginPath();
		g.arc(cx + 28, cy - 24, 16, 0, Math.PI * 2);
		g.fill();
	} else {
		// krvavý Mesiac (úplné zatmenie), tmavšia strana a jemný svetlejší okraj
		const mg = g.createRadialGradient(cx - 12, cy - 12, 4, cx, cy, 46);
		mg.addColorStop(0, '#d0603a');
		mg.addColorStop(0.7, '#8e2e1c');
		mg.addColorStop(1, '#4a140c');
		g.fillStyle = mg;
		g.beginPath();
		g.arc(cx, cy, 46, 0, Math.PI * 2);
		g.fill();
		g.fillStyle = 'rgba(60,15,10,0.35)';
		for (const [x, y, r] of [[-14, -8, 10], [12, 10, 8], [4, -18, 6], [-6, 16, 7]]) {
			g.beginPath();
			g.arc(cx + x, cy + y, r, 0, Math.PI * 2);
			g.fill();
		}
		const glow = g.createRadialGradient(cx, cy, 46, cx, cy, 80);
		glow.addColorStop(0, 'rgba(200,80,50,0.35)');
		glow.addColorStop(1, 'rgba(200,80,50,0)');
		g.fillStyle = glow;
		g.beginPath();
		g.arc(cx, cy, 80, 0, Math.PI * 2);
		g.fill();
	}
	// tmavá krajina s kopcami a jazerom
	for (const [y, col, amp] of [[235, sun ? '#20253b' : '#151525', 30], [270, sun ? '#141829' : '#0d0d18', 22]]) {
		g.fillStyle = col;
		g.beginPath();
		g.moveTo(0, 370);
		for (let x = 0; x <= 512; x += 16) {
			g.lineTo(x, y - Math.sin(x / 80 + (sun ? 1 : 3)) * amp - Math.sin(x / 23) * 5);
		}
		g.lineTo(512, 370);
		g.fill();
	}
	g.fillStyle = sun ? '#262c48' : '#1a1830';
	g.fillRect(0, 305, 512, 65);
	// odraz na hladine
	g.fillStyle = sun ? 'rgba(255,240,210,0.25)' : 'rgba(210,90,60,0.3)';
	for (let i = 0; i < 9; i++) {
		g.fillRect(cx - 30 + Math.random() * 60 - i * 2, 312 + i * 6, 30 + Math.random() * 30, 2);
	}
	for (let i = 0; i < 1200; i++) {
		g.fillStyle = `rgba(${Math.random() * 255},${Math.random() * 255},${Math.random() * 255},0.025)`;
		g.fillRect(Math.random() * 512, Math.random() * 370, 6, 2);
	}
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}

/** Obraz do rámu: vymyslená krajina (kopce, jazero, nebo). */
function paintingTexture(seed) {
	const c = document.createElement('canvas');
	c.width = 512;
	c.height = 370;
	const g = c.getContext('2d');
	const sky = g.createLinearGradient(0, 0, 0, 220);
	const palettes = [
		['#f3c98b', '#d9825b', '#4a6a4d', '#2c4a3a', '#7aa6b8'],
		['#9fc3d8', '#e8d3a8', '#5d7b4f', '#33502f', '#6d93a8'],
	];
	const pal = palettes[seed % palettes.length];
	sky.addColorStop(0, pal[0]);
	sky.addColorStop(1, pal[1]);
	g.fillStyle = sky;
	g.fillRect(0, 0, 512, 370);
	g.fillStyle = 'rgba(255,240,200,0.8)';
	g.beginPath();
	g.arc(150 + seed * 180, 90, 34, 0, Math.PI * 2);
	g.fill();
	for (const [y, col, amp] of [[200, pal[2], 40], [250, pal[3], 30]]) {
		g.fillStyle = col;
		g.beginPath();
		g.moveTo(0, 370);
		for (let x = 0; x <= 512; x += 16) {
			g.lineTo(x, y - Math.sin(x / (70 + seed * 20) + seed) * amp - Math.sin(x / 23) * 6);
		}
		g.lineTo(512, 370);
		g.fill();
	}
	g.fillStyle = pal[4];
	g.fillRect(0, 300, 512, 70);
	g.fillStyle = 'rgba(255,255,255,0.25)';
	for (let i = 0; i < 12; i++) {
		g.fillRect(Math.random() * 512, 305 + Math.random() * 60, 40 + Math.random() * 60, 2);
	}
	// ťahy štetca
	for (let i = 0; i < 1500; i++) {
		g.fillStyle = `rgba(${Math.random() * 255},${Math.random() * 255},${Math.random() * 255},0.03)`;
		g.fillRect(Math.random() * 512, Math.random() * 370, 6, 2);
	}
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}

/** Malý štítok s textom (pod tágami na stojane). */
function labelTexture(text, sub) {
	const c = document.createElement('canvas');
	c.width = 256;
	c.height = 96;
	const g = c.getContext('2d');
	g.fillStyle = '#c9a24a';
	g.fillRect(0, 0, 256, 96);
	g.strokeStyle = '#7a5a1c';
	g.lineWidth = 6;
	g.strokeRect(3, 3, 250, 90);
	g.fillStyle = '#1b1206';
	g.textAlign = 'center';
	g.font = 'bold 30px Georgia, serif';
	g.fillText(text, 128, 42);
	g.font = '22px Arial, sans-serif';
	g.fillText(sub, 128, 76);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}

/**
 * Postaví herňu. Vráti miesta pre kameru (nástenka, stojan s tágami) a funkciu na zvýraznenie vybraného tága.
 * Strop je vo vrstve 2 (pohľad zhora ho nekreslí).
 */
export function buildRoomShell(scene, quality, opts = {}) {
	const high = quality !== 'low';
	const { x: RX, z: RZ, floor: FY, ceil: CY } = ROOM;
	const H = CY - FY;
	const panelTex = panelTexture();
	const paperTex = wallpaperTexture();
	const woodMat = new THREE.MeshStandardMaterial({ color: 0x4a2612, roughness: 0.45, metalness: 0.05 });
	const darkWood = new THREE.MeshStandardMaterial({ color: 0x2e170a, roughness: 0.4, metalness: 0.05 });
	const brassMat = new THREE.MeshStandardMaterial({ color: 0xb08a3c, metalness: 0.85, roughness: 0.35 });
	const leather = new THREE.MeshStandardMaterial({ color: 0x5a1a12, roughness: 0.55, metalness: 0.05 });
	const add = (geo, mat, x, y, z, parent = scene) => {
		const m = new THREE.Mesh(geo, mat);
		m.position.set(x, y, z);
		m.castShadow = high;
		m.receiveShadow = true;
		parent.add(m);
		return m;
	};

	// Dvere na kratšej stene (x = +RX), otvorené do herne; F6 ich otvorí alebo zatvorí
	const DOOR = { at: 1.9, w: 1.0, h: 2.15 };
	let doorHinge = null;
	let doorLeaf = null; // krídlo dverí herne (klik naň otvorí alebo zatvorí dvere)
	const DOOR_OPEN = THREE.MathUtils.degToRad(72);
	const signs = {}; // svietiace cedule v chodbe (Kancelária, Obývačka): klik = prechod do miestnosti
	const doorState = { open: false, angle: 0 }; // po načítaní zatvorené: partia je súkromná, kým hráč neotvorí dvere (F6)

	// Steny: [stred x, stred z, otočenie, dĺžka, dvere]
	const walls = [
		[0, -RZ, 0, 2 * RX, null],
		[0, RZ, Math.PI, 2 * RX, null],
		[-RX, 0, Math.PI / 2, 2 * RZ, null],
		[RX, 0, -Math.PI / 2, 2 * RZ, DOOR],
	];
	for (const [cx, cz, rot, len, door] of walls) {
		const wall = new THREE.Group();
		wall.position.set(cx, FY, cz);
		wall.rotation.y = rot;
		// úseky steny vedľa dverí (alebo celá stena)
		const spans = door ? [[-len / 2, door.at - door.w / 2], [door.at + door.w / 2, len / 2]] : [[-len / 2, len / 2]];
		for (const [x0, x1] of spans) {
			const w = x1 - x0;
			const mid = (x0 + x1) / 2;
			const pt = paperTex.clone();
			pt.needsUpdate = true;
			pt.repeat.set(w / 0.6, (H - PANEL_H) / 0.6);
			pt.offset.set(x0 / 0.6, 0);
			const paper = new THREE.Mesh(new THREE.PlaneGeometry(w, H - PANEL_H), new THREE.MeshStandardMaterial({ map: pt, roughness: 0.9 }));
			paper.position.set(mid, PANEL_H + (H - PANEL_H) / 2, 0);
			paper.receiveShadow = true;
			wall.add(paper);
			const tt = panelTex.clone();
			tt.needsUpdate = true;
			tt.repeat.set(w / 1.2, 1);
			const panel = new THREE.Mesh(new THREE.BoxGeometry(w, PANEL_H, 0.03), new THREE.MeshStandardMaterial({ map: tt, roughness: 0.5 }));
			panel.position.set(mid, PANEL_H / 2, 0.015);
			panel.receiveShadow = true;
			wall.add(panel);
			for (const [y, h, d] of [[0.06, 0.12, 0.045], [PANEL_H, 0.05, 0.06]]) {
				const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), woodMat);
				m.position.set(mid, y, d / 2);
				wall.add(m);
			}
		}
		// lišta pod stropom cez celú stenu
		const crown = new THREE.Mesh(new THREE.BoxGeometry(len, 0.18, 0.08), woodMat);
		crown.position.set(0, H - 0.09, 0.04);
		wall.add(crown);
		if (door) {
			// nadpražie (stena nad dverami)
			const top = H - door.h;
			const pt = paperTex.clone();
			pt.needsUpdate = true;
			pt.repeat.set(door.w / 0.6, top / 0.6);
			const over = new THREE.Mesh(new THREE.PlaneGeometry(door.w, top), new THREE.MeshStandardMaterial({ map: pt, roughness: 0.9 }));
			over.position.set(door.at, door.h + top / 2, 0);
			wall.add(over);
			// zárubňa
			const jambs = [
				[door.at - door.w / 2 - 0.04, door.h / 2, 0.08, door.h + 0.08],
				[door.at + door.w / 2 + 0.04, door.h / 2, 0.08, door.h + 0.08],
				[door.at, door.h + 0.04, door.w + 0.16, 0.08],
			];
			for (const [x, y, w, h] of jambs) {
				add(new THREE.BoxGeometry(w, h, 0.1), darkWood, x, y, 0.03, wall);
			}
			// ostenie (hrúbka steny v otvore)
			for (const sx of [-1, 1]) {
				add(new THREE.BoxGeometry(0.02, door.h, 0.2), darkWood, door.at + (sx * door.w) / 2, door.h / 2, -0.1, wall);
			}
			add(new THREE.BoxGeometry(door.w, 0.02, 0.2), darkWood, door.at, door.h, -0.1, wall);
			// krídlo dverí otvorené do herne (pánt pri vzdialenejšej strane otvoru)
			const hinge = new THREE.Group();
			hinge.position.set(door.at + door.w / 2 - 0.02, 0, 0.02);
			hinge.rotation.y = THREE.MathUtils.degToRad(72);
			wall.add(hinge);
			doorHinge = hinge;
			const leafMat = new THREE.MeshStandardMaterial({ color: 0x5a2f16, roughness: 0.45 });
			doorLeaf = add(new THREE.BoxGeometry(door.w - 0.04, door.h - 0.02, 0.045), leafMat, -(door.w - 0.04) / 2, door.h / 2, 0, hinge);
			// výplne na krídle
			for (const y of [0.55, 1.5]) {
				for (const side of [-1, 1]) {
					add(new THREE.BoxGeometry(door.w - 0.26, 0.7, 0.012), darkWood, -(door.w - 0.04) / 2, y, side * 0.026, hinge);
				}
			}
			const knob = add(new THREE.SphereGeometry(0.03, 16, 12), brassMat, -(door.w - 0.04) + 0.08, 1.0, 0.05, hinge);
			knob.castShadow = false;
			// chodba za dverami (tlmené svetlo)
			const corr = new THREE.Group();
			corr.position.set(door.at, 0, -1.2);
			wall.add(corr);
			const corrMat = new THREE.MeshStandardMaterial({ color: 0x6b5a45, roughness: 0.9, side: THREE.BackSide });
			add(new THREE.BoxGeometry(2.4, 2.6, 2.2), corrMat, 0, 1.3, -0.05, corr);
			const corrFloor = add(new THREE.PlaneGeometry(2.4, 2.2), new THREE.MeshStandardMaterial({ color: 0x3b2a1c, roughness: 0.8 }), 0, 0.005, -0.05, corr);
			corrFloor.rotation.x = -Math.PI / 2;
			const corrLight = new THREE.PointLight(0xffd8a0, high ? 0.9 : 0.6, 4, 1.6); // tlmené (Robo 7. 11.: nesmie biť do očí)
			corrLight.position.set(0, 2.2, -0.4);
			corr.add(corrLight);
			// jemne podsvietené cedule zavesené v chodbe hneď za dverami, vidno ich cez otvorené dvere aj zboku (Ctrl a klik = prechod do miestnosti)
			const sign = (id, text, y) => {
				const x = -0.14;
				const c = document.createElement('canvas');
				c.width = 512;
				c.height = 160;
				const g = c.getContext('2d');
				g.fillStyle = '#0d1b14';
				g.fillRect(0, 0, 512, 160);
				g.strokeStyle = '#d8b46a';
				g.lineWidth = 8;
				g.strokeRect(8, 8, 496, 144);
				g.fillStyle = '#ffe9b0';
				g.font = 'bold 62px Georgia, serif';
				g.textAlign = 'center';
				g.textBaseline = 'middle';
				g.fillText(text, 256, 84);
				const t = new THREE.CanvasTexture(c);
				t.colorSpace = THREE.SRGBColorSpace;
				const mat = new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.5, roughness: 0.5 });
				const m = add(new THREE.BoxGeometry(0.44, 0.14, 0.02), mat, x, y, 1.2 - 0.4, corr); // corr stojí 1,2 m za stenou: 0,4 m za dverami
				for (const sx of [-0.18, 0.18]) {
					const ch = add(new THREE.CylinderGeometry(0.003, 0.003, 2.25 - y, 6), new THREE.MeshStandardMaterial({ color: 0xb08a3c, metalness: 0.85, roughness: 0.35 }), x + sx, (2.25 + y) / 2 + 0.07, 1.2 - 0.4, corr);
					ch.castShadow = false;
				}
				m.castShadow = false;
				const glow = new THREE.PointLight(0xffd9a0, high ? 0.12 : 0.08, 0.6, 2);
				glow.position.set(x, y, 1.2 - 0.2);
				corr.add(glow);
				signs[id] = { mesh: m, mat, glow };
			};
			sign('office', _t('Kancelária'), 1.86);
			sign('living', _t('Obývačka'), 1.66);
			const bulb = add(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: 0xb8a888 }), 0, 2.45, -0.4, corr);
			bulb.castShadow = false;
		}
		scene.add(wall);
	}

	// Strop s trámami
	const ceilMat = new THREE.MeshStandardMaterial({ color: 0x1d130c, roughness: 0.9 });
	const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(2 * RX, 2 * RZ), ceilMat);
	ceiling.rotation.x = Math.PI / 2;
	ceiling.position.y = CY;
	ceiling.layers.set(2);
	scene.add(ceiling);
	const beamMat = new THREE.MeshStandardMaterial({ color: 0x3a1f0f, roughness: 0.6 });
	for (let bx = -RX + 1.25; bx < RX - 0.1; bx += 1.25) {
		const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 2 * RZ), beamMat);
		beam.position.set(bx, CY - 0.09, 0);
		beam.layers.set(2);
		scene.add(beam);
	}

	// Nástenné svietidlá
	const shadeMat = new THREE.MeshStandardMaterial({ color: 0xffe2b0, emissive: 0xffc070, emissiveIntensity: 1.2, roughness: 0.6 });
	const SY = FY + 2.35;
	const sconces = [
		[-2.6, -RZ, 0],
		[2.6, -RZ, 0],
		[-2.8, RZ, Math.PI],
		[2.8, RZ, Math.PI],
		[-RX, 0, Math.PI / 2],
		// 0.32.4: svietidlo nad mixpultom (RX, -1,5) nahradila obrazovka s reklamou
	];
	const ambient = new THREE.AmbientLight(0xffe6c8, high ? 0.22 : 0.4);
	scene.add(ambient);
	const sconceLights = [];
	for (const [sx, sz, rot] of sconces) {
		const g = new THREE.Group();
		g.position.set(sx, SY, sz);
		g.rotation.y = rot;
		const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 20), brassMat);
		plate.rotation.x = Math.PI / 2;
		plate.position.z = 0.01;
		g.add(plate);
		const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.14, 8), brassMat);
		arm.rotation.x = Math.PI / 2;
		arm.position.z = 0.08;
		g.add(arm);
		const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.085, 0.13, 24, 1, true), shadeMat);
		shade.position.set(0, 0.05, 0.16);
		g.add(shade);
		scene.add(g);
		if (high) {
			const light = new THREE.PointLight(0xffb866, 5, 4.5, 1.5);
			light.position.set(sx + Math.sin(rot) * 0.3, SY + 0.05, sz + Math.cos(rot) * 0.3);
			scene.add(light);
			sconceLights.push(light);
		}
	}

	// Vypínač nástenných svietidiel na stene vľavo od dverí (klik s Ctrl): zhasne lampy, svieti len nad stolom
	const SW = { x: RX - 0.012, y: FY + 1.45, z: DOOR.at - DOOR.w / 2 - 0.28 };
	const swGroup = new THREE.Group();
	swGroup.position.set(SW.x, SW.y, SW.z);
	swGroup.rotation.y = -Math.PI / 2; // predok do herne (-x)
	const ivory = new THREE.MeshStandardMaterial({ color: 0xefe8d8, roughness: 0.4 });
	swGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.12, 0.012), ivory));
	const rocker = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.06, 0.016), ivory);
	rocker.position.z = 0.01;
	swGroup.add(rocker);
	scene.add(swGroup);
	const ambientOn = ambient.intensity;
	const setWallLamps = (on) => {
		for (const l of sconceLights) {
			l.visible = on;
		}
		shadeMat.emissiveIntensity = on ? 1.2 : 0.04;
		ambient.intensity = on ? ambientOn : ambientOn * 0.35; // zhasnuté: svieti len nad stolom
		rocker.rotation.x = on ? -0.25 : 0.25; // kolíska vypínača hore alebo dole
	};
	setWallLamps(true);

	// Nástenka s nápovedou (F1) na zadnej stene vľavo
	const BOARD = { x: -3.05, y: FY + 1.62, w: 2.6, h: 1.15 }; // väčšia nástenka (pod nástennou lampou, vedľa poličky s pohármi)
	const boardMesh = add(new THREE.PlaneGeometry(BOARD.w, BOARD.h), new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.85 }), BOARD.x, BOARD.y, -RZ + 0.045);
	boardMesh.castShadow = false;
	for (const [x, y, w, h] of [
		[BOARD.x, BOARD.y + BOARD.h / 2 + 0.03, BOARD.w + 0.12, 0.06],
		[BOARD.x, BOARD.y - BOARD.h / 2 - 0.03, BOARD.w + 0.12, 0.06],
		[BOARD.x - BOARD.w / 2 - 0.03, BOARD.y, 0.06, BOARD.h],
		[BOARD.x + BOARD.w / 2 + 0.03, BOARD.y, 0.06, BOARD.h],
	]) {
		add(new THREE.BoxGeometry(w, h, 0.06), darkWood, x, y, -RZ + 0.04);
	}
	add(new THREE.BoxGeometry(BOARD.w, BOARD.h, 0.02), darkWood, BOARD.x, BOARD.y, -RZ + 0.02);

	// Stojan s tágami (F2) na zadnej stene vpravo
	const RACK = { x: 2.6, base: FY };
	const spacing = 0.21;
	const rackW = CUES.length * spacing + 0.2;
	add(new THREE.BoxGeometry(rackW, 1.85, 0.03), darkWood, RACK.x, FY + 0.15 + 0.925, -RZ + 0.05);
	add(new THREE.BoxGeometry(rackW + 0.05, 0.06, 0.16), woodMat, RACK.x, FY + 0.12, -RZ + 0.11); // spodná lišta s miskami
	add(new THREE.BoxGeometry(rackW + 0.05, 0.05, 0.12), woodMat, RACK.x, FY + 1.35, -RZ + 0.1); // horný držiak
	// polička na kriedy nad tágami (pri hornom okraji stojana): doska, konzoly a kriedy (každá vlastnej farby)
	const chalkObjs = [];
	const CHALK_Y = FY + 1.86;
	{
		const SY = FY + 1.86;
		add(new THREE.BoxGeometry(rackW + 0.05, 0.025, 0.12), woodMat, RACK.x, SY, -RZ + 0.125);
		for (const sx of [-1, 1]) {
			add(new THREE.BoxGeometry(0.02, 0.07, 0.1), woodMat, RACK.x + sx * (rackW / 2 - 0.03), SY - 0.045, -RZ + 0.115); // konzola
		}
		const n = CHALKS.length;
		for (let i = 0; i < n; i++) {
			const ch = CHALKS[i];
			const x = RACK.x - rackW / 2 + 0.12 + (i * (rackW - 0.24)) / (n - 1);
			const c = new THREE.Group();
			const cube = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.018, 0.025), new THREE.MeshStandardMaterial({ color: ch.wrap, roughness: 0.8 })); // papierový obal
			cube.position.y = 0.009;
			const top = new THREE.Mesh(new THREE.BoxGeometry(0.0255, 0.008, 0.0255), new THREE.MeshStandardMaterial({ color: ch.color, roughness: 0.95 })); // krieda hore
			top.position.y = 0.021;
			c.add(cube, top);
			c.position.set(x + Math.sin(i * 2.3) * 0.01, SY + 0.0125, -RZ + 0.165 + Math.cos(i * 1.7) * 0.008);
			c.rotation.y = Math.sin(i * 3.1) * 0.5;
			c.userData.base = c.position.clone();
			chalkObjs.push(c);
			scene.add(c);
		}
	}
	const rackLed = {}; // LED podsvietenie stojana: pásik, žiara, svetlo
	// 0.31.0: LED pásik na spodnej lište pri zadnej stene stojana, svieti nahor (návrh B): teplá biela, jemná žiara
	// na zadnej doske (aditívny prechod)
	{
		const ledMat = new THREE.MeshBasicMaterial({ color: 0xfff1d6 });
		rackLed.mat = ledMat;
		const led = new THREE.Mesh(new THREE.BoxGeometry(rackW - 0.04, 0.006, 0.012), ledMat);
		led.position.set(RACK.x, FY + 0.153, -RZ + 0.075);
		scene.add(led);
		const c = document.createElement('canvas');
		c.width = 8;
		c.height = 128;
		const g = c.getContext('2d');
		const gr = g.createLinearGradient(0, 128, 0, 0);
		// biely prechod, farbu dáva materiál (farba podsvietenia sa dá zmeniť pri stojane, 0.31.1)
		gr.addColorStop(0, 'rgba(255,255,255,0.4)');
		gr.addColorStop(0.12, 'rgba(255,255,255,0.22)');
		gr.addColorStop(0.45, 'rgba(255,255,255,0.07)');
		gr.addColorStop(1, 'rgba(255,255,255,0)');
		g.fillStyle = gr;
		g.fillRect(0, 0, 8, 128);
		const tex = new THREE.CanvasTexture(c);
		tex.colorSpace = THREE.SRGBColorSpace;
		const glowH = 1.0;
		const wash = new THREE.Mesh(
			new THREE.PlaneGeometry(rackW - 0.02, glowH),
			new THREE.MeshBasicMaterial({ map: tex, color: 0xffd6a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
		);
		rackLed.wash = wash;
		rackLed.led = led;
		wash.position.set(RACK.x, FY + 0.155 + glowH / 2, -RZ + 0.0665);
		wash.renderOrder = 2;
		scene.add(wash);
		// 0.31.2: bez bodového svetla (robilo svetlú škvrnu na doske a na podlahe), stačí pásik a žiara
	}
	const rackCues = [];
	CUES.forEach((spec, i) => {
		const x = RACK.x + (i - (CUES.length - 1) / 2) * spacing;
		const g = new THREE.Group();
		g.position.set(x, FY + 0.16 + spec.len, -RZ + 0.12);
		g.rotation.x = Math.PI; // špička hore, rukoväť v miske
		g.add(buildCueMesh(spec, high));
		scene.add(g);
		const label = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.068), new THREE.MeshStandardMaterial({ map: labelTexture(String(i + 1), spec.category), roughness: 0.4, metalness: 0.3 }));
		label.position.set(x, FY + 0.3, -RZ + 0.07);
		scene.add(label);
		rackCues.push({ group: g, baseZ: -RZ + 0.12, spec, label });
	});
	const glow = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.06, 32), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9 }));
	glow.rotation.x = -Math.PI / 2;
	scene.add(glow);
	/** Stojan má vždy 10 miest: na mieste šablóny môže byť vlastné tágo hráča (rovnaká pozícia, jeho farby). */
	const setRackSpecs = (specs) => {
		specs.forEach((spec, i) => {
			const rc = rackCues[i];
			if (!rc || rc.spec === spec || (rc.spec.id === spec.id && JSON.stringify(rc.spec.colors) === JSON.stringify(spec.colors) && rc.spec.len === spec.len && rc.spec.tipColor === spec.tipColor)) {
				if (rc) {
					rc.spec = spec;
				}
				return;
			}
			rc.group.clear();
			rc.group.position.y = FY + 0.16 + spec.len;
			rc.group.add(buildCueMesh(spec, high));
			rc.spec = spec;
		});
	};
	let rackHidden = false; // na štadióne (liga) je stojan herne skrytý
	let rackView = false; // F2: pozerám tágá, vybraté tágo je na stojane (vysunuté dopredu)
	let lastSel = [null, null];
	const selectCue = (id, base) => {
		lastSel = [id, base];
		const hit = rackCues.some((rc) => rc.spec.id === id) ? id : null; // vlastné tágo mimo stojana: stojan ostane plný
		glow.visible = !!hit && !rackHidden && rackView; // krúžok pod vybratým tágom len v pohľade F2
		for (const rc of rackCues) {
			const on = rc.spec.id === hit;
			rc.group.position.z = rc.baseZ + (on && rackView ? 0.12 : 0);
			rc.group.visible = !rackHidden && (!on || rackView); // pri hre je tágo v ruke, na stojane len v pohľade F2
			if (on) {
				glow.position.set(rc.group.position.x, FY + 0.005, rc.group.position.z);
			}
		}
	};

	// Polica s pohármi pre troch najlepších hráčov (o najlepšie skóre) a vedľa tabuľka 4. až 10. miesta
	const SHELF = { x: -0.78, y: FY + 1.42, w: 1.5 };
	add(new THREE.BoxGeometry(SHELF.w, 0.04, 0.26), darkWood, SHELF.x, SHELF.y, -RZ + 0.13);
	for (const sx of [-1, 1]) {
		const br = add(new THREE.BoxGeometry(0.03, 0.16, 0.2), darkWood, SHELF.x + sx * (SHELF.w / 2 - 0.03), SHELF.y - 0.1, -RZ + 0.11);
		br.castShadow = false;
	}
	// tabuľka nad policou
	const signTex = (() => {
		const c = document.createElement('canvas');
		c.width = 1024;
		c.height = 128;
		const g = c.getContext('2d');
		g.fillStyle = '#123524';
		g.fillRect(0, 0, 1024, 128);
		g.strokeStyle = '#c9a24a';
		g.lineWidth = 6;
		g.strokeRect(8, 8, 1008, 112);
		g.fillStyle = '#f2d48a';
		g.font = 'bold 60px Georgia, serif';
		g.textAlign = 'center';
		g.textBaseline = 'middle';
		g.fillText(_t('NAJLEPŠÍ HRÁČI'), 512, 68);
		const t = new THREE.CanvasTexture(c);
		t.colorSpace = THREE.SRGBColorSpace;
		return t;
	})();
	add(new THREE.PlaneGeometry(0.9, 0.11), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.6 }), SHELF.x, SHELF.y + 0.62, -RZ + 0.035).castShadow = false;
	const cupMats = [
		new THREE.MeshStandardMaterial({ color: 0xf0c040, metalness: 0.55, roughness: 0.28, emissive: 0x3a2800, emissiveIntensity: 0.6 }),
		new THREE.MeshStandardMaterial({ color: 0xdfe3e8, metalness: 0.55, roughness: 0.25, emissive: 0x2a2c30, emissiveIntensity: 0.6 }),
		new THREE.MeshStandardMaterial({ color: 0xc8804a, metalness: 0.55, roughness: 0.3, emissive: 0x2e1606, emissiveIntensity: 0.6 }),
	];
	const cupShape = (k) =>
		[[0, 0], [0.07, 0], [0.07, 0.025], [0.035, 0.035], [0.016, 0.05], [0.014, 0.12], [0.022, 0.135], [0.06, 0.16], [0.085, 0.22], [0.095, 0.29], [0.09, 0.3], [0.08, 0.235], [0.055, 0.17], [0, 0.155]].map(
			([x, y]) => new THREE.Vector2(x * k, y * k)
		);
	const plaques = [];
	// poradie na polici: 2. vľavo, 1. v strede (najvyšší), 3. vpravo
	[[1, -0.5, 0.92], [0, 0, 1.12], [2, 0.5, 0.82]].forEach(([rank, ox, k]) => {
		const x = SHELF.x + ox * (SHELF.w * 0.62);
		const z = -RZ + 0.14;
		const cup = new THREE.Group();
		cup.position.set(x, SHELF.y + 0.02, z);
		const body = new THREE.Mesh(new THREE.LatheGeometry(cupShape(k), 40), cupMats[rank]);
		body.castShadow = true;
		cup.add(body);
		for (const sx of [-1, 1]) {
			const handle = new THREE.Mesh(new THREE.TorusGeometry(0.035 * k, 0.006 * k, 8, 20, Math.PI), cupMats[rank]);
			handle.position.set(sx * 0.088 * k, 0.24 * k, 0);
			handle.rotation.z = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
			cup.add(handle);
		}
		// podstavec
		const base = new THREE.Mesh(new THREE.BoxGeometry(0.17 * k, 0.05, 0.17 * k), darkWood);
		base.position.y = -0.0;
		cup.position.y += 0.05;
		base.position.y = -0.025;
		cup.add(base);
		scene.add(cup);
		// štítok s menom, bodmi a časom pred pohárom
		const c = document.createElement('canvas');
		c.width = 512;
		c.height = 160;
		const tex = new THREE.CanvasTexture(c);
		tex.colorSpace = THREE.SRGBColorSpace;
		tex.anisotropy = 8;
		const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.125), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.2 }));
		pl.position.set(x, SHELF.y - 0.11, -RZ + 0.03); // štítok pod policou, pod svojím pohárom
		pl.castShadow = false;
		scene.add(pl);
		plaques[rank] = { c, tex };
	});
	// svetlo nad policou (poháre sa lesknú)
	const shelfLight = new THREE.PointLight(0xffe2b0, high ? 1.6 : 1.2, 2.2, 1.6);
	shelfLight.position.set(SHELF.x, SHELF.y + 0.75, -RZ + 0.55);
	scene.add(shelfLight);
	// tabuľka 4. až 10. miesta (ako nástenka)
	const LIST = { x: 0.72, y: FY + 1.68, w: 0.95, h: 1.0 };
	const listCanvas = document.createElement('canvas');
	listCanvas.width = 760;
	listCanvas.height = 800;
	const listTex = new THREE.CanvasTexture(listCanvas);
	listTex.colorSpace = THREE.SRGBColorSpace;
	listTex.anisotropy = 8;
	add(new THREE.PlaneGeometry(LIST.w, LIST.h), new THREE.MeshStandardMaterial({ map: listTex, roughness: 0.85 }), LIST.x, LIST.y, -RZ + 0.045).castShadow = false;
	add(new THREE.BoxGeometry(LIST.w + 0.08, LIST.h + 0.08, 0.03), darkWood, LIST.x, LIST.y, -RZ + 0.02);
	const fmt = (sec) => {
		const t = Math.max(0, Math.round(sec || 0));
		return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
	};
	const cut = (g, text, max) => {
		let t = String(text || '');
		while (t.length > 1 && g.measureText(t).width > max) {
			t = t.slice(0, -1);
		}
		return t === String(text || '') ? t : t.slice(0, -1) + '…';
	};
	/** Rebríček o najlepšie skóre na stene: poháre pre 1. až 3. miesto, tabuľka 4. až 10. */
	const setTrophies = (top) => {
		const rows = top || [];
		const medal = ['#e8b830', '#c9cdd3', '#b8733a'];
		for (let r = 0; r < 3; r++) {
			const { c, tex } = plaques[r];
			const g = c.getContext('2d');
			const p = rows[r];
			g.fillStyle = '#20150c';
			g.fillRect(0, 0, 512, 160);
			g.strokeStyle = medal[r];
			g.lineWidth = 8;
			g.strokeRect(6, 6, 500, 148);
			g.textAlign = 'center';
			g.fillStyle = medal[r];
			g.font = 'bold 54px Georgia, serif';
			g.fillText(p ? cut(g, `${r + 1}. ${p.user.name}`, 480) : _t('{n}. miesto', { n: r + 1 }), 256, 66);
			g.fillStyle = '#f4ecd8';
			g.font = 'bold 42px Arial, Helvetica, sans-serif';
			g.fillText(p ? _t('{p} b.  za {t}', { p: p.points, t: fmt(p.seconds) }) : _t('voľné'), 256, 128);
			tex.needsUpdate = true;
		}
		const g = listCanvas.getContext('2d');
		const W2 = listCanvas.width;
		g.fillStyle = '#a5754a';
		g.fillRect(0, 0, W2, listCanvas.height);
		g.fillStyle = '#fbf7ec';
		g.fillRect(30, 30, W2 - 60, listCanvas.height - 60);
		g.fillStyle = '#c0392b';
		g.beginPath();
		g.arc(W2 / 2, 52, 12, 0, Math.PI * 2);
		g.fill();
		g.fillStyle = '#123524';
		g.textAlign = 'center';
		g.font = 'bold 46px Georgia, serif';
		g.fillText(_t('Rebríček 4. až 10.'), W2 / 2, 120);
		g.fillStyle = '#c9a24a';
		g.fillRect(60, 142, W2 - 120, 4);
		for (let i = 3; i < 10; i++) {
			const p = rows[i];
			const y = 210 + (i - 3) * 80;
			g.textAlign = 'left';
			g.fillStyle = '#123524';
			g.font = 'bold 36px Arial, Helvetica, sans-serif';
			g.fillText(`${i + 1}.`, 64, y);
			g.fillStyle = p ? '#222' : '#999';
			g.font = '34px Arial, Helvetica, sans-serif';
			g.fillText(p ? cut(g, p.user.name, 330) : '...', 130, y);
			g.textAlign = 'right';
			g.fillText(p ? _t('{p} b.  {t}', { p: p.points, t: fmt(p.seconds) }) : '', W2 - 64, y);
			g.fillStyle = 'rgba(201,162,74,0.35)';
			g.fillRect(64, y + 22, W2 - 128, 2);
		}
		listTex.needsUpdate = true;
	};
	setTrophies([]);

	// 0.32.5: malý kaktus na komode pod tabuľou skóre (vpravo od rádia)
	{
		const k = cactus();
		k.position.set(-ROOM.x + 0.25, ROOM.floor + 0.83, -0.42);
		k.rotation.y = 0.6;
		scene.add(k);
	}
	// Tabuľa na skóre (F4) a komoda na kratšej stene vľavo: zobrazuje body z hry
	const SCORE = { y: FY + 1.62, w: 1.5, h: 0.84 };
	// Nástenka Liga (F12) na ľavej stene vedľa tabule so skóre: štyri ligy s top 5, sezóna a moje miesto
	const LB = { z: -2.0, y: SCORE.y, w: 1.55, h: 0.98 };
	const lbCanvas = document.createElement('canvas');
	lbCanvas.width = 1280;
	lbCanvas.height = 810;
	const lbTex = new THREE.CanvasTexture(lbCanvas);
	lbTex.colorSpace = THREE.SRGBColorSpace;
	lbTex.anisotropy = 8;
	add(new THREE.BoxGeometry(0.05, LB.h + 0.1, LB.w + 0.1), darkWood, -RX + 0.03, LB.y, LB.z);
	const lbPlane = add(new THREE.PlaneGeometry(LB.w, LB.h), new THREE.MeshStandardMaterial({ map: lbTex, roughness: 0.85 }), -RX + 0.058, LB.y, LB.z);
	lbPlane.rotation.y = Math.PI / 2;
	lbPlane.castShadow = false;
	const setLeague = (d) => {
		const g = lbCanvas.getContext('2d');
		const W2 = 1280;
		const H2 = 810;
		g.fillStyle = '#a5754a';
		g.fillRect(0, 0, W2, H2);
		for (let i = 0; i < 4000; i++) {
			g.fillStyle = `rgba(${60 + Math.random() * 80},${35 + Math.random() * 40},${15 + Math.random() * 20},0.25)`;
			g.fillRect(Math.random() * W2, Math.random() * H2, 3, 3);
		}
		// hlavička
		g.fillStyle = '#123524';
		g.fillRect(380, 18, 520, 92);
		g.fillStyle = '#f2d48a';
		g.font = 'bold 56px Georgia, serif';
		g.textAlign = 'center';
		g.fillText(_t('LIGA'), 640, 82);
		g.fillStyle = '#fbf7ec';
		g.font = '26px Arial, sans-serif';
		g.fillText(d && d.season ? _t('{s}  ·  do konca {n} dní', { s: d.season.name, n: d.season.daysLeft }) : _t('Liga: prihlás sa a hraj ligové partie'), 640, 145);
		const cols = [[30, 170], [345, 170], [660, 170], [975, 170]];
		for (let n = 1; n <= 4; n++) {
			const [x, y] = cols[n - 1];
			const w = 275;
			const h = 520;
			g.save();
			g.translate(x + w / 2, y + h / 2);
			g.rotate((n % 2 ? -1 : 1) * 0.01);
			g.fillStyle = 'rgba(0,0,0,0.35)';
			g.fillRect(-w / 2 + 6, -h / 2 + 8, w, h);
			g.fillStyle = '#fbf7ec';
			g.fillRect(-w / 2, -h / 2, w, h);
			g.fillStyle = ['#c9a24a', '#9aa0a8', '#b8733a', '#2a9d8f'][n - 1];
			g.beginPath();
			g.arc(0, -h / 2 + 18, 11, 0, Math.PI * 2);
			g.fill();
			g.fillStyle = '#123524';
			g.font = 'bold 40px Georgia, serif';
			g.textAlign = 'center';
			g.fillText(_t('{n}. liga', { n }), 0, -h / 2 + 78);
			g.fillStyle = '#c9a24a';
			g.fillRect(-w / 2 + 20, -h / 2 + 96, w - 40, 3);
			const rows = (d && d.leagues && d.leagues[n]) || [];
			g.textAlign = 'left';
			for (let i = 0; i < 5; i++) {
				const r = rows[i];
				const yy = -h / 2 + 150 + i * 72;
				g.fillStyle = r ? '#222' : '#aaa';
				g.font = 'bold 26px Arial, sans-serif';
				let nm = r ? `${r.rank}. ${r.user.name}` : `${i + 1}. ...`;
				while (nm.length > 2 && g.measureText(nm).width > w - 40) {
					nm = nm.slice(0, -1);
				}
				g.fillText(nm, -w / 2 + 20, yy);
				g.font = '22px Arial, sans-serif';
				g.fillStyle = '#555';
				g.fillText(r ? _t('{p} b.  V {w} / P {l}', { p: r.points, w: r.wins, l: r.losses }) : '', -w / 2 + 20, yy + 28);
			}
			g.restore();
		}
		g.fillStyle = '#123524';
		g.fillRect(30, 718, W2 - 60, 66);
		g.fillStyle = '#FACC15';
		g.font = 'bold 30px Arial, sans-serif';
		g.textAlign = 'center';
		g.fillText(d && d.me ? _t('Ty: {r}. miesto v {l}. lige, {p} bodov', { r: d.me.rank, l: d.me.league, p: d.me.points }) : _t('Liga: v menu (Esc) tlačidlo Liga'), W2 / 2, 762);
		lbTex.needsUpdate = true;
	};
	setLeague(null);
	const scoreCanvas = document.createElement('canvas');
	scoreCanvas.width = 1024;
	scoreCanvas.height = 574;
	const scoreTex = new THREE.CanvasTexture(scoreCanvas);
	scoreTex.colorSpace = THREE.SRGBColorSpace;
	scoreTex.anisotropy = 8;
	add(new THREE.BoxGeometry(0.05, SCORE.h + 0.12, SCORE.w + 0.12), darkWood, -RX + 0.03, SCORE.y, 0);
	const scorePlane = add(new THREE.PlaneGeometry(SCORE.w, SCORE.h), new THREE.MeshStandardMaterial({ map: scoreTex, roughness: 0.7, emissive: 0xffffff, emissiveMap: scoreTex, emissiveIntensity: 0.12 }), -RX + 0.064, SCORE.y, 0);
	scorePlane.rotation.y = Math.PI / 2;
	scorePlane.castShadow = false;
	const updateScore = (st, extra) => {
		const g = scoreCanvas.getContext('2d');
		const W = scoreCanvas.width;
		const Hh = scoreCanvas.height;
		g.fillStyle = '#123524';
		g.fillRect(0, 0, W, Hh);
		g.strokeStyle = '#c9a24a';
		g.lineWidth = 8;
		g.strokeRect(14, 14, W - 28, Hh - 28);
		g.fillStyle = '#f2d48a';
		g.textAlign = 'center';
		// 0.32.4: bez nápisu MY SNOOKER, herný režim je nadpis
		g.font = 'bold 70px Georgia, serif';
		g.fillText((extra && extra.mode) || _t('Tréning'), W / 2, 118);
		const mt = extra && extra.match;
		const rows = extra && extra.rows
			? extra.rows
			: mt
			? [
					[mt.names[0] + (mt.turn === 0 ? '  ●' : ''), mt.scores[0]],
					[mt.names[1] + (mt.turn === 1 ? '  ●' : ''), mt.scores[1]],
					[_t('Séria'), mt.brk],
					[_t('Hrá sa na'), mt.on],
					[_t('Zostáva na stole'), mt.left],
				]
			: [
			[_t('Údery'), st.shots],
			[_t('Spadnuté gule'), st.potted],
			[_t('Body'), st.points],
			[_t('Séria'), st.run],
			[_t('Najlepšia séria'), st.best],
				];
		g.font = '40px Arial, Helvetica, sans-serif';
		rows.forEach(([k, v], i) => {
			const yy = 210 + i * 62;
			g.textAlign = 'left';
			g.fillStyle = '#e8e2cf';
			g.fillText(k, 90, yy);
			g.textAlign = 'right';
			g.fillStyle = '#ffffff';
			g.font = 'bold 44px Arial, Helvetica, sans-serif';
			g.fillText(String(v), W - 90, yy);
			g.font = '40px Arial, Helvetica, sans-serif';
			g.fillStyle = 'rgba(201,162,74,0.35)';
			g.fillRect(90, yy + 16, W - 180, 2);
		});
		if (extra) {
			g.textAlign = 'center';
			g.font = '30px Arial, Helvetica, sans-serif';
			g.fillStyle = '#f2d48a';
			g.fillText(`${extra.cue}   |   ${extra.chalk > 0 ? _t('Krieda: {n} údery', { n: extra.chalk }) : _t('Krieda: žiadna (F3)')}`, W / 2, Hh - 40);
		}
		scoreTex.needsUpdate = true;
	};
	updateScore({ shots: 0, potted: 0, points: 0, run: 0, best: 0 }, null);
	add(new THREE.BoxGeometry(0.45, 0.8, 1.7), darkWood, -RX + 0.25, FY + 0.4, 0);
	add(new THREE.BoxGeometry(0.47, 0.03, 1.74), woodMat, -RX + 0.25, FY + 0.815, 0);
	for (const z of [-0.42, 0.42]) {
		add(new THREE.BoxGeometry(0.012, 0.5, 0.75), woodMat, -RX + 0.48, FY + 0.42, z);
		add(new THREE.SphereGeometry(0.015, 10, 8), brassMat, -RX + 0.49, FY + 0.55, z * 0.2);
	}

	// Barový stolík a dve vysoké stoličky v rohu
	const bx = -RX + 1.1;
	const bz = RZ - 1.1;
	// 0.32.1: kriedová tabuľa Úspechy na ľavej stene nad barovým stolíkom (medzi rohom a tabuľou skóre),
	// čiarky po päť ako pri počítaní v bare, písmo kriedou (Caveat)
	const ACHB = { z: RZ - 1.12, y: FY + 1.72, w: 1.3, h: 0.92 };
	const achCanvas = document.createElement('canvas');
	achCanvas.width = 2048;
	achCanvas.height = Math.round((2048 * ACHB.h) / ACHB.w);
	const achTex = new THREE.CanvasTexture(achCanvas);
	achTex.colorSpace = THREE.SRGBColorSpace;
	achTex.anisotropy = 4;
	add(new THREE.BoxGeometry(0.05, ACHB.h + 0.1, ACHB.w + 0.1), woodMat, -RX + 0.03, ACHB.y, ACHB.z); // rám
	const achPlane = add(new THREE.PlaneGeometry(ACHB.w, ACHB.h), new THREE.MeshStandardMaterial({ map: achTex, roughness: 0.92 }), -RX + 0.058, ACHB.y, ACHB.z);
	achPlane.rotation.y = Math.PI / 2;
	achPlane.castShadow = false;
	add(new THREE.BoxGeometry(0.07, 0.025, ACHB.w + 0.06), woodMat, -RX + 0.06, ACHB.y - ACHB.h / 2 - 0.055, ACHB.z); // lišta na kriedu
	for (const [dz, col, len] of [[0.38, 0xf4f1e8, 0.07], [0.27, 0xf4a8c0, 0.055]]) {
		const ch = add(new THREE.CylinderGeometry(0.0055, 0.0055, len, 8), new THREE.MeshStandardMaterial({ color: col, roughness: 1 }), -RX + 0.075, ACHB.y - ACHB.h / 2 - 0.036, ACHB.z + dz);
		ch.rotation.x = Math.PI / 2;
	}
	let achData = null;
	let statsData = null; // 0.70.7: druhá strana tabule = Štatistika
	let achPage = 0;
	let achRows = []; // riadky tabule (pre popis pri myši): { k, x, y, w, h } v pixeloch textúry
	const drawAch = () => {
		const g = achCanvas.getContext('2d');
		const W = achCanvas.width;
		const H = achCanvas.height;
		// tabuľa: tmavá zelená, šmuhy po hubke
		g.fillStyle = '#25322c';
		g.fillRect(0, 0, W, H);
		for (let i = 0; i < 70; i++) {
			const x = (Math.sin(i * 12.9898) * 0.5 + 0.5) * W;
			const y = (Math.sin(i * 78.233) * 0.5 + 0.5) * H;
			const r = 60 + ((i * 37) % 160);
			const gr = g.createRadialGradient(x, y, 0, x, y, r);
			gr.addColorStop(0, 'rgba(230,235,225,0.035)');
			gr.addColorStop(1, 'rgba(230,235,225,0)');
			g.fillStyle = gr;
			g.fillRect(x - r, y - r, r * 2, r * 2);
		}
		const chalk = (c = '#f1efe6') => {
			g.fillStyle = c;
			g.strokeStyle = c;
			g.shadowColor = 'rgba(255,255,255,0.25)';
			g.shadowBlur = 3;
		};
		const F = (sz, w = 500) => `${w} ${sz}px Caveat, "Segoe Print", "Bradley Hand", cursive`;
		chalk();
		g.textAlign = 'center';
		g.textBaseline = 'alphabetic';
		g.font = F(120, 700);
		const pages = statsData ? 2 : 1;
		achPage = Math.min(achPage, pages - 1);
		const pageNo = () => {
			achRows = [];
			if (pages > 1) {
				chalk();
				g.textAlign = 'right';
				g.font = F(44);
				g.globalAlpha = 0.75;
				const txt = _t('strana {a} / {b}', { a: achPage + 1, b: pages }) + '  ← →';
				g.fillText(txt, W - 90, H - 60);
				achRows.push({ k: '__page', x: W - 110 - g.measureText(txt).width, y: H - 130, w: g.measureText(txt).width + 40, h: 110 });
				g.globalAlpha = 1;
			}
		};
		if (achPage === 1 && statsData) {
			// 0.70.7: štatistika kriedou
			const s = statsData;
			g.fillText(_t('Štatistika'), W / 2, 130);
			const M = s.matches;
			const B = s.breaks;
			const S = s.shots;
			const L = [
				[_t('Zápasy'), `${M.played}  (${M.won} : ${M.lost})`],
				[_t('Úspešnosť'), `${M.pct} %`],
				[_t('Framy'), `${M.fw} : ${M.fl}`],
				[_t('Najdlhšia séria výhier'), String(M.bestStreak)],
				['ELO', `${s.elo.now}  (max ${s.elo.max})`],
				[_t('Liga'), s.league && s.league.league ? _t('{l}. liga, {r}. miesto', { l: s.league.league, r: s.league.rank }) : '—'],
				[_t('Najvyšší brejk'), `${B.best}  /  ${B.solo}`],
				['50+  /  100+', `${B.b50}  /  ${B.b100}`],
				[_t('Priemerný brejk'), String(B.avg)],
				[_t('Údery s bodmi'), `${S.pct} %`],
				[_t('Dlhé potopenia'), String(S.long)],
				[_t('Faulov na zápas'), String(S.foulsPer)],
				[_t('Čas na úder'), S.time ? `${S.time} s` : '—'],
				[_t('Massé  /  skoky'), `${S.masse}  /  ${S.jump}`],
			];
			const per = Math.ceil(L.length / 2);
			const colW = (W - 180) / 2;
			const top = 230;
			const rowH = Math.min(88, (H - top - 330) / per);
			L.forEach(([k, v], i) => {
				const col = Math.floor(i / per);
				const x0 = 90 + col * (colW + 40);
				const y = top + (i % per) * rowH + rowH * 0.7;
				chalk();
				g.textAlign = 'left';
				g.font = F(50, 500);
				g.globalAlpha = 0.8;
				g.fillText(k, x0, y);
				g.globalAlpha = 1;
				g.textAlign = 'right';
				g.font = F(54, 700);
				g.fillText(v, x0 + colW - 60, y);
			});
			// ELO krivka
			const E = s.elo.hist || [];
			if (E.length > 1) {
				const gy = top + per * rowH + 40;
				const gh = H - gy - 160;
				const lo = Math.min(...E);
				const sp = Math.max(10, Math.max(...E) - lo);
				chalk('#bff4f2');
				g.lineWidth = 5;
				g.lineCap = 'round';
				g.lineJoin = 'round';
				g.beginPath();
				E.forEach((v, i) => {
					const x = 120 + (i / (E.length - 1)) * (W - 240);
					const y = gy + gh - ((v - lo) / sp) * gh;
					if (i) {
						g.lineTo(x, y);
					} else {
						g.moveTo(x, y);
					}
				});
				g.stroke();
				chalk();
				g.textAlign = 'left';
				g.font = F(40);
				g.globalAlpha = 0.7;
				g.fillText(_t('ELO v posledných {n} ligových zápasoch', { n: E.length }), 120, H - 60);
				g.globalAlpha = 1;
			}
			pageNo();
			g.shadowBlur = 0;
			achTex.needsUpdate = true;
			return;
		}
		g.fillText(_t('Úspechy'), W / 2, 130);
		const d = achData;
		if (!d) {
			g.font = F(64);
			g.fillText(_t('Prihlás sa a zbieraj úspechy'), W / 2, H / 2);
			g.font = F(48);
			g.globalAlpha = 0.7;
			g.fillText(_t('každá potopená guľa = skúsenosti (XP)'), W / 2, H / 2 + 80);
			g.globalAlpha = 1;
			achTex.needsUpdate = true;
			return;
		}
		// úroveň, XP a pásik
		g.font = F(66, 700);
		g.textAlign = 'left';
		g.fillText(_t('Úroveň {n}', { n: d.level }), 90, 225);
		g.textAlign = 'right';
		g.fillText(`${Number(d.xp).toLocaleString(LANG === 'en' ? 'en-GB' : LANG === 'hi' ? 'en-IN' : 'sk-SK')} XP`, W - 90, 225);
		const pct = Math.max(0, Math.min(1, (d.xp - d.from) / Math.max(1, d.next - d.from)));
		g.lineWidth = 4;
		g.strokeRect(90, 248, W - 180, 26);
		g.globalAlpha = 0.6;
		g.fillRect(94, 252, (W - 188) * pct, 18);
		g.globalAlpha = 1;
		// úspechy v dvoch stĺpcoch: názov, čiarky po päť (najviac 15, ďalej +n), stupeň alebo postup
		// vľavo všeobecné, vpravo špeciálne údery
		const gen = ACH.filter((a) => a.cat === 'gen');
		const spec = ACH.filter((a) => a.cat === 'spec');
		const per = Math.max(gen.length, spec.length);
		const list = [...gen, ...Array(per - gen.length).fill(null), ...spec];
		const colW = (W - 180) / 2;
		const top = 345;
		const rowH = (H - top - 120) / per;
		pageNo();
		list.forEach((a, i) => {
			if (!a) {
				return;
			}
			const col = Math.floor(i / per);
			const x0 = 90 + col * (colW + 0) + (col ? 40 : 0);
			const y = top + (i % per) * rowH + rowH * 0.7;
			const n = (d.count && d.count[a.k]) || 0;
			const t = (d.tier && d.tier[a.k]) || 0;
			const th = (d.defs && d.defs[a.k]) || [];
			const isNew = d.last && d.last.k === a.k;
			chalk(isNew ? '#ffe27a' : '#f1efe6');
			g.globalAlpha = n ? 1 : 0.5;
			g.textAlign = 'left';
			g.font = F(54, 500);
			g.fillText(a.name, x0, y);
			achRows.push({ k: a.k, x: x0 - 10, y: y - rowH * 0.75, w: colW - 30, h: rowH });
			// čiarky: za názvom (dlhý názov ich posunie), najviac toľko skupín, koľko sa zmestí pred stupeň
			const tx = x0 + Math.max(330, g.measureText(a.name).width + 34);
			const space = x0 + colW - 40 - 190 - tx;
			const groups = Math.max(0, Math.min(3, Math.floor(space / 78)));
			const marks = Math.min(groups * 5, n);
			g.lineWidth = 4.5;
			g.lineCap = 'round';
			for (let m = 0; m < marks; m++) {
				const grp = Math.floor(m / 5);
				const k = m % 5;
				const gx = tx + grp * 78;
				const wob = Math.sin((i + 1) * (m + 3) * 1.7) * 3;
				g.beginPath();
				if (k < 4) {
					g.moveTo(gx + k * 14 + wob * 0.3, y - 40);
					g.lineTo(gx + k * 14 - wob * 0.3, y + 2);
				} else {
					g.moveTo(gx - 6, y - 8 + wob);
					g.lineTo(gx + 50, y - 34 - wob);
				}
				g.stroke();
			}
			if (n > marks && groups > 0) {
				g.font = F(40, 500);
				g.fillText(`+${n - marks}`, tx + groups * 78 + 6, y - 6);
			}
			g.textAlign = 'right';
			g.font = F(46, 700);
			const xr = x0 + colW - 40;
			if (t) {
				chalk(isNew ? '#ffe27a' : t === 4 ? '#bff4f2' : t === 3 ? '#ffe27a' : '#f1efe6');
				g.fillText(TIERS[t - 1].name.toLowerCase(), xr, y);
			} else {
				g.globalAlpha = 0.6;
				g.fillText(`${n} / ${th[0] || '?'}`, xr, y);
			}
			g.globalAlpha = 1;
		});
		// deliaca čiara a spodok: posledný úspech, strana
		chalk();
		g.globalAlpha = 0.5;
		g.lineWidth = 3;
		g.beginPath();
		g.moveTo(W / 2 + 10, top);
		g.lineTo(W / 2 + 4, H - 140);
		g.stroke();
		g.globalAlpha = 1;
		g.textAlign = 'left';
		if (d.last) {
			const a = ACH.find((x) => x.k === d.last.k);
			chalk('#ffe27a');
			g.font = F(56, 700);
			g.fillText(_t('Nové: {a} – {t}!', { a: a ? a.name : d.last.k, t: TIERS[d.last.t - 1].name.toLowerCase() }), 90, H - 60);
		}
		g.shadowBlur = 0;
		achTex.needsUpdate = true;
	};
	drawAch();
	if (document.fonts && document.fonts.load) {
		Promise.all([document.fonts.load('700 60px Caveat'), document.fonts.load('500 60px Caveat', 'Úspechy čšťžľ')]).then(drawAch, () => null);
	}
	add(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 32), darkWood, bx, FY + 1.05, bz);
	// na barovom stolíku telefón s obrazovkou Môj účet (F10, klik ho zväčší) a dva poháre s vodou
	const BT = FY + 1.07; // vrch stolíka
	const phone = new THREE.Group();
	phone.position.set(bx + 0.05, BT, bz - 0.08);
	phone.rotation.y = -Math.PI / 4; // obrazovka čitateľná od hráča pri bare
	scene.add(phone);
	add(new THREE.BoxGeometry(0.078, 0.009, 0.158), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.35, metalness: 0.6 }), 0, 0.0045, 0, phone);
	const phoneCanvas = document.createElement('canvas');
	phoneCanvas.width = 360;
	phoneCanvas.height = 740;
	const phoneTex = new THREE.CanvasTexture(phoneCanvas);
	phoneTex.colorSpace = THREE.SRGBColorSpace;
	phoneTex.anisotropy = 8;
	const screen = add(new THREE.PlaneGeometry(0.07, 0.146), new THREE.MeshBasicMaterial({ map: phoneTex }), 0, 0.0092, 0, phone);
	screen.rotation.x = -Math.PI / 2;
	screen.castShadow = false;
	/** Obrazovka telefónu: Môj účet prihláseného hráča. */
	const setPhone = (user) => {
		const g = phoneCanvas.getContext('2d');
		const W2 = 360;
		const grd = g.createLinearGradient(0, 0, 0, 740);
		grd.addColorStop(0, '#1d2b45');
		grd.addColorStop(1, '#0c1220');
		g.fillStyle = grd;
		g.fillRect(0, 0, W2, 740);
		g.fillStyle = '#e8ecf3';
		g.font = '22px Arial, sans-serif';
		g.textAlign = 'left';
		g.fillText('11:30', 24, 40);
		g.textAlign = 'right';
		g.fillText('5G  86 %', W2 - 24, 40);
		g.textAlign = 'center';
		g.fillStyle = '#FACC15';
		g.beginPath();
		g.arc(W2 / 2, 170, 62, 0, Math.PI * 2);
		g.fill();
		g.fillStyle = '#111214';
		g.font = 'bold 64px Arial, sans-serif';
		g.fillText(user && user.name ? user.name.trim().charAt(0).toUpperCase() : '?', W2 / 2, 193);
		g.fillStyle = '#ffffff';
		g.font = 'bold 40px Arial, sans-serif';
		g.fillText(_t('Môj účet'), W2 / 2, 290);
		g.fillStyle = '#b9c2d3';
		g.font = '28px Arial, sans-serif';
		g.fillText(user ? String(user.name).slice(0, 20) : _t('Neprihlásený'), W2 / 2, 334);
		const rows = [_t('Profil'), _t('Prihlásenie a heslo'), _t('Súhlasy'), _t('Nastavenia účtu')];
		rows.forEach((r, i) => {
			const y = 400 + i * 66;
			g.fillStyle = '#ffffff14';
			g.fillRect(28, y, W2 - 56, 54);
			g.fillStyle = '#e8ecf3';
			g.textAlign = 'left';
			g.font = '26px Arial, sans-serif';
			g.fillText(r, 48, y + 36);
			g.textAlign = 'right';
			g.fillStyle = '#FACC15';
			g.fillText('›', W2 - 44, y + 37);
		});
		g.textAlign = 'center';
		g.fillStyle = '#FACC15';
		g.font = 'bold 26px Arial, sans-serif';
		g.fillText(_t('Ťukni a otvor'), W2 / 2, 700);
		phoneTex.needsUpdate = true;
	};
	setPhone(opts.user || null);
	// pohár s vodou a citrónom (0.28.5: jeden)
	const glassMat = new THREE.MeshStandardMaterial({ color: 0xe8f4ff, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false });
	const waterMat = new THREE.MeshStandardMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.05, depthWrite: false });
	for (const [gx, gz] of [[0.2, 0.05]]) {
		const gl = add(new THREE.CylinderGeometry(0.036, 0.03, 0.12, 28, 1, true), glassMat, bx + gx, BT + 0.06, bz + gz);
		gl.castShadow = false;
		const bottom = add(new THREE.CylinderGeometry(0.03, 0.03, 0.008, 28), glassMat, bx + gx, BT + 0.004, bz + gz);
		bottom.castShadow = false;
		const water = add(new THREE.CylinderGeometry(0.033, 0.029, 0.08, 28), waterMat, bx + gx, BT + 0.048, bz + gz);
		water.castShadow = false;
		water.renderOrder = 1;
		gl.renderOrder = 2;
		const lem = lemonInGlass(0.033, BT + 0.088, BT + 0.12);
		lem.position.set(bx + gx, 0, bz + gz);
		scene.add(lem);
	}
	add(new THREE.CylinderGeometry(0.03, 0.03, 1.03, 12), brassMat, bx, FY + 0.53, bz);
	add(new THREE.CylinderGeometry(0.22, 0.25, 0.03, 24), brassMat, bx, FY + 0.015, bz);
	for (const a of [0.6, 2.3]) {
		const sx = bx + Math.cos(a) * 0.55;
		const sz = bz - Math.sin(a) * 0.55;
		add(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 24), leather, sx, FY + 0.76, sz);
		add(new THREE.CylinderGeometry(0.022, 0.022, 0.72, 10), brassMat, sx, FY + 0.36, sz);
		add(new THREE.TorusGeometry(0.15, 0.01, 8, 24), brassMat, sx, FY + 0.3, sz).rotation.x = Math.PI / 2;
		add(new THREE.CylinderGeometry(0.17, 0.2, 0.02, 20), brassMat, sx, FY + 0.01, sz);
	}

	// Dve kreslá a stolík pri prednej stene (otočené k stolu)
	const armchair = (x, z, rot) => {
		const g = new THREE.Group();
		g.position.set(x, FY, z);
		g.rotation.y = rot;
		add(new THREE.BoxGeometry(0.8, 0.42, 0.8), leather, 0, 0.21, 0, g);
		add(new THREE.BoxGeometry(0.8, 0.5, 0.18), leather, 0, 0.66, -0.31, g);
		for (const sx of [-1, 1]) {
			add(new THREE.BoxGeometry(0.16, 0.24, 0.8), leather, sx * 0.4, 0.54, 0, g);
		}
		add(new THREE.BoxGeometry(0.56, 0.08, 0.6), new THREE.MeshStandardMaterial({ color: 0x6e2a1c, roughness: 0.6 }), 0, 0.46, 0.04, g);
		scene.add(g);
	};
	armchair(-1.0, RZ - 0.7, Math.PI);
	armchair(1.0, RZ - 0.7, Math.PI);
	// konferenčný stolík pred kreslami a na ňom noviny s titulkou webu Hedlajner (F7 pohľad z kresla, F8 čítanie)
	const CT = { x: 0, z: RZ - 1.45, top: FY + 0.45 };
	add(new THREE.BoxGeometry(1.2, 0.04, 0.62), darkWood, CT.x, CT.top - 0.02, CT.z);
	add(new THREE.BoxGeometry(1.1, 0.06, 0.52), woodMat, CT.x, CT.top - 0.07, CT.z);
	for (const sx of [-1, 1]) {
		for (const sz of [-1, 1]) {
			add(new THREE.BoxGeometry(0.05, CT.top - FY - 0.04, 0.05), darkWood, CT.x + sx * 0.54, FY + (CT.top - FY - 0.04) / 2, CT.z + sz * 0.25);
		}
	}
	const paper = buildNewspaper(opts.news, opts.site);
	const NP = { x: CT.x + 0.12, z: CT.z + 0.02, w: 0.62, h: 0.44 };
	const npMesh = new THREE.Mesh(new THREE.PlaneGeometry(NP.w, NP.h), new THREE.MeshStandardMaterial({ map: paper.texture, roughness: 0.92 }));
	npMesh.rotation.order = 'YXZ';
	npMesh.rotation.set(-Math.PI / 2, 0.12, 0); // naplocho, mierne pootočené ku kreslu vpravo
	npMesh.position.set(NP.x, CT.top + 0.002, NP.z);
	npMesh.receiveShadow = true;
	scene.add(npMesh);
	// vedľa novín časopis so správami z RSS (F9)
	const mag = buildMagazine(opts.rss, opts.site);
	const MG = { x: CT.x - 0.36, z: CT.z - 0.02, w: 0.3, h: 0.41 };
	const magMesh = new THREE.Mesh(new THREE.PlaneGeometry(MG.w, MG.h), new THREE.MeshStandardMaterial({ map: mag.texture, roughness: 0.35, metalness: 0.05 }));
	magMesh.rotation.order = 'YXZ';
	magMesh.rotation.set(-Math.PI / 2, -0.18, 0);
	magMesh.position.set(MG.x, CT.top + 0.003, MG.z);
	magMesh.receiveShadow = true;
	scene.add(magMesh);
	// 0.76.0: navrchu športové noviny so svetovým snookerom (snooker.org), cez okraj novín aj časopisu
	const spPaper = buildSnookerPaper();
	const SPW = { x: CT.x - 0.08, z: CT.z + 0.01, w: 0.27, h: 0.37 };
	const spMesh = new THREE.Mesh(new THREE.PlaneGeometry(SPW.w, SPW.h), new THREE.MeshStandardMaterial({ map: spPaper.texture, roughness: 0.9 }));
	spMesh.rotation.order = 'YXZ';
	spMesh.rotation.set(-Math.PI / 2, 0.05, 0);
	spMesh.position.set(SPW.x, CT.top + 0.005, SPW.z);
	spMesh.receiveShadow = true;
	scene.add(spMesh);

	// Obrazy na prednej stene
	// vľavo (z pohľadu od stola, x = 2,8) zatmenie Slnka, vpravo (x = -2,8) zatmenie Mesiaca; Ctrl a klik ich priblíži
	for (const [x, kind] of [[-2.8, 'moon'], [2.8, 'sun']]) {
		// obraz pred prednou plochou rámu (inak by sa s rámom „bili“ a blikali)
		const pic = add(new THREE.PlaneGeometry(0.86, 0.62), new THREE.MeshStandardMaterial({ map: eclipseTexture(kind), roughness: 0.7 }), x, FY + 1.75, RZ - 0.046);
		pic.rotation.y = Math.PI;
		pic.castShadow = false;
		add(new THREE.BoxGeometry(1.0, 0.76, 0.04), new THREE.MeshStandardMaterial({ color: 0x8a6a2a, metalness: 0.6, roughness: 0.4 }), x, FY + 1.75, RZ - 0.02);
	}

	// 0.32.2: neónový nápis My Snooker na prednej stene medzi obrazmi (návrh D): šikmý, písmená ako duté
	// svietiace trubice (žltá), pod nápisom zelené tágo a červená guľa; žiara sa sčíta so stenou (aditívne)
	{
		const NW = 2.6;
		const NH = 1.18;
		const c = document.createElement('canvas');
		c.width = 2048;
		c.height = Math.round((2048 * NH) / NW);
		const tex = new THREE.CanvasTexture(c);
		tex.colorSpace = THREE.SRGBColorSpace;
		const drawNeon = () => {
			const g = c.getContext('2d');
			g.clearRect(0, 0, c.width, c.height);
			g.save();
			g.translate(c.width / 2, c.height / 2);
			g.rotate((-9 * Math.PI) / 180);
			g.lineJoin = 'round';
			g.lineCap = 'round';
			g.textAlign = 'center';
			g.textBaseline = 'middle';
			g.font = '270px "Kaushan Script", "Brush Script MT", cursive';
			// trubica: široká žiara, užšia farebná a biele jadro
			const tube = (fn, col, core) => {
				for (const [w, blur, a, cc] of [[30, 70, 0.55, col], [16, 30, 0.8, col], [8, 10, 1, col], [3.2, 0, 1, core]]) {
					g.globalAlpha = a;
					g.strokeStyle = cc;
					g.shadowColor = col;
					g.shadowBlur = blur;
					g.lineWidth = w;
					fn();
				}
				g.globalAlpha = 1;
				g.shadowBlur = 0;
			};
			tube(() => g.strokeText('My Snooker', 0, -40), '#ffc21a', '#fffbe6');
			tube(() => {
				g.beginPath();
				g.moveTo(-720, 170);
				g.lineTo(560, 120);
				g.stroke();
			}, '#3dff6a', '#e8ffea');
			tube(() => {
				g.beginPath();
				g.arc(640, 116, 42, 0, Math.PI * 2);
				g.stroke();
			}, '#ff3b3b', '#ffe6e6');
			g.restore();
			tex.needsUpdate = true;
		};
		drawNeon();
		if (document.fonts && document.fonts.load) {
			document.fonts.load('270px "Kaushan Script"', 'My Snooker').then(drawNeon, () => null);
		}
		const neon = add(new THREE.PlaneGeometry(NW, NH), new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 0, FY + 1.78, RZ - 0.03);
		neon.rotation.y = Math.PI;
		neon.castShadow = false;
		neon.receiveShadow = false;
		neon.renderOrder = 3;
	}

	const tvCtl = {}; // obrazovka nad mixpultom: tlačidlo, pohľad, zapnutie
	let tvWorld = null; // svetový snooker zo snooker.org (0.33.0)
	// 0.32.4: obrazovka 65" na stene nad mixpultom (namiesto svietidla): striedajú sa snímky reklamy My Snooker,
	// ligy, úspechov, Hedlajneru, e-shopu a rebríčka (živé údaje), každá 8 s, s plynulým prechodom
	{
		const TVW = 1.44;
		const TVH = 0.81;
		const TV = { x: RX - 0.035, y: FY + 1.68, z: -1.4 };
		add(new THREE.BoxGeometry(0.04, TVH + 0.03, TVW + 0.03), new THREE.MeshStandardMaterial({ color: 0x0b0c0f, roughness: 0.35, metalness: 0.4 }), TV.x + 0.012, TV.y, TV.z);
		const c = document.createElement('canvas');
		c.width = 1280;
		c.height = 720;
		const tex = new THREE.CanvasTexture(c);
		tex.colorSpace = THREE.SRGBColorSpace;
		const scr = add(new THREE.PlaneGeometry(TVW - 0.02, TVH - 0.02), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), TV.x - 0.009, TV.y, TV.z);
		scr.rotation.y = -Math.PI / 2;
		scr.castShadow = false;
		const glow = new THREE.PointLight(0x6aa8ff, high ? 0.6 : 0, 2.6, 2);
		glow.position.set(TV.x - 0.5, TV.y, TV.z);
		scene.add(glow);
		// tlačidlo zapnutia vpravo dole pod obrazovkou a kontrolka (zelená zapnuté, červená vypnuté)
		add(new THREE.BoxGeometry(0.02, 0.014, 0.05), new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.5, metalness: 0.5 }), TV.x - 0.012, TV.y - TVH / 2 - 0.012, TV.z + TVW / 2 - 0.09);
		const ledMat = new THREE.MeshBasicMaterial({ color: 0x3dff6a });
		add(new THREE.SphereGeometry(0.004, 8, 6), ledMat, TV.x - 0.02, TV.y - TVH / 2 - 0.004, TV.z + TVW / 2 - 0.035);
		tvCtl.btn = new THREE.Vector3(TV.x - 0.02, TV.y - TVH / 2 - 0.012, TV.z + TVW / 2 - 0.09);
		tvCtl.view = { pos: new THREE.Vector3(TV.x - 1.9, TV.y, TV.z), look: new THREE.Vector3(TV.x, TV.y, TV.z) };
		let tvOn = true;
		tvCtl.set = (on) => {
			tvOn = !!on;
			ledMat.color.set(tvOn ? 0x3dff6a : 0xff2a2a);
			glow.intensity = tvOn && high ? 0.6 : 0;
			if (tvOn) {
				paint(cur);
				show(1);
			} else {
				const g = c.getContext('2d');
				g.fillStyle = '#050608';
				g.fillRect(0, 0, 1280, 720);
				tex.needsUpdate = true;
			}
		};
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
		const WORLD = SLIDES.length - 3; // prvá snímka Svetového snookera (0.73.0: tri snímky na konci)
		const worldKind = ['live', 'res', 'next'];
		const worldHas = (i) => {
			const k = worldKind[i - WORLD];
			return !k || !!(tvWorld && tvWorld.on && tvWorld[k] && tvWorld[k].length);
		};
		const off = document.createElement('canvas');
		off.width = 1280;
		off.height = 720;
		let cur = 0;
		const paint = (i) => {
			const g = off.getContext('2d');
			g.clearRect(0, 0, 1280, 720);
			SLIDES[i](g);
		};
		const show = (alpha) => {
			const g = c.getContext('2d');
			g.globalAlpha = alpha;
			g.drawImage(off, 0, 0);
			g.globalAlpha = 1;
			tex.needsUpdate = true;
		};
		paint(0);
		show(1);
		setInterval(() => {
			if (!tvOn || !scr.visible || (typeof document !== 'undefined' && document.hidden)) {
				return;
			}
			cur = (cur + 1) % SLIDES.length;
			for (let n = 0; n < 3 && !worldHas(cur); n++) {
				cur = (cur + 1) % SLIDES.length; // snímky svetového snookera len keď majú údaje
			}
			paint(cur);
			// 0.79.0: prechod stmavnutím obrazovky (farba materiálu) – nová snímka sa do textúry nahrá len raz;
			// predtým 12 nahraní textúry 1280 × 720 za pol sekundy každých 8 s (mohlo to trhnúť hrou)
			perfMark('tv');
			const m = scr.material;
			let k = 0;
			const step = () => {
				k++;
				if (k === 5) {
					show(1);
				}
				m.color.setScalar(k < 5 ? 1 - k * 0.2 : Math.min(1, (k - 5) * 0.2 + 0.2));
				if (k < 9) {
					setTimeout(step, 45);
				}
			};
			step();
		}, 8000);
	}

	// Nástenné hodiny na stene s dverami (medzi svietidlom a dverami): merajú čas hrania, začínajú na 11:30
	const clock = new THREE.Group();
	clock.position.set(RX - 0.02, FY + 2.0, 0.35);
	clock.rotation.y = -Math.PI / 2; // ciferník sa pozerá do herne
	scene.add(clock);
	{
		const CR = 0.2;
		const c = document.createElement('canvas');
		c.width = c.height = 512;
		const g = c.getContext('2d');
		g.fillStyle = '#f4eedc';
		g.fillRect(0, 0, 512, 512);
		g.translate(256, 256);
		g.strokeStyle = '#2a2218';
		for (let i = 0; i < 60; i++) {
			const a = (i / 60) * Math.PI * 2;
			const big = i % 5 === 0;
			g.lineWidth = big ? 9 : 3;
			g.beginPath();
			g.moveTo(Math.sin(a) * (big ? 200 : 214), -Math.cos(a) * (big ? 200 : 214));
			g.lineTo(Math.sin(a) * 236, -Math.cos(a) * 236);
			g.stroke();
		}
		g.fillStyle = '#2a2218';
		g.font = 'bold 56px Georgia, serif';
		g.textAlign = 'center';
		g.textBaseline = 'middle';
		for (let n = 1; n <= 12; n++) {
			const a = (n / 12) * Math.PI * 2;
			g.fillText(String(n), Math.sin(a) * 160, -Math.cos(a) * 160 + 3);
		}
		g.font = '22px Georgia, serif';
		g.fillText('MY SNOOKER', 0, 78);
		const tex = new THREE.CanvasTexture(c);
		tex.colorSpace = THREE.SRGBColorSpace;
		tex.anisotropy = 8;
		const face = new THREE.Mesh(new THREE.CircleGeometry(CR, 64), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
		face.position.z = 0.012;
		clock.add(face);
		const ring = new THREE.Mesh(new THREE.TorusGeometry(CR + 0.012, 0.018, 12, 64), darkWood);
		ring.position.z = 0.014;
		clock.add(ring);
		const back = new THREE.Mesh(new THREE.CylinderGeometry(CR + 0.02, CR + 0.02, 0.02, 48), darkWood);
		back.rotation.x = Math.PI / 2;
		clock.add(back);
	}
	const handMat = new THREE.MeshStandardMaterial({ color: 0x1a1510, roughness: 0.5, metalness: 0.3 });
	const hand = (len, w, z, mat) => {
		const pivot = new THREE.Group();
		pivot.position.z = z;
		const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.004), mat);
		m.position.y = len / 2 - len * 0.15; // ručička presahuje kúsok za stred
		pivot.add(m);
		clock.add(pivot);
		return pivot;
	};
	const hourHand = hand(0.11, 0.012, 0.018, handMat);
	const minHand = hand(0.16, 0.008, 0.022, handMat);
	const secHand = hand(0.17, 0.003, 0.026, new THREE.MeshStandardMaterial({ color: 0xb3121f, roughness: 0.5 }));
	const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 16), brassMat);
	cap.rotation.x = Math.PI / 2;
	cap.position.z = 0.028;
	clock.add(cap);
	const CLOCK_START = 11 * 3600 + 30 * 60; // 11:30:00
	/** Nastaví ručičky: sekundy hrania od začiatku (hodiny začínajú na 11:30). */
	// played = odohraný čas (od 11:30); abs = true: played je skutočný miestny čas v sekundách od polnoci
	const setClock = (played, abs = false) => {
		const t = abs ? played : CLOCK_START + played;
		const s = t % 60;
		const m = (t / 60) % 60;
		const h = (t / 3600) % 12;
		secHand.rotation.z = -(Math.floor(s) / 60) * Math.PI * 2; // sekundová ručička skáče po sekundách
		minHand.rotation.z = -(m / 60) * Math.PI * 2;
		hourHand.rotation.z = -(h / 12) * Math.PI * 2;
	};
	setClock(0);

	// Kvetina v rohu pri dverách: svokrine jazyky v terakotovom kvetináči (0.28.7)
	const px = RX - 0.5;
	const pz = -RZ + 0.5;
	const plant = sansevieria();
	plant.position.set(px, FY, pz);
	plant.rotation.y = 0.6;
	scene.add(plant);

	// miesta na státie pre online divákov (sledovanie tréningu alebo hry o skóre): pri stenách, mimo nábytku, tvárou k stolu
	const SPOTS = [
		[-3.8, -2.85], [-1.4, -2.85], [0.9, -2.85], [3.8, -2.85],
		[-2.4, 2.85], [0, 2.85], [2.4, 2.85], [3.8, 2.85],
		[-4.2, -1.6], [-4.2, 1.2],
	];
	const spotPlace = (i) => {
		const p = SPOTS[i];
		return p ? { x: p[0], y: FY, z: p[1], rot: Math.atan2(-p[0], -p[1]), standing: true } : null;
	};
	// značky miest na podlahe (len pri výbere miesta)
	const spotMats = {
		free: new THREE.MeshBasicMaterial({ color: 0x3bd16f, transparent: true, opacity: 0.85 }),
		taken: new THREE.MeshBasicMaterial({ color: 0x5a606a, transparent: true, opacity: 0.85 }),
		mine: new THREE.MeshBasicMaterial({ color: 0xf2c400, transparent: true, opacity: 0.9 }),
		hover: new THREE.MeshBasicMaterial({ color: 0xb6ffcb, transparent: true, opacity: 0.95 }),
	};
	const spotGroup = new THREE.Group(); // skupina sa skrýva s herňou, značky samotné len mimo výberu
	scene.add(spotGroup);
	const spotMeshes = SPOTS.map(([x, z], i) => {
		const m = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 32), spotMats.free);
		m.position.set(x, FY + 0.02, z);
		m.visible = false;
		m.userData.seat = i;
		spotGroup.add(m);
		return m;
	});
	const markSpots = (taken, mine, hover) => {
		spotMeshes.forEach((m, i) => {
			m.visible = !!taken;
			m.material = i === mine ? spotMats.mine : taken && taken.has(i) ? spotMats.taken : i === hover ? spotMats.hover : spotMats.free;
		});
	};

	return {
		/** Cedule v chodbe: { office, living } s mesh (klik s Ctrl), setSign(id, svieti). */
		signs,
		setSign(id, on) {
			const sg = signs[id];
			if (sg) {
				sg.mat.emissiveIntensity = on ? 0.5 : 0.08;
				sg.glow.intensity = on ? 0.08 : 0;
			}
		},
		/** Miesta na státie pre online divákov: počet, miesto, oči diváka, výber zhora. */
		/** Vypínač nástenných svietidiel: poloha (klik s Ctrl) a zapnutie alebo zhasnutie. */
		lightSwitch: new THREE.Vector3(SW.x, SW.y, SW.z),
		/** Stred krídla dverí herne vo svete (posúva sa s otváraním), alebo null. */
		doorSpot: () => (doorLeaf ? doorLeaf.getWorldPosition(new THREE.Vector3()) : null),
		setWallLamps,
		spotCount: SPOTS.length,
		spotPlace,
		spotEye(i) {
			const p = spotPlace(i);
			return p ? new THREE.Vector3(p.x, FY + 1.62, p.z) : null;
		},
		spotMeshes,
		markSpots,
		pick: { pos: new THREE.Vector3(0, FY + 9.5, 0.6), look: new THREE.Vector3(0, FY, 0) },
		board: { pos: new THREE.Vector3(BOARD.x, BOARD.y, -RZ + 2.05), look: new THREE.Vector3(BOARD.x, BOARD.y, -RZ) },
		/** F1 nástenka (0.28.0): pohľad zblízka na papier i (0 až 5). */
		boardPaper(i) {
			const b = BOARD_BOXES[i];
			if (!b) {
				return null;
			}
			const x = BOARD.x - BOARD.w / 2 + ((b[0] + b[2] / 2) / BOARD_TEX.W) * BOARD.w;
			const y = BOARD.y + BOARD.h / 2 - ((b[1] + b[3] / 2) / BOARD_TEX.H) * BOARD.h;
			return { pos: new THREE.Vector3(x, y, -RZ + 0.78), look: new THREE.Vector3(x, y, -RZ) };
		},
		/** Papier nástenky pod lúčom (index 0 až 5), alebo -1. */
		boardPaperAt(ray) {
			const hit = ray.intersectObject(boardMesh, false)[0];
			if (!hit || !hit.uv) {
				return -1;
			}
			const px = hit.uv.x * BOARD_TEX.W;
			const py = (1 - hit.uv.y) * BOARD_TEX.H;
			return BOARD_BOXES.findIndex((b) => px >= b[0] && px <= b[0] + b[2] && py >= b[1] && py <= b[1] + b[3]);
		},
		rack: { pos: new THREE.Vector3(RACK.x + 0.3, FY + 1.2, -RZ + 3.3), look: new THREE.Vector3(RACK.x + 0.3, FY + 0.78, -RZ), zoom: 0.84 }, // celý stojan aj s poličkou na kriedy
		score: { pos: new THREE.Vector3(-RX + 1.55, SCORE.y, 0), look: new THREE.Vector3(-RX, SCORE.y, 0) },
		// F10: pohľad z baru (sediaci na stoličke), v popredí telefón a poháre s vodou, za nimi herňa
		bar: { pos: new THREE.Vector3(bx - 0.4, FY + 1.5, bz + 0.38), look: new THREE.Vector3(bx + 0.62, FY + 0.72, bz - 0.6) },
		phone: screen,
		setPhone,
		// F12: nástenka Liga na ľavej stene
		leagueBoard: { pos: new THREE.Vector3(-RX + 1.55, LB.y, LB.z), look: new THREE.Vector3(-RX, LB.y, LB.z) },
		setLeague,
		// F8: polica s pohármi troch najlepších a tabuľka 4. až 10. miesta
		trophies: { pos: new THREE.Vector3(-0.17, FY + 1.62, -RZ + 2.05), look: new THREE.Vector3(-0.17, FY + 1.6, -RZ) },
		// obrazy na prednej stene (Ctrl a klik): zatmenie Slnka a zatmenie Mesiaca
		paintSun: { pos: new THREE.Vector3(2.8, FY + 1.72, RZ - 1.3), look: new THREE.Vector3(2.8, FY + 1.75, RZ) },
		// 0.32.6: obrazovka s reklamou nad mixpultom: tlačidlo zapnutia (Ctrl a klik), zapnutie a vypnutie
		tvButton: tvCtl.btn,
		tvView: tvCtl.view,
		setTv(on) {
			tvCtl.set(on);
		},
		/** Svetový snooker zo servera (snooker.org): { on, event, live, next } alebo null. */
		setWorld(d) {
			tvWorld = d && d.on ? { event: d.event || null, live: d.live || [], res: d.res || [], next: d.next || [], on: true } : null;
			spPaper.draw(tvWorld);
		},
		/** 0.76.0: svetový snooker pre zoznam v kresle (alebo null). */
		get worldItems() {
			return tvWorld;
		},
		// 0.32.1: kriedová tabuľa Úspechy pri bare (Ctrl a klik)
		achBoard: { pos: new THREE.Vector3(-RX + 1.6, ACHB.y, ACHB.z), look: new THREE.Vector3(-RX, ACHB.y, ACHB.z) },
		/** Údaje tabule úspechov: { xp, level, from, next, count, tier, defs, last: { k, t } } alebo null. */
		setAch(d) {
			achData = d ? { ...(achData || {}), ...d, last: d.last || (achData && achData.last) || null } : null;
			drawAch();
		},
		/** Úspech pod lúčom myši (kľúč) alebo null. */
		achAt(ray) {
			const hit = ray.intersectObject(achPlane)[0];
			if (!hit || !hit.uv) {
				return null;
			}
			const px = hit.uv.x * achCanvas.width;
			const py = (1 - hit.uv.y) * achCanvas.height;
			const r = achRows.find((b) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h);
			return r ? r.k : null;
		},
		achTurn(dir) {
			const pages = statsData ? 2 : 1;
			achPage = (achPage + dir + pages) % pages;
			drawAch();
		},
		/** 0.70.7: štatistika na druhú stranu tabule (null = len Úspechy). */
		setStats(d) {
			statsData = d || null;
			drawAch();
		},
		paintMoon: { pos: new THREE.Vector3(-2.8, FY + 1.72, RZ - 1.3), look: new THREE.Vector3(-2.8, FY + 1.75, RZ) },
		// F7: pohľad z kresla vpravo (sediaci) na stôl, v popredí noviny na stolíku
		chair: { pos: new THREE.Vector3(1.0, FY + 1.12, RZ - 0.8), look: new THREE.Vector3(-0.2, FY + 0.62, 0.3) },
		// F8: čítanie novín zhora
		news: { pos: new THREE.Vector3(NP.x + 0.11, CT.top + 0.6, NP.z + 0.27), look: new THREE.Vector3(NP.x + 0.1, CT.top, NP.z - 0.01) },
		newsItems: paper.items,
		// F9: čítanie časopisu so správami z RSS
		magazine: { pos: new THREE.Vector3(MG.x + 0.02, CT.top + 0.5, MG.z + 0.2), look: new THREE.Vector3(MG.x, CT.top, MG.z - 0.01) },
		rssItems: mag.items,
		selectCue,
		/** Farba LED podsvietenia stojana (číslo farby), null = vypnuté. */
		setRackLed(col) {
			// vypnuté: pásik tmavý, bez žiary a svetla (viditeľnosť riadi prepínanie miestností, preto nie visible)
			const on = col !== null && col !== undefined;
			const c = new THREE.Color(on ? col : 0x000000);
			rackLed.wash.material.color.copy(c);
			rackLed.mat.color.copy(on ? c.clone().lerp(new THREE.Color(0xffffff), 0.55) : new THREE.Color(0x2a2a2a)); // pásik svieti takmer bielo, s nádychom farby
			if (rackLed.light) {
				rackLed.light.color.copy(c);
				rackLed.light.intensity = on ? 0.35 : 0;
			}
		},
		setRackView(on) {
			rackView = !!on;
			selectCue(lastSel[0], lastSel[1]);
		},
		setRackSpecs,
		/** Skryje tágá stojana herne (štadión), aj keď sa zmení vybraté tágo. */
		setRackHidden(on) {
			rackHidden = !!on;
			for (const rc of rackCues) {
				rc.label.visible = !rackHidden;
			}
			selectCue(lastSel[0], lastSel[1]);
		},
		/** Pohľad zblízka na kriedu i na poličke nad stojanom. */
		chalkView(i) {
			const c = chalkObjs[i] || chalkObjs[0];
			const p = c.userData.base;
			return { pos: new THREE.Vector3(p.x, p.y + 0.16, p.z + 0.62), look: new THREE.Vector3(p.x, p.y + 0.015, p.z) };
		},
		/** Vybratá krieda na poličke: povysunie sa dopredu a narovná (ostatné stoja ako boli). */
		selectChalk(i) {
			chalkObjs.forEach((c, k) => {
				const on = k === i;
				c.position.copy(c.userData.base);
				if (on) {
					c.position.z += 0.02;
				}
				c.rotation.y = on ? 0 : Math.sin(k * 3.1) * 0.5;
			});
		},
		/** Mobil F2: ktoré tágo stojana je pod lúčom (ťuknutie prstom), id špecifikácie alebo null. */
		rackCueAt(ray) {
			const hit = ray.intersectObjects(rackCues.flatMap((rc) => [rc.group, rc.label]), true)[0];
			if (!hit) {
				return null;
			}
			const rc = rackCues.find((r) => r.label === hit.object || (() => {
				for (let o = hit.object; o; o = o.parent) {
					if (o === r.group) {
						return true;
					}
				}
				return false;
			})());
			return rc ? rc.spec.id : null;
		},
		/** Mobil F2: poloha x tága na stojane (podľa id alebo šablóny), null keď na stojane nie je. */
		rackCueX(id, base) {
			const rc = rackCues.find((r) => r.spec.id === id) || rackCues.find((r) => r.spec.id === base);
			return rc ? rc.group.position.x : null;
		},
		/** Tágá a štítky stojana (na štadióne sa skryjú spolu s herňou). */
		rackObjects: () => [...rackCues.flatMap((rc) => [rc.group, rc.label]), glow],
		updateScore,
		setClock,
		setTrophies,
		/** Otvorí alebo zatvorí dvere; vráti true = budú otvorené. */
		toggleDoor() {
			doorState.open = !doorState.open;
			return doorState.open;
		},
		/** Plynulý pohyb krídla dverí (volá sa každý snímok); vráti true v okamihu, keď dvere dosadnú do zárubne. */
		update(dt) {
			if (!doorHinge) {
				return false;
			}
			const target = doorState.open ? DOOR_OPEN : 0;
			const before = doorState.angle;
			const step = dt * 1.4; // asi 0,9 s na celé otvorenie
			doorState.angle = before + Math.max(-step, Math.min(step, target - before));
			doorHinge.rotation.y = doorState.angle;
			return before > 0 && doorState.angle === 0;
		},
	};
}

/** Udrží kameru v miestnosti (nie cez steny, strop ani podlahu). */
export function clampToRoom(v, margin = 0.15) {
	const zl = ROOM_EXTRA.z || ROOM.z;
	v.x = Math.max(-ROOM.x + margin, Math.min(ROOM.x - margin, v.x));
	v.z = Math.max(-zl + margin, Math.min(zl - margin, v.z));
	v.y = Math.max(ROOM.floor + 0.1, Math.min(ROOM.ceil - 0.25, v.y));
	// pevné prekážky miesta (0.45.0 Ulička: obchod pri stole): kamera sa vytlačí k najbližšej strane
	for (const b of ROOM_EXTRA.solids) {
		if (v.y < b.y && v.x > b.x0 - margin && v.x < b.x1 + margin && v.z > b.z0 - margin && v.z < b.z1 + margin) {
			const d = [v.x - (b.x0 - margin), b.x1 + margin - v.x, v.z - (b.z0 - margin), b.z1 + margin - v.z];
			const k = d.indexOf(Math.min(...d));
			if (k === 0) {
				v.x = b.x0 - margin;
			} else if (k === 1) {
				v.x = b.x1 + margin;
			} else if (k === 2) {
				v.z = b.z0 - margin;
			} else {
				v.z = b.z1 + margin;
			}
		}
	}
	return v;
}
