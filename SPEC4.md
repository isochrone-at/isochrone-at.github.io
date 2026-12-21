# Version 4: two change times per station

Problem: one change time per station allowed bus -> train changes at large
stations that ÖBB Scotty rejects (bus stop far from the platform).

Data (already produced by build/convert.py):
- `st_change.bin` uint8 per station, TU (10 s): change time when BOTH the
  arriving and the departing vehicle are rail (trip mode 2).
- `st_change_x.bin` uint8 per station, TU: change time when at least one of
  the two vehicles is not rail. Always >= st_change.

Router rule (replaces the single boarding label B[s]):
- Keep two boarding labels per station: `Brail[s]` = earliest time a rail
  trip may be boarded at s, `Bother[s]` = earliest time a non-rail trip may
  be boarded at s.
- Initial sources and every arrival ON FOOT (origin offset or footpath) at
  time t: `Brail[s] = min(Brail[s], t)`, `Bother[s] = min(Bother[s], t)`
  (unchanged: walking arrivals may board immediately).
- Arrival by a RAIL trip at time t: `Brail[s] = min(Brail[s], t + change[s])`,
  `Bother[s] = min(Bother[s], t + changeX[s])`.
- Arrival by a NON-rail trip at time t: both labels `min(…, t + changeX[s])`.
- Boarding a trip at connection c is allowed iff the label matching the
  trip's mode (rail -> Brail, otherwise Bother) at depStation[c] is <= depTime[c].
- Everything else (A, vehicleA, footpaths relaxed once, rides counting,
  layers for maxRides, journey reconstruction incl. which predecessor set
  the boarding label) keeps its meaning; where the code tracks "what set B"
  for reconstruction or ride counts it must now do so per label.

## Amendment: arriving on foot at a large station
Walking arrivals no longer board immediately at large stations (the footpath
ends at the station's centre, not at the platform). Define per station
`footExtra[s] = max(0, changeX[s] - 12)` TU (12 TU = the 2-minute base).
- Arrival via a FOOTPATH at station q at time t (from a source station or
  after a vehicle): `A[q]` is still t, but both boarding labels become
  `min(label, t + footExtra[q])`.
- The initial sources themselves (the origin stations with their offsets) are
  unchanged: boarding labels = the source time (the traveller starts at the stop).
