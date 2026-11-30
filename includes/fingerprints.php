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
		'0.69.4' => array(
			'ps' => '6045a129',
			'pa' => '88e3fa84',
			'st' => '147cb306',
			'sm' => 'b1cfea12',
			'ss' => '021d5849',
			'rs' => 'a3246367',
			'rl' => '3e60c941',
			'it' => 'ab2fb311',
			'ia' => 'e8d95c13',
			'ip' => '30967334',
			'ts' => '824beff5',
			'gs' => '7a1cbc39',
			'nc' => '46ae305c',
			'sb' => '53a3ff5f',
		),
	);
}
