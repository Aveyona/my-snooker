<?php
/** Rotácia kontrol pre verziu 0.70.4 – generuje tools/rotate.mjs pri npm run build, needitovať ručne. */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function mysn_rot() {
	return array( 'v' => '0.70.4', 'k' => 'ack', 'h' => 'X-Mysn-N', 'j' => '|', 'nf' => 0, 'rv' => 0, 'ns' => 5 );
}
