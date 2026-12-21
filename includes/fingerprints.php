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
		'0.80.4' => array(
			'ps' => '7b2ffb63',
			'pa' => '967d7fd8',
			'sm' => '72d4371f',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => '501de611',
			'ia' => '0ef3f433',
			'ip' => '058a65a0',
			'ts' => '07f120af',
			'gs' => 'f5e1fae7',
			'nc' => 'e62de153',
			'sb' => '53a3ff5f',
		),
	);
}
