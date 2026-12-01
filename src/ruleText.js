/*
 * My Snooker: údaje framu pre zobrazenie (0.70.2). Hodnoty gúľ, začiatok framu, text „hrá sa na…“ a body, ktoré
 * ešte ostávajú na stole. Je v hre aj na serveri; rozhodovanie o úderoch (fauly, body, miss, voľná guľa,
 * koniec framu) je len na serveri (rules.js, referee.js).
 */
import { _t } from './i18n.js';

export const VALUE = { red: 1, yellow: 2, green: 3, brown: 4, blue: 5, pink: 6, black: 7 };
export const SEQUENCE = ['yellow', 'green', 'brown', 'blue', 'pink', 'black'];
/** Názov gule v aktuálnom jazyku. */
export function nameOf(k) {
	const N = { red: _t('červená'), yellow: _t('žltá'), green: _t('zelená'), brown: _t('hnedá'), blue: _t('modrá'), pink: _t('ružová'), black: _t('čierna'), white: _t('biela'), colour: _t('farba') };
	return N[k];
}

export function newFrame(turn = 0) {
	return { scores: [0, 0], turn, on: 'red', brk: 0, over: false, winner: null };
}

/** Text pre hráča: na akú guľu hrá (free = voľná guľa po súperovom faule). */
export function onLabel(on, free = false) {
	if (free && (on === 'red' || VALUE[on])) {
		return _t('voľná guľa (ľubovoľná farba) alebo {on}', { on: onLabel(on) });
	}
	if (on === 'red') {
		return _t('červená');
	}
	if (on === 'colour') {
		return _t('ľubovoľná farba');
	}
	if (on === 'done') {
		return _t('koniec framu');
	}
	if (on === 'any') {
		return _t('ľubovoľná guľa');
	}
	return nameOf(on) || on;
}

/** Zostávajúce body na stole (pre informáciu na tabuli). */
export function remaining(state, reds) {
	if (state.on === 'red' || state.on === 'colour') {
		return reds * 8 + (state.on === 'colour' ? 7 : 0) + 27;
	}
	const i = SEQUENCE.indexOf(state.on);
	return i < 0 ? 0 : SEQUENCE.slice(i).reduce((s, k) => s + VALUE[k], 0);
}

