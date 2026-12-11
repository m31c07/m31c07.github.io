# GLXY4 — sector simulation prototype

Separate from glxy3. Fixed versioned world seed, immutable generated star catalog,
fixed spatial sectors (1200 world units), home singleton, deterministic rank
within each sector. Only active sector states, credits, tech and clock are saved.
A single sector update integrates production and frontier expansion; no per-star
timers or persistent planet objects. Selected systems are generated on demand.

Open index.html via a static HTTP server. The game starts on the home planet.
Click stars on the galaxy map to inspect a sector; activate a frontier for 50
test credits, change policy, invest or research. Credits and prices are prototype
values, not final balance. Survey/colonization is rank-based, not yet constrained
by adjacency or routes. The old fleet module is retained but not started.
Saves use a separate small localStorage key; no offline time progression yet.
Use ?stress=1 for a fully colonized test galaxy (no save or overwrite).
Physical generation retains the original spatial algorithm; connectivity and
visual rendering performance still need real browser testing.

World generation runs in a module worker when supported, with a synchronous
fallback. The stationary galaxy redraws only on camera/state changes. The
home world is generated as a terran planet. The sector UI updates when the
currently inspected star becomes surveyed or settled.
