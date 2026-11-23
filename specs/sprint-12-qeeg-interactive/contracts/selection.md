# Interactive selection contract

`qeeg_command` resolves a trusted recording and returns bounded display windows. A QEEG job selection can carry the original channel IDs and a finite half-open elapsed interval in seconds. The worker quantizes to cleaned sample boundaries, intersects the scope with retained QC coverage and optional active timeline review, and preserves exact bounds and source provenance. The preview returns the completed artifact for that run. Raw/clean alignment is verified by the worker before overlay.
