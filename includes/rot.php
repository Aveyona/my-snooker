<?php
/** Rotácia kontrol pre verziu 0.72.1 – generuje tools/rotate.mjs pri npm run build, needitovať ručne. */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function mysn_rot() {
	return array( 'v' => '0.72.1', 'k' => 'hb', 'h' => 'X-Mysn-C', 'j' => '/', 'nf' => 1, 'rv' => 1, 'ns' => 5 );
}
