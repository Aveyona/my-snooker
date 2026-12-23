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
		'0.84.7' => array(
			'ps' => 'aa9a1d7c',
			'pa' => 'e49ea4e0',
			'sm' => '25b7da57',
			'ss' => '349ba049',
			'rs' => 'ea29374f',
			'rl' => '3e60c941',
			'it' => 'f3ecfc3d',
			'ia' => 'b265ee7e',
			'ip' => 'cc4fbb08',
			'ts' => 'd90938ca',
			'gs' => '552a1080',
			'nc' => '6063fc2d',
			'sb' => '61ea5389',
		),
	);
}
