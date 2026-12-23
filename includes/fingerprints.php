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
		'0.84.5' => array(
			'ps' => 'cf92b074',
			'pa' => '967d7fd8',
			'sm' => '72d4371f',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => 'd4944aaf',
			'ia' => 'b265ee7e',
			'ip' => '368f65e8',
			'ts' => 'd90938ca',
			'gs' => '0c507094',
			'nc' => '5c591fe7',
			'sb' => '53a3ff5f',
		),
	);
}
