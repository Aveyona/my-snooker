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
		'0.68.1' => array(
			'ps' => '546f4852',
			'pa' => '93f69461',
			'st' => '7264254d',
			'sm' => 'b1cfea12',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => '1870835b',
			'ia' => 'e6cfdb4d',
			'ip' => '178bccb3',
			'ts' => '1bd8a6f4',
			'gs' => 'b62eebe0',
			'nc' => 'c4e123c2',
			'sb' => '53a3ff5f',
		),
	);
}
