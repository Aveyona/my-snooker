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
		'0.77.1' => array(
			'ps' => 'aa535f28',
			'pa' => '967d7fd8',
			'sm' => 'd45b707f',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => 'f16d6667',
			'ia' => 'ee3a33df',
			'ip' => '9a608938',
			'ts' => 'aab63d67',
			'gs' => '773613ef',
			'nc' => '3b167b97',
			'sb' => '53a3ff5f',
		),
	);
}
