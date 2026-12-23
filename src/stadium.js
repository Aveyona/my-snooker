/*
 * My Snooker: štadión pre ligové zápasy. Tmavá aréna s lesklou podlahou, nízke mantinely s reklamami okolo
 * stola, tribúny s červenými sedadlami na oboch dlhých stranách, reflektory, veľká obrazovka so skóre,
 * stolík rozhodcu a traja diváci v prvom rade, ktorí sledujú bielu guľu, tlieskajú a reagujú na fauly.
 * Všetko je postavené z 3D tvarov, prepína sa s herňou (visible).
 */
import * as THREE from 'three';
import { _t } from './i18n.js';
import { buildCueMesh } from './cues.js';
import { buildFan, reactFans, updateFans, buildReferee } from './fans.js';
import { realReferee, realFan, rudoExtras, SPECTATORS, setRealPeople } from './realPerson.js';
import { Confetti } from './confetti.js';
import { stadiumFloorTexture } from './stadiumFloors.js';
import { lemonInGlass } from './lemon.js';

const FY = -0.815; // podlaha (rovnako ako v herni)
const PODIUM_H = 0.24; // výška pódia hráča (kreslo, stolík, stojan)

const canvasTex = (w, h, draw) => {
	const c = document.createElement('canvas');
	c.width = w;
	c.height = h;
	const g = c.getContext('2d');
	draw && draw(g, w, h);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	t.anisotropy = 8;
	return { c, g, t };
};

export function buildStadium(scene, quality, clock = 45) {
	const root = new THREE.Group();
	root.visible = false;
	scene.add(root);
	const high = quality !== 'low';
	const lvl = quality === 'low' ? 0 : quality === 'medium' ? 1 : 2; // 0.78.0: počet postáv a zvierat
	const add = (geo, mat, x, y, z, parent = root) => {
		const m = new THREE.Mesh(geo, mat);
		m.position.set(x, y, z);
		m.castShadow = high;
		m.receiveShadow = true;
		parent.add(m);
		return m;
	};
	const dark = new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.35, metalness: 0.4 });
	const seatMat = new THREE.MeshStandardMaterial({ color: 0x8a1622, roughness: 0.6 });
	const stepMat = new THREE.MeshStandardMaterial({ color: 0x15181f, roughness: 0.8 });
	const metal = new THREE.MeshStandardMaterial({ color: 0x8a9099, metalness: 0.8, roughness: 0.35 });

	// lesklá čierna podlaha s modrým kobercom pod stolom
	const floor = add(new THREE.PlaneGeometry(40, 30), new THREE.MeshStandardMaterial({ color: 0x07080b, roughness: 0.25, metalness: 0.5 }), 0, FY, 0);
	floor.rotation.x = -Math.PI / 2;
	floor.castShadow = false;
	floor.receiveShadow = false; // tieň stola kreslí stôl sám (mäkký, so sieťkami)
	// podlaha vnútri mantinelov: čierna lesklá s tmavosivým kobercom pod stolom a svietiacim modrým LED pásom
	const ledFloor = stadiumFloorTexture('led', 8.4, 6.2, quality);
	const carpet = add(new THREE.PlaneGeometry(8.4, 6.2), new THREE.MeshStandardMaterial({ map: ledFloor.map, emissive: 0xffffff, emissiveMap: ledFloor.emissive, emissiveIntensity: 1.2, roughness: 0.35, metalness: 0.3 }), 0, FY + 0.002, 0);
	carpet.rotation.x = -Math.PI / 2;
	carpet.castShadow = false;
	carpet.receiveShadow = false;

	// nízke mantinely s reklamami okolo hracieho priestoru
	const ads = ['MY SNOOKER', 'HEDLAJNER', 'LIGA', 'MY SNOOKER', 'HEDLAJNER.SK', 'LIGA'];
	const adTex = (text, i) =>
		canvasTex(1024, 128, (g, w, h) => {
			const grd = g.createLinearGradient(0, 0, w, 0);
			grd.addColorStop(0, i % 2 ? '#0d2a6b' : '#111');
			grd.addColorStop(1, i % 2 ? '#1747b5' : '#2a2a2a');
			g.fillStyle = grd;
			g.fillRect(0, 0, w, h);
			g.fillStyle = i % 2 ? '#ffffff' : '#FACC15';
			g.font = 'bold 78px Arial, sans-serif';
			g.textAlign = 'center';
			g.textBaseline = 'middle';
			g.fillText(text, w / 2, h / 2 + 4);
		}).t;
	const BX = 4.2;
	const BZ = 3.1;
	const boards = [
		[0, BZ, 0, 2 * BX],
		[0, -BZ, Math.PI, 2 * BX],
		[BX, 0, Math.PI / 2, 2 * BZ],
		[-BX, 0, -Math.PI / 2, 2 * BZ],
	];
	const adPanels = [];
	let adTier = -1;
	/** Mantinel s nápisom LIGA: číslo ligy zápasu (1. LIGA), 0 = len LIGA. */
	const setLeague = (n) => {
		n = n | 0;
		if (n === adTier || !adPanels[2]) {
			return;
		}
		adTier = n;
		const old = adPanels[2].material.map;
		adPanels[2].material.map = adTex(n > 0 ? `${n}. LIGA` : 'LIGA', 2);
		adPanels[2].material.needsUpdate = true;
		old && old.dispose();
	};
	boards.forEach(([x, z, rot, len], i) => {
		const g = new THREE.Group();
		g.position.set(x, FY, z);
		g.rotation.y = rot;
		root.add(g);
		add(new THREE.BoxGeometry(len, 0.42, 0.06), dark, 0, 0.21, 0, g);
		const panel = add(new THREE.PlaneGeometry(len - 0.1, 0.3), new THREE.MeshBasicMaterial({ map: adTex(ads[i], i) }), 0, 0.22, -0.032, g);
		adPanels[i] = panel;
		panel.rotation.y = Math.PI; // reklama otočená k stolu
		panel.castShadow = false;
	});

	// tribúny na dlhých stranách (rady stupňov so sedadlami, stúpajú dozadu do tmy)
	// číslo stoličky: strana (0 = +z, 1 = -z) × 175 + rad × 25 + (miesto + 12); rovnaké číslovanie má server
	const seatMeshes = []; // [sedadlo, operadlo] podľa čísla stoličky (výber miesta divákom)
	const ROWS = 7; // radov sedadiel na dlhej tribúne
	// 0.38.6: proporcie ako na skutočnej tribúne: stupeň 0,85 m hlboký a 0,42 m vysoký, sedadlo vzadu na stupni
	// 0,42 m nad jeho podlahou, nohy majú miesto pred sedadlom na tom istom stupni
	const ROW_D = 0.85;
	const ROW_Z0 = BZ + 0.95; // stred prvého stupňa
	const SEAT_BACK = 0.17; // sedadlo posunuté dozadu od stredu stupňa
	const seatY = (row) => FY + 0.42 * (row + 1) + 0.42; // sedák (výška, kde sedí divák)
	const pedMat = new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.6, metalness: 0.3 });
	// 0.37.0: v rohoch tribún pri pódiách hráčov sedadlá nie sú (šikmo: v prvom rade od 2 m od stredu, vzadu ďalej);
	// rovnaké pravidlo má server (includes/watch.php, mysn_seat_gone)
	const seatGone = (row, s) => Math.abs(s * 0.4) > 2.05 + 0.62 * row + 1e-6;
	for (const side of [-1, 1]) {
		for (let row = 0; row < ROWS; row++) {
			const z = side * (ROW_Z0 + row * ROW_D);
			const sy = seatY(row);
			const zs = z + side * SEAT_BACK;
			const half = Math.min(5, 2.05 + 0.62 * row + 0.2); // stupeň len pod stoličkami (rohy sú voľné pre pódiá hráčov)
			add(new THREE.BoxGeometry(2 * half, 0.42 + row * 0.42, ROW_D), stepMat, 0, FY + (0.42 + row * 0.42) / 2, z);
			for (let s = -12; s <= 12; s++) {
				if (seatGone(row, s)) {
					continue;
				}
				const seat = add(new THREE.BoxGeometry(0.36, 0.07, 0.36), seatMat, s * 0.4, sy - 0.035, zs);
				const back = add(new THREE.BoxGeometry(0.36, 0.4, 0.05), seatMat, s * 0.4, sy + 0.17, zs + side * 0.19);
				const ped = add(new THREE.BoxGeometry(0.07, 0.36, 0.07), pedMat, s * 0.4, sy - 0.25, zs + side * 0.05);
				seat.castShadow = back.castShadow = ped.castShadow = false;
				const idx = (side > 0 ? 0 : 175) + row * 25 + s + 12;
				seat.userData.seat = back.userData.seat = idx;
				seatMeshes[idx] = [seat, back];
			}
		}
	}
	/** Miesto na stoličke: x, výška sedadla, z a natočenie tvárou k stolu. */
	const seatPlace = (i) => {
		if (!(i >= 0 && i < 350)) {
			return null;
		}
		const side = i < 175 ? 1 : -1;
		const r = i % 175;
		const row = Math.floor(r / 25);
		if (row >= ROWS || seatGone(row, (r % 25) - 12)) {
			return null;
		}
		return { x: ((r % 25) - 12) * 0.4, y: seatY(row), z: side * (ROW_Z0 + row * ROW_D + SEAT_BACK), rot: side > 0 ? Math.PI : 0, standing: false, row, side };
	};
	const seatOf = (x, side, row) => (side > 0 ? 0 : 175) + row * 25 + Math.round(x / 0.4) + 12;
	// tribúny vzadu za kratšími stranami (nižšie, bez sedadiel, len tmavé stupne)
	for (const side of [-1, 1]) {
		for (let row = 0; row < 4; row++) {
			add(new THREE.BoxGeometry(0.75, 0.42 + row * 0.42, 7), stepMat, side * (BX + 1.0 + row * 0.75), FY + (0.42 + row * 0.42) / 2, 0);
		}
	}

	// reflektory na konštrukcii pod stropom: lúč svetla zo šošovky až na podlahu (smerom k stolu), na zemi svetlá škvrna
	const trussY = FY + 5.2;
	const beamMat = new THREE.MeshBasicMaterial({ color: 0xc8dbff, vertexColors: true, transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
	const poolC = document.createElement('canvas');
	poolC.width = poolC.height = 256;
	const pg = poolC.getContext('2d');
	const grd = pg.createRadialGradient(128, 128, 0, 128, 128, 128);
	grd.addColorStop(0, 'rgba(255,255,255,1)');
	grd.addColorStop(0.55, 'rgba(255,255,255,.45)');
	grd.addColorStop(1, 'rgba(255,255,255,0)');
	pg.fillStyle = grd;
	pg.fillRect(0, 0, 256, 256);
	const poolT = new THREE.CanvasTexture(poolC);
	const poolMat = new THREE.MeshBasicMaterial({ map: poolT, color: 0xa9c4ff, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending });
	const lensMat = new THREE.MeshBasicMaterial({ color: 0xf2f6ff });
	const up = new THREE.Vector3(0, 1, 0);
	const beams = []; // lúče a škvrny (F12 ich zapína a vypína)
	for (const z of [-2.4, 2.4]) {
		add(new THREE.BoxGeometry(9, 0.12, 0.12), metal, 0, trussY, z);
		for (const x of [-3.5, -1.2, 1.2, 3.5]) {
			add(new THREE.CylinderGeometry(0.12, 0.16, 0.3, 16), metal, x, trussY - 0.18, z);
			const lens = add(new THREE.CircleGeometry(0.14, 20), lensMat, x, trussY - 0.335, z);
			lens.rotation.x = Math.PI / 2;
			lens.castShadow = false;
			// lúč: zrezaný kužeľ od šošovky šikmo na stôl a až po podlahu, hore jasnejší, dole slabne
			const S = new THREE.Vector3(x, trussY - 0.34, z);
			const E = new THREE.Vector3(x * 0.8, FY + 0.01, z * 0.6);
			const len = S.distanceTo(E);
			const geo = new THREE.CylinderGeometry(0.13, 1.0, len, 32, 10, true);
			const pos = geo.attributes.position;
			const col = new Float32Array(pos.count * 3);
			for (let i = 0; i < pos.count; i++) {
				const t = pos.getY(i) / len + 0.5; // 1 hore pri reflektore, 0 dole
				const k = 0.35 + 0.65 * t;
				col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
			}
			geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
			const beam = new THREE.Mesh(geo, beamMat);
			beam.position.copy(S).add(E).multiplyScalar(0.5);
			beam.quaternion.setFromUnitVectors(up, S.clone().sub(E).normalize());
			beam.castShadow = false;
			beam.renderOrder = 2;
			root.add(beam);
			beams.push(beam);
			beam.userData.cone = { len, r0: 1.0, r1: 0.13 }; // 0.66.6: skrytie lúča, keď je v ňom kamera
			// svetlá škvrna na podlahe
			const pool = add(new THREE.PlaneGeometry(2.2, 2.2), poolMat, E.x, FY + 0.012, E.z);
			pool.rotation.x = -Math.PI / 2;
			pool.castShadow = false;
			pool.renderOrder = 1;
			beams.push(pool);
		}
	}
	const fill = new THREE.HemisphereLight(0x6c7aa8, 0x07080b, 0.35);
	root.add(fill);
	for (const z of [-4.5, 4.5]) {
		const s = new THREE.SpotLight(0xdfe8ff, 9, 14, Math.PI / 5, 0.7, 1.4);
		s.position.set(0, trussY, z);
		s.target.position.set(0, FY + 1.5, z * 1.3);
		root.add(s, s.target);
	}

	// veľká obrazovka nad tribúnou za kratšou stranou
	const screen = canvasTex(1024, 512);
	const scr = add(new THREE.PlaneGeometry(3.2, 1.6), new THREE.MeshBasicMaterial({ map: screen.t }), -(BX + 3.6), FY + 3.6, 0);
	scr.rotation.y = Math.PI / 2;
	scr.castShadow = false;
	add(new THREE.BoxGeometry(0.12, 1.75, 3.35), dark, -(BX + 3.68), FY + 3.6, 0);
	const screen2 = canvasTex(1024, 512);
	const scr2 = add(new THREE.PlaneGeometry(3.2, 1.6), new THREE.MeshBasicMaterial({ map: screen2.t }), BX + 3.6, FY + 3.6, 0);
	scr2.rotation.y = -Math.PI / 2;
	scr2.castShadow = false;
	add(new THREE.BoxGeometry(0.12, 1.75, 3.35), dark, BX + 3.68, FY + 3.6, 0);

	// svietidlo nad stolom s dvoma obrazovkami (moderný kužeľ: dole užší, hore širší), obrazovky šikmo k tribúnam;
	// spodná strana je svetelný panel, ktorý svieti na stôl
	const lcdBox = new THREE.Group();
	lcdBox.position.set(0, 2.0, 0); // spodok o 40 cm vyššie než pôvodné lampy, aby nezavadzal kamere za tágom (svetlá ostávajú)
	root.add(lcdBox);
	const LW = 3.3; // dĺžka pozdĺž stola
	const BH = 0.26; // polovičná hrúbka dole (šírka svetelného panelu ako pôvodné tienidlá)
	const TH = 0.62; // polovičná hrúbka hore
	const HH = 1.55; // výška
	{
		const sh = new THREE.Shape();
		sh.moveTo(-BH, 0);
		sh.lineTo(BH, 0);
		sh.lineTo(TH, HH);
		sh.lineTo(-TH, HH);
		sh.closePath();
		const geo = new THREE.ExtrudeGeometry(sh, { depth: LW, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 2 });
		geo.translate(0, 0, -LW / 2);
		geo.rotateY(Math.PI / 2); // tvar v rovine z-y, dĺžka pozdĺž x
		const body = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x101217, roughness: 0.35, metalness: 0.75, side: THREE.DoubleSide }));
		body.castShadow = false;
		lcdBox.add(body);
		// svetelný panel dole (svieti na stôl)
		const panel = new THREE.Mesh(new THREE.PlaneGeometry(LW - 0.1, BH * 2 - 0.04), new THREE.MeshBasicMaterial({ color: 0xf4f7ff }));
		panel.rotation.x = Math.PI / 2;
		panel.position.y = -0.028;
		lcdBox.add(panel);
		// tenký modrý LED pás po hornom okraji
		for (const sd of [-1, 1]) {
			const led = new THREE.Mesh(new THREE.BoxGeometry(LW + 0.04, 0.025, 0.025), new THREE.MeshBasicMaterial({ color: 0x3d8bff }));
			led.position.set(0, HH + 0.02, sd * (TH + 0.02));
			lcdBox.add(led);
		}
		// závesy k stropu
		for (const x of [-1.3, 1.3]) {
			const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.0, 8), metal);
			rod.position.set(x, HH + 0.5, 0); // kratšie, svietidlo visí vyššie
			lcdBox.add(rod);
		}
	}
	const lcdOffMat = new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.12, metalness: 0.6 });
	const lcdOnMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
	const lcdTilt = Math.atan2(TH - BH, HH); // sklon steny (obrazovka hľadí šikmo dole k tribúne)
	const lcdLen = Math.hypot(TH - BH, HH);
	const lcdH = Math.min(lcdLen - 0.12, (LW - 0.2) * (9 / 16));
	const lcds = [];
	for (const sd of [-1, 1]) {
		const scr = new THREE.Mesh(new THREE.PlaneGeometry(lcdH * (16 / 9), lcdH), lcdOffMat);
		const off = 0.03; // kúsok pred stenou
		// stred šikmej steny a jej normála (von a mierne dole); obrazovka kúsok pred stenou, natočená po normále
		const n = new THREE.Vector3(0, -Math.sin(lcdTilt), sd * Math.cos(lcdTilt));
		scr.position.set(0, HH / 2, sd * (BH + TH) / 2).addScaledVector(n, off + 0.025);
		scr.up.set(0, 1, 0);
		scr.lookAt(scr.position.clone().add(n)); // predná strana roviny (+z) hľadí po normále
		scr.castShadow = false;
		lcdBox.add(scr);
		lcds.push(scr);
	}
	/** Obrazovky: on = zapnuté, tex = textúra s pohľadom (null = čierne). */
	const setLcd = (on, tex) => {
		const want = on && tex ? tex : null;
		if (lcdOnMat.map !== want) {
			lcdOnMat.map = want;
			lcdOnMat.needsUpdate = true;
		}
		for (const p of lcds) {
			p.material = want ? lcdOnMat : lcdOffMat;
		}
	};

	// otočný zelený reflektor na konštrukcii (zapína divák F12): úzky lúč pomaly krúži po hale, stôl obchádza
	// poloha lúča sa počíta z času (Date.now), takže ho všetci vidia na rovnakom mieste
	const SPOT_SRC = new THREE.Vector3(0, trussY - 0.25, -2.4);
	const SPOT_ANG = 0.075; // polovičný uhol kužeľa (asi 4,3°)
	const spotHead = add(new THREE.CylinderGeometry(0.09, 0.13, 0.26, 16), metal, SPOT_SRC.x, SPOT_SRC.y, SPOT_SRC.z);
	spotHead.castShadow = false;
	const spotLight = new THREE.SpotLight(0x39ff6a, 0, 22, SPOT_ANG, 0.35, 1.2);
	spotLight.position.copy(SPOT_SRC);
	root.add(spotLight, spotLight.target);
	const spotGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
	spotGeo.translate(0, -0.5, 0); // vrchol kužeľa v reflektore, lúč ide po -y
	{
		const pos = spotGeo.attributes.position;
		for (let i = 0; i < pos.count; i++) {
			const t = -pos.getY(i); // 0 pri reflektore, 1 na konci
			const r = 0.04 + t; // úzky pri šošovke, rozširuje sa
			pos.setX(i, pos.getX(i) * r);
			pos.setZ(i, pos.getZ(i) * r);
		}
	}
	const spotBeam = new THREE.Mesh(spotGeo, new THREE.MeshBasicMaterial({ color: 0x39ff6a, transparent: true, opacity: 0.09, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
	spotBeam.castShadow = false;
	spotBeam.visible = false;
	spotBeam.renderOrder = 2;
	root.add(spotBeam);
	let spotWant = false;
	let spotK = 0; // plynulé rozsvietenie a zhasnutie
	const spotDown = new THREE.Vector3(0, -1, 0);
	const spotT = new THREE.Vector3();
	/** Reflektor zapnutý alebo vypnutý. */
	const setSpot = (on) => {
		spotWant = !!on;
	};
	const spotUpdate = (dt) => {
		spotK = Math.max(0, Math.min(1, spotK + (spotWant ? dt : -dt) * 2));
		spotBeam.visible = spotK > 0.01;
		spotLight.intensity = spotK * 160;
		if (!spotBeam.visible) {
			return;
		}
		// oblúk po hale na strane reflektora (tribúna za ním a kratšie konce), tam a späť; na druhú stranu nesvieti,
		// lúč by tam prešiel cez svietidlo s obrazovkami. Stôl (|x| < 2,1, |z| < 1,2) nikdy.
		const ph = ((Date.now() / 1000) / 40) % 1; // tam a späť za 40 s
		const a = Math.PI - 0.15 + (1 - Math.abs(2 * ph - 1)) * (Math.PI + 0.3);
		const ex = 6.2 + Math.sin(a * 3) * 0.6;
		const ez = 5.0 + Math.sin(a * 2) * 0.8;
		spotT.set(Math.cos(a) * ex, FY + 1.1 + Math.sin(a * 5) * 0.4, Math.sin(a) * ez);
		spotLight.target.position.copy(spotT);
		const d = spotT.clone().sub(SPOT_SRC);
		const len = d.length();
		spotBeam.position.copy(SPOT_SRC);
		spotBeam.quaternion.setFromUnitVectors(spotDown, d.normalize());
		const r = Math.tan(SPOT_ANG) * len;
		spotBeam.scale.set(r, len, r);
		spotBeam.material.opacity = 0.12 * spotK;
		spotHead.quaternion.copy(spotBeam.quaternion);
	};

	// stolík rozhodcu (0.37.4: úplne v rohu pri mantineloch, aby nezavadzal pri stole) a stoličky hráčov
	const RTX = 3.65;
	const RTZ = BZ - 0.3;
	const wood = new THREE.MeshStandardMaterial({ color: 0x2a1508, roughness: 0.4 });
	add(new THREE.BoxGeometry(0.9, 0.04, 0.45), wood, RTX, FY + 0.74, RTZ);
	for (const sx of [-1, 1]) {
		add(new THREE.BoxGeometry(0.04, 0.72, 0.4), wood, RTX + sx * 0.42, FY + 0.36, RTZ);
	}
	const glass = new THREE.MeshStandardMaterial({ color: 0xe8f4ff, transparent: true, opacity: 0.25, roughness: 0.05, depthWrite: false });
	// jeden pohár s vodou na kraji stolíka (hráči majú vodu na svojich stolíkoch pri kreslách)
	const water = new THREE.MeshStandardMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0.55, roughness: 0.05, metalness: 0 });
	for (const gx of [RTX + 0.36]) {
		add(new THREE.CylinderGeometry(0.035, 0.03, 0.12, 20, 1, true), glass, gx, FY + 0.82, RTZ).castShadow = false;
		add(new THREE.CylinderGeometry(0.031, 0.029, 0.075, 20), water, gx, FY + 0.76 + 0.04, RTZ).castShadow = false;
		const lem = lemonInGlass(0.031, FY + 0.8375, FY + 0.88);
		lem.position.set(gx, 0, RTZ);
		root.add(lem);
	}
	// F1: blok (notes so špirálou) s klávesmi a ovládaním, leží na stolíku medzi pohármi (text čitateľný od stola)
	const PAPER = { x: RTX, z: RTZ, w: 0.3, h: 0.4 };
	// 0.27.0: blok má viac strán (listuje sa šípkami ← →): klávesy, správanie hráča, situácie v hre
	const PAD_PAGES = 3;
	let padPage = 0;
	const paper = canvasTex(900, 1200);
	const drawPaper = () => {
		const g = paper.g;
		const w = paper.c.width;
		const h = paper.c.height;
		g.clearRect(0, 0, w, h);
		// papier s jemným tieňovaním, linajkami a červeným okrajom
		const bg = g.createLinearGradient(0, 0, w, h);
		bg.addColorStop(0, '#fbf8ef');
		bg.addColorStop(1, '#efe9d8');
		g.fillStyle = bg;
		g.fillRect(0, 0, w, h);
		g.strokeStyle = '#bcd3ea';
		g.lineWidth = 2;
		for (let y = 200; y < h - 20; y += 44) {
			g.beginPath();
			g.moveTo(0, y);
			g.lineTo(w, y);
			g.stroke();
		}
		g.strokeStyle = '#e59a9a';
		g.lineWidth = 3;
		g.beginPath();
		g.moveTo(96, 90);
		g.lineTo(96, h);
		g.stroke();
		// špirála hore
		g.fillStyle = '#1f2a44';
		g.fillRect(0, 0, w, 52);
		for (let x = 40; x < w - 20; x += 46) {
			g.fillStyle = '#efe9d8';
			g.beginPath();
			g.arc(x, 70, 9, 0, Math.PI * 2);
			g.fill();
			const rg = g.createLinearGradient(x - 8, 0, x + 8, 0);
			rg.addColorStop(0, '#8d939c');
			rg.addColorStop(0.5, '#f3f5f8');
			rg.addColorStop(1, '#7c828b');
			g.strokeStyle = rg;
			g.lineWidth = 7;
			g.beginPath();
			g.ellipse(x, 44, 8, 30, 0, Math.PI * 0.5, Math.PI * 1.5, true);
			g.stroke();
		}
		// hlavička
		const titles = [_t('Klávesy a ovládanie'), _t('Správanie hráča'), _t('Situácie v hre')];
		g.textAlign = 'left';
		g.fillStyle = '#b3121f';
		g.font = 'bold 22px Arial, sans-serif';
		g.fillText(_t('MY SNOOKER · ŠTADIÓN'), 120, 118);
		g.fillStyle = '#1d3f8f';
		g.font = 'bold 50px Georgia, serif';
		g.fillText(titles[padPage], 120, 172);
		let y = 240;
		const head = (t) => {
			g.fillStyle = '#b3121f';
			g.font = 'bold 30px Georgia, serif';
			g.fillText(t, 120, y);
			y += 44;
		};
		const row = (k, t, kw = 325) => {
			g.fillStyle = '#1d3f8f';
			g.font = 'bold 27px Arial, sans-serif';
			g.fillText(k, 120, y - 8);
			g.fillStyle = '#23262e';
			g.font = '27px Arial, sans-serif';
			g.fillText(t, kw, y - 8);
			y += 44;
		};
		const box = (t) => {
			y += 14;
			g.fillStyle = '#fde8e8';
			g.strokeStyle = '#b3121f';
			g.lineWidth = 3;
			g.beginPath();
			g.roundRect(118, y - 40, w - 160, 64, 10);
			g.fill();
			g.stroke();
			g.fillStyle = '#b3121f';
			g.font = 'bold 28px Arial, sans-serif';
			g.textAlign = 'center';
			g.fillText(t, 118 + (w - 160) / 2, y + 2);
			g.textAlign = 'left';
		};
		if (padPage === 0) {
			head(_t('Klávesy'));
			row('F1', _t('tento blok (← → listovať)'));
			row('F2', _t('môj stojan s tágami'));
			row('F3', _t('krieda a nádstavce'));
			row('F4', _t('skóre na veľkej obrazovke'));
			row('F7', _t('moje kreslo'));
			row('F12', _t('bodové svetlá (na ťahu)'));
			row('Tab', _t('pohľad zhora'));
			row(_t('Medzerník'), _t('voľná kamera'));
			row(_t('Ctrl'), _t('voľná myš, klik na predmety'));
			row('Esc', _t('menu  ·  F5 obnoviť  ·  F11 celá obrazovka'));
			y += 10;
			head(_t('Myš'));
			row(_t('Pohyb'), _t('mierenie (Shift jemnejšie)'));
			row(_t('Ľavé drž'), _t('odtiahni tágo a pošli ho dopredu'));
			row(_t('Koliesko drž'), _t('miesto úderu na bielej (falša)'));
			row(_t('Shift+koliesko'), _t('uhol tága (swerve, massé)'));
			row(_t('Pravé drž'), _t('posun pohľadu okolo gule'));
			row(_t('Koliesko'), _t('priblíženie a oddialenie'));
			box(_t('Na úder máš {n} sekúnd, inak faul za čas. Bez času sa hrá, len keď ho vypnú obaja hráči.', { n: clock }));
		} else if (padPage === 1) {
			head(_t('Klávesy hráča (v partii)'));
			row('N', _t('napiť sa vody: ďalší úder falša 15×'), 230);
			row('G', _t('grgnúť: diváci aj Rudo sú pohoršení'), 230);
			row('H', _t('prdnúť: súperovi sa 3 s vlní obraz'), 230);
			row('T', _t('telefón: účet, úspechy a XP'), 230);
			row(_t('Mobil'), _t('tlačidlo s pohárom vľavo'), 230);
			y += 10;
			head(_t('Nešportové správanie v lige (G a H)'));
			row('1.', _t('bez trestu'), 230);
			row('2.', _t('napomenutie rozhodcom'), 230);
			row('3.', _t('súper +4 body'), 230);
			row('4.', _t('súper +4 a posledné upozornenie'), 230);
			row('5.', _t('súper +4 body'), 230);
			row('6.', _t('diskvalifikácia, súper vyhráva'), 230);
			box(_t('Voda sa netrestá. Prehrešky počíta server.'));
		} else {
			head(_t('Na farbu (po červenej)'));
			row(_t('Farba'), _t('body za farbu, ktorá spadne,'), 290);
			row('', _t('aj keď ju potopí iná farba'), 290);
			row(_t('Dve farby'), _t('naraz spadnuté sú faul'), 290);
			y += 10;
			head(_t('Po súperovom faule'));
			row(_t('Hrám ja'), _t('hráš, ako gule stoja'), 290);
			row(_t('Súper hrá'), _t('gule sa vrátia pred faul'), 290);
			y += 10;
			head(_t('Skokový úder'));
			row(_t('Bod dole'), _t('sila 70 %+, s kriedou a vodou vyššie'), 290);
			y += 10;
			head(_t('Uhol tága a falša'));
			row('8 – 25°', _t('swerve: mierny oblúk'), 290);
			row('45 – 80°', _t('massé: veľký oblúk, bez kriedy šmyk'), 290);
			y += 10;
			head(_t('Potrebuješ snookery'));
			row(_t('Vzdať'), _t('súper vyhrá frame (alebo partiu)'), 290);
			row(_t('Pokračovať'), _t('rozhodca a diváci zareagujú'), 290);
		}
		g.fillStyle = '#5c6270';
		g.font = 'italic 25px Georgia, serif';
		g.textAlign = 'center';
		g.fillText(_t('Strana {a} / {b}  ·  ← → listovať  ·  vľavo pravidlá, vpravo body ligy', { a: padPage + 1, b: PAD_PAGES }), w / 2 + 40, h - 72);
		g.fillText(_t('F1 alebo Esc: späť do hry'), w / 2 + 40, h - 32);
		paper.t.needsUpdate = true;
	};
	drawPaper();
	// pero vedľa bloku
	const pen = new THREE.Group();
	const penBody = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.14, 14), new THREE.MeshStandardMaterial({ color: 0x14223f, roughness: 0.3, metalness: 0.4 }));
	penBody.rotation.z = Math.PI / 2;
	pen.add(penBody);
	const penTip = new THREE.Mesh(new THREE.ConeGeometry(0.0055, 0.018, 14), new THREE.MeshStandardMaterial({ color: 0xc9a54a, roughness: 0.3, metalness: 0.8 }));
	penTip.rotation.z = Math.PI / 2;
	penTip.position.x = 0.079;
	pen.add(penTip);
	pen.position.set(PAPER.x - PAPER.w / 2 - 0.03, FY + 0.767, PAPER.z + 0.02);
	pen.rotation.y = Math.PI / 2 - 0.25;
	root.add(pen);
	const paperMesh = add(new THREE.PlaneGeometry(PAPER.w, PAPER.h), new THREE.MeshStandardMaterial({ map: paper.t, roughness: 0.85 }), PAPER.x, FY + 0.762, PAPER.z);
	paperMesh.rotation.set(-Math.PI / 2, 0, Math.PI); // horný okraj ďalej od stola (+z)
	paperMesh.castShadow = false;
	// hráči: hráč 1 (strana 0) v rohu -x pri dlhej strane +z, hráč 2 (strana 1) oproti v rohu +x pri dlhej strane -z;
	// každý má svoju stoličku (F7) a vedľa nej svoj stojan s tágami do zápasu (F2), tágo v ruke na stojane chýba
	const chairMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1f, roughness: 0.5 });
	const PL = [
		{ chair: [-3.35, BZ + 0.88], dz: 1, stand: [-4.45, BZ + 0.82], rot: Math.PI / 2 },
		{ chair: [3.35, -(BZ + 0.88)], dz: -1, stand: [4.45, -(BZ + 0.82)], rot: -Math.PI / 2 },
	];
	// 0.37.0: kreslo, stolík a stojan hráča stoja na čiernom vyvýšenom pódiu (od 0.37.3 v rohu tribúny pri divákoch) (PY nad podlahou) s modrou LED hranou
	const PY = FY + PODIUM_H;
	const podMat = new THREE.MeshStandardMaterial({ color: 0x08090c, roughness: 0.4, metalness: 0.25 });
	const podLed = new THREE.MeshBasicMaterial({ color: 0x3d8bff });
	for (const p of PL) {
		const sg = Math.sign(p.chair[0]); // x: -1 hráč 1, +1 hráč 2 (zrkadlovo)
		const sz = Math.sign(p.chair[1]); // z: +1 hráč 1, -1 hráč 2
		// 0.37.3: pódium je za mantinelom v rohu tribúny (kde nie sú stoličky ani stupne)
		const x0 = 2.35;
		const x1 = 4.85;
		const z0 = BZ + 0.08;
		const z1 = BZ + 1.36;
		const w = x1 - x0;
		const d = z1 - z0;
		const cx = sg * (x0 + w / 2);
		const cz = sz * (z0 + d / 2);
		add(new THREE.BoxGeometry(w, PODIUM_H, d), podMat, cx, FY + PODIUM_H / 2, cz);
		// LED hrana po hornom okraji na stranách k stolu
		add(new THREE.BoxGeometry(w, 0.012, 0.012), podLed, cx, PY - 0.006, sz * (z0 - 0.003)).castShadow = false;
		add(new THREE.BoxGeometry(0.012, 0.012, d), podLed, sg * (x0 - 0.003), PY - 0.006, cz).castShadow = false;
		// 0.38.5: schodík na pódium z uličky pred prvým radom (bočná strana pódia bližšie k stredu)
		add(new THREE.BoxGeometry(0.3, PODIUM_H / 2, 0.42), podMat, sg * (x0 - 0.15), FY + PODIUM_H / 4, sz * (BZ + 0.3));
		add(new THREE.BoxGeometry(0.012, 0.012, 0.42), podLed, sg * (x0 - 0.303), FY + PODIUM_H / 2 - 0.006, sz * (BZ + 0.3)).castShadow = false;
	}
	// kreslo hráča: čalúnené (tmavá koža), sedák, vysoké operadlo a opierky rúk, operadlo ďalej od stola
	const leather = new THREE.MeshStandardMaterial({ color: 0x3a1d14, roughness: 0.45, metalness: 0.05 });
	for (const p of PL) {
		const [cx, cz] = p.chair;
		const dz = p.dz;
		add(new THREE.BoxGeometry(0.66, 0.16, 0.6), chairMat, cx, PY + 0.08, cz); // podstava
		add(new THREE.BoxGeometry(0.58, 0.16, 0.56), leather, cx, PY + 0.32, cz - dz * 0.01); // sedák
		const back = add(new THREE.BoxGeometry(0.66, 0.78, 0.14), leather, cx, PY + 0.7, cz + dz * 0.26); // operadlo
		back.rotation.x = -dz * 0.12; // mierne sklonené dozadu
		for (const sx of [-1, 1]) {
			add(new THREE.BoxGeometry(0.1, 0.24, 0.6), leather, cx + sx * 0.33, PY + 0.44, cz); // opierky rúk
		}
	}
	// stolík pri kresle každého hráča: pohár vody a menovka (stojaca kartička z oboch strán s menom hráča)
	const plates = PL.map((p) => {
		const [cx, cz] = p.chair;
		const tx = cx - Math.sign(cx) * 0.62; // bližšie k stredu (k stolu)
		const top = PY + 0.56;
		add(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 28), wood, tx, top - 0.015, cz);
		add(new THREE.CylinderGeometry(0.03, 0.05, top - PY - 0.03, 12), wood, tx, PY + (top - PY - 0.03) / 2, cz);
		add(new THREE.CylinderGeometry(0.16, 0.18, 0.02, 24), wood, tx, PY + 0.01, cz);
		add(new THREE.CylinderGeometry(0.035, 0.03, 0.12, 20, 1, true), glass, tx + 0.11, top + 0.06, cz - p.dz * 0.06).castShadow = false;
		add(new THREE.CylinderGeometry(0.031, 0.029, 0.075, 20), water, tx + 0.11, top + 0.04, cz - p.dz * 0.06).castShadow = false;
		const lem = lemonInGlass(0.031, top + 0.0775, top + 0.12);
		lem.position.set(tx + 0.11, 0, cz - p.dz * 0.06);
		root.add(lem);
		// menovka: dve šikmé kartičky (strecha), text z oboch strán
		const card = canvasTex(512, 160, (g, w, h) => {
			g.fillStyle = '#f7f4ea';
			g.fillRect(0, 0, w, h);
		});
		const cardMat = new THREE.MeshStandardMaterial({ map: card.t, roughness: 0.7 });
		const tent = new THREE.Group();
		tent.position.set(tx - 0.06, top + 0.001, cz + p.dz * 0.04);
		tent.rotation.y = p.dz > 0 ? Math.PI : 0; // čelom k stolu
		for (const sgn of [-1, 1]) {
			const m = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.075), cardMat);
			m.position.set(0, 0.034, sgn * 0.0135);
			m.rotation.set(sgn * -0.37, sgn > 0 ? 0 : Math.PI, 0);
			tent.add(m);
		}
		root.add(tent);
		return { card, cardMat, key: '' };
	});
	/** Menovky hráčov na stolíkoch: names [strana 0, strana 1], roles ('admin' = pod menom nápis ADMIN), elos = ELO pod menom. */
	const setNames = (names, roles = [], elos = []) => {
		plates.forEach((pl, i) => {
			const name = (names && names[i]) || '';
			const elo = Number(elos && elos[i]) || 0;
			const role = [roles[i] || '', elo ? 'ELO ' + elo : ''].filter(Boolean).join(' · ');
			const key = name + '|' + role;
			if (key === pl.key) {
				return;
			}
			pl.key = key;
			const g = pl.card.g;
			const w = pl.card.c.width;
			const h = pl.card.c.height;
			g.fillStyle = '#f7f4ea';
			g.fillRect(0, 0, w, h);
			g.strokeStyle = '#b8923e';
			g.lineWidth = 6;
			g.strokeRect(8, 8, w - 16, h - 16);
			g.fillStyle = '#1b1e26';
			g.textAlign = 'center';
			g.textBaseline = 'middle';
			let fs = 64;
			g.font = `700 ${fs}px Georgia, serif`;
			while (fs > 26 && g.measureText(name).width > w - 50) {
				fs -= 4;
				g.font = `700 ${fs}px Georgia, serif`;
			}
			g.fillText(name || '', w / 2, role ? h / 2 - 14 : h / 2);
			if (role) {
				g.fillStyle = '#b8923e';
				g.font = '700 30px Arial, sans-serif';
				g.fillText(role, w / 2, h / 2 + 40);
			}
			pl.card.t.needsUpdate = true;
		});
	};
	// rozhodca: stojí na jednom z 12 stanovíšť okolo stola a hlavou sleduje bielu; keď by zavadzal tágu
	// (alebo stál medzi kamerou za tágom a stolom), obíde stôl na najbližšie voľné stanovište
	const RX0 = 2.85; // obdĺžnik, po ktorom chodí okolo stola (asi meter od rámu)
	const RZ0 = 2.0;
	const PER = 4 * (RX0 + RZ0); // obvod
	/** Bod na obvode podľa vzdialenosti s (0 = roh -x,-z, ide po -z strane k +x, potom +x koniec...). */
	const perPoint = (sv) => {
		let t = ((sv % PER) + PER) % PER;
		if (t < 2 * RX0) {
			return { x: -RX0 + t, z: -RZ0 };
		}
		t -= 2 * RX0;
		if (t < 2 * RZ0) {
			return { x: RX0, z: -RZ0 + t };
		}
		t -= 2 * RZ0;
		if (t < 2 * RX0) {
			return { x: RX0 - t, z: RZ0 };
		}
		t -= 2 * RX0;
		return { x: -RX0, z: RZ0 - t };
	};
	const perS = (x, z) => {
		if (Math.abs(z + RZ0) < 1e-3) {
			return x + RX0;
		}
		if (Math.abs(x - RX0) < 1e-3) {
			return 2 * RX0 + z + RZ0;
		}
		if (Math.abs(z - RZ0) < 1e-3) {
			return 2 * RX0 + 2 * RZ0 + RX0 - x;
		}
		return 4 * RX0 + 2 * RZ0 + RZ0 - z;
	};
	// stanovištia: po tri pri kratších stranách (prednosť), po tri na dlhých stranách (side = 1, len v núdzi)
	const REF_SPOTS = [
		// pri kratších stranách stola (nezavadzia divákom na dlhých tribúnach); dlhé strany len v núdzi
		[RX0, 0, 0], [RX0, 0.55, 0], [RX0, -0.55, 0],
		[-RX0, 0, 0], [-RX0, 0.55, 0], [-RX0, -0.55, 0],
		[-1.1, RZ0, 1], [0.2, RZ0, 1], [1.3, RZ0, 1],
		[-1.3, -RZ0, 1], [-0.2, -RZ0, 1], [1.1, -RZ0, 1],
	].map(([x, z, side]) => ({ x, z, side, s: perS(x, z) }));
	const referee = buildReferee();
	let refReal = null; // realistický model rozhodcu (0.38.0)
	let realPeople = true;
	root.add(referee);
	const refHead = referee.userData.head;
	refHead.rotation.order = 'YXZ'; // najprv otočenie do strany, potom sklon dole
	const ref = { s: REF_SPOTS[0].s, target: REF_SPOTS[0].s, walk: 0, yaw: Math.PI };
	let refSc = null; // scenár rozhodcu (animácia stavania gúľ): { x, z, yaw, walk, arm } alebo null
	let refPlacing = false; // hráč kladie bielu (biela v ruke): stojí pri D na kratšej strane -x
	/**
	 * Zavadzia rozhodca na mieste (x, z) hráčovi? Pás za bielou v smere tága (tágo, hráč, nástavec a kamera,
	 * 0.25.3: širší), pri kladení bielej aj celý koniec stola pri D.
	 */
	let beamsOn = false; // 0.66.6
	const camBeamV = new THREE.Vector3();
	const refBlocked = (x, z, cb, dir) => {
		if (refPlacing && x < -1.2 && Math.abs(z) < 1.4) {
			return true;
		}
		if (dir === null || dir === undefined) {
			return false;
		}
		const dx = Math.cos(dir);
		const dz = Math.sin(dir);
		const vx = x - cb.p.x;
		const vz = z - cb.p.z;
		const behind = -(vx * dx + vz * dz); // dozadu od bielej (kde je tágo, hráč a kamera)
		const lat = Math.abs(vx * dz - vz * dx);
		return behind > -0.4 && behind < 3.0 && lat < 1.1;
	};
	/**
	 * Prejde rozhodca z from do to smerom sg (+1/-1) bez toho, aby vošiel hráčovi do cesty? Úsek, v ktorom už stojí
	 * (odchod z cesty), sa nepočíta.
	 */
	const refPathFree = (from, to, sg, cb, dir) => {
		const len = (((to - from) * sg) % PER + PER) % PER;
		let leaving = true;
		for (let t = 0; t <= len + 1e-6; t += 0.1) {
			const p = perPoint(from + sg * Math.min(t, len));
			const b = refBlocked(p.x, p.z, cb, dir);
			if (!b) {
				leaving = false;
			} else if (!leaving) {
				return false;
			}
		}
		return true;
	};
	/** Najkratší voľný smer z from do to: { sg, len } alebo null (oba smery idú hráčovi do cesty). */
	const refFreeWay = (from, to, cb, dir) => {
		let best = null;
		for (const sg of [1, -1]) {
			const len = (((to - from) * sg) % PER + PER) % PER;
			if ((!best || len < best.len) && refPathFree(from, to, sg, cb, dir)) {
				best = { sg, len };
			}
		}
		return best;
	};
	/** Najbližšie voľné stanovište (po obvode); rovnaký výpočet u všetkých hráčov aj divákov. */
	const refChoose = (cb, dir) => {
		const cur = perPoint(ref.target);
		const curEnd = Math.abs(Math.abs(cur.x) - RX0) < 0.05; // stojí pri kratšej strane
		if (curEnd && !refBlocked(cur.x, cur.z, cb, dir)) {
			return ref.target;
		}
		let best = null;
		for (const sp of REF_SPOTS) {
			if (refBlocked(sp.x, sp.z, cb, dir)) {
				continue;
			}
			const way = refFreeWay(ref.s, sp.s, cb, dir); // cesta tam nesmie viesť popri hráčovi
			if (!way) {
				continue;
			}
			const d = way.len + sp.side * 20 + sidePen(sp.x, sp.z) * 3; // kratšie strany majú prednosť, dlhé strany (pred divákmi) len v núdzi, so skutočnými divákmi až nakoniec
			if (!best || d < best.d) {
				best = { d, s: sp.s };
			}
		}
		return best ? best.s : ref.target;
	};
	/**
	 * Miesto pri gule, na ktorú sa mieri: najbližší bod obvodu (okolo celého stola) k mierenej guli, ktorý
	 * nezavadzia tágu. null = taký bod nie je (rozhodca ostane podľa stanovíšť).
	 */
	const refNear = (ball, cb, dir) => {
		const cands = [
			{ x: Math.max(-RX0, Math.min(RX0, ball.p.x)), z: -RZ0 },
			{ x: Math.max(-RX0, Math.min(RX0, ball.p.x)), z: RZ0 },
			{ x: -RX0, z: Math.max(-RZ0, Math.min(RZ0, ball.p.z)) },
			{ x: RX0, z: Math.max(-RZ0, Math.min(RZ0, ball.p.z)) },
		];
		let best = null;
		for (const c of cands) {
			if (refBlocked(c.x, c.z, cb, dir) || !refFreeWay(ref.s, perS(c.x, c.z), cb, dir)) {
				continue; // miesto alebo cesta k nemu zavadzia hráčovi
			}
			const d = Math.hypot(c.x - ball.p.x, c.z - ball.p.z) + sidePen(c.x, c.z);
			if (!best || d < best.d) {
				best = { d, s: perS(c.x, c.z) };
			}
		}
		return best ? best.s : null;
	};
	// skutoční diváci na dlhých stranách (+z a -z): rozhodca tadiaľ nechodí, a keď musí, ide stranou s menej ľuďmi
	const realSide = { pos: 0, neg: 0 };
	/** Postih miesta na obvode (x, z): dlhá strana so skutočnými divákmi je drahá, viac ľudí = drahšia. */
	const sidePen = (x, z) => {
		if (Math.abs(Math.abs(z) - RZ0) > 0.01 || Math.abs(x) > RX0 - 0.01) {
			return 0; // kratšia strana alebo roh
		}
		const n = z > 0 ? realSide.pos : realSide.neg;
		return n > 0 ? 6 + n * 0.5 : 0;
	};
	/** Smer chôdze po obvode k cieľu (+1 alebo -1): kratšia cesta, ale strana so skutočnými divákmi sa obchádza. */
	const refRoute = (from, to) => {
		let best = 1;
		let bestC = Infinity;
		for (const sg of [1, -1]) {
			let len = (((to - from) * sg) % PER + PER) % PER;
			let c = len;
			for (let t = 0.1; t < len; t += 0.1) {
				const p = perPoint(from + sg * t);
				c += sidePen(p.x, p.z) * 0.1;
			}
			if (c < bestC) {
				bestC = c;
				best = sg;
			}
		}
		return best;
	};
	const refAim = { id: -1, t: 0, lock: 0, s: 0 }; // mierená guľa, ako dlho sa na ňu mieri; lock = koľko ešte ostane pri guli
	const REF_WAIT = 2.5; // sekundy mierenia na tú istú guľu, kým sa rozhodca rozhodne ísť k nej
	const REF_REST = 8; // po každom presune postojí aspoň toľko sekúnd
	const REF_STAY = 10; // pri guli ostane aspoň toľko sekúnd (aj keď sa mierenie zmení), kým nezavadzia tágu
	const placeRef = () => {
		const p = perPoint(ref.s);
		referee.position.set(p.x, FY, p.z);
	};
	placeRef();
	/**
	 * Podsvietenie stojana (F2), varianty: 1 teplé LED lišty (mäkké svetlo z horného držiaka dole po tágach),
	 * 2 reflektor zhora (široký mäkký kužeľ zo stropu), 3 bočné svetlá (dva šikmé lúče zľava a sprava),
	 * 4 podsvietená zadná doska (tágá sa rysujú proti teplému panelu) s jemným svetlom spredu.
	 */
	const RACK_STYLES = {
		1: { led: 1, spots: [{ p: [0, 1.16, 0.22], t: [0, 0.1, 0.02], i: 7, a: 1.2 }], panel: 0 },
		2: { led: 0.35, spots: [{ p: [0, 3.4, 1.0], t: [0, 0.55, -0.05], i: 45, a: 0.4 }], panel: 0 },
		3: { led: 0.35, spots: [{ p: [-0.95, 1.7, 0.85], t: [0.15, 0.6, -0.1], i: 10, a: 0.55 }, { p: [0.95, 1.7, 0.85], t: [-0.15, 0.6, -0.1], i: 10, a: 0.55 }], panel: 0 },
		4: { led: 0.6, spots: [{ p: [0, 2.2, 1.6], t: [0, 0.6, -0.1], i: 4, a: 0.6 }], panel: 0.5 },
	};
	let rackStyle = 2; // vybraté: reflektor zhora
	const applyRackStyle = (L) => {
		const S = RACK_STYLES[rackStyle];
		L.spots.forEach((l, i) => {
			const d = S.spots[i];
			l.userData.max = d ? d.i : 0;
			if (d) {
				l.position.set(...d.p);
				l.target.position.set(...d.t);
				l.angle = d.a;
			}
		});
		L.style = S;
		L.k = -1; // prepočítať
	};
	const stands = PL.map((p) => {
		const stand = new THREE.Group();
		stand.position.set(p.stand[0], PY, p.stand[1]);
		stand.rotation.y = p.rot; // predná strana k stolu
		root.add(stand);
		add(new THREE.BoxGeometry(1.0, 0.06, 0.32), wood, 0, 0.03, 0, stand); // podstavec s miskami
		add(new THREE.BoxGeometry(1.0, 1.25, 0.04), wood, 0, 0.66, -0.13, stand); // zadná doska
		add(new THREE.BoxGeometry(1.04, 0.05, 0.14), wood, 0, 1.12, -0.07, stand); // horný držiak
		const glow = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.06, 32), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9 }));
		glow.rotation.x = -Math.PI / 2;
		glow.visible = false;
		stand.add(glow);
		// podsvietenie stojana (F2 výber tága): LED lišta v hornom držiaku a bodové svetlo spredu na tágá
		const ledMat = new THREE.MeshBasicMaterial({ color: 0x2a2620 });
		add(new THREE.BoxGeometry(0.96, 0.018, 0.02), ledMat, 0, 1.092, 0.0, stand);
		const ledLow = new THREE.MeshBasicMaterial({ color: 0x2a2620 });
		add(new THREE.BoxGeometry(0.96, 0.014, 0.02), ledLow, 0, 0.068, 0.15, stand);
		const mkSpot = () => {
			const l = new THREE.SpotLight(0xffe7c2, 0, 5, 0.6, 1, 1.2);
			stand.add(l, l.target);
			return l;
		};
		const spots = [mkSpot(), mkSpot()]; // najviac dve svetlá (variant 3 má dve)
		// panel za tágami (podsvietená zadná doska): teplý prechod od stredu do strán
		const pc = document.createElement('canvas');
		pc.width = 256;
		pc.height = 256;
		const pg = pc.getContext('2d');
		const gr = pg.createRadialGradient(128, 110, 10, 128, 128, 170);
		gr.addColorStop(0, 'rgba(255,190,110,0.9)');
		gr.addColorStop(0.6, 'rgba(230,130,50,0.4)');
		gr.addColorStop(1, 'rgba(200,100,40,0)');
		pg.fillStyle = gr;
		pg.fillRect(0, 0, 256, 256);
		const ptex = new THREE.CanvasTexture(pc);
		ptex.colorSpace = THREE.SRGBColorSpace;
		const panelMat = new THREE.MeshBasicMaterial({ map: ptex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
		const panel = add(new THREE.PlaneGeometry(0.98, 1.08), panelMat, 0, 0.6, -0.108, stand);
		panel.visible = false;
		const L = { on: false, k: 0, ledMat, ledLow, spots, panel, panelMat };
		applyRackStyle(L);
		return { stand, glow, cues: [], light: L };
	});
	/** Stojan hráča (side 0 alebo 1): specs = tágá do zápasu, inHand = tágo v ruke (chýba), sel = zvýraznené (F2). */
	const setRack = (side, specs, inHand, sel) => {
		const st = stands[side ? 1 : 0];
		st.glow.visible = false;
		for (const g of st.cues) {
			st.stand.remove(g);
		}
		st.cues.length = 0;
		(specs || []).slice(0, 4).forEach((spec, i) => {
			if (!spec || spec.id === inHand) {
				return; // tágo v ruke na stojane chýba
			}
			const g = new THREE.Group();
			const on = spec.id === sel;
			g.position.set(-0.33 + i * 0.22, 0.06 + spec.len, on ? 0.04 : -0.06); // F2: vybraté tágo vysunuté dopredu
			if (on) {
				st.glow.position.set(g.position.x, 0.065, 0.04);
				st.glow.visible = true;
			}
			g.rotation.x = Math.PI + 0.04; // špička hore, mierne opreté o držiak
			g.add(buildCueMesh(spec, high));
			st.stand.add(g);
			st.cues.push(g);
		});
	};
	/** Podsvietenie stojana hráča (F2 výber tága): vidia ho aj súper a diváci. */
	const setRackLight = (side, on) => {
		stands[side ? 1 : 0].light.on = !!on;
	};
	const rackLightTick = (dt) => {
		for (const st of stands) {
			const L = st.light;
			const k = Math.max(0, L.k) + ((L.on ? 1 : 0) - Math.max(0, L.k)) * Math.min(1, dt * 6); // plynulé rozsvietenie a zhasnutie
			if (Math.abs(k - L.k) < 1e-4 && (k === 0 || k === 1)) {
				continue;
			}
			L.k = Math.abs(k - (L.on ? 1 : 0)) < 0.002 ? (L.on ? 1 : 0) : k;
			for (const l of L.spots) {
				l.intensity = l.userData.max * L.k;
			}
			L.panel.visible = L.style.panel > 0 && L.k > 0.01;
			L.panelMat.opacity = L.style.panel * L.k;
			const e = L.style.led * L.k;
			L.ledMat.color.setRGB(0.16 + 0.84 * e, 0.15 + 0.78 * e, 0.12 + 0.55 * e);
			L.ledLow.color.copy(L.ledMat.color);
		}
	};
	// pohľady hráča podľa strany: F7 z kresla na stôl, F2 na stojan s tágami
	// kriedovanie v kresle (F3 počas F7): hráč drží tágo šikmo pred kreslom a krieda sa šúcha o špičku; vidia všetci
	const CHALK_T = 2.8;
	const chalkCube = () => {
		const g = new THREE.Group();
		g.add(new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.022), new THREE.MeshStandardMaterial({ color: 0xf4f2ea, roughness: 0.8 })));
		const blue = new THREE.Mesh(new THREE.PlaneGeometry(0.012, 0.012), new THREE.MeshStandardMaterial({ color: 0x2f6fd6, roughness: 0.95 }));
		g.userData.blue = blue.material;
		blue.position.y = -0.0111;
		blue.rotation.x = Math.PI / 2; // modrá krieda dole, na špičke
		g.add(blue);
		return g;
	};
	const chairChalks = PL.map((p) => {
		const [cx, cz] = p.chair;
		// smer od kresla k stolu a kolmica (tágo trochu bokom, aby nezakrylo stôl)
		const d = new THREE.Vector2(-cx * 0.7, -cz).normalize();
		const side = new THREE.Vector2(-d.y, d.x);
		const tip = new THREE.Vector3(cx + d.x * 0.5 + side.x * 0.34, PY + 1.12, cz + d.y * 0.5 + side.y * 0.34);
		const butt = new THREE.Vector3(cx + d.x * 0.85 + side.x * 0.42, PY + 0.02, cz + d.y * 0.85 + side.y * 0.42);
		const g = new THREE.Group();
		g.position.copy(tip);
		g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), butt.clone().sub(tip).normalize());
		g.visible = false;
		root.add(g);
		const cube = chalkCube();
		cube.visible = false;
		root.add(cube);
		return { g, cube, tip, axis: tip.clone().sub(butt).normalize(), t: -1, specId: '' };
	});
	/** Hráč (side) začne kriedovať tágo spec v kresle; animácia trvá CHALK_T sekúnd. */
	const chairChalk = (side, spec, color) => {
		const c = chairChalks[side ? 1 : 0];
		c.cube.userData.blue.color.setHex(typeof color === 'number' ? color : 0x2f6fd6); // farba kriedy hráča
		if (spec && spec.id !== c.specId) {
			c.g.clear();
			c.g.add(buildCueMesh(spec, false));
			c.specId = spec.id;
		}
		if (c.g.children.length) {
			c.t = 0;
		}
	};
	const chairChalkTick = (dt) => {
		for (const c of chairChalks) {
			if (c.t < 0) {
				continue;
			}
			c.t += dt;
			const t = c.t;
			if (t >= CHALK_T) {
				c.t = -1;
				c.g.visible = false;
				c.cube.visible = false;
				continue;
			}
			const ease = (x) => x * x * (3 - 2 * x);
			const show = ease(Math.min(1, t / 0.35, (CHALK_T - t) / 0.35));
			c.g.visible = true;
			c.g.position.copy(c.tip).y -= (1 - show) * 0.3; // tágo sa zdvihne pred kreslo a na konci odloží
			const near = ease(Math.min(1, Math.max(0, (t - 0.45) / 0.35), Math.max(0, (CHALK_T - 0.45 - t) / 0.35)));
			const rub = t > 0.8 && t < CHALK_T - 0.8 ? 1 : 0;
			const a = t * 12;
			c.cube.visible = near > 0.01;
			c.cube.position.copy(c.g.position).addScaledVector(c.axis, 0.011 + (1 - near) * 0.08);
			c.cube.position.x += Math.cos(a) * 0.0015 * rub;
			c.cube.position.z += Math.sin(a) * 0.0015 * rub;
			c.cube.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), c.axis.clone().negate());
			c.cube.rotateY(rub * Math.sin(a * 0.5) * 0.6); // krieda sa pri šúchaní pootáča
		}
	};
	const sideViews = PL.map((p) => {
		const [cx, cz] = p.chair;
		const [sx, sz] = p.stand;
		const ax = Math.sign(-sx); // stojan je natočený k stolu (+x alebo -x)
		return {
			chair: { pos: new THREE.Vector3(cx, PY + 1.5, cz + p.dz * 0.05), look: new THREE.Vector3(cx * 0.3, FY + 0.7, 0) },
			rack: { pos: new THREE.Vector3(sx + ax * 1.7, PY + 1.15, sz), look: new THREE.Vector3(sx, PY + 0.68, sz), zoom: 0.72 }, // celý stojan aj s hrotmi tág
		};
	});

	// diváci v prvom rade (kulisa), otočení k stolu: traja za dlhou stranou (+z), dvaja vedľa seba na druhej strane (-z);
	// ich stoličky sú pre online divákov vždy obsadené
	const fans = [];
	const decor = [
		[-0.4, 1, { skin: 0xe0b48e, shirt: 0x2f6fd6, hair: 0x3a2414 }, 'B'], // 0.38.8: dvaja vedľa seba, tretí o stoličku ďalej; 0.38.11: ruky na kolenách
		[0.0, 1, { skin: 0xc78e66, shirt: 0xc0392b, hair: 0x111111 }, 'S'], // ruky vedľa tela
		[0.8, 1, { skin: 0x8d5b3e, shirt: 0x2a9d8f, hair: 0x9a6a2a }],
		[0.8, -1, { skin: 0xd9a07a, shirt: 0xe0a526, hair: 0x5a3a20 }],
		[1.2, -1, { skin: 0xa8714f, shirt: 0x6c4fb3, hair: 0x222222 }, 'S'], // 0.39.1: ruky vedľa tela
	];
	const reserved = new Set();
	decor.slice(0, lvl ? 5 : 3).forEach(([x, side, colors, pose], i) => {
		const idx = seatOf(x, side, 0);
		reserved.add(idx);
		const p = seatPlace(idx);
		const fan = buildFan(colors, false, i * 1.7);
		fan.pose = pose || null; // póza rúk realistickej postavy
		fan.f.position.set(p.x, p.y, p.z);
		fan.f.rotation.y = p.rot;
		root.add(fan.f);
		fans.push(fan);
	});
	// 0.38.7: len pôvodní piati diváci-kulisy (traja na jednej strane, dvaja na druhej) a Rudo; ďalší boli preč (0.38.4 – 0.38.6)

	// komentátor Rudo (0.13.1): celý v čiernom, čierne zrkadlové okuliare, dlhé biele vlasy; sedí sám v strede
	// tretieho radu na strane rozhodcu (+z), stoličky vedľa neho sú pre online divákov obsadené
	const RUDO_SEAT = seatOf(0, 1, 2);
	for (const d of [-1, 0, 1]) {
		reserved.add(RUDO_SEAT + d);
	}
	const rudo = (() => {
		const rp = seatPlace(RUDO_SEAT);
		const fan = buildFan({ skin: 0xe8c4a0, shirt: 0x111111, hair: 0xf2f2ee }, false, 0.9);
		const black = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.7 });
		fan.f.traverse((o) => {
			if (o.isMesh && o.material && o.material.color && o.material.color.getHex() === 0x23262e) {
				o.material = black; // čierne nohavice
			}
		});
		const hairM = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.85 });
		const hd = fan.head;
		// dlhé biele vlasy: zadná časť po plecia a pramene po bokoch
		const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.22, 6, 12), hairM);
		back.position.set(0, -0.12, -0.07);
		back.scale.set(1.15, 1, 0.55);
		hd.add(back);
		for (const sx of [-1, 1]) {
			const side = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.2, 4, 8), hairM);
			side.position.set(sx * 0.1, -0.1, 0);
			side.rotation.z = sx * 0.08;
			hd.add(side);
		}
		// zrkadlové okuliare: dve lesklé sklá a mostík
		const lens = new THREE.MeshStandardMaterial({ color: 0x1a1a1f, metalness: 1, roughness: 0.06, envMapIntensity: 1.5 });
		const frame = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.3 });
		for (const ex of [-0.042, 0.042]) {
			const l = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.012, 20), lens);
			l.rotation.x = Math.PI / 2;
			l.position.set(ex, 0.022, 0.104);
			hd.add(l);
		}
		const br = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.008, 0.008), frame);
		br.position.set(0, 0.03, 0.11);
		hd.add(br);
		for (const sx of [-1, 1]) {
			const arm = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.008, 0.1), frame);
			arm.position.set(sx * 0.074, 0.025, 0.06);
			hd.add(arm);
		}
		fan.f.position.set(rp.x, rp.y, rp.z);
		fan.f.rotation.y = rp.rot;
		root.add(fan.f);
		fans.push(fan);
		return { fan, head: () => ({ x: rp.x, y: rp.y + 0.9, z: rp.z }) };
	})();

	// 0.38.4: realistické postavy – modely sa sťahujú na pozadí po jednej (startRealPeople v main.js), objavujú sa postupne
	if (realPeople) {
		refReal = realReferee(referee);
		rudo.fan.real = realFan(rudo.fan, 'rudo', 'rudo', rudoExtras);
		fans.forEach((f, i) => {
			if (f !== rudo.fan && !f.real) {
				f.real = realFan(f, SPECTATORS[i % SPECTATORS.length]);
			}
		});
	}

	// konfety: dážď zo stropu po zápase, dávky od divákov (kulisa aj online diváci, F7)
	const confetti = new Confetti(root, FY);
	/** Dávka konfiet od kulisových divákov (dvaja: jeden na každej strane). */
	const fanConfetti = (sec = 10) => {
		for (const i of [1, 3]) {
			const f = fans[i] && fans[i].f;
			if (f) {
				confetti.burst(f.position.x, f.position.y + 1.1, f.position.z, sec);
			}
		}
	};
	/** Dávka konfiet z miesta online diváka (číslo stoličky). */
	const seatConfetti = (seat, sec = 15) => {
		const p = seatPlace(seat);
		if (p) {
			confetti.burst(p.x, p.y + 1.1, p.z, sec);
		}
	};

	// výber stoličky (pohľad zhora): voľné zelené, obsadené sivé, moja zlatá, pod myšou svetlá
	const pickMats = {
		free: new THREE.MeshStandardMaterial({ color: 0x2f9e4f, emissive: 0x1d6b34, emissiveIntensity: 0.6, roughness: 0.6 }),
		taken: new THREE.MeshStandardMaterial({ color: 0x4a4f58, roughness: 0.8 }),
		mine: new THREE.MeshStandardMaterial({ color: 0xf2c400, emissive: 0x8a6d00, emissiveIntensity: 0.7, roughness: 0.5 }),
		hover: new THREE.MeshStandardMaterial({ color: 0x9cf0b0, emissive: 0x58d27a, emissiveIntensity: 0.9, roughness: 0.5 }),
	};
	const markSeats = (taken, mine, hover) => {
		seatMeshes.forEach((pair, i) => {
			const m = !taken ? seatMat : i === mine ? pickMats.mine : taken.has(i) || reserved.has(i) ? pickMats.taken : i === hover ? pickMats.hover : pickMats.free;
			pair[0].material = pair[1].material = m;
		});
	};

	// obrazovka: mená, skóre, liga, séria, sezóna
	const drawScreen = (d) => {
		for (const s of [screen, screen2]) {
			const g = s.g;
			const W2 = 1024;
			if (d && d.ad) {
				// 0.82.0: mimo zápasu reklamy (snímky televízora 1280 × 720, vpísané do 1024 × 512)
				g.fillStyle = '#000';
				g.fillRect(0, 0, W2, 512);
				g.drawImage(d.ad, (W2 - 910) / 2, 0, 910, 512);
				s.t.needsUpdate = true;
				continue;
			}
			g.fillStyle = '#050a1a';
			g.fillRect(0, 0, W2, 512);
			g.fillStyle = '#1747b5';
			g.fillRect(0, 0, W2, 70);
			g.fillStyle = '#fff';
			g.font = 'bold 40px Arial, sans-serif';
			g.textAlign = 'center';
			g.fillText((d && d.title) || _t('MY SNOOKER LIGA'), W2 / 2, 50);
			if (d && d.winner) {
				// po zápase: víťaz, skóre, najvyššie série a výhry v sezóne
				g.textAlign = 'center';
				g.fillStyle = '#FACC15';
				g.font = 'bold 46px Arial, sans-serif';
				g.fillText(_t('🏆 VÍŤAZ 🏆'), W2 / 2, 135);
				g.fillStyle = '#ffffff';
				let fs = 92;
				g.font = `bold ${fs}px Arial, sans-serif`;
				while (fs > 44 && g.measureText(d.winner).width > W2 - 60) {
					fs -= 6;
					g.font = `bold ${fs}px Arial, sans-serif`;
				}
				g.fillText(d.winner, W2 / 2, 235);
				g.fillStyle = '#e8ecf3';
				g.font = 'bold 44px Arial, sans-serif';
				g.fillText(d.result || '', W2 / 2, 315);
				g.fillStyle = '#9fb3d9';
				g.font = '32px Arial, sans-serif';
				(d.lines || []).slice(0, 2).forEach((t, i) => g.fillText(t, W2 / 2, 370 + i * 42));
			} else if (d && d.names) {
				g.font = 'bold 52px Arial, sans-serif';
				g.textAlign = 'left';
				d.names.forEach((n, i) => {
					const y = 170 + i * 110;
					g.fillStyle = d.turn === i ? '#FACC15' : '#e8ecf3';
					g.fillText((d.turn === i ? '▶ ' : '   ') + String(n).slice(0, 18), 40, y);
					g.textAlign = 'right';
					g.font = 'bold 84px Arial, sans-serif';
					g.fillText(String(d.scores[i]), W2 - 40, y + 10);
					g.font = 'bold 52px Arial, sans-serif';
					g.textAlign = 'left';
				});
				g.fillStyle = '#9fb3d9';
				g.font = '34px Arial, sans-serif';
				g.fillText(_t('Séria {b}   ·   Hrá sa na {on}', { b: d.brk, on: d.on }), 40, 420);
			} else {
				g.fillStyle = '#e8ecf3';
				g.font = 'bold 48px Arial, sans-serif';
				g.textAlign = 'center';
				g.fillText((d && d.idle) || _t('Vyzvi hráča z ligy'), W2 / 2, d && d.idle2 ? 230 : 260);
				if (d && d.idle2) {
					g.fillStyle = '#ff6b6b';
					g.font = 'bold 36px Arial, sans-serif';
					g.fillText(d.idle2, W2 / 2, 320); // 0.82.0 Liga Vianoce
				}
			}
			g.fillStyle = '#6f84b3';
			g.font = '28px Arial, sans-serif';
			g.textAlign = 'center';
			g.fillText((d && d.footer) || '', W2 / 2, 490);
			s.t.needsUpdate = true;
		}
	};
	drawScreen(null);

	return {
		root,
		/** Poloha rozhodcu (zvuk jeho hlasu a krokov). */
		/** Scenár rozhodcu: o = { x, z, yaw, walk, arm } (každá snímka), null = späť na bežné správanie. */
		refScript: (o) => {
			refSc = o || null;
		},
		/** Kde rozhodca práve stojí a kam sa pozerá. */
		refObj: referee, // 0.66.5 skrytie rozhodcu, keď do neho vojde kamera
		refHome: () => ({ x: referee.position.x, z: referee.position.z, yaw: referee.rotation.y }),
		refPos: () => ({ x: referee.position.x, y: FY + 1.6, z: referee.position.z }),
		/** Pohľady na štadióne: F4 skóre = veľká obrazovka nad tribúnou za kratšou stranou. */
		views: {
			board: { pos: new THREE.Vector3(RTX, FY + 1.28, RTZ - 0.16), look: new THREE.Vector3(RTX, FY + 0.76, RTZ + 0.005) }, // F1 návod na stolíku
			chair0: sideViews[0].chair, // F7 hráč 1
			chair1: sideViews[1].chair, // F7 hráč 2
			rack0: sideViews[0].rack, // F2 stojan hráča 1
			rack1: sideViews[1].rack, // F2 stojan hráča 2
			pick: { pos: new THREE.Vector3(0.9, FY + 17, 0), look: new THREE.Vector3(0, FY, 0) }, // výber stoličky zhora (tribúny vľavo a vpravo)
			score: { pos: new THREE.Vector3(-(BX + 3.6) + 3.7, FY + 3.45, 0), look: new THREE.Vector3(-(BX + 3.6), FY + 3.6, 0) },
		},
		/** Reakcia divákov: 'clap' (potopená guľa), 'facepalm' (faul), 'stand' (veľká séria). */
		react(kind, dur = 0) {
			reactFans(fans, kind, dur);
		},
		setScreen: drawScreen,
		/** Počet skutočných divákov na dlhej strane +z a -z (rozhodca sa im vyhýba). */
		setRealSides(pos, neg) {
			if (realSide.pos !== pos || realSide.neg !== neg) {
				realSide.pos = pos;
				realSide.neg = neg;
				ref.routeTo = null; // prepočítať trasu
			}
		},
		setSpot,
		setLcd,
		lcdBox,
		setLeague,
		confetti,
		fanConfetti,
		seatConfetti,
		setNames,
		/** Stojan hráča pri stole: side 0 alebo 1, specs = tágá do zápasu, inHand = id tága v ruke. */
		setRack,
		setRackLight,
		chairChalk,
		CHALK_T,
		/** F1 blok: listovanie (d = +1 / -1), vráti stranu; d = 0 = späť na prvú stranu. */
		padTurn(d) {
			padPage = d ? (padPage + d + PAD_PAGES) % PAD_PAGES : 0;
			drawPaper();
			return { page: padPage, count: PAD_PAGES };
		},
		/** F1 blok: strana n (0 až 2). */
		padGo(n) {
			padPage = Math.max(0, Math.min(PAD_PAGES - 1, n | 0));
			drawPaper();
			return { page: padPage, count: PAD_PAGES };
		},
		/** Variant podsvietenia stojana (1 až 4). */
		setRackStyle(n) {
			rackStyle = RACK_STYLES[n] ? n : 1;
			for (const st of stands) {
				applyRackStyle(st.light);
			}
		},
		rackLightTick,
		/**
		 * 0.66.6: kamera vo vnútri lúča reflektora – lúč sa skryje (inak je obraz zosvetlený s tmavým kruhom
		 * a zlatým okrajom v strede).
		 */
		camInBeams(cp) {
			for (const b of beams) {
				const c = b.userData.cone;
				if (!c || !beamsOn) {
					continue;
				}
				const lp = b.worldToLocal(camBeamV.copy(cp));
				const t = lp.y / c.len + 0.5; // 0 dole (široký), 1 hore pri reflektore
				const r = c.r0 + (c.r1 - c.r0) * Math.min(1, Math.max(0, t));
				const inside = t > -0.05 && t < 1.05 && Math.hypot(lp.x, lp.z) < r + 0.08;
				b.visible = !inside;
			}
		},
		/** Bodové svetlá (lúče reflektorov a škvrny): svietia pred partiou, F12 na ťahu. */
		setBeams(on) {
			beamsOn = !!on;
			for (const b of beams) {
				b.visible = !!on;
			}
			lensMat.color.setHex(on ? 0xf2f6ff : 0x3a3f4a);
		},
		/**
		 * Každý snímok: hlavy sledujú bielu, animácie tlieskania, faulu a vstávania. aimBall = guľa, na ktorú
		 * sa práve mieri (rozhodca k nej pomaly kráča), null = nemieri sa.
		 */
		update(dt, cueBall, dir = null, moving = false, aimBall = null, placing = false) {
			refPlacing = !!placing && !moving;
			updateFans(fans, dt, cueBall);
			rackLightTick(dt);
			chairChalkTick(dt);
			confetti.update(dt);
			spotUpdate(dt);
			const [, armR] = referee.userData.arms || [];
			if (refSc && root.visible) {
				// rozhodca podľa scenára (stavia gule do trojuholníka): poloha, natočenie, chôdza, pravá ruka
				referee.position.set(refSc.x, FY + (refSc.walk ? Math.abs(Math.cos(ref.walk)) * 0.015 : 0), refSc.z);
				let dy = refSc.yaw - referee.rotation.y;
				dy = Math.atan2(Math.sin(dy), Math.cos(dy));
				referee.rotation.y += dy * Math.min(1, dt * 6);
				ref.walk = refSc.walk ? ref.walk + dt * 6 : 0;
				const sw = refSc.walk ? Math.sin(ref.walk) * 0.45 : 0;
				const [l0, l1] = referee.userData.legs;
				l0.rotation.x += (sw - l0.rotation.x) * Math.min(1, dt * 12);
				l1.rotation.x += (-sw - l1.rotation.x) * Math.min(1, dt * 12);
				if (armR) {
					armR.rotation.x += (-(refSc.arm || 0) * 1.25 - armR.rotation.x) * Math.min(1, dt * 10);
				}
				refHead.rotation.y += (0 - refHead.rotation.y) * Math.min(1, dt * 3);
				refHead.rotation.x = refSc.walk ? 0.15 : 0.45;
			} else if (cueBall && root.visible) {
				if (armR) {
					armR.rotation.x += (0 - armR.rotation.x) * Math.min(1, dt * 6);
				}
				// kým sa gule nehýbu a mieri sa: uhne z cesty tága (obíde stôl po obvode)
				let slow = false;
				const prevTarget = ref.target;
				ref.rest = Math.max(0, (ref.rest || 0) - dt);
				if (dir !== null && !moving && cueBall.on) {
					// mieri sa na guľu (zvyčajne červenú): po chvíli mierenia na ňu rozhodca pomaly prejde k nej
					// a ostane tam aspoň REF_STAY sekúnd, aj keď sa mierenie zmení (kým nezavadzia tágu)
					if (aimBall && aimBall.on) {
						if (refAim.id !== aimBall.id) {
							refAim.id = aimBall.id;
							refAim.t = 0;
						}
						refAim.t += dt;
					} else {
						refAim.id = -1;
						refAim.t = 0;
					}
					refAim.lock = Math.max(0, refAim.lock - dt);
					const lockPt = perPoint(refAim.s);
					if (refAim.lock > 0 && !refBlocked(lockPt.x, lockPt.z, cueBall, dir)) {
						ref.target = refAim.s; // drží sa miesta pri guli
						slow = true;
					} else {
						const near = refAim.t > REF_WAIT ? refNear(aimBall, cueBall, dir) : null;
						if (near !== null) {
							ref.target = near;
							refAim.s = near;
							refAim.lock = REF_STAY + Math.abs(near - ref.s) / 0.45; // 10 s od príchodu (plus cesta)
							refAim.t = 0;
							slow = true;
						} else if (refAim.lock > 0 || refAim.id < 0 || refBlocked(referee.position.x, referee.position.z, cueBall, dir)) {
							refAim.lock = 0;
							ref.target = refChoose(cueBall, dir); // nemieri sa na guľu alebo zavadzia tágu: ako doteraz
						}
					}
				} else {
					refAim.id = -1;
					refAim.t = 0;
				}
				// kladenie bielej: rozhodca odíde od D (hráč tam stojí)
				if (refPlacing && refBlocked(referee.position.x, referee.position.z, cueBall, dir)) {
					ref.target = refChoose(cueBall, dir);
				}
				// po príchode na miesto tam postojí aspoň REF_REST sekúnd (nepresúva sa príliš často); skôr len keď zavadzia tágu
				if (ref.rest > 0 && ref.target !== prevTarget && !(dir !== null && !moving && refBlocked(referee.position.x, referee.position.z, cueBall, dir))) {
					ref.target = prevTarget;
				}
				let d = (ref.target - ref.s) % PER;
				if (d > PER / 2) {
					d -= PER;
				} else if (d < -PER / 2) {
					d += PER;
				}
				const aiming = dir !== null && !moving && cueBall.on;
				let wait = false;
				if (Math.abs(d) > 0.01) {
					// trasa: okolo strany so skutočnými divákmi radšej dlhšou cestou (smer sa počíta len pri zmene cieľa)
					if (ref.routeTo !== ref.target) {
						ref.routeTo = ref.target;
						ref.route = refRoute(ref.s, ref.target);
					}
					// 0.25.3: cesta nesmie viesť popri hráčovi (kontroluje sa každý snímok, mierenie sa mení);
					// keď ňou nejde ani jeden smer, počká mimo cesty hráča
					if (aiming || refPlacing) {
						if (!refPathFree(ref.s, ref.target, ref.route, cueBall, dir)) {
							const way = refFreeWay(ref.s, ref.target, cueBall, dir);
							if (way) {
								ref.route = way.sg;
							} else {
								wait = true;
							}
						}
					}
					if (Math.sign(d) !== ref.route) {
						d = d > 0 ? d - PER : d + PER;
					}
				}
				const here = perPoint(ref.s);
				const inWay = (aiming || refPlacing) && refBlocked(here.x, here.z, cueBall, dir);
				let step = 0;
				if (Math.abs(d) > 0.01 && !wait) {
					// k mierenej guli pomaly, inak asi 1 m/s; keď hráčovi zavadzia, uhne rýchlejšie
					step = Math.sign(d) * Math.min(Math.abs(d), dt * (inWay ? 1.4 : slow ? 0.45 : 1.0));
					if ((aiming || refPlacing) && !inWay) {
						const nx = perPoint(ref.s + step);
						if (refBlocked(nx.x, nx.z, cueBall, dir)) {
							step = 0; // ďalší krok by viedol hráčovi do cesty: počká
						}
					}
				}
				const walking = step !== 0;
				if (walking) {
					const a = perPoint(ref.s);
					ref.s += step;
					const b = perPoint(ref.s);
					placeRef();
					ref.yaw = Math.atan2(b.x - a.x, b.z - a.z); // čelom v smere chôdze
					ref.walk += dt * (slow ? 4.5 : 7);
				} else {
					// stojí: čelom k stolu (k bielej), nohy spolu
					if (ref.walk > 0) {
						ref.rest = REF_REST; // práve prišiel: postojí
						if (refAim.lock > 0 && Math.abs(ref.target - refAim.s) < 1e-6) {
							refAim.lock = Math.max(refAim.lock, REF_STAY); // pri mierenej guli 10 s od príchodu
						}
					}
					ref.yaw = Math.atan2(cueBall.p.x - referee.position.x, cueBall.p.z - referee.position.z);
					ref.walk = 0;
				}
				let dy = ref.yaw - referee.rotation.y;
				dy = Math.atan2(Math.sin(dy), Math.cos(dy));
				referee.rotation.y += dy * Math.min(1, dt * (walking ? 8 : 3));
				const sw = walking ? Math.sin(ref.walk) * 0.45 : 0;
				const [l0, l1] = referee.userData.legs;
				l0.rotation.x += (sw - l0.rotation.x) * Math.min(1, dt * 12);
				l1.rotation.x += (-sw - l1.rotation.x) * Math.min(1, dt * 12);
				referee.position.y = FY + (walking ? Math.abs(Math.cos(ref.walk)) * 0.015 : 0);
				// hlava sleduje bielu (plynulo, najviac o 70 stupňov do strán voči telu)
				const dx = cueBall.p.x - referee.position.x;
				const dz = cueBall.p.z - referee.position.z;
				let hy = Math.atan2(dx, dz) - referee.rotation.y;
				hy = Math.max(-1.2, Math.min(1.2, Math.atan2(Math.sin(hy), Math.cos(hy))));
				refHead.rotation.y += (hy - refHead.rotation.y) * Math.min(1, dt * 3);
				refHead.rotation.x = walking ? 0.15 : 0.35; // pozerá dole na stôl
			}
			if (root.visible) {
				// 0.38.0: realistický rozhodca (načíta sa pri prvom príchode na štadión)
				refReal && refReal.sync(dt);
			}
		},
		/** Realistické postavy (Nastavenia): vypnuté = jednoduché postavy (slabé zariadenia). */
		setRealPeople(on) {
			realPeople = !!on;
			setRealPeople(on);
		},
		/** Stoličky pre online divákov: počet, obsadené kulisou, miesto, oči diváka a výber zhora. */
		seatCount: 350,
		reserved,
		/** Komentátor Rudo: poloha hlavy (zvuk), zobrazenie podľa nastavenia, gesto pri hovorení. */
		rudoPos: rudo.head,
		rudoShow(on) {
			rudo.fan.f.visible = !!on;
		},
		rudoTalk(kind = 'stand') {
			rudo.fan.act = kind; // 'stand' vstane a tlieska, 'facepalm' sa chytí za hlavu
			rudo.fan.t = kind === 'stand' ? 3 : 1.8;
		},
		seatPlace,
		seatEye(i) {
			const p = seatPlace(i);
			return p ? new THREE.Vector3(p.x, p.y + 0.86, p.z - p.side * 0.04) : null;
		},
		pickMeshes: seatMeshes.flat(),
		markSeats,
	};
}
