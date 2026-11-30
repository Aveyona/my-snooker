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
		'0.67.8' => array(
			'ps' => 'b2f565b1',
			'pa' => 'c732b44a',
			'st' => 'e6dfc116',
			'sm' => 'b1cfea12',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => '1870835b',
			'ia' => 'e6cfdb4d',
			'ip' => 'e3e20b04',
			'ts' => '1bd8a6f4',
			'gs' => 'b62eebe0',
			'nc' => '4624385f',
			'sb' => '53a3ff5f',
		),
	);
}
