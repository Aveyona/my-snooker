<?php
/**
 * My Snooker: Svetový snooker na obrazovke v herni (0.33.0) – údaje zo snooker.org API (api.snooker.org).
 *
 * Server stiahne raz za 5 minút prebiehajúce a najbližšie zápasy (t=7, t=14), názov turnaja (e=) a mená hráčov
 * (p=, pamätajú sa 30 dní) a uloží ich; hráči sa na snooker.org nepripájajú. Na prístup treba schválenú hodnotu
 * hlavičky X-Requested-By od webmaster@snooker.org, zadáva sa v administrácii (My Snooker, Svetový snooker),
 * nie v kóde. Bez nej obrazovka snímku nezobrazuje. Zdroj sa na obrazovke vždy uvádza (podmienka snooker.org).
 */
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Jedna požiadavka na snooker.org API (pole alebo null pri chybe, chyba sa zapamätá pre administráciu). */
function mysn_sorg_get( $query ) {
	$key = (string) get_option( 'mysn_sorg_key', '' );
	if ( '' === $key ) {
		return null;
	}
	$r = wp_remote_get(
		'https://api.snooker.org/?' . $query,
		array(
			'timeout' => 8,
			'headers' => array( 'X-Requested-By' => $key ),
		)
	);
	if ( is_wp_error( $r ) ) {
		update_option( 'mysn_sorg_err', $r->get_error_message() . ' (' . wp_date( 'j. n. H:i' ) . ')', false );
		return null;
	}
	$code = (int) wp_remote_retrieve_response_code( $r );
	$d    = json_decode( wp_remote_retrieve_body( $r ), true );
	if ( 200 !== $code || ! is_array( $d ) ) {
		update_option( 'mysn_sorg_err', 'HTTP ' . $code . ' (' . wp_date( 'j. n. H:i' ) . ')', false );
		return null;
	}
	delete_option( 'mysn_sorg_err' );
	return $d;
}

/**
 * 0.73.0: snooker.org povoľuje najviac 2 požiadavky za minútu. Server preto robí najviac jednu požiadavku
 * za 31 s (zámok mysn_sorg_lock) a postupne obnovuje údaje podľa priority: zoznam profesionálov (t=10, raz
 * za 7 dní, mená bez jednotlivých požiadaviek), zápasy okolo teraz (t=17: prebiehajúce a ukončené/najbližšie
 * do 147 minút; pri živých zápasoch každé 2 minúty), výsledky za dnes a včera (t=15&ds=1, každých 15 minút),
 * najbližšie zápasy (t=14, každých 30 minút), chýbajúce mená hráčov (p=) a názov turnaja (e=).
 * Spúšťa sa pri požiadavke hry (GET /world) aj cez WP-Cron každú minútu. Surové údaje sú v option mysn_world_raw.
 */
function mysn_world_raw() {
	$r = get_option( 'mysn_world_raw', array() );
	return is_array( $r ) ? $r : array();
}

/** Jeden krok obnovy (najviac jedna požiadavka na snooker.org). Vráti true, ak sa niečo stiahlo. */
function mysn_world_tick() {
	if ( '' === (string) get_option( 'mysn_sorg_key', '' ) || get_transient( 'mysn_sorg_lock' ) ) {
		return false;
	}
	set_transient( 'mysn_sorg_lock', 1, 31 );
	$r    = mysn_world_raw();
	$now  = time();
	$age  = function ( $k ) use ( $r, $now ) {
		return $now - (int) ( $r[ 'at_' . $k ] ?? 0 );
	};
	$live = 0;
	foreach ( (array) ( $r['near'] ?? array() ) as $m ) {
		$live += mysn_world_state( $m, $now ) === 'live' ? 1 : 0;
	}
	$pl   = is_array( $r['pl'] ?? null ) ? $r['pl'] : array();
	$miss = 0;
	foreach ( array( 'near', 'res', 'next' ) as $k ) {
		foreach ( (array) ( $r[ $k ] ?? array() ) as $m ) {
			foreach ( array( 'Player1ID', 'Player2ID' ) as $f ) {
				$id = (int) ( $m[ $f ] ?? 0 );
				if ( $id > 0 && ! isset( $pl[ $id ] ) && ! $miss && $age( 'p' . $id ) > DAY_IN_SECONDS ) {
					$miss = $id;
				}
			}
		}
	}
	$ev = (int) ( $r['ev'] ?? 0 );
	if ( $age( 'pro2' ) > 7 * DAY_IN_SECONDS ) {
		// 0.75.3: t=10 potrebuje sezónu a typ (st=p profesionáli); bez nich snooker.org nevráti nič a všade boli „?“
		$k  = 'pro2';
		$sz = (int) gmdate( 'n', $now ) >= 6 ? (int) gmdate( 'Y', $now ) : (int) gmdate( 'Y', $now ) - 1;
		$d  = mysn_sorg_get( 't=10&st=p&s=' . $sz );
		if ( is_array( $d ) ) {
			foreach ( $d as $p ) {
				if ( ! empty( $p['ID'] ) && ! empty( $p['LastName'] ) ) {
					$pl[ (int) $p['ID'] ] = trim( ( $p['FirstName'] ?? '' ) . ' ' . $p['LastName'] );
				}
			}
		}
	} elseif ( $age( 'near' ) > ( $live ? 120 : 600 ) ) {
		$k = 'near';
		$d = mysn_sorg_get( 't=17' );
		if ( is_array( $d ) ) {
			$r['near'] = array_values( $d );
		}
	} elseif ( $age( 'res' ) > 15 * MINUTE_IN_SECONDS ) {
		$k = 'res';
		$d = mysn_sorg_get( 't=15&ds=1' );
		if ( is_array( $d ) ) {
			$r['res'] = array_values( $d );
		}
	} elseif ( $age( 'next' ) > 30 * MINUTE_IN_SECONDS ) {
		$k = 'next';
		$d = mysn_sorg_get( 't=14' );
		if ( is_array( $d ) ) {
			$r['next'] = array_values( $d );
		}
	} elseif ( $miss ) {
		$k = 'p' . $miss;
		$d = mysn_sorg_get( 'p=' . $miss );
		$d = isset( $d[0] ) ? $d[0] : $d;
		if ( is_array( $d ) && ! empty( $d['LastName'] ) ) {
			$pl[ $miss ] = trim( ( $d['FirstName'] ?? '' ) . ' ' . $d['LastName'] );
		}
	} elseif ( $ev && ( ( $r['evid'] ?? 0 ) !== $ev || $age( 'e' ) > DAY_IN_SECONDS ) ) {
		$k = 'e';
		$d = mysn_sorg_get( 'e=' . $ev );
		$d = isset( $d[0] ) ? $d[0] : $d;
		if ( is_array( $d ) && ! empty( $d['Name'] ) ) {
			$r['evid']  = $ev;
			$r['event'] = array(
				'name' => (string) $d['Name'],
				'city' => (string) ( $d['City'] ?? '' ),
				'land' => (string) ( $d['Country'] ?? '' ),
			);
		}
	} else {
		delete_transient( 'mysn_sorg_lock' ); // nič netreba, zámok netreba držať
		return false;
	}
	$r[ 'at_' . $k ] = $now; // aj pri chybe: ďalší pokus až po intervale (neprekročiť limit)
	$r['pl']         = array_slice( $pl, -1500, null, true );
	// turnaj: z prebiehajúcich, inak z najbližších alebo posledných výsledkov
	foreach ( array( 'near', 'next', 'res' ) as $x ) {
		foreach ( (array) ( $r[ $x ] ?? array() ) as $m ) {
			if ( ! empty( $m['EventID'] ) ) {
				$r['ev'] = (int) $m['EventID'];
				break 2;
			}
		}
	}
	update_option( 'mysn_world_raw', $r, false );
	delete_transient( 'mysn_world' );
	return true;
}

/** Stav zápasu zo snooker.org: 'done' (ukončený), 'live' (prebieha) alebo 'next' (ešte nezačal). */
function mysn_world_state( $m, $now ) {
	if ( (int) ( $m['WinnerID'] ?? 0 ) > 0 || ( ! empty( $m['EndDate'] ) && strtotime( $m['EndDate'] ) <= $now ) ) {
		return 'done';
	}
	$st = ! empty( $m['StartDate'] ) ? (int) strtotime( $m['StartDate'] ) : 0;
	if ( ( $st && $st <= $now ) || in_array( (int) ( $m['Status'] ?? 0 ), array( 1, 2 ), true ) ) {
		return 'live';
	}
	return 'next';
}

/** Údaje pre obrazovku: { on, event, live: [...], res: [...], next: [...], t } (1 minútu v pamäti). */
function mysn_world_data() {
	if ( '' === (string) get_option( 'mysn_sorg_key', '' ) ) {
		return array( 'on' => false );
	}
	mysn_world_tick();
	$c = get_transient( 'mysn_world' );
	if ( is_array( $c ) ) {
		return $c;
	}
	$r   = mysn_world_raw();
	$pl  = is_array( $r['pl'] ?? null ) ? $r['pl'] : array();
	$now = time();
	$nm  = function ( $id ) use ( $pl ) {
		$id = (int) $id;
		return $id > 0 && isset( $pl[ $id ] ) ? $pl[ $id ] : '?';
	};
	$ts  = function ( $m, $k ) {
		return ! empty( $m[ $k ] ) ? (int) strtotime( $m[ $k ] ) : 0;
	};
	$row = function ( $m ) use ( $nm, $ts ) {
		$w = (int) ( $m['WinnerID'] ?? 0 );
		return array(
			'p1'  => $nm( $m['Player1ID'] ?? 0 ),
			'p2'  => $nm( $m['Player2ID'] ?? 0 ),
			's1'  => (int) ( $m['Score1'] ?? 0 ),
			's2'  => (int) ( $m['Score2'] ?? 0 ),
			'w'   => $w && $w === (int) ( $m['Player1ID'] ?? 0 ) ? 1 : ( $w && $w === (int) ( $m['Player2ID'] ?? 0 ) ? 2 : 0 ),
			'brk' => ! empty( $m['OnBreak'] ) ? 1 : 0,
			't'   => $ts( $m, 'EndDate' ) ?: ( $ts( $m, 'ScheduledDate' ) ?: $ts( $m, 'StartDate' ) ),
		);
	};
	$live = array();
	$res  = array();
	$next = array();
	$seen = array();
	$key  = function ( $m ) {
		return (int) ( $m['EventID'] ?? 0 ) . '-' . (int) ( $m['Round'] ?? 0 ) . '-' . (int) ( $m['Number'] ?? 0 );
	};
	foreach ( array( 'near', 'res', 'next' ) as $x ) {
		foreach ( (array) ( $r[ $x ] ?? array() ) as $m ) {
			$k = $key( $m );
			if ( isset( $seen[ $k ] ) || empty( $m['Player1ID'] ) || empty( $m['Player2ID'] ) ) {
				continue; // ten istý zápas z viacerých dopytov, alebo ešte bez hráčov
			}
			$seen[ $k ] = 1;
			$s          = mysn_world_state( $m, $now );
			if ( 'done' === $s ) {
				$res[] = $row( $m );
			} elseif ( 'live' === $s ) {
				$live[] = $row( $m );
			} else {
				$next[] = $row( $m );
			}
		}
	}
	usort(
		$res,
		function ( $a, $b ) {
			return $b['t'] <=> $a['t'];
		}
	);
	usort(
		$next,
		function ( $a, $b ) {
			return $a['t'] <=> $b['t'];
		}
	);
	$next = array_values(
		array_filter(
			$next,
			function ( $m ) use ( $now ) {
				return ! $m['t'] || $m['t'] > $now - 3 * HOUR_IN_SECONDS;
			}
		)
	);
	$out = array(
		'on'    => (bool) ( $live || $res || $next ),
		'event' => $r['event'] ?? null,
		'live'  => array_slice( $live, 0, 6 ),
		'res'   => array_slice( $res, 0, 6 ),
		'next'  => array_slice( $next, 0, 6 ),
		't'     => (int) max( (int) ( $r['at_near'] ?? 0 ), (int) ( $r['at_res'] ?? 0 ) ),
	);
	set_transient( 'mysn_world', $out, MINUTE_IN_SECONDS );
	return $out;
}

// WP-Cron: krok obnovy každú minútu (aj keď nikto nehrá, aby boli výsledky čerstvé)
add_filter(
	'cron_schedules',
	function ( $s ) {
		$s['mysn1m'] = array(
			'interval' => 60,
			'display'  => 'My Snooker: každú minútu',
		);
		return $s;
	}
);
add_action( 'mysn_world_cron', 'mysn_world_tick' );
add_action(
	'init',
	function () {
		if ( '' !== (string) get_option( 'mysn_sorg_key', '' ) && ! wp_next_scheduled( 'mysn_world_cron' ) ) {
			wp_schedule_event( time() + 60, 'mysn1m', 'mysn_world_cron' );
		}
	}
);

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'my-snooker/v1',
			'/world',
			array(
				'methods'             => 'GET',
				'callback'            => 'mysn_world_data',
				'permission_callback' => '__return_true',
			)
		);
	}
);

add_action(
	'admin_menu',
	function () {
		add_submenu_page( 'my-snooker', 'My Snooker: Svetový snooker', 'Svetový snooker', 'manage_options', 'my-snooker-world', 'mysn_admin_world' );
	},
	22
);

add_action(
	'admin_post_mysn_world_save',
	function () {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( 'Nemáš oprávnenie.' );
		}
		check_admin_referer( 'mysn_world_save' );
		update_option( 'mysn_sorg_key', sanitize_text_field( wp_unslash( $_POST['key'] ?? '' ) ), false );
		delete_transient( 'mysn_world' );
		wp_safe_redirect( admin_url( 'admin.php?page=my-snooker-world&saved=1' ) );
		exit;
	}
);

function mysn_admin_world() {
	$key = (string) get_option( 'mysn_sorg_key', '' );
	echo '<div class="wrap"><h1>Svetový snooker na obrazovke v herni</h1>';
	if ( isset( $_GET['saved'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification
		echo '<div class="notice notice-success is-dismissible"><p>Uložené.</p></div>';
	}
	echo '<p>Obrazovka nad mixpultom v herni ukazuje prebiehajúci turnaj, živé zápasy a najbližšie zápasy zo <a href="https://snooker.org" target="_blank" rel="noopener">snooker.org</a> (zdroj je na obrazovke vždy uvedený). Ukazuje živé zápasy, výsledky za dnes a včera a najbližšie zápasy. snooker.org povoľuje najviac 2 požiadavky za minútu – server robí najviac jednu za 31 s a údaje obnovuje postupne (živé zápasy každé 2 minúty). Prístup: schválená hodnota hlavičky <code>X-Requested-By</code> od webmaster@snooker.org.</p>';
	echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
	wp_nonce_field( 'mysn_world_save' );
	echo '<input type="hidden" name="action" value="mysn_world_save"><table class="form-table"><tr><th>X-Requested-By</th><td><input type="text" name="key" class="regular-text" value="' . esc_attr( $key ) . '" autocomplete="off"><p class="description">Prázdne = snímka Svetový snooker sa nezobrazuje.</p></td></tr></table>';
	submit_button( 'Uložiť' );
	echo '</form>';
	if ( '' !== $key ) {
		$d   = mysn_world_data();
		$err = (string) get_option( 'mysn_sorg_err', '' );
		echo '<h2>Stav</h2>';
		if ( $err ) {
			echo '<p style="color:#b32d2e">Posledná chyba: ' . esc_html( $err ) . '</p>';
		}
		if ( ! empty( $d['on'] ) ) {
			echo '<p>Turnaj: <b>' . esc_html( $d['event']['name'] ?? '—' ) . '</b> · živé zápasy: ' . count( $d['live'] ) . ' · výsledky: ' . count( $d['res'] ) . ' · najbližšie: ' . count( $d['next'] ) . ' · načítané ' . esc_html( $d['t'] ? wp_date( 'j. n. H:i', (int) $d['t'] ) : '—' ) . '</p>';
			$raw = mysn_world_raw();
			echo '<p class="description">Mená hráčov v pamäti: ' . count( (array) ( $raw['pl'] ?? array() ) ) . '.</p>';
		} else {
			echo '<p>Údaje sa ešte sťahujú (postupne, najviac 2 požiadavky za minútu) – obnov stránku o pár minút.</p>';
		}
	}
	echo '</div>';
}
