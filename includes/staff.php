<?php
/**
 * My Snooker: role admin a správca hry. Admin je správca webu (manage_options) a môže všetko. Správca hry je
 * hráč, ktorému admin v administrácii (My Snooker, Hráči) zapne rolu (user meta mysn_mod). Práva sú zapísané
 * v dokumentácii (My Help, My Snooker, Plán vývoja, Práva). V hre majú obaja v menu tlačidlo Správa hry.
 */
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Rola hráča: admin, mod (správca hry) alebo prázdna. */
function mysn_role( $uid = 0 ) {
	$uid = $uid ? (int) $uid : get_current_user_id();
	if ( ! $uid ) {
		return '';
	}
	if ( user_can( $uid, 'manage_options' ) ) {
		return 'admin';
	}
	return get_user_meta( $uid, 'mysn_mod', true ) ? 'mod' : '';
}

/** Smie aktuálny používateľ akciu? Práva správcu hry podľa dokumentácie, admin smie všetko. */
function mysn_can( $what ) {
	$role = mysn_role();
	if ( 'admin' === $role ) {
		return true;
	}
	$mod = array( 'overview', 'watch', 'disputes', 'decide', 'nick', 'diag' );
	return 'mod' === $role && in_array( $what, $mod, true );
}

/** Id adminov a správcov hry (hráči ich neviditeľné sledovanie prijmú). */
function mysn_staff_ids() {
	$ids = get_users(
		array(
			'fields'     => 'ID',
			'capability' => 'manage_options',
			'number'     => 50,
		)
	);
	$mods = get_users(
		array(
			'fields'   => 'ID',
			'meta_key' => 'mysn_mod', // phpcs:ignore WordPress.DB.SlowDBQuery
			'number'   => 200,
		)
	);
	return array_values( array_unique( array_map( 'intval', array_merge( (array) $ids, (array) $mods ) ) ) );
}

/** Má hráč zakázanú ligu? */
function mysn_league_banned( $uid ) {
	return (bool) get_user_meta( (int) $uid, 'mysn_league_ban', true );
}

/** GET staff/overview: kto je online, bežiace zápasy (aj priateľské) a herne (aj so zatvorenými dverami). */
function mysn_rest_staff_overview() {
	global $wpdb;
	$now  = time();
	$pt   = mysn_table( 'presence' );
	$out  = array(
		'players' => array(),
		'matches' => array(),
		'rooms'   => array(),
	);
	$s    = mysn_season_current();
	$lt   = mysn_table( 'league' );
	foreach ( $wpdb->get_results( $wpdb->prepare( "SELECT user_id, state, seen FROM $pt WHERE seen >= %d ORDER BY seen DESC LIMIT 200", $now - MYSN_LIVE ), ARRAY_A ) as $r ) { // phpcs:ignore
		$uid = (int) $r['user_id'];
		$p   = mysn_player( $uid );
		$lg  = $wpdb->get_row( $wpdb->prepare( "SELECT points, wins, losses FROM $lt WHERE season_id = %d AND user_id = %d", (int) $s['id'], $uid ), ARRAY_A ); // phpcs:ignore
		$out['players'][] = array(
			'id'     => $uid,
			'name'   => ( $wu = get_userdata( $uid ) ) ? $wu->display_name : 'Hráč', // správa hry vidí meno účtu aj prezývku
			'nick'   => $p && ! empty( $p['nick'] ) ? (string) $p['nick'] : '',
			'state'  => (string) $r['state'],
			'points' => $lg ? (int) $lg['points'] : null,
			'wins'   => $lg ? (int) $lg['wins'] : 0,
			'losses' => $lg ? (int) $lg['losses'] : 0,
			'ban'    => mysn_league_banned( $uid ),
			'role'   => mysn_role( $uid ),
		);
	}
	$mt = mysn_table( 'matches' );
	foreach ( $wpdb->get_results( "SELECT id, p1, p2, score1, score2, league, kind, created FROM $mt WHERE status = 'active' ORDER BY updated DESC LIMIT 50", ARRAY_A ) as $m ) { // phpcs:ignore
		$out['matches'][] = array(
			'id'      => (int) $m['id'],
			'p1'      => (int) $m['p1'],
			'p2'      => (int) $m['p2'],
			'title'   => mysn_user( $m['p1'] )['name'] . ' : ' . mysn_user( $m['p2'] )['name'],
			'score'   => (int) $m['score1'] . ' : ' . (int) $m['score2'],
			'league'  => (int) $m['league'],
			'kind'    => 'training' === $m['kind'] ? 'training' : ( $m['league'] ? 'league' : 'friendly' ),
			'minutes' => max( 0, (int) floor( ( $now - (int) $m['created'] ) / 60 ) ),
		);
	}
	$rt = mysn_table( 'rooms' );
	foreach ( $wpdb->get_results( $wpdb->prepare( "SELECT r.user_id, r.kind, r.door FROM $rt r JOIN $pt p ON p.user_id = r.user_id WHERE p.seen >= %d AND p.state NOT IN ('match', 'away') ORDER BY r.updated DESC LIMIT 50", $now - MYSN_LIVE ), ARRAY_A ) as $r ) { // phpcs:ignore
		$out['rooms'][] = array(
			'id'    => (int) $r['user_id'],
			'title' => mysn_user( $r['user_id'] )['name'],
			'kind'  => (string) $r['kind'],
			'door'  => (int) $r['door'],
		);
	}
	$out['role'] = mysn_role();
	return $out;
}

/** POST staff/nick: zmena nevhodnej prezývky v lige. */
function mysn_rest_staff_nick( $req ) {
	$uid  = (int) $req->get_param( 'user' );
	$nick = mb_substr( trim( sanitize_text_field( (string) $req->get_param( 'nick' ) ) ), 0, 20 );
	$p    = mysn_player( $uid );
	if ( ! $p ) {
		return mysn_err( 'Hráč nie je registrovaný v lige.' );
	}
	if ( mb_strlen( $nick ) < 2 ) {
		return mysn_err( 'Prezývka musí mať aspoň 2 znaky.' );
	}
	$p['nick'] = $nick;
	update_user_meta( $uid, 'mysn_player', $p );
	return array( 'ok' => true );
}

/** POST staff/match: bežiaci zápas ukončiť s víťazom (do = end, winner = id) alebo zrušiť bez bodov (do = annul). Len admin. */
function mysn_rest_staff_match( $req ) {
	$m = mysn_get_match( (int) $req->get_param( 'id' ) );
	if ( ! $m || 'active' !== $m['status'] ) {
		return mysn_err( 'Zápas už nebeží.' );
	}
	$now = time();
	if ( 'annul' === $req->get_param( 'do' ) ) {
		mysn_update_match( $m['id'], array( 'status' => 'annulled', 'result' => 'admin', 'shot' => null, 'aim' => null ) );
		return array( 'ok' => true );
	}
	$w = (int) $req->get_param( 'winner' );
	if ( $w !== (int) $m['p1'] && $w !== (int) $m['p2'] ) {
		return mysn_err( 'Vyber víťaza.' );
	}
	mysn_update_match(
		$m['id'],
		array(
			'status' => 'finished',
			'winner' => $w,
			'result' => 'admin',
			'shot'   => null,
			'aim'    => null,
			'turnat' => $now,
		)
	);
	if ( $m['league'] ) {
		mysn_league_apply( mysn_get_match( $m['id'] ), $w, (int) ( $w === (int) $m['p1'] ? $m['score1'] : $m['score2'] ), true );
	}
	return array( 'ok' => true );
}

/** POST staff/ban: zákaz ligy zapnúť alebo vypnúť. Len admin. */
function mysn_rest_staff_ban( $req ) {
	$uid = (int) $req->get_param( 'user' );
	if ( ! get_userdata( $uid ) ) {
		return mysn_err( 'Hráč neexistuje.' );
	}
	if ( $req->get_param( 'on' ) ) {
		update_user_meta( $uid, 'mysn_league_ban', 1 );
	} else {
		delete_user_meta( $uid, 'mysn_league_ban' );
	}
	return array( 'ok' => true );
}

/** POST staff/reset: body hráča v aktuálnej sezóne späť na začiatok (147, bez výhier a prehier). Len admin. */
function mysn_rest_staff_reset( $req ) {
	global $wpdb;
	$uid = (int) $req->get_param( 'user' );
	$s   = mysn_season_current();
	$wpdb->update(
		mysn_table( 'league' ),
		array(
			'points'  => mysn_season_start_points( (int) $s['id'] ),
			'wins'    => 0,
			'losses'  => 0,
			'updated' => time(),
		),
		array(
			'season_id' => (int) $s['id'],
			'user_id'   => $uid,
		)
	);
	return array( 'ok' => true );
}

add_action(
	'rest_api_init',
	function () {
		$routes = array(
			array( '/staff/overview', 'GET', 'mysn_rest_staff_overview', 'overview' ),
			array( '/staff/nick', 'POST', 'mysn_rest_staff_nick', 'nick' ),
			array( '/staff/match', 'POST', 'mysn_rest_staff_match', 'match' ),
			array( '/staff/ban', 'POST', 'mysn_rest_staff_ban', 'ban' ),
			array( '/staff/reset', 'POST', 'mysn_rest_staff_reset', 'reset' ),
		);
		foreach ( $routes as $r ) {
			register_rest_route(
				'my-snooker/v1',
				$r[0],
				array(
					'methods'             => $r[1],
					'callback'            => $r[2],
					'permission_callback' => function () use ( $r ) {
						return is_user_logged_in() && mysn_can( $r[3] );
					},
				)
			);
		}
	}
);

/* Administrácia: My Snooker, Hráči (len admin): zoznam hráčov a rola správca hry. */
add_action(
	'admin_menu',
	function () {
		add_submenu_page( 'my-snooker', 'My Snooker: Hráči', 'Hráči', 'manage_options', 'my-snooker-players', 'mysn_admin_players' );
	},
	19
);

add_action(
	'admin_post_mysn_players',
	function () {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( 'Nemáš oprávnenie.' );
		}
		check_admin_referer( 'mysn_players' );
		$uid = isset( $_POST['user'] ) ? (int) $_POST['user'] : 0;
		if ( $uid && get_userdata( $uid ) && ! user_can( $uid, 'manage_options' ) ) {
			if ( ! empty( $_POST['mod'] ) ) {
				update_user_meta( $uid, 'mysn_mod', 1 );
			} else {
				delete_user_meta( $uid, 'mysn_mod' );
			}
		}
		wp_safe_redirect( admin_url( 'admin.php?page=my-snooker-players&saved=1' ) );
		exit;
	}
);

function mysn_admin_players() {
	global $wpdb;
	$s  = mysn_season_current();
	$lt = mysn_table( 'league' );
	$mt = mysn_table( 'matches' );
	$pt = mysn_table( 'presence' );
	// hráči hry: kto má záznam v lige, odohral partiu alebo bol v hre
	$ids = $wpdb->get_col( "SELECT user_id FROM $lt UNION SELECT p1 FROM $mt UNION SELECT p2 FROM $mt UNION SELECT user_id FROM $pt" ); // phpcs:ignore
	$ids = array_values( array_filter( array_unique( array_map( 'intval', (array) $ids ) ) ) );
	echo '<div class="wrap">';
	mysn_admin_head( 'Hráči hry a rola správca hry. Práva sú v dokumentácii (My Snooker, Dokumentácia, Plán vývoja).' );
	if ( isset( $_GET['saved'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification
		echo '<div class="notice notice-success is-dismissible"><p>Uložené.</p></div>';
	}
	echo '<p>Správca hry pomáha dohliadať na ligu: v hre má v menu tlačidlo Správa hry (prehľad, neviditeľné sledovanie, zmena prezývky; ďalšie práva podľa dokumentácie). Admin (správca webu) môže všetko.</p>';
	echo '<p class="description">Kliknutím na názov stĺpca sa hráči zoradia (znova kliknutie otočí poradie).</p>';
	// 0.59.3: kompaktná tabuľka – všetko sa zmestí na šírku stránky, údaje sú v bunke na dvoch riadkoch
	echo '<table class="widefat striped mysn-sort mysn-players"><thead><tr><th data-t="s">Hráč<br><small>e-mail · prezývka v lige</small></th><th data-t="n">ELO<br><small>ligové zápasy</small></th><th data-t="n">Liga<br><small>body · výhry : prehry</small></th><th data-t="n">Výhry %<br><small>odohrané partie</small></th><th data-t="n">Break</th><th data-t="n">Úroveň<br><small>XP</small></th><th data-t="n">Úspechy</th><th data-t="n">Naposledy<br><small>v hre</small></th><th>Rola<br><small>zákaz ligy</small></th></tr></thead><tbody>';
	if ( ! $ids ) {
		echo '<tr><td colspan="9">Zatiaľ žiadni hráči.</td></tr>';
	}
	foreach ( $ids as $uid ) {
		$u = get_userdata( $uid );
		if ( ! $u ) {
			continue;
		}
		$p     = mysn_player( $uid );
		$lg    = $wpdb->get_row( $wpdb->prepare( "SELECT points, wins, losses FROM $lt WHERE season_id = %d AND user_id = %d", (int) $s['id'], $uid ), ARRAY_A ); // phpcs:ignore
		$gw    = $wpdb->get_row( $wpdb->prepare( "SELECT COUNT(*) AS n, SUM(winner = %d) AS w FROM $mt WHERE status = 'finished' AND kind <> 'training' AND (p1 = %d OR p2 = %d)", $uid, $uid, $uid ), ARRAY_A ); // phpcs:ignore
		$games = (int) $gw['n'];
		$wins  = (int) $gw['w'];
		$brk   = (int) $wpdb->get_var( $wpdb->prepare( "SELECT MAX(best) FROM $lt WHERE user_id = %d", $uid ) ); // phpcs:ignore
		$solo  = (int) $wpdb->get_var( $wpdb->prepare( 'SELECT MAX(brk) FROM ' . mysn_table( 'scores' ) . ' WHERE user_id = %d', $uid ) ); // phpcs:ignore
		$brk   = max( $brk, $solo );
		$seen  = (int) $wpdb->get_var( $wpdb->prepare( "SELECT seen FROM $pt WHERE user_id = %d", $uid ) ); // phpcs:ignore
		$role  = mysn_role( $uid );
		$nick = $p && ! empty( $p['nick'] ) ? $p['nick'] : '';
		echo '<tr><td data-v="' . esc_attr( $u->display_name ) . '"><b>' . esc_html( $u->display_name ) . '</b><br><span class="description">' . esc_html( $u->user_email ) . ( $nick && $nick !== $u->display_name ? ' · <i>' . esc_html( $nick ) . '</i>' : '' ) . '</span></td>';
		$en = mysn_elo_n( $uid );
		echo '<td data-v="' . ( $en ? mysn_elo( $uid ) : 0 ) . '">' . ( $en ? '<b>' . mysn_elo( $uid ) . '</b><br><span class="description">' . $en . ' zápasov</span>' : MYSN_ELO_START . '<br><span class="description">bez zápasu</span>' ) . '</td>';
		echo '<td data-v="' . ( $lg ? (int) $lg['points'] : -99999 ) . '">' . ( $lg ? '<b>' . (int) $lg['points'] . '</b> b.<br><span class="description">' . (int) $lg['wins'] . ' : ' . (int) $lg['losses'] . '</span>' : '<span class="description">nie je v lige</span>' ) . '</td>';
		$pct = $games ? (int) round( 100 * $wins / $games ) : -1;
		echo '<td data-v="' . $pct . '">' . ( $games ? '<b>' . $pct . ' %</b><br><span class="description">' . $wins . ' z ' . $games . '</span>' : '<span class="description">0 partií</span>' ) . '</td>';
		echo '<td data-v="' . $brk . '">' . ( $brk ? $brk : '' ) . '</td>';
		// 0.42.1: skúsenosti a úspechy hráča (etapa 9)
		$xp    = (int) get_user_meta( $uid, 'mysn_xp', true );
		$cnt   = get_user_meta( $uid, 'mysn_ach', true );
		$cnt   = is_array( $cnt ) ? $cnt : array();
		$tiers = get_user_meta( $uid, 'mysn_ach_tier', true );
		$tiers = is_array( $tiers ) ? $tiers : array();
		$tc    = array( 1 => 0, 2 => 0, 3 => 0, 4 => 0 );
		$sum   = 0;
		foreach ( $tiers as $t ) {
			if ( isset( $tc[ (int) $t ] ) ) {
				++$tc[ (int) $t ];
				$sum += (int) $t;
			}
		}
		echo '<td data-v="' . $xp . '">' . ( $xp ? '<b>' . mysn_xp_level( $xp ) . '</b><br><span class="description">' . number_format( $xp, 0, ',', ' ' ) . ' XP</span>' : '' ) . '</td>';
		echo '<td data-v="' . ( $sum * 1000 + array_sum( $tc ) ) . '">';
		if ( array_sum( $tc ) ) {
			$tn = array( 1 => 'bronz', 2 => 'striebro', 3 => 'zlato', 4 => 'platina' );
			$tcol = array( 1 => '#c9874a', 2 => '#8a96a3', 3 => '#d4a017', 4 => '#3cb5b0' );
			echo '<details><summary style="cursor:pointer">' . array_sum( $tc ) . ' · ';
			foreach ( array( 4, 3, 2, 1 ) as $t ) {
				if ( $tc[ $t ] ) {
					echo '<span style="color:' . esc_attr( $tcol[ $t ] ) . ';font-weight:700" title="' . esc_attr( $tn[ $t ] ) . '">●' . (int) $tc[ $t ] . '</span> ';
				}
			}
			echo '</summary><ul style="margin:4px 0 0 0">';
			$names = mysn_ach_names();
			$defs  = mysn_ach_defs();
			foreach ( $names as $k => $nm ) {
				$n = (int) ( $cnt[ $k ] ?? 0 );
				$t = (int) ( $tiers[ $k ] ?? 0 );
				if ( ! $n && ! $t ) {
					continue;
				}
				$next = $t < 4 ? ' / ' . $defs[ $k ][ $t ] : '';
				echo '<li style="margin:0">' . ( $t ? '<span style="color:' . esc_attr( $tcol[ $t ] ) . '">●</span> ' : '○ ' ) . esc_html( $nm ) . ( $t ? ' – ' . esc_html( $tn[ $t ] ) : '' ) . ' <span class="description">(' . $n . $next . ')</span></li>';
			}
			echo '</ul></details>';
		} else {
			echo '<span class="description">—</span>';
		}
		echo '</td>';
		echo '<td data-v="' . $seen . '">' . ( $seen ? esc_html( wp_date( 'j. n. Y', $seen ) ) . '<br><span class="description">' . esc_html( wp_date( 'H:i', $seen ) ) . '</span>' : '' ) . '</td><td>';
		if ( 'admin' === $role ) {
			echo '<b>Admin</b>';
		} else {
			echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="display:flex;flex-wrap:wrap;gap:4px 6px;align-items:center">';
			wp_nonce_field( 'mysn_players' );
			echo '<input type="hidden" name="action" value="mysn_players"><input type="hidden" name="user" value="' . (int) $uid . '">';
			echo '<label style="white-space:nowrap"><input type="checkbox" name="mod" value="1"' . checked( 'mod' === $role, true, false ) . '> Správca hry</label> <button class="button button-small">Uložiť</button></form>';
		}
		echo mysn_league_banned( $uid ) ? '<br><b style="color:#b32d2e">Zákaz ligy</b>' : '';
		echo '</td></tr>';
	}
	echo '</tbody></table></div>';
	?>
	<style>.mysn-players{width:100%;table-layout:auto}.mysn-players th,.mysn-players td{padding:7px 8px;font-size:13px;vertical-align:top}.mysn-players th small{font-weight:400;color:#646970}.mysn-players td:first-child{max-width:260px;word-break:break-word}.mysn-players details ul{font-size:12px}.mysn-sort th[data-t]{cursor:pointer}.mysn-sort th[data-t]:hover{color:#2271b1}.mysn-sort th.up::after{content:" ▲"}.mysn-sort th.down::after{content:" ▼"}</style>
	<script>
	document.querySelectorAll('table.mysn-sort').forEach(function (t) {
		t.querySelectorAll('th[data-t]').forEach(function (th, i) {
			th.addEventListener('click', function () {
				var col = Array.prototype.indexOf.call(th.parentNode.children, th);
				var down = !th.classList.contains('down');
				t.querySelectorAll('th').forEach(function (x) { x.classList.remove('up', 'down'); });
				th.classList.add(down ? 'down' : 'up');
				var b = t.tBodies[0];
				var rows = Array.prototype.slice.call(b.rows);
				var val = function (r) {
					var c = r.cells[col];
					if (!c) { return ''; }
					return th.dataset.t === 'n' ? Number(c.dataset.v !== undefined ? c.dataset.v : c.textContent) || 0 : c.textContent.trim().toLowerCase();
				};
				rows.sort(function (a, z) {
					var x = val(a), y = val(z);
					var r = th.dataset.t === 'n' ? x - y : x.localeCompare(y, 'sk');
					return down ? -r : r;
				});
				rows.forEach(function (r) { b.appendChild(r); });
			});
		});
	});
	</script>
	<?php
}
