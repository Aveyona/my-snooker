<?php
/**
 * 0.79.0: meranie sekania hry. Hra posiela raz za 2 minúty súhrn snímok dlhších ako 70 ms aj s okolnosťami
 * (miestnosť/pohľad/stav, nové shadery, textúry, geometrie, upratovanie pamäte, značky hry). Uloží sa
 * posledných 400 záznamov (option mysn_perf_log), admin ich vidí v My Snooker → Výkon.
 *
 * @package MySnooker
 */

defined( 'ABSPATH' ) || exit;

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'my-snooker/v1',
			'/perf',
			array(
				'methods'             => 'POST',
				'callback'            => 'mysn_rest_perf',
				'permission_callback' => function () {
					return is_user_logged_in();
				},
			)
		);
	}
);

function mysn_rest_perf( WP_REST_Request $req ) {
	$d   = $req->get_json_params();
	$d   = is_array( $d ) ? $d : array();
	$uid = get_current_user_id();
	// najviac jeden záznam za 60 s od hráča
	if ( get_transient( 'mysn_perf_' . $uid ) ) {
		return array( 'ok' => 0 );
	}
	set_transient( 'mysn_perf_' . $uid, 1, 60 );
	$s = function ( $v, $n ) {
		return mb_substr( sanitize_text_field( (string) $v ), 0, $n );
	};
	$h = array();
	foreach ( array_slice( (array) ( $d['h'] ?? array() ), 0, 40 ) as $x ) {
		if ( ! is_array( $x ) ) {
			continue;
		}
		$h[] = array(
			's'  => (int) ( $x['s'] ?? 0 ),
			'ms' => min( 60000, (int) ( $x['ms'] ?? 0 ) ),
			'v'  => $s( $x['v'] ?? '', 60 ),
			'p'  => (int) ( $x['p'] ?? 0 ),
			'tx' => (int) ( $x['tx'] ?? 0 ),
			'g'  => (int) ( $x['g'] ?? 0 ),
			'm'  => array_map(
				function ( $m ) use ( $s ) {
					return $s( $m, 40 );
				},
				array_slice( (array) ( $x['m'] ?? array() ), 0, 8 )
			),
		);
	}
	$rec   = array(
		't'     => time(),
		'uid'   => $uid,
		'ver'   => MYSN_VERSION,
		'q'     => $s( $d['q'] ?? '', 10 ),
		'gpu'   => $s( $d['gpu'] ?? '', 120 ),
		'dpr'   => (float) ( $d['dpr'] ?? 1 ),
		'scr'   => $s( $d['scr'] ?? '', 20 ),
		'ua'    => $s( $d['ua'] ?? '', 160 ),
		'up'    => (int) ( $d['up'] ?? 0 ),
		'fps'   => (int) ( $d['fps'] ?? 0 ),
		'n'     => (int) ( $d['n'] ?? 0 ),
		'slow'  => (int) ( $d['slow'] ?? 0 ),
		'total' => (int) ( $d['total'] ?? 0 ),
		'h'     => $h,
	);
	$log   = get_option( 'mysn_perf_log', array() );
	$log   = is_array( $log ) ? $log : array();
	$log[] = $rec;
	update_option( 'mysn_perf_log', array_slice( $log, -400 ), false );
	return array( 'ok' => 1 );
}

add_action(
	'admin_menu',
	function () {
		add_submenu_page( 'my-snooker', 'My Snooker: Výkon (sekanie)', 'Výkon', 'manage_options', 'my-snooker-perf', 'mysn_admin_perf' );
	},
	23
);

function mysn_admin_perf() {
	$log = get_option( 'mysn_perf_log', array() );
	$log = is_array( $log ) ? array_reverse( $log ) : array();
	echo '<div class="wrap"><h1>Výkon – sekanie hry</h1>';
	echo '<p>Hra prihláseného hráča meria každý snímok. Snímok dlhší ako 70 ms (sekanie) sa zapíše s okolnosťami a raz za 2 minúty sa pošle súhrn (len keď hra sekla). <b>FPS</b> priemer, <b>trhanie</b> = snímky 34 – 70 ms. Pri sekaní: <b>miesto</b> (miestnosť / pohľad / stav hry), <b>sh</b> nové shadery (kompilácia), <b>tx</b> nové textúry, <b>geo</b> nové geometrie, <b>značky</b> (tv = výmena snímky na TV, model:… = načítaná postava, gc = upratovanie pamäte, precompile = príprava shaderov po štarte).</p>';
	if ( ! $log ) {
		echo '<p><i>Zatiaľ žiadne záznamy.</i></p></div>';
		return;
	}
	// súhrn príčin
	$cause = array();
	foreach ( $log as $r ) {
		foreach ( (array) $r['h'] as $x ) {
			$k = array();
			if ( $x['p'] > 0 ) {
				$k[] = 'shadery';
			}
			if ( $x['tx'] > 0 ) {
				$k[] = 'textúry';
			}
			if ( $x['g'] > 0 ) {
				$k[] = 'geometrie';
			}
			foreach ( (array) $x['m'] as $m ) {
				$k[] = preg_replace( '/^(model|venue):.*/', '$1', preg_replace( '/^gc .*/', 'gc', $m ) );
			}
			$k           = $k ? implode( ' + ', array_unique( $k ) ) : 'bez zjavnej príčiny';
			$cause[ $k ] = ( $cause[ $k ] ?? 0 ) + 1;
		}
	}
	arsort( $cause );
	echo '<h2>Príčiny sekania (všetky záznamy)</h2><table class="widefat striped" style="max-width:600px"><thead><tr><th>Pri sekaní</th><th>Počet</th></tr></thead><tbody>';
	foreach ( array_slice( $cause, 0, 15, true ) as $k => $n ) {
		echo '<tr><td>' . esc_html( $k ) . '</td><td>' . (int) $n . '</td></tr>';
	}
	echo '</tbody></table>';
	echo '<h2>Záznamy</h2><table class="widefat striped"><thead><tr><th>Čas</th><th>Hráč</th><th>Verzia</th><th>Kvalita</th><th>GPU / obrazovka</th><th>FPS</th><th>Trhanie</th><th>Sekaní</th><th>Najhoršie sekania (ms · miesto · sh/tx/geo · značky)</th></tr></thead><tbody>';
	foreach ( array_slice( $log, 0, 150 ) as $r ) {
		$u  = get_userdata( (int) $r['uid'] );
		$hs = (array) $r['h'];
		usort(
			$hs,
			function ( $a, $b ) {
				return $b['ms'] <=> $a['ms'];
			}
		);
		$w = array();
		foreach ( array_slice( $hs, 0, 6 ) as $x ) {
			$w[] = esc_html( $x['ms'] . ' ms · ' . $x['v'] . ' · ' . $x['p'] . '/' . $x['tx'] . '/' . $x['g'] . ( $x['m'] ? ' · ' . implode( ', ', $x['m'] ) : '' ) . ' (' . $x['s'] . ' s)' );
		}
		echo '<tr><td>' . esc_html( wp_date( 'j. n. H:i', (int) $r['t'] ) ) . '</td><td>' . esc_html( $u ? $u->display_name : '#' . $r['uid'] ) . '</td><td>' . esc_html( $r['ver'] ) . '</td><td>' . esc_html( $r['q'] ) . '</td><td style="max-width:260px">' . esc_html( $r['gpu'] ) . '<br><small>' . esc_html( $r['scr'] . ' × ' . $r['dpr'] ) . '</small></td><td>' . (int) $r['fps'] . '</td><td>' . (int) $r['slow'] . '</td><td>' . (int) $r['total'] . '</td><td><small>' . implode( '<br>', $w ) . '</small></td></tr>';
	}
	echo '</tbody></table></div>';
}
