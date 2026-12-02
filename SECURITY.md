# Security Model: Street Film

Phase 1 accepts plain UTF-8 text JSON files only (`shots/<id>/shot.json`, at most 32 KiB).

- **Deterministic static parsing**: `tools/desk-check/shot-check.mjs` parses JSON with strict duplicate-key and control-character rejection. Contributed files are never imported or executed.
- **Pinned scene and part assets**: The release Cycles renderer loads only verified glTF models listed in the protected `desk/scene-manifest.json`; contributor JSON selects parts by allowlisted ID only and cannot inject file paths, URLs, or scripts.
- **Safe page rendering**: All shot titles, notes, and maker handles render through `textContent` (never `innerHTML`).
- **Phase 2 quarantine**: Binary frame submissions described in `PHASE2.md` remain quarantined until audited against low-resolution Cycles reference renders.
