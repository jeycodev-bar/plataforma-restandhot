-- Extensiones requeridas (ADR-006/007). Si el proveedor no ofrece alguna, la elección de proveedor se rechaza.
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS btree_gist;
