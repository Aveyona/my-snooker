<?php
/** Rotácia kontrol pre verziu 0.84.6 – generuje tools/rotate.mjs pri npm run build, needitovať ručne. */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function mysn_rot() {
	return array( 'v' => '0.84.6', 'k' => 'ack', 'h' => 'X-Mysn-E', 'j' => ':', 'nf' => 0, 'rv' => 1, 'ns' => 4 );
}
