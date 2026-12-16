/*
 * My Snooker: 3D gule (farba, lesk, rotácia podľa fyziky, padanie do jamky).
 */
import * as THREE from 'three';
import { R, COLOURS, POCKETS, L, W } from './geometry.js';
import { BASKET, basketAt } from './table.js';

/** Textúra gule: farba a dve jemné bodky, aby bolo vidieť, ako sa guľa otáča (falše). */
function ballTexture(hex, kind) {
	const c = document.createElement('canvas');
	c.width = 256;
	c.height = 128;
	const g = c.getContext('2d');
	const col = '#' + hex.toString(16).padStart(6, '0');
	g.fillStyle = col;
	g.fillRect(0, 0, 256, 128);
	const dot = kind === 'white' ? 'rgba(180,30,40,0.85)' : kind === 'black' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.35)';
	g.fillStyle = dot;
	for (const [x, y] of [[64, 64], [192, 64]]) {
		g.beginPath();
		g.arc(x, y, kind === 'white' ? 7 : 5, 0, Math.PI * 2);
		g.fill();
	}
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}

/** Mäkký tieň pod guľou (dotyk so súknom), aby guľa „sedela“ na stole aj bez tieňov svetiel. */
function blobTexture() {
	const c = document.createElement('canvas');
	c.width = c.height = 64;
	const g = c.getContext('2d');
	const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
	grad.addColorStop(0, 'rgba(0,0,0,0.75)');
	grad.addColorStop(0.45, 'rgba(0,0,0,0.35)');
	grad.addColorStop(1, 'rgba(0,0,0,0)');
	g.fillStyle = grad;
	g.fillRect(0, 0, 64, 64);
	return new THREE.CanvasTexture(c);
}

function nearPocket(pt) {
	let best = Infinity;
	let k = POCKETS[0];
	for (const q of POCKETS) {
		const d = Math.hypot(q.x - pt.x, q.z - pt.z);
		if (d < best) {
			best = d;
			k = q;
		}
	}
	return k;
}

export class BallViews {
	constructor(scene, balls, quality, env = null) {
		this.scene = scene;
		this.items = [];
		const seg = quality === 'high' ? 64 : 32;
		const geo = new THREE.SphereGeometry(R, seg, Math.round(seg * 0.75));
		const mats = {};
		const blobGeo = new THREE.PlaneGeometry(R * 2.6, R * 2.6);
		const blobMat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.6 });
		for (const b of balls) {
			if (!mats[b.kind]) {
				mats[b.kind] = new THREE.MeshPhysicalMaterial({
					map: ballTexture(COLOURS[b.kind].color, b.kind),
					roughness: 0.12,
					metalness: 0,
					clearcoat: 1,
					clearcoatRoughness: 0.05,
					envMap: env,
					envMapIntensity: 0.55,
				});
			}
			const m = new THREE.Mesh(geo, mats[b.kind]);
			const blob = new THREE.Mesh(blobGeo, blobMat);
			blob.rotation.x = -Math.PI / 2;
			blob.renderOrder = 1;
			scene.add(blob);
			m.castShadow = true;
			m.receiveShadow = false;
			m.userData.ball = b;
			// náhodné natočenie, aby gule nevyzerali rovnako
			m.quaternion.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
			scene.add(m);
			this.items.push({ ball: b, mesh: m, blob, drop: 0 });
		}
		// Zvýraznenie gule, na ktorú sa mieri: svietiaci obrys okolo gule a krúžok na súkne
		const hl = new THREE.Color(0xffd23f);
		this.outline = new THREE.Mesh(
			new THREE.SphereGeometry(R * 1.12, 32, 24),
			new THREE.MeshBasicMaterial({ color: hl, side: THREE.BackSide, transparent: true, opacity: 0.9, depthWrite: false })
		);
		this.ring = new THREE.Mesh(
			new THREE.RingGeometry(R * 1.25, R * 1.55, 48),
			new THREE.MeshBasicMaterial({ color: hl, transparent: true, opacity: 0.75, depthWrite: false })
		);
		this.ring.rotation.x = -Math.PI / 2;
		this.outline.visible = this.ring.visible = false;
		// krátka priehľadná 3D šípka vo farbe gule: smer, ktorým guľa po náraze pôjde
		this.arrow = new THREE.Group();
		const arrowMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false, roughness: 0.4 });
		// jeden kužeľ (bez driečku), s medzerou od gule
		const head = new THREE.Mesh(new THREE.ConeGeometry(R * 0.38, R * 1.3, 24), arrowMat);
		head.rotation.z = -Math.PI / 2; // hrot smerom +x
		head.position.x = R * 1.9; // základňa 1,25 R a hrot 2,55 R od začiatku skupiny; skupina sa posúva v highlight()
		this.arrow.add(head);
		this.arrow.visible = false;
		this.arrow.renderOrder = 3;
		this.arrowMat = arrowMat;
		scene.add(this.arrow);
		this.outline.renderOrder = this.ring.renderOrder = 2;
		scene.add(this.outline, this.ring);
		this._hlT = 0;
		this._q = new THREE.Quaternion();
		this._axis = new THREE.Vector3();
	}

	/**
	 * Spadnuté gule ostávajú vidieť v košíku pod jamkou, kam padli (po 3 v rade, rady nad sebou).
	 * Guľa bez známej jamky (napríklad po načítaní stavu partie) ide do košíka podľa poradia.
	 */
	basketSlots() {
		const per = POCKETS.map(() => []);
		const down = this.items.filter((it) => !it.ball.on);
		down.sort((a, b) => (a.ball.potted ? a.ball.potted.t : -1) - (b.ball.potted ? b.ball.potted.t : -1));
		down.forEach((it, i) => {
			const pt = it.ball.potted;
			let k = i % POCKETS.length;
			if (pt) {
				let best = Infinity;
				POCKETS.forEach((q, j) => {
					const d = Math.hypot(q.x - pt.x, q.z - pt.z);
					if (d < best) {
						best = d;
						k = j;
					}
				});
			}
			per[k].push(it);
		});
		const out = new Map();
		per.forEach((list, k) => {
			const q = basketAt(POCKETS[k]);
			list.forEach((it, i) => {
				const layer = Math.floor(i / 3);
				const a = (i % 3) * ((Math.PI * 2) / 3) + layer * 0.9;
				const rr = 0.029;
				out.set(it, { x: q.x + Math.cos(a) * rr, y: BASKET.y - BASKET.depth + R + 0.03 + layer * 0.042, z: q.z + Math.sin(a) * rr });
			});
		});
		return out;
	}

	/** Prenesie polohy z fyziky, otočí gule podľa uhlovej rýchlosti a dokreslí padanie do jamky a do košíka. */
	update(dt) {
		const slots = this.items.some((it) => !it.ball.on) ? this.basketSlots() : null;
		for (const it of this.items) {
			const b = it.ball;
			const m = it.mesh;
			const ov = this.over && this.over.get(b);
			if (ov) {
				// animácia mimo fyziky (rozhodca stavia gule do trojuholníka): poloha zvonka
				m.visible = ov.vis !== false;
				m.position.set(ov.x, ov.y === undefined ? R : ov.y, ov.z);
				if (ov.roll) {
					this._axis.set(ov.roll.z, 0, -ov.roll.x).normalize();
					this._q.setFromAxisAngle(this._axis, ov.roll.a);
					m.quaternion.premultiply(this._q);
				}
				it.blob.visible = m.visible && (ov.y === undefined || ov.y < R * 1.5);
				it.blob.position.set(ov.x, 0.0006, ov.z);
				continue;
			}
			if (b.on) {
				it.drop = 0;
				m.visible = true;
				m.position.set(b.p.x, R + (b.h || 0), b.p.z); // skokový úder: guľa vo vzduchu
				it.blob.visible = true;
				it.blob.position.set(b.p.x, 0.0006, b.p.z);
				const hs = Math.max(0.45, 1 - (b.h || 0) * 6); // tieň vo vzduchu menší
				it.blob.scale.set(hs, hs, hs);
				const wl = Math.hypot(b.w.x, b.w.y, b.w.z);
				if (wl > 1e-3 && b.moving) {
					this._axis.set(b.w.x / wl, b.w.y / wl, b.w.z / wl);
					this._q.setFromAxisAngle(this._axis, wl * dt);
					m.quaternion.premultiply(this._q);
				}
			} else {
				it.blob.visible = false;
				m.visible = true;
				const slot = slots && slots.get(it);
				if (b.potted && it.drop < 1) {
					// padá do jamky: dokotúľa sa k stredu a klesne
					it.drop = Math.min(1, it.drop + dt * 3);
					const k = it.drop;
					const hc = b.potted.off ? b.potted : basketAt(nearPocket(b.potted));
					m.position.x += (hc.x - m.position.x) * Math.min(1, dt * 12);
					m.position.z += (hc.z - m.position.z) * Math.min(1, dt * 12);
					m.position.y = R - k * k * 0.12;
				} else if (slot) {
					// leží v košíku (doskočí na svoje miesto)
					if (it.drop < 1 || !it.inBasket) {
						it.drop = 1;
						if (!b.potted) {
							m.position.set(slot.x, slot.y, slot.z); // bez pádu (stav načítaný naraz)
						}
					}
					it.inBasket = true;
					const f = Math.min(1, dt * 10);
					m.position.x += (slot.x - m.position.x) * f;
					m.position.y += (slot.y - m.position.y) * f;
					m.position.z += (slot.z - m.position.z) * f;
				} else {
					m.visible = false;
				}
			}
			if (b.on) {
				it.inBasket = false;
			}
		}
	}

	/** Zvýrazní guľu, na ktorú sa mieri (null = nič). */
	highlight(ball, dt, ghost = null) {
		const on = !!(ball && ball.on);
		this.outline.visible = false; // guľa sa nezvýrazňuje, označenie je len krúžok na súkne
		this.ring.visible = on;
		this.arrow.visible = on && !!ghost;
		if (!on) {
			return;
		}
		if (ghost) {
			// guľa pôjde po spojnici stredov v okamihu dotyku (biela v mieste dotyku → stred gule)
			const ang = Math.atan2(ball.p.z - ghost.z, ball.p.x - ghost.x);
			// 0.71.1: šípka ďalej od gule (základňa 3 R, hrot 4,3 R od stredu); pri mantineli alebo inej guli
			// sa prisunie ku guli, a keď sa nezmestí ani tesne pri nej, plynulo zmizne
			const cx = Math.cos(ang);
			const cz = Math.sin(ang);
			let free = Infinity; // voľné miesto od stredu gule v smere šípky
			if (cx > 1e-6) {
				free = Math.min(free, (L / 2 - ball.p.x) / cx);
			} else if (cx < -1e-6) {
				free = Math.min(free, (-L / 2 - ball.p.x) / cx);
			}
			if (cz > 1e-6) {
				free = Math.min(free, (W / 2 - ball.p.z) / cz);
			} else if (cz < -1e-6) {
				free = Math.min(free, (-W / 2 - ball.p.z) / cz);
			}
			const rr = R * 1.25; // guľa v ceste aj so šírkou šípky
			for (const it of this.items) {
				const o = it.ball;
				if (o === ball || !o.on) {
					continue;
				}
				const dx = o.p.x - ball.p.x;
				const dz = o.p.z - ball.p.z;
				const t = dx * cx + dz * cz;
				const side = Math.abs(dx * cz - dz * cx);
				if (t > 0 && side < rr) {
					free = Math.min(free, t - Math.sqrt(rr * rr - side * side));
				}
			}
			const tipMax = free - R * 0.2; // rezerva pred mantinelom alebo guľou
			const want = Math.max(-0.1 * R, Math.min(1.75 * R, tipMax - 2.55 * R)); // posun skupiny: hrot = posun + 2,55 R
			const fade = Math.max(0, Math.min(1, (tipMax - 2.0 * R) / (0.45 * R))); // nezmestí sa ani pri guli: zmizne
			const k = this._arrBall === ball ? 1 - Math.exp(-Math.min(0.1, dt) * 14) : 1; // plynulý prechod, nová guľa hneď
			this._arrBall = ball;
			this._arrO = this._arrO === undefined || k === 1 ? want : this._arrO + (want - this._arrO) * k;
			this._arrF = this._arrF === undefined || k === 1 ? fade : this._arrF + (fade - this._arrF) * k;
			this.arrowMat.opacity = 0.55 * this._arrF;
			this.arrow.visible = this._arrF > 0.02;
			this.arrow.position.set(ball.p.x + cx * this._arrO, R, ball.p.z + cz * this._arrO);
			this.arrow.rotation.set(0, -ang, 0);
			this.arrowMat.color.setHex(ball.kind === 'black' ? 0x555555 : COLOURS[ball.kind].color);
		}
		this._hlT += dt;
		const pulse = 0.5 + 0.5 * Math.sin(this._hlT * 5);
		this.outline.position.set(ball.p.x, R, ball.p.z);
		this.ring.position.set(ball.p.x, 0.0012, ball.p.z);
		this.outline.material.opacity = 0.55 + 0.35 * pulse;
		this.ring.material.opacity = 0.45 + 0.4 * pulse;
	}

	meshOf(ball) {
		return this.items.find((it) => it.ball === ball)?.mesh || null;
	}
}
