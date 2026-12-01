<?php
/**
 * My Snooker: očakávané odtlačky kódu pre výzvu zo servera (0.40.1). Súbor generuje tools/fingerprints.mjs
 * pri npm run build – needitovať ručne.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function mysn_fp_expected() {
	return array(
		'0.69.5' => array(
			'ps' => '5d2dfc53',
			'pa' => '88e3fa84',
			'st' => '1670cf75',
			'sm' => 'b1cfea12',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => '5e56baad',
			'ia' => '17ac61b8',
			'ip' => '7c68f686',
			'ts' => '87decead',
			'gs' => '7a1cbc39',
			'nc' => '25f62fcb',
			'sb' => '53a3ff5f',
		),
	);
}
