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
		'0.70.0' => array(
			'ps' => '256057d9',
			'pa' => 'cf9fffc5',
			'sm' => 'b1cfea12',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => 'f4fc31b1',
			'ia' => 'adb7c36e',
			'ip' => '9a5425b0',
			'ts' => '952d0c1e',
			'gs' => '565570e2',
			'nc' => 'e661043f',
			'sb' => '53a3ff5f',
		),
	);
}
