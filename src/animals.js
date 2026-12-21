/**
 * My Snooker: zvieratá v Indickej uličke (0.74.0) – krava (zebu s hrbom, ozdobená vencom z nevädze), túlavé psy
 * a vrany. Modely sú z jednoduchých telies (bez súborov), pohyb a správanie sú procedurálne:
 * - krava stojí a prežúva, pomaly sa presúva medzi miestami, občas si ľahne pri smetiach, švihá chvostom,
 * - pes spí stočený pri stene, druhý pobieha medzi stánkami, zastaví sa a ňuchá,
 * - vrany sedia na streche čajovne, poskakujú, klujú a občas preletia na iné miesto.
 * Zvieratá sa ukazujú chodcom ako prekážky (vlastnosť f = skupina, ako stojaci ľudia).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { assetsBase } from './realPerson.js';

/*
 * 0.75.0: realistické modely zo Sketchfab (CC BY 4.0, autori v assets/models/…/LICENSE.txt a v Pomocníkovi):
 * zebu (Mily), pes Shiba Inu (quander), vrana (Alexei Ostapenko). Kým sa model nenačíta (alebo ak sa nenačíta),
 * ostáva jednoduché zviera z telies.
 */
const gltfCache = {};
function loadModel(name) {
	if (!gltfCache[name]) {
		const base = assetsBase();
		if (!base) {
			return Promise.reject(new Error('assets'));
		}
		const l = new GLTFLoader();
		l.setMeshoptDecoder(MeshoptDecoder);
		gltfCache[name] = l.loadAsync(`${base.path}models/${name}/model.glb${base.q}`);
	}
	return gltfCache[name];
}

/** Nasadí model na zviera: veľkosť podľa dĺžky (m), zem pod nohami, jednoduché tvary sa skryjú. */
function attachModel(a, gltf, length, clipPart = '', yaw = 0) {
	const m = cloneSkinned(gltf.scene);
	m.traverse((o) => {
		if (o.isMesh) {
			o.castShadow = true;
			o.frustumCulled = false;
		}
	});
	const holder = new THREE.Group();
	holder.add(m);
	const mixer = new THREE.AnimationMixer(m);
	const acts = {};
	for (const c of gltf.animations) {
		acts[c.name] = mixer.clipAction(c);
	}
	const first = acts[Object.keys(acts).find((n) => n.includes(clipPart))] || Object.values(acts)[0]; // póza na meranie
	if (first) {
		first.play();
		mixer.update(0);
	}
	m.updateMatrixWorld(true);
	let box = new THREE.Box3().setFromObject(m, true);
	const sz = box.getSize(new THREE.Vector3());
	if (!isFinite(sz.x) || sz.length() < 1e-6) {
		box = new THREE.Box3().setFromObject(m);
		box.getSize(sz);
	}
	const sideways = sz.x > sz.z * 1.2;
	const k = length / Math.max(sideways ? sz.x : sz.z, 1e-6);
	m.scale.multiplyScalar(k);
	m.updateMatrixWorld(true);
	box = new THREE.Box3().setFromObject(m, true);
	const c = box.getCenter(new THREE.Vector3());
	m.position.x -= c.x;
	m.position.z -= c.z;
	m.position.y -= box.min.y;
	holder.rotation.y = (sideways ? Math.PI / 2 : 0) + yaw;
	for (const ch of [...a.f.children]) {
		ch.visible = false; // jednoduché telo
	}
	a.f.add(holder);
	a.model = { holder, mixer, acts, cur: null };
	if (first) {
		first.stop();
	}
}

/** Plynulý prechod na animáciu (podľa časti názvu). */
function playClip(a, part, { once = false, speed = 1, fade = 0.4 } = {}) {
	const md = a.model;
	if (!md) {
		return null;
	}
	const name = Object.keys(md.acts).find((n) => n.includes(part));
	if (!name) {
		return null;
	}
	const act = md.acts[name];
	if (md.cur === act) {
		act.timeScale = speed;
		return act;
	}
	act.reset();
	act.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
	act.clampWhenFinished = once;
	act.timeScale = speed;
	act.play();
	if (md.cur) {
		md.cur.crossFadeTo(act, fade, false);
	}
	md.cur = act;
	return act;
}

const std = (color, rough = 0.85) => new THREE.MeshStandardMaterial({ color, roughness: rough });

/** Jemne škvrnitá srsť (plátno), farba základu a škvŕn. */
function hideTex(base, spot, n = 60) {
	const c = document.createElement('canvas');
	c.width = c.height = 128;
	const g = c.getContext('2d');
	g.fillStyle = base;
	g.fillRect(0, 0, 128, 128);
	for (let i = 0; i < n; i++) {
		g.fillStyle = spot;
		g.globalAlpha = 0.05 + Math.random() * 0.12;
		g.beginPath();
		g.ellipse(Math.random() * 128, Math.random() * 128, 3 + Math.random() * 14, 2 + Math.random() * 8, Math.random() * 3, 0, Math.PI * 2);
		g.fill();
	}
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}

function mesh(geo, mat, x, y, z, parent, sx = 1, sy = 1, sz = 1) {
	const m = new THREE.Mesh(geo, mat);
	m.position.set(x, y, z);
	m.scale.set(sx, sy, sz);
	m.castShadow = true;
	parent.add(m);
	return m;
}

/** Noha so zmenou v kolene: skupina (bok) → stehno → koleno → píšťala → kopyto. */
function leg(parent, x, y, z, len, r, mat, hoofMat) {
	const hip = new THREE.Group();
	hip.position.set(x, y, z);
	parent.add(hip);
	mesh(new THREE.CylinderGeometry(r * 1.25, r, len * 0.5, 8), mat, 0, -len * 0.25, 0, hip);
	const knee = new THREE.Group();
	knee.position.y = -len * 0.5;
	hip.add(knee);
	mesh(new THREE.CylinderGeometry(r * 0.8, r * 0.65, len * 0.5, 8), mat, 0, -len * 0.25, 0, knee);
	mesh(new THREE.CylinderGeometry(r * 0.75, r * 0.85, len * 0.07, 8), hoofMat, 0, -len * 0.5 + len * 0.035, 0, knee);
	return { hip, knee };
}

/* ---------------- krava (zebu) ---------------- */

export function buildCow() {
	const f = new THREE.Group();
	const hide = new THREE.MeshStandardMaterial({ map: hideTex('#d8d2c4', '#8c8273', 70), roughness: 0.9 });
	const dark = std(0x4a423a, 0.8);
	const hoof = std(0x2a2420, 0.6);
	const pink = std(0x7a5a55, 0.7);
	const horn = std(0xd9792b, 0.5); // rohy natreté na oranžovo (sviatok)
	const body = new THREE.Group(); // trup sa pri ležaní spustí
	f.add(body);
	const H = 0.82; // výška osi trupu
	mesh(new THREE.SphereGeometry(0.5, 20, 14), hide, 0, H, 0, body, 0.34, 0.36, 0.95); // trup
	mesh(new THREE.SphereGeometry(0.5, 16, 12), hide, 0, H + 0.01, -0.33, body, 0.33, 0.34, 0.4); // zadok
	mesh(new THREE.SphereGeometry(0.5, 16, 12), hide, 0, H + 0.24, 0.36, body, 0.22, 0.26, 0.3); // hrb
	mesh(new THREE.SphereGeometry(0.5, 14, 10), hide, 0, H - 0.17, 0.45, body, 0.08, 0.32, 0.3); // lalok pod krkom
	// krk a hlava (otáča sa, prežúva)
	const neck = new THREE.Group();
	neck.position.set(0, H + 0.08, 0.5);
	body.add(neck);
	mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.36, 12), hide, 0, 0.02, 0.14, neck).rotation.x = 1.0;
	const head = new THREE.Group();
	head.position.set(0, 0.1, 0.32);
	neck.add(head);
	mesh(new THREE.SphereGeometry(0.5, 14, 10), hide, 0, 0, 0.04, head, 0.2, 0.22, 0.3); // lebka
	mesh(new THREE.CylinderGeometry(0.075, 0.095, 0.22, 12), hide, 0, -0.08, 0.2, head).rotation.x = 1.25; // papuľa
	mesh(new THREE.SphereGeometry(0.5, 12, 8), pink, 0, -0.12, 0.3, head, 0.16, 0.11, 0.08); // nozdry
	const jaw = mesh(new THREE.SphereGeometry(0.5, 10, 8), hide, 0, -0.15, 0.16, head, 0.13, 0.06, 0.22); // sánka
	for (const s of [-1, 1]) {
		mesh(new THREE.SphereGeometry(0.5, 10, 8), dark, s * 0.075, 0.03, 0.12, head, 0.03, 0.035, 0.035); // oko
		const ear = mesh(new THREE.SphereGeometry(0.5, 10, 8), hide, s * 0.13, 0.03, -0.03, head, 0.16, 0.05, 0.08);
		ear.rotation.z = s * -0.5;
		const h = mesh(new THREE.ConeGeometry(0.025, 0.17, 8), horn, s * 0.07, 0.15, -0.05, head);
		h.rotation.z = s * -0.35;
		h.rotation.x = -0.25;
	}
	// veniec z nevädze (marigold) a zvonček na krku
	const gold = std(0xf2a007, 0.6);
	const gold2 = std(0xe85d04, 0.6);
	for (let i = 0; i < 18; i++) {
		const a = (i / 18) * Math.PI * 2;
		mesh(new THREE.SphereGeometry(0.03, 6, 5), i % 2 ? gold : gold2, Math.cos(a) * 0.14, -0.07 + Math.sin(a) * 0.11, 0.08 + Math.sin(a) * 0.04, neck);
	}
	mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.06, 10), std(0xb08d3a, 0.3), 0, -0.2, 0.15, neck);
	// nohy (predné a zadné)
	const legs = [];
	for (const [x, z] of [[-0.11, 0.32], [0.11, 0.32], [-0.11, -0.36], [0.11, -0.36]]) {
		legs.push(leg(body, x, H - 0.12, z, 0.72, 0.05, hide, hoof));
	}
	// chvost so strapcom
	const tail = new THREE.Group();
	tail.position.set(0, H + 0.12, -0.52);
	body.add(tail);
	mesh(new THREE.CylinderGeometry(0.012, 0.02, 0.62, 6), hide, 0, -0.31, 0, tail);
	mesh(new THREE.SphereGeometry(0.5, 8, 6), dark, 0, -0.64, 0, tail, 0.06, 0.14, 0.06);
	tail.rotation.x = 0.15;
	return { f, body, neck, head, jaw, legs, tail, H };
}

/* ---------------- pes ---------------- */

export function buildDog(col = 0xb07a45) {
	const f = new THREE.Group();
	const fur = new THREE.MeshStandardMaterial({ map: hideTex('#' + col.toString(16).padStart(6, '0'), '#3b2a1a', 40), roughness: 0.95 });
	const dark = std(0x1c1612, 0.7);
	const body = new THREE.Group();
	f.add(body);
	const H = 0.36;
	mesh(new THREE.SphereGeometry(0.5, 14, 10), fur, 0, H, 0, body, 0.17, 0.18, 0.5); // trup
	const head = new THREE.Group();
	head.position.set(0, H + 0.12, 0.27);
	body.add(head);
	mesh(new THREE.SphereGeometry(0.5, 12, 10), fur, 0, 0, 0, head, 0.14, 0.13, 0.15);
	mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.12, 10), fur, 0, -0.02, 0.1, head).rotation.x = 1.45; // ňufák
	mesh(new THREE.SphereGeometry(0.02, 8, 6), dark, 0, -0.01, 0.165, head); // nos
	for (const s of [-1, 1]) {
		const ear = mesh(new THREE.ConeGeometry(0.035, 0.08, 6), fur, s * 0.045, 0.075, -0.01, head);
		ear.rotation.z = s * -0.3;
		mesh(new THREE.SphereGeometry(0.012, 6, 5), dark, s * 0.035, 0.02, 0.06, head);
	}
	const legs = [];
	for (const [x, z] of [[-0.05, 0.17], [0.05, 0.17], [-0.05, -0.17], [0.05, -0.17]]) {
		legs.push(leg(body, x, H - 0.05, z, 0.3, 0.022, fur, fur));
	}
	const tail = new THREE.Group();
	tail.position.set(0, H + 0.06, -0.24);
	body.add(tail);
	mesh(new THREE.CylinderGeometry(0.01, 0.02, 0.22, 6), fur, 0, 0.1, -0.03, tail).rotation.x = -0.5;
	return { f, body, head, legs, tail, H };
}

/* ---------------- vrana ---------------- */

export function buildCrow() {
	const f = new THREE.Group();
	const black = std(0x15161a, 0.45);
	const grey = std(0x4a4c52, 0.6);
	const body = new THREE.Group();
	f.add(body);
	mesh(new THREE.SphereGeometry(0.5, 10, 8), black, 0, 0.09, 0, body, 0.09, 0.1, 0.17);
	mesh(new THREE.SphereGeometry(0.5, 10, 8), grey, 0, 0.12, 0.05, body, 0.075, 0.07, 0.07); // šedá šija (indická vrana)
	const head = new THREE.Group();
	head.position.set(0, 0.16, 0.08);
	body.add(head);
	mesh(new THREE.SphereGeometry(0.5, 10, 8), black, 0, 0, 0, head, 0.065, 0.065, 0.07);
	mesh(new THREE.ConeGeometry(0.014, 0.06, 6), black, 0, -0.005, 0.055, head).rotation.x = Math.PI / 2;
	const wings = [];
	for (const s of [-1, 1]) {
		const w = new THREE.Group();
		w.position.set(s * 0.04, 0.11, 0);
		body.add(w);
		mesh(new THREE.SphereGeometry(0.5, 8, 6), black, s * 0.02, 0, -0.02, w, 0.04, 0.03, 0.16);
		wings.push(w);
	}
	mesh(new THREE.BoxGeometry(0.05, 0.01, 0.1), black, 0, 0.07, -0.12, body).rotation.x = 0.3; // chvost
	for (const s of [-1, 1]) {
		mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 4), grey, s * 0.02, 0.025, 0, body);
	}
	return { f, body, head, wings };
}

/* ---------------- správanie ---------------- */

const turnTo = (o, ang, dt, k = 3) => {
	let d = ang - o.rotation.y;
	d = Math.atan2(Math.sin(d), Math.cos(d));
	o.rotation.y += d * Math.min(1, dt * k);
	return Math.abs(d);
};

/** Krok k cieľu s obídením prekážok (obdĺžniky OBST a kruhy). Vráti vzdialenosť do cieľa. */
function stepTo(o, gx, gz, v, dt, obst, circles, limZ) {
	const p = o.f.position;
	let dx = gx - p.x;
	let dz = gz - p.z;
	const dist = Math.hypot(dx, dz);
	if (dist < 0.05) {
		return dist;
	}
	dx /= dist;
	dz /= dist;
	let ax = 0;
	let az = 0;
	const push = (ox, oz, d, R) => {
		const k = (R - d) / R;
		const nx = ox / (d || 1);
		const nz = oz / (d || 1);
		let tx = -nz;
		let tz = nx;
		if (tx * dx + tz * dz < 0) {
			tx = -tx;
			tz = -tz;
		}
		ax += (nx * 1.4 + tx * 1.1) * k;
		az += (nz * 1.4 + tz * 1.1) * k;
	};
	const R = o.r || 0.6;
	for (const [cx, cz, hx, hz] of obst) {
		const qx = Math.max(cx - hx, Math.min(cx + hx, p.x));
		const qz = Math.max(cz - hz, Math.min(cz + hz, p.z));
		const d = Math.hypot(p.x - qx, p.z - qz);
		if (d < R + 0.2) {
			push(p.x - qx, p.z - qz, d, R + 0.2);
		}
	}
	for (const c of circles) {
		if (c === o || !c.f.visible) {
			continue;
		}
		const ox = p.x - c.f.position.x;
		const oz = p.z - c.f.position.z;
		const d = Math.hypot(ox, oz);
		const RR = R + (c.r || 0.35);
		if (d < RR) {
			push(ox, oz, d, RR);
		}
	}
	const vx = dx + ax;
	const vz = dz + az;
	const vl = Math.hypot(vx, vz) || 1;
	const s = Math.min(dist, v * dt);
	p.x += (vx / vl) * s;
	p.z += (vz / vl) * s;
	if (limZ) {
		p.z = Math.max(-limZ, Math.min(limZ, p.z));
	}
	turnTo(o.f, Math.atan2(vx, vz), dt, 2.5);
	return dist;
}

/** Kráčanie: striedavý pohyb nôh (fáza), amplitúda podľa rýchlosti. */
function walkLegs(a, phase, amp) {
	const [fl, fr, bl, br] = a.legs;
	const s = Math.sin(phase);
	fl.hip.rotation.x = s * amp;
	br.hip.rotation.x = s * amp;
	fr.hip.rotation.x = -s * amp;
	bl.hip.rotation.x = -s * amp;
	for (const l of a.legs) {
		l.knee.rotation.x = Math.max(0, -l.hip.rotation.x) * 1.2;
	}
}

/**
 * Zvieratá v uličke. spots: miesta pre kravu ({x, z, lie}), trasa psa, miesto spiaceho psa, strecha pre vrany.
 * Vráti { list (prekážky pre chodcov), update(dt, cam, sound) }.
 */
export function buildAnimals(root, FY, cfg) {
	const list = [];
	// krava
	const cow = buildCow();
	cow.f.position.set(cfg.cow[0].x, FY, cfg.cow[0].z);
	cow.f.rotation.y = cfg.cow[0].face !== undefined ? cfg.cow[0].face : 1.2;
	root.add(cow.f);
	Object.assign(cow, { r: 0.75, spots: cfg.cow, i: 0, state: 'stand', t: 8, lie: 0, ph: 0, chew: 0, look: 0, lookT: 2 });
	list.push(cow);
	// pes, čo pobieha
	const dog = buildDog(0xb88a52);
	dog.f.position.set(cfg.dog[0][0], FY, cfg.dog[0][1]);
	root.add(dog.f);
	Object.assign(dog, { r: 0.3, path: cfg.dog, i: 0, state: 'walk', t: 0, ph: 0, sniff: 0 });
	list.push(dog);
	// spiaci pes (stočený, len dýcha a občas zdvihne hlavu)
	const sleeper = buildDog(0x6e5a44);
	sleeper.f.position.set(cfg.sleeper.x, FY, cfg.sleeper.z);
	sleeper.f.rotation.y = cfg.sleeper.rot;
	sleeper.body.position.y = -0.22;
	sleeper.body.rotation.z = 1.3; // na boku
	sleeper.body.position.x = 0.12;
	for (const l of sleeper.legs) {
		l.hip.rotation.x = 0.9;
		l.knee.rotation.x = -1.2;
	}
	root.add(sleeper.f);
	Object.assign(sleeper, { r: 0.35, t: 0 });
	if ((cfg.lvl ?? 2) === 0) {
		sleeper.f.visible = false; // 0.78.0: nízka kvalita bez spiaceho psa
	} else {
		list.push(sleeper);
	}
	// vrany na streche čajovne
	// vrany na drôtoch: miesto = bod na drôte, natočené naprieč drôtom (ako vtáky na elektrike)
	const perches = cfg.crows;
	const used = new Set();
	const pickPerch = (wireOk) => {
		for (let n = 0; n < 40; n++) {
			const i = Math.floor(Math.random() * perches.length);
			if (!used.has(i) && (!wireOk || wireOk(perches[i]))) {
				return i;
			}
		}
		return Math.floor(Math.random() * perches.length);
	};
	const sit = (c, i) => {
		used.delete(c.perch);
		used.add(i);
		c.perch = i;
		const p = perches[i];
		c.f.position.set(p.x, p.y, p.z);
		c.f.rotation.y = p.rot + (Math.random() < 0.5 ? Math.PI : 0);
	};
	// dve vrany vedľa seba na jednom drôte, ďalšie na iných
	const crows = perches.length
		? [0, 1, 2, 3, 4].slice(0, [2, 3, 5][cfg.lvl ?? 2]).map((k) => {
				const c = { ...buildCrow(), hop: 0, peck: 0, t: 1 + k * 1.7, fly: null, perch: -1 };
				root.add(c.f);
				return c;
			})
		: [];
	if (crows.length) {
		sit(crows[0], pickPerch());
		const w0 = perches[crows[0].perch].w;
		sit(crows[1], pickPerch((p) => p.w === w0));
		if (crows[2]) {
			sit(crows[2], pickPerch((p) => p.w !== w0));
		}
		if (crows[3]) {
			sit(crows[3], pickPerch((p) => p.w !== w0));
		}
		if (crows[4]) {
			sit(crows[4], pickPerch((p) => p.w === perches[crows[3].perch].w));
		}
	}

	// realistické modely (načítajú sa na pozadí; dovtedy jednoduché zvieratá)
	loadModel('zebu')
		.then((g) => attachModel(cow, g, 2.0, '.001'))
		.catch(() => {});
	loadModel('dog')
		.then((g) => {
			attachModel(dog, g, 0.85, 'standing');
			attachModel(sleeper, g, 0.85, 'standing');
			sleeper.body.visible = false;
			// pes s modelom nebehá (model nemá chôdzu): stojí pri pani puri, otočený k stolu
			dog.f.position.set(cfg.dogSpot.x, dog.f.position.y, cfg.dogSpot.z);
			dog.f.rotation.y = cfg.dogSpot.rot;
		})
		.catch(() => {});
	loadModel('crow')
		.then((g) => {
			for (const c of crows) {
				attachModel(c, g, 0.42, 'TakeOff');
			}
		})
		.catch(() => {});

	let snd = 6 + Math.random() * 10; // čas do ďalšieho zvuku zvieraťa
	const update = (dt, cam, sound) => {
		/* krava */
		cow.t -= dt;
		const sp = cow.spots[cow.i];
		if (cow.model) {
			// zebu: chôdza (.003), státie a obzeranie (.001/.002), pri smetiach sa nakláňa a žerie (.004)
			playClip(cow, cow.state === 'walk' ? '.003' : cow.state === 'down' ? '.004' : cow.idleClip || '.001', { speed: cow.state === 'walk' ? 0.9 : 1 });
			cow.model.mixer.update(dt);
		}
		if (cow.state === 'walk') {
			const d = stepTo(cow, sp.x, sp.z, 0.32, dt, cfg.obst, cfg.circles(), cfg.limZ);
			cow.ph += dt * 3.2;
			walkLegs(cow, cow.ph, 0.32);
			cow.neck.rotation.x = 0.15 + Math.sin(cow.ph * 2) * 0.04; // hlava kýve pri chôdzi
			if (d < 0.1 || cow.t < 0) {
				cow.idleClip = Math.random() < 0.5 ? '.001' : '.002';
				cow.state = sp.lie || (sp.graze && Math.random() < 0.35) ? 'down' : 'stand'; // 0.75.1 občas sa nakloní a žerie
				cow.t = sp.lie ? 40 + Math.random() * 30 : 14 + Math.random() * 16;
			}
		} else {
			walkLegs(cow, 0, 0);
			if (sp.face !== undefined) {
				turnTo(cow.f, sp.face, dt, 1.2); // 0.75.1 stojí hlavou k stolu
			}
			if (cow.state === 'down' && !cow.model) {
				cow.lie = Math.min(1, cow.lie + dt * 0.5);
			} else if (cow.state === 'up') {
				cow.lie = Math.max(0, cow.lie - dt * 0.5);
				if (cow.lie === 0) {
					cow.state = 'walk';
					cow.t = 40;
				}
			}
			if (cow.t < 0 && cow.state !== 'up') {
				cow.i = (cow.i + 1) % cow.spots.length;
				cow.state = cow.lie > 0 ? 'up' : 'walk';
				cow.t = 40;
			}
			// prežúvanie a obzeranie
			cow.chew += dt * 5.5;
			cow.jaw.position.x = Math.sin(cow.chew) * 0.012;
			cow.lookT -= dt;
			if (cow.lookT < 0) {
				cow.look = (Math.random() - 0.5) * 1.2;
				cow.lookT = 3 + Math.random() * 5;
			}
			cow.neck.rotation.y += (cow.look - cow.neck.rotation.y) * Math.min(1, dt * 1.5);
			cow.neck.rotation.x += (0.15 + cow.lie * 0.1 - cow.neck.rotation.x) * Math.min(1, dt * 2);
		}
		// ležanie (len jednoduchá krava; model pri smetiach žerie): trup klesne, nohy sa zložia
		if (cow.model) {
			cow.lie = 0;
		}
		cow.body.position.y = -cow.lie * 0.5;
		if (cow.lie > 0) {
			for (const l of cow.legs) {
				l.hip.rotation.x = cow.lie * 1.35;
				l.knee.rotation.x = -cow.lie * 2.4;
			}
		}
		cow.tail.rotation.z = Math.sin(performance.now() / 700) * 0.35 * (0.6 + Math.sin(performance.now() / 3100) * 0.4);

		/* pes, čo pobieha (model nemá chôdzu: stojí pri stánku, sadne si, otrasie sa) */
		const p = dog.path[dog.i];
		if (dog.model) {
			dog.t -= dt;
			if (dog.t < 0) {
				dog.mode = ((dog.mode || 0) + 1) % 4;
				dog.t = [12, 14, 6.4, 10][dog.mode];
			}
			playClip(dog, ['standing', 'sitting', 'shake', 'standing'][dog.mode || 0]);
			dog.model.mixer.update(dt);
		} else if (dog.state === 'walk') {
			const d = stepTo(dog, p[0], p[1], 1.1, dt, cfg.obst, cfg.circles(), cfg.limZ);
			dog.ph += dt * 11;
			walkLegs(dog, dog.ph, 0.5);
			dog.tail.rotation.y = Math.sin(dog.ph * 0.8) * 0.4;
			dog.head.rotation.x = 0;
			if (d < 0.1) {
				dog.state = 'sniff';
				dog.t = p[2] || 3 + Math.random() * 4;
			}
		} else {
			walkLegs(dog, 0, 0);
			dog.t -= dt;
			dog.sniff += dt * 9;
			dog.head.rotation.x = 0.55 + Math.sin(dog.sniff) * 0.08; // hlava dole, ňuchá
			dog.tail.rotation.y = Math.sin(dog.sniff * 0.6) * 0.6;
			if (dog.t < 0) {
				dog.i = (dog.i + 1) % dog.path.length;
				dog.state = 'walk';
			}
		}

		/* spiaci pes: dýchanie, občas zdvihne hlavu (model: ľahne si na bok a ostane ležať) */
		if (sleeper.model) {
			// „play dead“: ľahne si na bok (asi v polovici klipu) a ostane ležať
			const act = playClip(sleeper, 'play_dead', { once: true });
			if (act && act.time >= 4.1) {
				act.paused = true;
			}
			sleeper.model.mixer.update(dt);
		}
		sleeper.t += dt;
		sleeper.body.scale.y = 1 + Math.sin(sleeper.t * 1.6) * 0.03;
		const up = Math.max(0, Math.sin(sleeper.t * 0.07) - 0.85) * 6;
		sleeper.head.rotation.x = -0.4 * Math.min(1, up);

		/* vrany: poskakujú, klujú, občas preletia */
		for (const c of crows) {
			c.t -= dt;
			if (c.model) {
				const act = playClip(c, 'TakeOff', { fade: 0.1 });
				if (act) {
					act.paused = !c.fly;
				}
				c.model.mixer.update(dt);
			}
			if (c.fly) {
				c.fly.k += dt / c.fly.dur;
				const k = Math.min(1, c.fly.k);
				const [ax, ay, az] = c.fly.a;
				const [bx, by, bz] = c.fly.b;
				c.f.position.set(ax + (bx - ax) * k, ay + (by - ay) * k + Math.sin(k * Math.PI) * 0.8, az + (bz - az) * k);
				c.f.rotation.y = Math.atan2(bx - ax, bz - az);
				for (const [j, w] of c.wings.entries()) {
					w.rotation.z = (j ? -1 : 1) * Math.sin(performance.now() / 45) * 0.9;
				}
				if (k >= 1) {
					c.fly = null;
					sit(c, c.to); // dosadne na drôt
					for (const w of c.wings) {
						w.rotation.z = 0;
					}
				}
				continue;
			}
			c.peck = Math.max(0, c.peck - dt * 4);
			c.head.rotation.x = c.peck > 0 ? Math.sin(c.peck * Math.PI) * 0.9 : 0;
			c.hop = Math.max(0, c.hop - dt * 4);
			c.body.position.y = Math.sin(c.hop * Math.PI) * 0.05;
			if (c.model) {
				c.model.holder.position.y = c.body.position.y; // poskok aj modelu
			}
			if (c.t < 0) {
				const r = Math.random();
				if (r < 0.45) {
					c.peck = 1;
				} else if (r < 0.85) {
					// poskok: otočí sa na drôte (stále naprieč drôtom) alebo poskočí na susedný bod
					c.hop = 1;
					const p = perches[c.perch];
					const nb = perches.findIndex((q, j) => j !== c.perch && q.w === p.w && Math.hypot(q.x - p.x, q.z - p.z) < 0.9 && !used.has(j));
					if (nb >= 0 && Math.random() < 0.5) {
						sit(c, nb);
					} else {
						c.f.rotation.y += Math.PI; // otočí sa na druhú stranu (stále naprieč drôtom)
					}
				} else {
					// prelet na iný drôt
					c.to = pickPerch((p) => p.w !== perches[c.perch].w);
					const to = perches[c.to];
					used.add(c.to);
					c.fly = { a: [c.f.position.x, c.f.position.y, c.f.position.z], b: [to.x, to.y, to.z], k: 0, dur: 1.4 + Math.random() };
					if (sound) {
						sound('alley-crow', c.f.position);
					}
				}
				c.t = 1 + Math.random() * 3;
			}
		}

		/* zvuky: občas zabučí krava, zašteká pes (ak sú nahraté zvuky) */
		snd -= dt;
		if (snd < 0 && sound) {
			const r = Math.random();
			if (r < 0.4) {
				sound('alley-cow', cow.f.position);
			} else if (r < 0.75) {
				sound('alley-dog', dog.f.position);
			} else {
				sound('alley-crow', crows[0] ? crows[0].f.position : cow.f.position);
			}
			snd = 14 + Math.random() * 22;
		}
	};
	const setOn = (on) => {
		for (const a of list) {
			a.f.visible = on;
		}
		for (const c of crows) {
			c.f.visible = on;
		}
	};
	return { list, update, setOn };
}
