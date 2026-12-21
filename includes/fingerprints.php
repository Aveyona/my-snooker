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
		'0.75.2' => array(
			'ps' => 'a783c0a9',
			'pa' => '967d7fd8',
			'sm' => 'd45b707f',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => 'f16d6667',
			'ia' => 'ee3a33df',
			'ip' => 'bc3d1074',
			'ts' => 'aab63d67',
			'gs' => '773613ef',
			'nc' => '448931f0',
			'sb' => '53a3ff5f',
		),
	);
}
