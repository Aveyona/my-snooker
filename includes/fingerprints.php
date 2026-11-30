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
		'0.69.1' => array(
			'ps' => '8b9361a3',
			'pa' => '88e3fa84',
			'st' => 'b5b4141a',
			'sm' => 'b1cfea12',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => 'ab2fb311',
			'ia' => 'e8d95c13',
			'ip' => 'd004c586',
			'ts' => '608b31a8',
			'gs' => '814129d4',
			'nc' => '5d6b54d2',
			'sb' => '53a3ff5f',
		),
	);
}
