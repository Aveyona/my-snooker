<?php
/**
 * My Snooker: pred zápasom (0.44.0) – žreb kameň, papier, nožnice o rozbíjanie a Rudo pre celý zápas.
 *
 * Pri každej partii (okrem spoločného tréningu) sa po začatí hrá kameň, papier, nožnice: obaja vyberú naraz
 * (výber súpera server neukáže, kým nevyberú obaja), pri rovnosti sa hrá znova. Víťaz si vyberie, či rozbíja,
 * alebo nechá rozbíjať súpera; ďalšie framy sa striedajú. Kto do 40 s nevyberie, server vyberie náhodne;
 * víťaz, ktorý do 20 s nerozhodne, rozbíja. Ligový zápas: každý pri žrebe zapne alebo vypne komentátora Ruda,
 * Rudo hovorí, len keď ho chcú obaja (platí pre celý zápas aj pre divákov).
 * 0.71.0: ligový zápas aj s voľbou Hra na čas (45 s): čas platí, okrem prípadu, keď ho vypnú obaja; voľba sa pri
 * konci žrebu zapíše do matches.opts (lclock), bez času platí skrytá poistka MYSN_CLOCK_SOFT s na úder.
 * Stav žrebu je v transient mysn_pre_{id}; do hry ide v mysn_match_out ako pre a rudo.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const MYSN_PRE_PICK = 15; // s na výber kameň, papier, nožnice (0.80.2: predtým 40)
const MYSN_PRE_WIN  = 10; // s na rozhodnutie víťaza žrebu (0.80.2: predtým 20)
const MYSN_CLOCK_SOFT = 180; // 0.71.0: ligový zápas bez času – poistka proti zdržiavaniu (s na úder)

function mysn_pre_get( $id ) {
	$p = get_transient( 'mysn_pre_' . (int) $id );
	return is_array( $p ) ? $p : null;
}

function mysn_pre_set( $id, $p ) {
	set_transient( 'mysn_pre_' . (int) $id, $p, 3 * DAY_IN_SECONDS );
}

/** Nový žreb pri začatí partie (volá mysn_match_begin). */
function mysn_pre_start( $m ) {
	if ( 'training' === ( $m['kind'] ?? '' ) ) {
		delete_transient( 'mysn_pre_' . (int) $m['id'] );
		return;
	}
	mysn_pre_set(
		$m['id'],
		array(
			't'     => time(),
			'round' => 1,
			'pick'  => array( '', '' ),
			'last'  => null,
			'win'   => -1,
			'rudo'  => array( 1, 1 ),
			'clock' => array( 1, 1 ), // 0.71.0 hra na čas: chce ju hráč 1, hráč 2
			'rlang' => array( mysn_pre_ulang( (int) $m['p1'] ), mysn_pre_ulang( (int) $m['p2'] ) ), // 0.72.0 jazyk Ruda
			'done'  => 0,
			'brk'   => -1,
		)
	);
}

/** Beží ešte žreb (údery sú zatiaľ zakázané)? */
function mysn_pre_active( $m ) {
	$p = mysn_pre_get( $m['id'] );
	return $p && empty( $p['done'] );
}

/** 0.72.0: predvolený jazyk Ruda hráča: slovenčina pri slovenskej hre (alebo krajine SK/CZ), inak angličtina. */
function mysn_pre_ulang( $uid ) {
	$l = function_exists( 'mysn_user_lang' ) ? mysn_user_lang( $uid ) : '';
	if ( $l ) {
		return 'sk' === $l ? 'sk' : 'en';
	}
	$p = function_exists( 'mysn_player' ) ? mysn_player( $uid ) : null;
	$c = $p && ! empty( $p['country'] ) ? strtoupper( (string) $p['country'] ) : '';
	return ! $c || in_array( $c, array( 'SK', 'CZ' ), true ) ? 'sk' : 'en';
}

/** 0.72.0: možnosti zápasu uzamknuté po žrebe (matches.opts). */
function mysn_pre_opts( $m ) {
	$o = ! empty( $m['opts'] ) ? json_decode( (string) $m['opts'], true ) : null;
	return is_array( $o ) ? $o : array();
}

/**
 * Rudo v zápase (0.72.0): true = obaja hráči ho chcú (hovorí všetkým, aj divákom, ktorí ho majú vypnutého),
 * false = obaja ho vypli (mlčí všetkým), null = nezhodli sa (každý podľa svojho nastavenia).
 */
function mysn_pre_rudo( $m ) {
	$o = mysn_pre_opts( $m );
	if ( isset( $o['rudo'] ) ) {
		return 1 === (int) $o['rudo'] ? true : ( 0 === (int) $o['rudo'] ? false : null );
	}
	$p = mysn_pre_get( $m['id'] );
	if ( ! $p || ! isset( $p['rudo'] ) ) {
		return null;
	}
	$a = ! empty( $p['rudo'][0] );
	return $a === ! empty( $p['rudo'][1] ) ? $a : null;
}

/** 0.72.0: jazyk Ruda, na ktorom sa hráči zhodli ('sk', 'en'), inak '' (podľa krajiny zápasu). */
function mysn_pre_rlang( $m ) {
	$o = mysn_pre_opts( $m );
	if ( isset( $o['rlang'] ) ) {
		return (string) $o['rlang'];
	}
	$p = mysn_pre_get( $m['id'] );
	return $p && ! empty( $p['rlang'][0] ) && $p['rlang'][0] === ( $p['rlang'][1] ?? '' ) ? (string) $p['rlang'][0] : '';
}

/** 0.71.0: hrá sa ligový zápas na čas? Rozhodnuté (opts.lclock), inak podľa žrebu; čas platí, ak ho nevypnú obaja. */
function mysn_league_timed( $m ) {
	$o = ! empty( $m['opts'] ) ? json_decode( (string) $m['opts'], true ) : null;
	if ( is_array( $o ) && isset( $o['lclock'] ) ) {
		return (bool) $o['lclock'];
	}
	$p = mysn_pre_get( $m['id'] );
	return ! $p || ! isset( $p['clock'] ) || ! empty( $p['clock'][0] ) || ! empty( $p['clock'][1] );
}

/** Kto vyhral: r kameň, p papier, s nožnice. 0/1, -1 = rovnosť. */
function mysn_pre_beats( $a, $b ) {
	if ( $a === $b ) {
		return -1;
	}
	return ( 'r' === $a && 's' === $b ) || ( 's' === $a && 'p' === $b ) || ( 'p' === $a && 'r' === $b ) ? 0 : 1;
}

/** Vyhodnotí kolo, keď majú obaja vybraté. */
function mysn_pre_resolve( &$p ) {
	if ( '' === $p['pick'][0] || '' === $p['pick'][1] ) {
		return;
	}
	$w         = mysn_pre_beats( $p['pick'][0], $p['pick'][1] );
	$p['last'] = $p['pick'];
	$p['t']    = time();
	if ( $w < 0 ) {
		$p['pick'] = array( '', '' );
		++$p['round'];
		return;
	}
	$p['win'] = $w;
}

/** Žreb skončil: rozbíja $brk (0/1); stav partie dostane nový ťah (seq + 1), hra ho prevezme. */
function mysn_pre_finish( $m, &$p, $brk ) {
	$p['done'] = 1;
	$p['brk']  = $brk;
	$st        = $m['state'] ? json_decode( $m['state'], true ) : array();
	if ( ! is_array( $st ) ) {
		$st = array();
	}
	$st['rules']['turn'] = $brk;
	$st['msg']           = '';
	if ( isset( $st['frames'] ) && is_array( $st['frames'] ) ) {
		$st['frames']['first'] = $brk; // ďalšie framy rozbíja striedavo od toho, kto rozbíjal prvý
	}
	$now = time();
	$o   = ! empty( $m['opts'] ) ? json_decode( (string) $m['opts'], true ) : array();
	$o   = is_array( $o ) ? $o : array();
	if ( ! empty( $m['league'] ) ) {
		$o['lclock'] = ( ! isset( $p['clock'] ) || ! empty( $p['clock'][0] ) || ! empty( $p['clock'][1] ) ) ? 1 : 0; // 0.71.0 voľba sa uzamkne
	}
	// 0.72.0: Rudo a jazyk Ruda sa uzamknú (zhoda hráčov, inak -1 / '')
	$o['rudo']  = isset( $p['rudo'] ) ? ( ! empty( $p['rudo'][0] ) === ! empty( $p['rudo'][1] ) ? ( empty( $p['rudo'][0] ) ? 0 : 1 ) : -1 ) : -1;
	$o['rlang'] = ! empty( $p['rlang'][0] ) && $p['rlang'][0] === ( $p['rlang'][1] ?? '' ) ? (string) $p['rlang'][0] : '';
	mysn_update_match(
		$m['id'],
		array(
			'opts'   => $o ? wp_json_encode( $o ) : $m['opts'],
			'seq'    => (int) $m['seq'] + 1,
			'state'  => wp_json_encode( $st ),
			'turn'   => $brk,
			'turnat' => $now,
		)
	);
	mysn_pre_set( $m['id'], $p );
}

/** Časové limity žrebu (pri každom načítaní partie). */
function mysn_pre_tick( $m ) {
	$p = mysn_pre_get( $m['id'] );
	if ( ! $p || ! empty( $p['done'] ) || 'active' !== $m['status'] ) {
		return;
	}
	$age = time() - (int) $p['t'];
	if ( $p['win'] < 0 && $age > MYSN_PRE_PICK ) {
		// 0.80.3 (Robo): kto nestihne vybrať, prehrá žreb; nestihli obaja = rozhodne náhoda
		$late = array( '' === $p['pick'][0], '' === $p['pick'][1] );
		if ( $late[0] !== $late[1] ) {
			$p['last'] = $p['pick'];
			$p['t']    = time();
			$p['win']  = $late[0] ? 1 : 0;
			$p['late'] = $late[0] ? 0 : 1; // kto nestihol
		} else {
			foreach ( array( 0, 1 ) as $i ) {
				$p['pick'][ $i ] = array( 'r', 'p', 's' )[ wp_rand( 0, 2 ) ];
			}
			mysn_pre_resolve( $p );
		}
		mysn_pre_set( $m['id'], $p );
	} elseif ( $p['win'] >= 0 && $age > MYSN_PRE_WIN ) {
		mysn_pre_finish( $m, $p, (int) $p['win'] );
	}
}

/** Žreb pre hru: vlastný výber, kto už vybral, posledné kolo, víťaz, Rudo a zostávajúci čas. */
function mysn_pre_out( $m, $me ) {
	$p = mysn_pre_get( $m['id'] );
	if ( ! $p ) {
		return null;
	}
	$lim = $p['win'] < 0 ? MYSN_PRE_PICK : MYSN_PRE_WIN;
	return array(
		'round' => (int) $p['round'],
		'mine'  => $me >= 0 ? (string) $p['pick'][ $me ] : '',
		'ready' => array( '' !== $p['pick'][0], '' !== $p['pick'][1] ),
		'last'  => $p['last'],
		'late'  => isset( $p['late'] ) ? (int) $p['late'] : -1, // 0.80.3 kto nestihol vybrať
		'win'   => (int) $p['win'],
		'done'  => (int) $p['done'],
		'brk'   => (int) $p['brk'],
		'rudo'  => array( (int) $p['rudo'][0], (int) $p['rudo'][1] ),
		'rlang' => isset( $p['rlang'] ) ? array( (string) $p['rlang'][0], (string) $p['rlang'][1] ) : array( 'sk', 'sk' ),
		'clock' => isset( $p['clock'] ) ? array( (int) $p['clock'][0], (int) $p['clock'][1] ) : array( 1, 1 ),
		'left'  => max( 0, $lim - ( time() - (int) $p['t'] ) ),
	);
}

/** POST /prematch: id, rps (r, p, s), rudo (0/1), rlang (sk, en), clock (0/1, liga), pick (break, pass). */
function mysn_rest_prematch( $req ) {
	$r = mysn_my_match( $req );
	if ( is_wp_error( $r ) ) {
		return $r;
	}
	list( $m, $me ) = $r;
	$p              = mysn_pre_get( $m['id'] );
	if ( ! $p || ! empty( $p['done'] ) || 'active' !== $m['status'] ) {
		return array( 'ok' => true, 'match' => mysn_match_out( mysn_get_match( $m['id'] ), get_current_user_id() ) );
	}
	if ( null !== $req->get_param( 'rudo' ) ) {
		$p['rudo'][ $me ] = $req->get_param( 'rudo' ) ? 1 : 0;
	}
	$rl = (string) $req->get_param( 'rlang' );
	if ( in_array( $rl, array( 'sk', 'en' ), true ) ) {
		if ( ! isset( $p['rlang'] ) ) {
			$p['rlang'] = array( mysn_pre_ulang( (int) $m['p1'] ), mysn_pre_ulang( (int) $m['p2'] ) );
		}
		$p['rlang'][ $me ] = $rl; // 0.72.0 jazyk Ruda
	}
	if ( null !== $req->get_param( 'clock' ) && ! empty( $m['league'] ) ) {
		if ( ! isset( $p['clock'] ) ) {
			$p['clock'] = array( 1, 1 );
		}
		$p['clock'][ $me ] = $req->get_param( 'clock' ) ? 1 : 0; // 0.71.0
	}
	$rps = sanitize_key( (string) $req->get_param( 'rps' ) );
	if ( $p['win'] < 0 && in_array( $rps, array( 'r', 'p', 's' ), true ) && '' === $p['pick'][ $me ] ) {
		$p['pick'][ $me ] = $rps;
		mysn_pre_resolve( $p );
	}
	$pick = sanitize_key( (string) $req->get_param( 'pick' ) );
	if ( $p['win'] === $me && in_array( $pick, array( 'break', 'pass' ), true ) ) {
		mysn_pre_finish( $m, $p, 'break' === $pick ? $me : 1 - $me );
	} else {
		mysn_pre_set( $m['id'], $p );
	}
	mysn_live_notify( (int) ( 0 === $me ? $m['p2'] : $m['p1'] ), 'match' );
	return array( 'ok' => true, 'match' => mysn_match_out( mysn_get_match( $m['id'] ), get_current_user_id() ) );
}

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'my-snooker/v1',
			'/prematch',
			array(
				'methods'             => 'POST',
				'callback'            => 'mysn_rest_prematch',
				'permission_callback' => 'is_user_logged_in',
			)
		);
	}
);
