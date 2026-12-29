-- Forward-only index for the anonymous public catalogue full-text search.
-- The expression must match the to_tsvector expression used by
-- listPublicOpenDataDatasets exactly so the GIN index can serve the query.
-- The 'simple' configuration avoids locale- and language-dependent behaviour
-- for a multi-tenant municipal catalogue.
CREATE INDEX open_data_datasets_public_fts_idx ON open_data_datasets USING GIN (
  to_tsvector('simple',
    coalesce(title, '') || ' ' || coalesce(description, '') || ' ' ||
    coalesce(slug, '') || ' ' || coalesce(publisher, '') || ' ' ||
    coalesce(keywords::text, '') || ' ' || coalesce(categories::text, ''))
);
