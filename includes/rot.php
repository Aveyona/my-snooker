<?php
/** Rotácia kontrol pre verziu 0.77.1 – generuje tools/rotate.mjs pri npm run build, needitovať ručne. */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function mysn_rot() {
	return array( 'v' => '0.77.1', 'k' => 'cx', 'h' => 'X-Mysn-Q', 'j' => '/', 'nf' => 0, 'rv' => 1, 'ns' => 5 );
}
