<?php
/**
 * My Snooker: podrobná štatistika hráča (0.70.7). Vidí ju hráč v účte aj v telefóne a ostatní hráči na karte hráča.
 *
 * Súhrn zápasov a úderov sa počíta postupne: dohraté zápasy (okrem tréningu) sa spracujú raz a výsledok sa
 * uloží do meta používateľa mysn_stats (naposledy spracovaný zápas, súčty). Pri jednej požiadavke sa spracuje
 * najviac MYSN_STATS_STEP nových zápasov, zvyšok pri ďalšom otvorení. Liga, ELO a hra o skóre sa čítajú priamo.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'MYSN_STATS_VER', 1 ); // zmena výpočtu = prepočítať všetkým
define( 'MYSN_STATS_STEP', 25 );

function mysn_stats_empty() {
	return array(
		'v'      => MYSN_STATS_VER,
		'last'   => 0,
		'played' => 0,
		'won'    => 0,
		'fw'     => 0, // vyhraté framy
		'fl'     => 0,
		'resign' => 0, // vzdal som
		'oresign' => 0, // súper sa vzdal
		'forfeit' => 0, // prehra odpojením alebo diskvalifikáciou
		'streak' => 0, // aktuálna séria (+ výhry, - prehry)
		'bestStreak' => 0,
		'form'   => array(), // posledných 10 výsledkov: 1 výhra, 0 prehra
		'shots'  => 0,
		'pots'   => 0,
		'long'   => 0, // dlhé potopenia (biela od gule ďalej ako pol stola)
		'fouls'  => 0,
		'miss'   => 0, // faul a miss
		'given'  => 0, // trestné body pre súpera
		'masse'  => 0,
		'jump'   => 0,
		'tsum'   => 0, // čas na úder (s)
		'tn'     => 0,
		'pts'    => 0, // body z potopení
		'frames' => 0,
		'best'   => 0, // najvyšší brejk v zápasoch
		'b20'    => 0,
		'b50'    => 0,
		'b100'   => 0,
		'bsum'   => 0, // súčet brejkov od 10
		'bn'     => 0,
		'opp'    => array(), // id súpera => [výhry, prehry]
	);
}

/** Spracuje jeden dohratý zápas do súhrnu $a. */
function mysn_stats_add( &$a, $m, $uid ) {
	global $wpdb;
	$me    = (int) $m['p1'] === $uid ? 0 : 1;
	$opp   = (int) ( 0 === $me ? $m['p2'] : $m['p1'] );
	$won   = (int) $m['winner'] === $uid;
	$moves = $wpdb->get_results( $wpdb->prepare( 'SELECT user_id, shot, points, foul, created, after FROM ' . mysn_table( 'moves' ) . ' WHERE match_id = %d ORDER BY seq ASC LIMIT 800', (int) $m['id'] ), ARRAY_A ); // phpcs:ignore

	++$a['played'];
	if ( $won ) {
		++$a['won'];
		$a['streak'] = max( 0, $a['streak'] ) + 1;
	} else {
		$a['streak'] = min( 0, $a['streak'] ) - 1;
	}
	$a['bestStreak'] = max( $a['bestStreak'], $a['streak'] );
	$a['form'][]     = $won ? 1 : 0;
	$a['form']       = array_slice( $a['form'], -10 );
	if ( 'resign' === $m['result'] ) {
		++$a[ $won ? 'oresign' : 'resign' ];
	} elseif ( ! $won && in_array( $m['result'], array( 'disconnect', 'disq' ), true ) ) {
		++$a['forfeit'];
	}
	$k = (string) $opp;
	if ( ! isset( $a['opp'][ $k ] ) ) {
		$a['opp'][ $k ] = array( 0, 0 );
	}
	++$a['opp'][ $k ][ $won ? 0 : 1 ];

	// brejky a údery
	$run   = 0; // body môjho prebiehajúceho brejku
	$close = function () use ( &$run, &$a ) {
		if ( $run > 0 ) {
			$a['best'] = max( $a['best'], $run );
			if ( $run >= 10 ) {
				$a['bsum'] += $run;
				++$a['bn'];
			}
			$a['b20']  += $run >= 20 ? 1 : 0;
			$a['b50']  += $run >= 50 ? 1 : 0;
			$a['b100'] += $run >= 100 ? 1 : 0;
		}
		$run = 0;
	};
	$prevT  = 0;
	$prevSt = null;
	$fw     = null;
	$frames = 1;
	$prevSc = array( 0, 0 );
	foreach ( $moves as $mv ) {
		$mine = (int) $mv['user_id'] === $uid;
		$st   = json_decode( (string) $mv['after'], true );
		$sc   = isset( $st['rules']['scores'] ) ? array( (int) $st['rules']['scores'][0], (int) $st['rules']['scores'][1] ) : $prevSc;
		if ( $sc[0] + $sc[1] < $prevSc[0] + $prevSc[1] ) {
			++$frames; // skóre sa vynulovalo: nový frame
		}
		$t = (int) $mv['created'];
		if ( ! $mine ) {
			$close();
			$prevT  = $t;
			$prevSt = $st;
			$prevSc = $sc;
			continue;
		}
		$shot = json_decode( (string) $mv['shot'], true );
		if ( is_array( $shot ) && ! empty( $shot['concede'] ) ) {
			$prevT  = $t;
			$prevSt = $st;
			$prevSc = $sc;
			continue;
		}
		++$a['shots'];
		if ( $prevT && $t > $prevT && $t - $prevT < 180 ) {
			$a['tsum'] += $t - $prevT;
			++$a['tn'];
		}
		if ( is_array( $shot ) ) {
			if ( isset( $shot['top'] ) && (float) $shot['top'] <= -0.85 ) {
				++$a['jump'];
			} elseif ( isset( $shot['e'] ) && (float) $shot['e'] >= 25 ) {
				++$a['masse'];
			}
		}
		$pts = (int) $mv['points'];
		if ( (int) $mv['foul'] ) {
			$close();
			++$a['fouls'];
			$a['given'] += max( 0, $sc[ 1 - $me ] - $prevSc[ 1 - $me ] );
			if ( ! empty( $st['rules']['miss'] ) ) {
				++$a['miss'];
			}
		} elseif ( $pts > 0 ) {
			++$a['pots'];
			$a['pts'] += $pts;
			$run      += $pts;
			// dlhé potopenie: biela bola pred úderom od potopenej gule ďalej ako pol stola
			if ( is_array( $prevSt ) && ! empty( $prevSt['balls'] ) && ! empty( $st['balls'] ) && empty( $prevSt['inHand'] ) ) {
				$before = array();
				$cue    = null;
				foreach ( $prevSt['balls'] as $b ) {
					if ( ! empty( $b['on'] ) ) {
						$before[ (int) $b['id'] ] = $b;
						if ( 'cue' === ( $b['kind'] ?? '' ) ) {
							$cue = $b;
						}
					}
				}
				if ( $cue ) {
					foreach ( $st['balls'] as $b ) {
						$id = (int) $b['id'];
						if ( empty( $b['on'] ) && isset( $before[ $id ] ) && 'cue' !== ( $b['kind'] ?? '' ) && hypot( $before[ $id ]['x'] - $cue['x'], $before[ $id ]['z'] - $cue['z'] ) > 1.78 ) {
							++$a['long'];
							break;
						}
					}
				}
			}
		} else {
			$close();
		}
		$prevT  = $t;
		$prevSt = $st;
		$prevSc = $sc;
		if ( isset( $st['frames']['won'] ) ) {
			$fw = $st['frames']['won'];
		}
	}
	$close();
	if ( isset( $st ) && is_array( $st ) && isset( $st['frames']['won'] ) ) {
		$fw = $st['frames']['won'];
	}
	if ( is_array( $fw ) ) {
		$mw = (int) $fw[ $me ];
		$ow = (int) $fw[ 1 - $me ];
		// posledný frame sa do stavu nemusí zapísať (koniec zápasu): víťaz ho dostane
		if ( $mw + $ow < $frames ) {
			$won ? ++$mw : ++$ow;
		}
	} else {
		$mw = $won ? 1 : 0;
		$ow = $won ? 0 : 1;
	}
	$a['fw']     += $mw;
	$a['fl']     += $ow;
	$a['frames'] += max( 1, $frames );
}

/** Súhrn zápasov hráča (dopočíta nové zápasy). */
function mysn_stats_agg( $uid ) {
	global $wpdb;
	$a = get_user_meta( $uid, 'mysn_stats', true );
	if ( ! is_array( $a ) || (int) ( $a['v'] ?? 0 ) !== MYSN_STATS_VER ) {
		$a = mysn_stats_empty();
	}
	$t    = mysn_table( 'matches' );
	$rows = $wpdb->get_results( $wpdb->prepare( "SELECT id, p1, p2, winner, result FROM $t WHERE status = 'finished' AND (p1 = %d OR p2 = %d) AND kind <> 'training' AND id > %d ORDER BY id ASC LIMIT %d", $uid, $uid, (int) $a['last'], MYSN_STATS_STEP ), ARRAY_A ); // phpcs:ignore
	if ( $rows ) {
		foreach ( $rows as $m ) {
			mysn_stats_add( $a, $m, $uid );
			$a['last'] = (int) $m['id'];
		}
		update_user_meta( $uid, 'mysn_stats', $a );
	}
	$a['more'] = count( $rows ) >= MYSN_STATS_STEP; // ešte nie je všetko spočítané
	return $a;
}

/** Celá štatistika hráča na zobrazenie. */
function mysn_stats_get( $uid ) {
	global $wpdb;
	$uid = (int) $uid;
	$a   = mysn_stats_agg( $uid );
	$pct = function ( $x, $n ) {
		return $n ? round( 100 * $x / $n ) : 0;
	};

	// súperi: najčastejší (najviac 8)
	$opp = $a['opp'];
	uasort(
		$opp,
		function ( $x, $y ) {
			return ( $y[0] + $y[1] ) - ( $x[0] + $x[1] );
		}
	);
	$rivals = array();
	foreach ( array_slice( $opp, 0, 8, true ) as $id => $r ) {
		$rivals[] = array(
			'user' => mysn_hist_who( (int) $id ),
			'w'    => (int) $r[0],
			'l'    => (int) $r[1],
		);
	}

	// liga: aktuálna sezóna, minulé sezóny, ELO
	$league = null;
	if ( function_exists( 'mysn_player' ) && mysn_player( $uid ) ) {
		$s  = mysn_season_current();
		$me = mysn_league_me( $uid );
		$league = array(
			'season' => (string) mysn_season_out( $s['name'] ),
			'league' => $me ? (int) $me['league'] : 0,
			'rank'   => $me ? (int) $me['rank'] : 0,
			'points' => $me ? (int) $me['points'] : 0,
			'wins'   => $me ? (int) $me['wins'] : 0,
			'losses' => $me ? (int) $me['losses'] : 0,
		);
	}
	$past = array();
	foreach ( $wpdb->get_results( $wpdb->prepare( 'SELECT s.name, l.final_rank, l.final_league, l.wins, l.losses, l.best FROM ' . mysn_table( 'league' ) . ' l JOIN ' . mysn_table( 'seasons' ) . " s ON s.id = l.season_id WHERE l.user_id = %d AND s.status <> 'active' AND (l.wins + l.losses) > 0 ORDER BY s.id DESC LIMIT 6", $uid ), ARRAY_A ) as $r ) { // phpcs:ignore
		$past[] = array(
			'season' => (string) mysn_season_out( $r['name'] ),
			'rank'   => (int) $r['final_rank'],
			'league' => (int) $r['final_league'],
			'wins'   => (int) $r['wins'],
			'losses' => (int) $r['losses'],
		);
	}
	$mt  = mysn_table( 'matches' );
	$elo = array();
	foreach ( array_reverse( $wpdb->get_results( $wpdb->prepare( "SELECT IF(p1 = %d, elo1, elo2) AS e FROM $mt WHERE (p1 = %d OR p2 = %d) AND league = 1 AND status = 'finished' AND IF(p1 = %d, elo1, elo2) > 0 ORDER BY id DESC LIMIT 30", $uid, $uid, $uid, $uid ), ARRAY_A ) ) as $r ) { // phpcs:ignore
		$elo[] = (int) $r['e'];
	}
	$eloMax = (int) $wpdb->get_var( $wpdb->prepare( "SELECT MAX(IF(p1 = %d, elo1, elo2)) FROM $mt WHERE (p1 = %d OR p2 = %d) AND league = 1 AND status = 'finished'", $uid, $uid, $uid ) ); // phpcs:ignore

	// hra o skóre
	$st   = mysn_table( 'scores' );
	$solo = $wpdb->get_row( $wpdb->prepare( "SELECT COUNT(*) AS n, MAX(brk) AS brk, MAX(points) AS best, AVG(points) AS avg FROM $st WHERE user_id = %d", $uid ), ARRAY_A ); // phpcs:ignore

	$who = mysn_hist_who( $uid );
	$u   = get_userdata( $uid );
	return array(
		'user'    => $who + array( 'avatar' => get_avatar_url( $uid, array( 'size' => 96 ) ), 'since' => $u ? mysql2date( 'j. n. Y', $u->user_registered ) : '' ),
		'more'    => ! empty( $a['more'] ),
		'matches' => array(
			'played'  => (int) $a['played'],
			'won'     => (int) $a['won'],
			'lost'    => (int) ( $a['played'] - $a['won'] ),
			'pct'     => $pct( $a['won'], $a['played'] ),
			'fw'      => (int) $a['fw'],
			'fl'      => (int) $a['fl'],
			'resign'  => (int) $a['resign'],
			'oresign' => (int) $a['oresign'],
			'forfeit' => (int) $a['forfeit'],
			'streak'  => (int) $a['streak'],
			'bestStreak' => (int) $a['bestStreak'],
			'form'    => array_map( 'intval', $a['form'] ),
		),
		'league'  => $league,
		'past'    => $past,
		'elo'     => array(
			'now'  => function_exists( 'mysn_elo' ) ? mysn_elo( $uid ) : 0,
			'max'  => max( $eloMax, function_exists( 'mysn_elo' ) ? mysn_elo( $uid ) : 0 ),
			'n'    => function_exists( 'mysn_elo_n' ) ? mysn_elo_n( $uid ) : 0,
			'hist' => $elo,
		),
		'breaks'  => array(
			'best'  => (int) $a['best'],
			'solo'  => (int) ( $solo ? $solo['brk'] : 0 ),
			'b20'   => (int) $a['b20'],
			'b50'   => (int) $a['b50'],
			'b100'  => (int) $a['b100'],
			'avg'   => $a['bn'] ? round( $a['bsum'] / $a['bn'], 1 ) : 0,
			'frame' => $a['frames'] ? round( $a['pts'] / $a['frames'], 1 ) : 0,
		),
		'shots'   => array(
			'n'     => (int) $a['shots'],
			'pots'  => (int) $a['pots'],
			'pct'   => $pct( $a['pots'], $a['shots'] ),
			'long'  => (int) $a['long'],
			'fouls' => (int) $a['fouls'],
			'foulsPer' => $a['played'] ? round( $a['fouls'] / $a['played'], 1 ) : 0,
			'miss'  => (int) $a['miss'],
			'given' => (int) $a['given'],
			'time'  => $a['tn'] ? round( $a['tsum'] / $a['tn'] ) : 0,
			'masse' => (int) $a['masse'],
			'jump'  => (int) $a['jump'],
		),
		'solo'    => array(
			'frames' => (int) ( $solo ? $solo['n'] : 0 ),
			'best'   => (int) ( $solo ? $solo['best'] : 0 ),
			'avg'    => $solo && $solo['n'] ? (int) round( $solo['avg'] ) : 0,
		),
		'rivals'  => $rivals,
	);
}

/** GET /stats?u=ID (bez u = moja). */
function mysn_rest_stats( $req ) {
	$uid = (int) $req->get_param( 'u' );
	$uid = $uid ? $uid : get_current_user_id();
	if ( ! get_userdata( $uid ) ) {
		return mysn_err( 'Hráč sa nenašiel.', 404 );
	}
	return mysn_stats_get( $uid );
}

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'my-snooker/v1',
			'/stats',
			array(
				'methods'             => 'GET',
				'callback'            => 'mysn_rest_stats',
				'permission_callback' => function () {
					return is_user_logged_in();
				},
			)
		);
	}
);
