<?php
/** Rotácia kontrol pre verziu 0.70.7 – generuje tools/rotate.mjs pri npm run build, needitovať ručne. */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function mysn_rot() {
	return array( 'v' => '0.70.7', 'k' => 'cx', 'h' => 'X-Mysn-R', 'j' => '/', 'nf' => 1, 'rv' => 1, 'ns' => 6 );
}
