# GLXY4 — hyperlane sector prototype
The world is deterministic (generator version 1). Sector radius is four hyperlane jumps
from its capital, not a geometric distance. Claiming uses a deterministic BFS through
unassigned stars; earlier sectors retain priority and cannot be crossed. Settlement
and survey are contiguous prefixes of that BFS. Home starts with one settled system.
Select "Начать освоение сектора" to expand it. New sector capitals must be adjacent
to a settled system and cost 50 test credits. "Следующий фронтир" finds a candidate.
Selecting a star on the map highlights its sector or a preview of a new footprint;
open a system explicitly to materialize its planets. No per-star economic simulation
or per-star state in saves. A save contains active sector capitals, ordered creation,
policies, settlement/survey progress, development, credits, tech and clock.
Save schema v2 uses a separate storage key; previous grid saves remain untouched.
?stress=1 fills all 150,000 stars including disconnected components without saving.
The economy/prices are placeholders; the graph can contain disconnected components,
so ordinary expansion is currently limited to the home component. No fleet logic or
offline progression yet.

## Orbital scenery
Some planets have translucent rings with radial gaps and a moving planetary shadow.
Star-centred asteroid belts occupy empty radial gaps or exterior orbits, not a
planet's orbit. The home system always has a belt and at least one ringed planet.
These are visual features: no cargo, mining, hazard or per-asteroid save state.
Belts use static point buffers and orbital phases from the ordinary game clock;
rings use one cached radial texture and a small quad per visible ring.
Run `node glxy4/tests/orbital-scenery.mjs` (Node 22+) from the repository root.
