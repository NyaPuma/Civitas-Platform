-- Development bootstrap. Runs once on an empty PostgreSQL volume.
-- Roles separate privileges, not secrets: the same dev password is used here.
\set ON_ERROR_STOP on
\getenv db_password CIVITAS_DB_PASSWORD

CREATE ROLE civitas_migrator LOGIN PASSWORD :'db_password';
CREATE ROLE civitas_app LOGIN PASSWORD :'db_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
CREATE ROLE civitas_relay LOGIN PASSWORD :'db_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
CREATE ROLE civitas_scheduler LOGIN PASSWORD :'db_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;

CREATE DATABASE civitas_identity OWNER civitas_migrator;
CREATE DATABASE civitas_operations OWNER civitas_migrator;
CREATE DATABASE civitas_audit OWNER civitas_migrator;
CREATE DATABASE civitas_geospatial OWNER civitas_migrator;
CREATE DATABASE civitas_content OWNER civitas_migrator;
CREATE DATABASE civitas_documents OWNER civitas_migrator;
CREATE DATABASE civitas_participation OWNER civitas_migrator;
CREATE DATABASE civitas_identity_test OWNER civitas_migrator;
CREATE DATABASE civitas_operations_test OWNER civitas_migrator;
CREATE DATABASE civitas_audit_test OWNER civitas_migrator;
CREATE DATABASE civitas_geospatial_test OWNER civitas_migrator;
CREATE DATABASE civitas_content_test OWNER civitas_migrator;
CREATE DATABASE civitas_documents_test OWNER civitas_migrator;
CREATE DATABASE civitas_participation_test OWNER civitas_migrator;

\connect civitas_identity
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_identity TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;

\connect civitas_identity_test
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_identity_test TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;

\connect civitas_operations
CREATE EXTENSION IF NOT EXISTS postgis;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_operations TO civitas_app;
GRANT CONNECT ON DATABASE civitas_operations TO civitas_relay;
GRANT USAGE ON SCHEMA public TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_relay;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;

\connect civitas_operations_test
CREATE EXTENSION IF NOT EXISTS postgis;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_operations_test TO civitas_app;
GRANT CONNECT ON DATABASE civitas_operations_test TO civitas_relay;
GRANT USAGE ON SCHEMA public TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_relay;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;

\connect civitas_audit
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_audit TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;

\connect civitas_audit_test
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_audit_test TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;

\connect civitas_geospatial
CREATE EXTENSION IF NOT EXISTS postgis;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_geospatial TO civitas_app;
GRANT CONNECT ON DATABASE civitas_geospatial TO civitas_relay;
GRANT CONNECT ON DATABASE civitas_geospatial TO civitas_scheduler;
GRANT USAGE ON SCHEMA public TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_relay;
GRANT USAGE ON SCHEMA public TO civitas_scheduler;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;

\connect civitas_geospatial_test
CREATE EXTENSION IF NOT EXISTS postgis;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_geospatial_test TO civitas_app;
GRANT CONNECT ON DATABASE civitas_geospatial_test TO civitas_relay;
GRANT CONNECT ON DATABASE civitas_geospatial_test TO civitas_scheduler;
GRANT USAGE ON SCHEMA public TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_relay;
GRANT USAGE ON SCHEMA public TO civitas_scheduler;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;

\connect civitas_content
CREATE EXTENSION IF NOT EXISTS postgis;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_content TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;

\connect civitas_content_test
CREATE EXTENSION IF NOT EXISTS postgis;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_content_test TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;

\connect civitas_documents
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_documents TO civitas_app;
GRANT CONNECT ON DATABASE civitas_documents TO civitas_relay;
GRANT USAGE ON SCHEMA public TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_relay;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;

\connect civitas_documents_test
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_documents_test TO civitas_app;
GRANT CONNECT ON DATABASE civitas_documents_test TO civitas_relay;
GRANT USAGE ON SCHEMA public TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_relay;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;

\connect civitas_participation
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_participation TO civitas_app;
GRANT CONNECT ON DATABASE civitas_participation TO civitas_relay;
GRANT USAGE ON SCHEMA public TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_relay;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;

\connect civitas_participation_test
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE civitas_participation_test TO civitas_app;
GRANT CONNECT ON DATABASE civitas_participation_test TO civitas_relay;
GRANT USAGE ON SCHEMA public TO civitas_app;
GRANT USAGE ON SCHEMA public TO civitas_relay;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO civitas_app;
ALTER DEFAULT PRIVILEGES FOR ROLE civitas_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO civitas_app;
