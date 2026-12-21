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
		'0.80.2' => array(
			'ps' => '59687123',
			'pa' => '967d7fd8',
			'sm' => '72d4371f',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => '501de611',
			'ia' => '0ef3f433',
			'ip' => '058a65a0',
			'ts' => '2260f2d2',
			'gs' => '7e4db320',
			'nc' => '86200ce4',
			'sb' => '53a3ff5f',
		),
	);
}
