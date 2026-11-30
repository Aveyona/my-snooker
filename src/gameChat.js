/*
 * My Snooker: chat v hre (miestnosť Snooker z doplnku My Chat).
 * Správy sú vľavo na obrazovke: prvá hore, ďalšie pod ňou, najnovšia vždy dole. Keď správy siahnu po stred
 * obrazovky, chat nižšie nejde: nová správa je dole pri strede a staré miznú hore.
 * Enter otvorí políčko na písanie hneď pod poslednou správou (bez správ hore vľavo), Enter pošle, Esc zavrie.
 * Nové správy: okamžitý signál z live servera (kanál chat:all), poistkou je občasný dopyt.
 * Chat zápasu (0.10.0): počas partie (hráči a diváci) alebo v otvorenej herni sú dve záložky – 🎱 Zápas (len táto
 * partia, správy zmiznú po jej konci) a Snooker (spoločná miestnosť); Tab v políčku prepína, kam píšem.
 * Správy zápasu prídu cez kanál snk:c<kód partie> na live serveri, poistkou je dopyt.
 * Chat hráčov (0.68.3): v ligovej partii majú jej dvaja hráči tretiu záložku 🔒 Hráči (ctx p<id>), diváci ju nevidia;
 * ukladá sa k partii a po nej ju vidia len títo hráči a administrátor.
 */
import { _t } from './i18n.js';


const esc = (s) => String(s == null ? '' : s);

export function gameChat(root, cfg, hooks = {}) {
	if (!cfg || !cfg.rest || !cfg.room) {
		return { open: () => false, isOpen: () => false };
	}
	const el = document.createElement('div');
	el.className = 'mysn-gchat';
	const list = document.createElement('div');
	list.className = 'mysn-gchat-list';
	const form = document.createElement('form');
	form.className = 'mysn-gchat-form mysn-hidden';
	const input = document.createElement('input');
	input.type = 'text';
	input.maxLength = Math.max(200, (cfg.maxWords || 500) * 12);
	input.autocomplete = 'off';
	input.placeholder = hooks.canWrite && hooks.canWrite() ? _t('Správa do miestnosti {r}', { r: esc(cfg.roomName || 'Snooker') }) + _t(' (Enter pošle, Esc zavrie)') : _t('Písať môžu prihlásení');
	const note = document.createElement('div');
	note.className = 'mysn-gchat-note';
	const tabs = document.createElement('div');
	tabs.className = 'mysn-gchat-tabs mysn-hidden';
	const tabM = document.createElement('button');
	tabM.type = 'button';
	tabM.textContent = _t('🎱 Zápas');
	const tabP = document.createElement('button');
	tabP.type = 'button';
	tabP.textContent = _t('🔒 Hráči');
	tabP.className = 'mysn-hidden';
	const tabS = document.createElement('button');
	tabS.type = 'button';
	tabS.textContent = esc(cfg.roomName || 'Snooker');
	const tabHint = document.createElement('small');
	tabHint.textContent = _t('Tab prepína');
	tabs.append(tabM, tabP, tabS, tabHint);
	for (const b of [tabM, tabP, tabS]) {
		b.addEventListener('pointerdown', (e) => e.preventDefault()); // prepnutie záložky nezoberie políčku fokus (mobil by chat zavrel)
	}
	// riadok na písanie: políčko a ✕ (zavrie písanie, ako Esc)
	const row0 = document.createElement('div');
	row0.className = 'mysn-gchat-row';
	const xBtn = document.createElement('button');
	xBtn.type = 'button';
	xBtn.className = 'mysn-gchat-x';
	xBtn.textContent = '✕';
	xBtn.title = _t('Zavrieť písanie');
	xBtn.setAttribute('aria-label', _t('Zavrieť písanie'));
	row0.append(input, xBtn);
	form.append(tabs, row0, note);
	// 0.31.7: šípka na schovanie správ (‹), schovaný chat ukáže jazýček › s počtom nových správ
	const tog = document.createElement('button');
	tog.type = 'button';
	tog.className = 'mysn-gchat-tog';
	tog.innerHTML = '<i>‹</i><em></em>';
	el.append(tog, list, form);
	root.appendChild(el);
	// 0.46.4 mobil: chat je biela ikonka bubliny (s počtom nových správ); ťuk otvorí chat na celú obrazovku
	// na priehľadnom čiernom pozadí, ✕ alebo Späť ho zavrie
	const mob = typeof matchMedia === 'function' && matchMedia('(hover: none), (pointer: coarse)').matches;
	let ico = null;
	if (mob) {
		el.classList.add('mysn-gchat-mob');
		ico = document.createElement('button');
		ico.type = 'button';
		ico.className = 'mysn-gchat-ico';
		ico.title = _t('Chat');
		ico.setAttribute('aria-label', _t('Chat'));
		ico.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 17H10l-5 4v-4H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 5z"/><path d="M7.5 10h9M7.5 13h6"/></svg><em></em>';
		for (const t of ['pointerup', 'mousedown', 'touchstart', 'touchend', 'wheel']) {
			ico.addEventListener(t, (e) => e.stopPropagation());
		}
		ico.addEventListener('pointerdown', (e) => {
			e.preventDefault();
			e.stopPropagation();
			open();
		});
		root.appendChild(ico);
	}
	let mode = 'show'; // Nastavenia, Chat v hre: show = zobraziť, peek = nové správy na chvíľu, hide = skryť
	let collapsed = false;
	let unread = 0;
	let peekT = 0;
	const drawTog = () => {
		el.classList.toggle('mysn-gchat-col', collapsed);
		el.classList.toggle('mysn-gchat-empty', !list.querySelector('.mysn-gchat-msg'));
		tog.querySelector('i').textContent = collapsed ? '›' : '‹';
		const b = tog.querySelector('em');
		b.textContent = collapsed && unread ? String(Math.min(99, unread)) : '';
		tog.title = collapsed ? (unread ? _t('Zobraziť chat ({n} nových správ)', { n: unread }) : _t('Zobraziť chat')) : _t('Schovať chat');
		tog.setAttribute('aria-label', tog.title);
		if (ico) {
			ico.querySelector('em').textContent = unread ? String(Math.min(99, unread)) : '';
		}
	};
	const setCollapsed = (c) => {
		collapsed = !!c;
		if (!collapsed) {
			unread = 0;
		}
		clearTimeout(peekT);
		el.classList.remove('mysn-gchat-peek');
		drawTog();
	};
	tog.addEventListener('click', (e) => {
		e.preventDefault();
		e.stopPropagation();
		setCollapsed(!collapsed);
	});
	/** Nová správa pri schovanom chate: počet na jazýčku, v režime Len nové správy na chvíľu sa na 8 s ukáže. */
	const noteNew = (mine) => {
		if (!mine && hooks.onNew) {
			hooks.onNew(); // 0.44.1: zvuk novej správy
		}
		if ((!collapsed && !mob) || mine || isOpen) {
			return;
		}
		unread++;
		drawTog();
		if (ico) {
			ico.classList.remove('mysn-gchat-bump');
			void ico.offsetWidth;
			ico.classList.add('mysn-gchat-bump');
		}
		if (mode === 'peek' || (mob && mode === 'show')) {
			// mobil: posledná správa sa na chvíľu ukáže vedľa ikonky
			el.classList.add('mysn-gchat-peek');
			clearTimeout(peekT);
			peekT = setTimeout(() => el.classList.remove('mysn-gchat-peek'), mob ? 5000 : 8000);
		}
	};

	let last = 0;
	let busy = false;
	let timer = 0;
	let wsOk = false;
	let ws = null;
	let wsTry = 0;
	let isOpen = false;
	let initDone = false; // prvé načítanie správ sa do nových nepočíta
	let closedAt = 0;
	const seen = new Set();
	// chat zápasu
	let mctx = '';
	let mlast = 0;
	let mchan = '';
	let mbusy = false;
	let target = 'm'; // m = zápas, p = chat hráčov ligovej partie, s = miestnosť Snooker
	// chat hráčov ligovej partie (0.68.2)
	let pctx = '';
	let plast = 0;
	let pchan = '';
	let pbusy = false;
	const pctxNow = () => {
		try {
			return (hooks.pctx && hooks.pctx()) || '';
		} catch (e) {
			return '';
		}
	};
	let wsId = 10;
	const ctxNow = () => {
		try {
			return (hooks.ctx && hooks.ctx()) || '';
		} catch (e) {
			return '';
		}
	};
	const placeholder = () => {
		if (!(hooks.canWrite && hooks.canWrite())) {
			return _t('Písať môžu prihlásení');
		}
		if (target === 'p' && pctx) {
			return _t('Len pre teba a súpera – diváci to nevidia, uloží sa k partii (Enter pošle, Tab ďalej, Esc zavrie)');
		}
		if (target === 'm' && mctx && hooks.league && hooks.league()) {
			return _t('Chat ligovej partie – uloží sa k partii do histórie (Enter pošle, Tab Snooker, Esc zavrie)');
		}
		return target === 'm' && mctx ? _t('Správa hráčom a divákom tejto partie (Enter pošle, Tab Snooker, Esc zavrie)') : _t('Správa do miestnosti {r}', { r: esc(cfg.roomName || 'Snooker') }) + (mctx ? _t(' (Enter pošle, Tab Zápas, Esc zavrie)') : _t(' (Enter pošle, Esc zavrie)'));
	};
	const drawTabs = () => {
		tabs.classList.toggle('mysn-hidden', !mctx);
		tabM.textContent = mctx && hooks.league && hooks.league() ? _t('🏆 Ligová partia') : _t('🎱 Zápas'); // 0.47.0 vlastná miestnosť ligovej partie
		tabM.classList.toggle('on', !!mctx && target === 'm');
		tabP.classList.toggle('mysn-hidden', !pctx);
		tabP.classList.toggle('on', !!pctx && target === 'p');
		tabS.classList.toggle('on', !mctx || target === 's');
		input.placeholder = placeholder();
	};
	const setTarget = (t) => {
		target = t;
		drawTabs();
		input.focus();
	};
	tabM.addEventListener('mousedown', (e) => {
		e.preventDefault();
		setTarget('m');
	});
	tabP.addEventListener('mousedown', (e) => {
		e.preventDefault();
		setTarget('p');
	});
	tabS.addEventListener('mousedown', (e) => {
		e.preventDefault();
		setTarget('s');
	});
	const wsSub = (ch, on) => {
		if (ws && ws.readyState === 1 && ch) {
			ws.send(JSON.stringify({ id: ++wsId, [on ? 'subscribe' : 'unsubscribe']: { channel: ch } }));
		}
	};

	const fit = () => {
		el.classList.toggle('mysn-gchat-full', list.scrollHeight > list.clientHeight + 2);
		// staré správy, ktoré už celé zmizli hore, sa odstránia
		while (list.children.length > 40) {
			list.removeChild(list.firstChild);
		}
	};
	const add = (m) => {
		const key = m.mc ? 'mc' + m.mc + ':' + m.id : m.id;
		// zmazané a vymazané po čase (aj prázdne) sa v hre neukazujú (0.10.2)
		if (m.del || !String(m.text || '').trim()) {
			seen.add(key);
			return;
		}
		if (seen.has(key)) {
			return;
		}
		seen.add(key);
		const row = document.createElement('div');
		row.className = 'mysn-gchat-msg' + (m.mine ? ' mysn-gchat-mine' : '') + (m.mc ? ' mysn-gchat-mc' : '');
		row.dataset.id = m.mc ? '' : m.id;
		const who = document.createElement('b');
		const pm = m.mc && m.mc[0] === 'p';
		if (pm) {
			row.classList.add('mysn-gchat-pc');
		}
		who.textContent = m.mc ? (pm ? '🔒 ' : '🎱 ') + esc(m.name) + (m.role === 'd' ? _t(' (divák)') : '') + ': ' : esc(m.user && m.user.name) + (m.user && m.user.guest ? _t(' (hosť)') : '') + ': ';
		const txt = document.createElement('span');
		txt.textContent = esc(m.text);
		row.append(who, txt);
		if (initDone) {
			noteNew(!!m.mine);
		}
		el.classList.remove('mysn-gchat-empty');
		const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
		list.appendChild(row);
		requestAnimationFrame(() => row.classList.add('mysn-gchat-in'));
		if (isOpen && atEnd) {
			list.scrollTop = list.scrollHeight; // pri písaní: nová správa sa ukáže, ak si nebol hore v histórii
		}
	};
	const head = () => {
		const h = { 'Content-Type': 'application/json' };
		if (cfg.nonce) {
			h['X-WP-Nonce'] = cfg.nonce;
		}
		return h;
	};
	const poll = async () => {
		if (busy) {
			return;
		}
		busy = true;
		pollMatch();
		pollPriv();
		try {
			const r = await fetch(cfg.rest + 'poll?room=' + cfg.room + (last ? '&after=' + last : ''), { credentials: 'same-origin', headers: head(), cache: 'no-store' });
			const d = await r.json();
			const msgs = (d && d.messages) || [];
			const gone = new Set((d && d.gone) || []);
			// medzičasom zmazané správy (úpravy z chatu): z okna preč
			((d && d.edited) || []).forEach((m) => {
				if (m.del || !String(m.text || '').trim()) {
					gone.add(m.id);
				}
			});
			msgs.slice(-30).forEach(add);
			if (msgs.length) {
				last = Math.max(last, msgs[msgs.length - 1].id);
			}
			if (gone.size) {
				[...list.children].forEach((c) => gone.has(+c.dataset.id) && c.remove());
			}
			fit();
		} catch (e) {
			/* sieť: skúsi sa znova */
		}
		busy = false;
		schedule();
	};
	// správy zápasu: pri zmene partie (začiatok, koniec, iné sledovanie) sa kanál vymení
	const pollMatch = async () => {
		const c = ctxNow();
		if (c !== mctx) {
			wsSub(mchan, false);
			mchan = '';
			mctx = c;
			mlast = 0;
			target = 'm';
			drawTabs();
		}
		if (!mctx || mbusy || !hooks.mrest) {
			return;
		}
		mbusy = true;
		const c0 = mctx;
		try {
			const r = await fetch(hooks.mrest + 'mchat?ctx=' + encodeURIComponent(c0) + (mlast ? '&after=' + mlast : ''), { credentials: 'same-origin', headers: mhead(), cache: 'no-store' });
			const d = await r.json();
			if (r.ok && c0 === mctx && d) {
				(d.messages || []).forEach((m) => {
					add(Object.assign({ mc: c0 }, m));
					mlast = Math.max(mlast, m.id);
				});
				if (d.chan && d.chan !== mchan) {
					mchan = d.chan;
					wsSub(mchan, true);
				}
				fit();
			}
		} catch (e) {
			/* sieť: skúsi sa znova */
		}
		mbusy = false;
	};
	// chat hráčov: rovnako ako chat zápasu, len iný ctx a kanál
	const pollPriv = async () => {
		const c = pctxNow();
		if (c !== pctx) {
			wsSub(pchan, false);
			pchan = '';
			pctx = c;
			plast = 0;
			if (!pctx && target === 'p') {
				target = 'm';
			}
			drawTabs();
		}
		if (!pctx || pbusy || !hooks.mrest) {
			return;
		}
		pbusy = true;
		const c0 = pctx;
		try {
			const r = await fetch(hooks.mrest + 'mchat?ctx=' + encodeURIComponent(c0) + (plast ? '&after=' + plast : ''), { credentials: 'same-origin', headers: mhead(), cache: 'no-store' });
			const d = await r.json();
			if (r.ok && c0 === pctx && d) {
				(d.messages || []).forEach((m) => {
					add(Object.assign({ mc: c0 }, m));
					plast = Math.max(plast, m.id);
				});
				if (d.chan && d.chan !== pchan) {
					pchan = d.chan;
					wsSub(pchan, true);
				}
				fit();
			}
		} catch (e) {
			/* sieť: skúsi sa znova */
		}
		pbusy = false;
	};
	const mhead = () => {
		const h = { 'Content-Type': 'application/json' };
		const n = hooks.nonce ? hooks.nonce() : cfg.nonce;
		if (n) {
			h['X-WP-Nonce'] = n;
		}
		return h;
	};
	const schedule = () => {
		clearTimeout(timer);
		if (!document.hidden) {
			timer = setTimeout(poll, wsOk ? (ctxNow() ? 20000 : 60000) : isOpen || ctxNow() ? 4000 : 15000);
		}
	};

	// okamžitý signál o novej správe (rovnaký ako bublina chatu na webe)
	const wsConnect = () => {
		if (!cfg.ws || ws || document.hidden || !window.WebSocket) {
			return;
		}
		let w;
		try {
			w = new WebSocket(cfg.ws);
		} catch (e) {
			return;
		}
		ws = w;
		w.onopen = () => w.send(JSON.stringify({ id: 1, connect: {} }) + '\n' + JSON.stringify({ id: 2, subscribe: { channel: 'chat:all' } }) + (mchan ? '\n' + JSON.stringify({ id: ++wsId, subscribe: { channel: mchan } }) : '') + (pchan ? '\n' + JSON.stringify({ id: ++wsId, subscribe: { channel: pchan } }) : ''));
		w.onmessage = (ev) => {
			String(ev.data).split('\n').forEach((line) => {
				if (!line) {
					return;
				}
				let m;
				try {
					m = JSON.parse(line);
				} catch (e) {
					return;
				}
				if (!Object.keys(m).length) {
					w.send('{}');
					return;
				}
				if (m.id === 2 && m.subscribe) {
					wsOk = true;
					wsTry = 0;
					schedule();
				}
				if (m.push && m.push.channel === 'chat:all') {
					poll();
				} else if (m.push && mchan && m.push.channel === mchan) {
					pollMatch();
				} else if (m.push && pchan && m.push.channel === pchan) {
					pollPriv();
				}
			});
		};
		w.onclose = () => {
			ws = null;
			wsOk = false;
			schedule();
			if (!document.hidden) {
				setTimeout(wsConnect, Math.min(60000, 2000 * Math.pow(2, wsTry++)));
			}
		};
	};
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) {
			clearTimeout(timer);
			if (ws) {
				ws.close();
			}
		} else {
			poll();
			wsConnect();
		}
	});

	const flash = (t) => {
		note.textContent = t;
		note.classList.toggle('mysn-hidden', !t);
	};
	const open = () => {
		if (isOpen) {
			return true;
		}
		isOpen = true;
		if (mob) {
			unread = 0;
			drawTog();
			ico.style.display = 'none';
		}
		form.classList.remove('mysn-hidden');
		el.classList.add('mysn-gchat-open'); // pri písaní viac správ a posuvník histórie
		requestAnimationFrame(() => (list.scrollTop = list.scrollHeight));
		flash('');
		input.disabled = !(hooks.canWrite && hooks.canWrite());
		if (ctxNow() !== mctx) {
			pollMatch();
		}
		if (pctxNow() !== pctx) {
			pollPriv();
		}
		drawTabs();
		hooks.onOpen && hooks.onOpen();
		setTimeout(() => input.focus(), 0);
		schedule();
		return true;
	};
	const close = () => {
		if (!isOpen) {
			return;
		}
		isOpen = false;
		closedAt = performance.now();
		input.value = '';
		input.blur();
		form.classList.add('mysn-hidden');
		el.classList.remove('mysn-gchat-open');
		if (ico) {
			ico.style.display = '';
		}
		list.scrollTop = list.scrollHeight;
		hooks.onClose && hooks.onClose();
		schedule();
	};
	const send = async () => {
		const text = input.value.trim();
		if (!text) {
			close();
			return;
		}
		const words = text.split(/\s+/).length;
		if (cfg.maxWords && words > cfg.maxWords) {
			flash(_t('Správa môže mať najviac {n} slov (teraz {w}).', { n: cfg.maxWords, w: words }));
			return;
		}
		// políčko sa zavrie hneď, správa sa ukáže ako odosielaná (bledšia) a server ju potvrdí v pozadí
		close();
		const tmp = document.createElement('div');
		tmp.className = 'mysn-gchat-msg mysn-gchat-mine mysn-gchat-pending';
		const who = document.createElement('b');
		who.textContent = esc((hooks.myName && hooks.myName()) || 'Ja') + ': ';
		const txt = document.createElement('span');
		txt.textContent = text;
		tmp.append(who, txt);
		list.appendChild(tmp);
		requestAnimationFrame(() => tmp.classList.add('mysn-gchat-in'));
		fit();
		const fail = (msg) => {
			tmp.remove();
			fit();
			open();
			input.value = text;
			flash(msg);
		};
		if ((mctx && target === 'm') || (pctx && target === 'p')) {
			// do chatu zápasu alebo chatu hráčov
			const priv = target === 'p';
			const c0 = priv ? pctx : mctx;
			tmp.classList.add('mysn-gchat-mc');
			if (priv) {
				tmp.classList.add('mysn-gchat-pc');
			}
			who.textContent = (priv ? '🔒 ' : '🎱 ') + who.textContent;
			try {
				const r = await fetch(hooks.mrest + 'mchat', { method: 'POST', credentials: 'same-origin', headers: mhead(), body: JSON.stringify({ ctx: c0, text }) });
				const d = await r.json();
				if (!r.ok) {
					fail((d && d.message) || _t('Správu sa nepodarilo odoslať.'));
					return;
				}
				const key = 'mc' + c0 + ':' + d.id;
				if (!seen.has(key)) {
					seen.add(key);
					tmp.classList.remove('mysn-gchat-pending');
					if (priv && c0 === pctx) {
						plast = Math.max(plast, d.id);
					} else if (!priv && c0 === mctx) {
						mlast = Math.max(mlast, d.id);
					}
				} else {
					tmp.remove();
				}
				fit();
			} catch (e) {
				fail(_t('Správu sa nepodarilo odoslať, skús znova.'));
			}
			return;
		}
		try {
			const r = await fetch(cfg.rest + 'messages', { method: 'POST', credentials: 'same-origin', headers: head(), body: JSON.stringify({ room: cfg.room, text }) });
			const d = await r.json();
			if (!r.ok) {
				fail((d && d.message) || _t('Správu sa nepodarilo odoslať.'));
				return;
			}
			if (d && d.id && !seen.has(d.id)) {
				// skutočná správa nahradí odosielanú na tom istom mieste
				seen.add(d.id);
				tmp.dataset.id = d.id;
				tmp.classList.remove('mysn-gchat-pending');
				last = Math.max(last, d.id);
			} else {
				tmp.remove(); // medzitým ju priniesol dopyt
			}
			fit();
		} catch (e) {
			fail(_t('Správu sa nepodarilo odoslať, skús znova.'));
		}
	};
	// klik alebo ťuk na správy otvorí písanie; ✕ ho zavrie (do hry sa klik nedostane)
	for (const t of ['pointerdown', 'mousedown', 'touchstart', 'wheel']) {
		el.addEventListener(t, (e) => e.stopPropagation());
	}
	list.addEventListener('click', (e) => {
		e.stopPropagation();
		if (!isOpen && (!hooks.canOpen || hooks.canOpen())) {
			open();
		}
	});
	xBtn.addEventListener('click', (e) => {
		e.preventDefault();
		e.stopPropagation();
		close();
	});
	// 0.45.6 mobil: ✕ zatvára hneď pri dotyku (pri kliknutí sa po schovaní klávesnice posunie obrazovka a ťuk
	// by trafil vedľa); preventDefault nechá políčku fokus, takže sa klávesnica neschová skôr než chat
	xBtn.addEventListener('pointerdown', (e) => {
		if (e.pointerType !== 'mouse') {
			e.preventDefault();
			e.stopPropagation();
			close();
		}
	});
	// mobil: klávesnica zavretá tlačidlom Späť alebo ťuk mimo chatu pri prázdnom políčku = chat sa zavrie
	input.addEventListener('blur', () => {
		if (isOpen && !input.value.trim() && matchMedia('(hover: none), (pointer: coarse)').matches) {
			setTimeout(() => {
				if (isOpen && document.activeElement !== input && !input.value.trim()) {
					close();
				}
			}, 150);
		}
	});
	form.addEventListener('submit', (e) => {
		e.preventDefault();
		send();
	});
	// písanie nesmie ovládať hru
	for (const t of ['keydown', 'keyup', 'keypress']) {
		input.addEventListener(t, (e) => {
			e.stopPropagation();
			if (t === 'keydown' && e.key === 'Escape') {
				e.preventDefault();
				close();
			} else if (t === 'keydown' && e.key === 'Tab' && mctx) {
				e.preventDefault();
				const order = ['m', ...(pctx ? ['p'] : []), 's'];
				setTarget(order[(order.indexOf(target) + 1) % order.length]);
			}
		});
	}
	// Enter kdekoľvek v hre (mimo iného políčka) otvorí písanie
	window.addEventListener(
		'keydown',
		(e) => {
			if (e.key !== 'Enter' || e.repeat || e.altKey || e.ctrlKey || e.metaKey || isOpen) {
				return;
			}
			if (e.target && /input|textarea|select/i.test(e.target.tagName)) {
				return;
			}
			if (hooks.needShift && hooks.needShift() && !e.shiftKey) {
				return; // tutoriál: Enter patrí tlačidlu Ďalej
			}
			if (hooks.canOpen && !hooks.canOpen()) {
				return;
			}
			e.preventDefault();
			e.stopImmediatePropagation();
			open();
		},
		true
	);
	window.addEventListener('resize', fit);

	poll();
	wsConnect();
	setTimeout(() => (initDone = true), 4000);
	drawTog();
	return {
		/** Režim z Nastavení: show, peek alebo hide; zmena režimu nastaví aj schovanie. */
		setMode(m) {
			mode = m === 'peek' || m === 'hide' ? m : 'show';
			setCollapsed(mode !== 'show');
		},
		open,
		close,
		isOpen: () => isOpen,
		justClosed: () => performance.now() - closedAt < 1500,
	};
}
