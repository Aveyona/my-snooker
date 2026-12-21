<?php
/** Rotácia kontrol pre verziu 0.80.4 – generuje tools/rotate.mjs pri npm run build, needitovať ručne. */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function mysn_rot() {
	return array( 'v' => '0.80.4', 'k' => 'ep', 'h' => 'X-Mysn-Q', 'j' => ':', 'nf' => 1, 'rv' => 1, 'ns' => 6 );
}
