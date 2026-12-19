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
		'0.72.2' => array(
			'ps' => '78f070c0',
			'pa' => 'cf9fffc5',
			'sm' => 'b1cfea12',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => '6fe65381',
			'ia' => '67d15fa4',
			'ip' => 'd94e69e6',
			'ts' => '897864e3',
			'gs' => '494b9b07',
			'nc' => 'f5195573',
			'sb' => '53a3ff5f',
		),
	);
}
