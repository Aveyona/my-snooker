<?php
/** Rotácia kontrol pre verziu 0.67.8 – generuje tools/rotate.mjs pri npm run build, needitovať ručne. */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function mysn_rot() {
	return array( 'v' => '0.67.8', 'k' => 'ld', 'h' => 'X-Mysn-N', 'j' => '~', 'nf' => 1, 'rv' => 1, 'ns' => 4 );
}
