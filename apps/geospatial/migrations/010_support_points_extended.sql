-- Support points gain real-time shelter occupancy and new kinds used by
-- mobility/environment/waste/social registries (eco-points, parking, EV
-- charging, bike stations, pharmacies, schools, hydrants, climate refuges,
-- tourist POIs). Occupancy is staff-updated (IoT-ready) with a free-text
-- supplies note; fill_level reports container fill for eco-points.
ALTER TABLE support_points DROP CONSTRAINT support_points_kind_valid;
ALTER TABLE support_points ADD CONSTRAINT support_points_kind_valid CHECK (
  kind IN (
    'shelter', 'meeting_point', 'health_facility', 'fire_station',
    'police_station', 'eco_point', 'parking', 'ev_charging', 'bike_station',
    'pharmacy', 'school', 'hydrant', 'climate_refuge', 'tourist_poi', 'other'
  )
);
ALTER TABLE support_points ADD COLUMN occupied_count integer NOT NULL DEFAULT 0;
ALTER TABLE support_points ADD COLUMN allows_animals boolean NOT NULL DEFAULT false;
ALTER TABLE support_points ADD COLUMN supplies_note text;
ALTER TABLE support_points ADD COLUMN fill_level_percent integer;
ALTER TABLE support_points ADD CONSTRAINT support_points_occupied_nonnegative
  CHECK (occupied_count >= 0);
ALTER TABLE support_points ADD CONSTRAINT support_points_occupied_within_capacity
  CHECK (capacity IS NULL OR occupied_count <= capacity);
ALTER TABLE support_points ADD CONSTRAINT support_points_supplies_length
  CHECK (supplies_note IS NULL OR char_length(supplies_note) BETWEEN 1 AND 1000);
ALTER TABLE support_points ADD CONSTRAINT support_points_fill_range
  CHECK (fill_level_percent IS NULL OR fill_level_percent BETWEEN 0 AND 100);
