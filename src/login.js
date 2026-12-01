/*
 * My Snooker: prihlásenie a registrácia priamo v hre (okno v štýle stránky Prihlásenie z doplnku My Users).
 * Formulár ide na prihlasovaciu stránku webu (tie isté kontroly, ochranný kód, obmedzenie pokusov),
 * odpoveď sa prečíta na pozadí: chyba sa ukáže v okne, po prihlásení sa hra načíta znova už s účtom.
 * auth: { page, google, email, register, terms, privacy, news } z MYSN_CONFIG (page.php).
 */
import { _t } from './i18n.js';

const esc = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const FB_SVG =
	'<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#1877F2"/><path d="M15.1 12.9l.4-2.8h-2.7V8.3c0-.8.4-1.5 1.6-1.5h1.2V4.4s-1.1-.2-2.2-.2c-2.2 0-3.7 1.4-3.7 3.9v2h-2.5v2.8h2.5V20h3.1v-7.1h2.3z" fill="#fff"/></svg>';
const GOOGLE_SVG =
	'<svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

// Neviditeľná reCAPTCHA v3: načíta skript Googlu (raz) a vráti token pre danú akciu; pri chybe prázdny token.
let rcLoad = null;
function rcToken(site, action) {
	if (!rcLoad) {
		rcLoad = new Promise((res) => {
			const s = document.createElement('script');
			s.src = 'https://www.google.com/recaptcha/api.js?render=' + encodeURIComponent(site);
			s.async = true;
			s.onload = () => window.grecaptcha.ready(res);
			s.onerror = () => res();
			document.head.appendChild(s);
		});
	}
	return rcLoad.then(() => (window.grecaptcha && window.grecaptcha.execute ? window.grecaptcha.execute(site, { action: String(action || 'login').replace(/[^a-z_]/g, '') }) : '')).catch(() => '');
}

export class LoginBox {
	constructor(root, auth) {
		this.auth = auth;
		this.tab = 'login';
		this.busy = false;
		this.el = document.createElement('div');
		this.el.className = 'mysn-auth mysn-hidden';
		this.el.setAttribute('role', 'dialog');
		this.el.setAttribute('aria-modal', 'true');
		this.el.setAttribute('aria-label', _t('Prihlásenie'));
		// písanie do polí nesmie ovládať hru; Esc zavrie okno
		this.el.addEventListener('keydown', (e) => {
			e.stopPropagation();
			if (e.key === 'Escape') {
				this.close();
			}
		});
		for (const t of ['keyup', 'keypress', 'mousedown', 'pointerdown', 'wheel', 'click']) {
			this.el.addEventListener(t, (e) => e.stopPropagation());
		}
		this.el.addEventListener('mousedown', (e) => {
			if (e.target === this.el) {
				this.close(); // klik mimo okna
			}
		});
		root.appendChild(this.el);
	}

	isOpen() {
		return !this.el.classList.contains('mysn-hidden');
	}

	open(tab = 'login') {
		this.tab = tab;
		this.msg = null;
		this.render();
		this.el.classList.remove('mysn-hidden');
		const first = this.el.querySelector('input[type=email]');
		if (first) {
			setTimeout(() => first.focus(), 30);
		}
	}

	close() {
		this.el.classList.add('mysn-hidden');
	}

	render() {
		const a = this.auth;
		const tab = this.tab;
		const reg = tab === 'register';
		const values = this.values || {};
		const msg = this.msg ? `<div class="mysn-lg-alert${this.msg.ok ? ' mysn-lg-ok' : ''}" role="${this.msg.ok ? 'status' : 'alert'}">${esc(this.msg.text)}</div>` : '';
		let body = '';
		if (tab === 'sent') {
			body = `<div class="mysn-lg-body mysn-lg-sent"><h3>${_t('Skontroluj si e-mail')}</h3><p>${esc(this.sentText)}</p>
				<button type="button" class="mysn-lg-btn" data-tab="login">${_t('Späť na prihlásenie')}</button></div>`;
		} else if (tab === 'lost') {
			body = `<div class="mysn-lg-body"><h3>${_t('Zabudnuté heslo')}</h3>${msg}<p class="mysn-lg-sub">${_t('Pošleme ti odkaz na nastavenie nového hesla.')}</p>
				<form class="mysn-lg-form" data-action="lost" novalidate>
					<label for="mysn-lg-lemail">${_t('E-mail')}</label>
					<input id="mysn-lg-lemail" type="email" name="mu_email" autocomplete="email" required value="${esc(values.email)}">
					<button type="submit" class="mysn-lg-btn">${_t('Poslať odkaz')}</button>
				</form>
				<p class="mysn-lg-switch"><a href="#" data-tab="login">${_t('Späť na prihlásenie')}</a></p></div>`;
		} else {
			const terms = a.terms ? `<a href="${esc(a.terms)}" target="_blank" rel="noopener">${_t('podmienkami používania')}</a>` : _t('podmienkami používania');
			const privacy = a.privacy ? `<a href="${esc(a.privacy)}" target="_blank" rel="noopener">${_t('spracovaním osobných údajov')}</a>` : _t('spracovaním osobných údajov');
			body = `<div class="mysn-lg-body">
				<h3>${reg ? _t('Vytvor si účet') : _t('Vitaj späť')}</h3>
				<p class="mysn-lg-sub">${a.facebook ? (reg ? _t('Zaregistruješ sa cez Google, Facebook alebo e-mailom.') : _t('Prihlás sa cez Google, Facebook alebo e-mailom a heslom.')) : reg ? _t('Zaregistruješ sa cez Google alebo e-mailom.') : _t('Prihlás sa cez Google alebo e-mailom a heslom.')}</p>
				${msg}
				${a.google ? `<a class="mysn-lg-google" href="${esc(a.google)}">${GOOGLE_SVG}<span>${_t('Pokračovať cez Google')}</span></a>` : ''}
				${a.facebook ? `<a class="mysn-lg-google mysn-lg-fb" href="${esc(a.facebook)}">${FB_SVG}<span>${_t('Pokračovať cez Facebook')}</span></a>` : ''}
				${(a.google || a.facebook) && a.email ? `<div class="mysn-lg-or"><span>${_t('alebo e-mailom')}</span></div>` : ''}
				${
					a.email
						? `<form class="mysn-lg-form" data-action="${reg ? 'register' : 'login'}" novalidate>
					${reg ? `<label for="mysn-lg-name">${_t('Meno a priezvisko')}</label><input id="mysn-lg-name" type="text" name="mu_name" autocomplete="name" value="${esc(values.name)}">` : ''}
					<label for="mysn-lg-email">${_t('E-mail')}</label>
					<input id="mysn-lg-email" type="email" name="mu_email" autocomplete="email" required value="${esc(values.email)}">
					<div class="mysn-lg-row"><label for="mysn-lg-pass">${_t('Heslo')}</label>${reg ? '' : _t('<a href="#" data-tab="lost">Zabudnuté heslo?</a>')}</div>
					<input id="mysn-lg-pass" type="password" name="mu_pass" required autocomplete="${reg ? 'new-password' : 'current-password'}">
					${
						reg
							? `<p class="mysn-lg-hint">${_t('Aspoň 8 znakov.')}</p>
					<label class="mysn-lg-check"><input type="checkbox" name="mu_terms" value="1"><span>${_t('Súhlasím s {t} a so {p}. (povinné)', { t: terms, p: privacy })}</span></label>
					${a.news ? _t('<label class="mysn-lg-check"><input type="checkbox" name="mu_news" value="1"><span>Chcem dostávať novinky e-mailom. (nepovinné)</span></label>') : ''}`
							: _t('<label class="mysn-lg-check"><input type="checkbox" name="mu_remember" value="1" checked><span>Zapamätať si ma</span></label>')
					}
					<button type="submit" class="mysn-lg-btn">${reg ? _t('Vytvoriť účet') : _t('Prihlásiť sa')}</button>
				</form>
				${a.register ? `<p class="mysn-lg-switch">${reg ? _t('Už máš účet? <a href="#" data-tab="login">Prihlás sa</a>') : _t('Ešte nemáš účet? <a href="#" data-tab="register">Zaregistruj sa</a>')}</p>` : ''}`
						: ''
				}
				${!a.google && !a.facebook && !a.email ? _t('<p class="mysn-lg-sub">Prihlásenie je momentálne vypnuté.</p>') : ''}
			</div>`;
		}
		const tabs =
			(tab === 'login' || tab === 'register') && a.register
				? `<div class="mysn-lg-tabs" role="tablist"><button type="button" role="tab" data-tab="login" aria-selected="${!reg}">${_t('Prihlásiť sa')}</button><button type="button" role="tab" data-tab="register" aria-selected="${reg}">${_t('Zaregistrovať sa')}</button></div>`
				: '';
		this.el.innerHTML = `<div class="mysn-lg-wrap">
			<div class="mysn-lg-card">
				<button type="button" class="mysn-lg-close" aria-label="${_t('Zavrieť')}" title="${_t('Zavrieť (Esc)')}">×</button>
				<div class="mysn-lg-head"><h2>My Snooker</h2><p>${_t('Prihlásenie do hry')}</p></div>
				${tabs}${body}
			</div>
			${a.google && tab !== 'lost' && tab !== 'sent' ? `<p class="mysn-lg-foot">${_t('Pri prvom prihlásení cez Google sa účet vytvorí automaticky a súhlasíš s podmienkami používania. Uložíme meno, e-mail a fotku z Google účtu.')}</p>` : ''}
		</div>`;
		this.el.querySelector('.mysn-lg-close').addEventListener('click', () => this.close());
		for (const t of this.el.querySelectorAll('[data-tab]')) {
			t.addEventListener('click', (e) => {
				e.preventDefault();
				this.keep();
				this.msg = null;
				this.tab = t.dataset.tab;
				this.render();
			});
		}
		// 0.59.1: po prihlásení z hry sa hráč vráti rovno k stolu (tréning), nový hráč do uvítania a tutoriálu
		const mark = () => {
			try {
				localStorage.setItem('mysn_login_go', String(Date.now()));
			} catch (e) {
				/* úložisko nemusí byť dostupné */
			}
		};
		for (const a of this.el.querySelectorAll('.mysn-lg-google')) {
			a.addEventListener('click', mark);
		}
		const f = this.el.querySelector('form');
		if (f) {
			f.addEventListener('submit', (e) => {
				e.preventDefault();
				mark();
				this.submit(f);
			});
		}
	}

	/** Zapamätá e-mail a meno pri prepnutí karty. */
	keep() {
		const f = this.el.querySelector('form');
		if (f) {
			const fd = new FormData(f);
			this.values = { ...(this.values || {}), email: fd.get('mu_email') || (this.values || {}).email || '', name: fd.get('mu_name') || (this.values || {}).name || '' };
		}
	}

	async submit(f) {
		if (this.busy) {
			return;
		}
		const action = f.dataset.action;
		const btn = f.querySelector('button[type=submit]');
		const label = btn.textContent;
		this.keep();
		this.busy = true;
		btn.disabled = true;
		btn.textContent = _t('Chvíľu…');
		try {
			// čerstvý ochranný kód z prihlasovacej stránky (stránka hry môže byť v cache)
			const page = await fetch(this.auth.page, { credentials: 'same-origin', cache: 'no-store' });
			const pdoc = new DOMParser().parseFromString(await page.text(), 'text/html');
			const nonce = pdoc.querySelector('input[name=mu_nonce]');
			if (!nonce) {
				// prihlasovacia stránka už formulár neukazuje: používateľ je prihlásený (napr. v inej karte)
				if (!pdoc.querySelector('.mu-auth')) {
					location.reload();
					return;
				}
				throw new Error(_t('Prihlasovací formulár sa nenačítal. Skús to znova.'));
			}
			const fd = new FormData(f);
			fd.set('mu_action', action);
			fd.set('mu_nonce', nonce.value);
			// Google reCAPTCHA v3 (My Users 1.9.0): prihlasovacia stránka ju má zapnutú → vypýtať token
			const rc = pdoc.querySelector('input[name=mu_rc]');
			if (rc && rc.dataset.rcSite) {
				fd.set('mu_rc', await rcToken(rc.dataset.rcSite, action));
			}
			fd.set('redirect_to', location.href.split('#')[0]);
			const r = await fetch(this.auth.page, { method: 'POST', body: fd, credentials: 'same-origin', cache: 'no-store' });
			const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
			const box = doc.querySelector('.mu-auth');
			const sent = box && box.querySelector('.mu-sent');
			const alert = box && box.querySelector('.mu-alert');
			if (sent) {
				const p = sent.querySelector('p');
				this.sentText = p ? p.textContent.trim() : 'Poslali sme ti e-mail.';
				this.tab = 'sent';
				this.render();
			} else if (alert) {
				this.msg = { ok: alert.classList.contains('mu-alert-ok'), text: alert.textContent.replace(/Poslať odkaz znova/, '').trim() };
				if (action !== 'lost' && !this.msg.ok) {
					const err = box.querySelector('.mu-body');
					const t = err && err.dataset.tab;
					if (t === 'login' || t === 'register') {
						this.tab = t;
					}
				}
				this.render();
			} else if (!box || !box.querySelector('.mu-form')) {
				// prihlásený (alebo účet hneď aktívny): hra sa načíta znova už s účtom
				this.msg = { ok: true, text: _t('Prihlásené, načítavam hru…') };
				this.render();
				location.reload();
				return;
			} else {
				throw new Error(_t('Niečo sa nepodarilo. Skús to znova.'));
			}
		} catch (e) {
			this.msg = { ok: false, text: e.message || _t('Spojenie zlyhalo. Skús to znova.') };
			this.render();
		}
		this.busy = false;
		if (btn.isConnected) {
			btn.disabled = false;
			btn.textContent = label;
		}
	}
}
