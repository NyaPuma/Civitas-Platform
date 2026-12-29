-- Staff MFA (TOTP secrets encrypted at rest) + short-lived login challenges.
-- A challenge binds a password-verified login to its MFA step: the session
-- row exists server-side, but no cookies are issued until verification.
ALTER TABLE users ADD COLUMN totp_secret_enc text;
ALTER TABLE users ADD COLUMN totp_enabled_at timestamptz;

CREATE TABLE mfa_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  mode text NOT NULL DEFAULT 'verify',
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mfa_challenges_mode_valid CHECK (mode IN ('verify', 'enroll')),
  CONSTRAINT mfa_challenges_attempts_range CHECK (attempts BETWEEN 0 AND 5)
);
CREATE INDEX mfa_challenges_expires_idx ON mfa_challenges (expires_at);
CREATE INDEX mfa_challenges_user_idx ON mfa_challenges (user_id, created_at DESC);
