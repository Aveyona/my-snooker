<?php
/** Rotácia kontrol pre verziu 0.68.3 – generuje tools/rotate.mjs pri npm run build, needitovať ručne. */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function mysn_rot() {
	return array( 'v' => '0.68.3', 'k' => 'ack', 'h' => 'X-Mysn-T', 'j' => '~', 'nf' => 1, 'rv' => 1, 'ns' => 5 );
}
