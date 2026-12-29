-- Record versioned Terms & Privacy consent for password signup, Google signup and each order.
-- Existing users/orders remain valid; new consent is enforced by the application for new actions.
ALTER TABLE users ADD COLUMN terms_version TEXT;
ALTER TABLE users ADD COLUMN terms_accepted_at TEXT;
ALTER TABLE orders ADD COLUMN terms_accepted_at TEXT;
ALTER TABLE google_oauth_states ADD COLUMN terms_version TEXT;
ALTER TABLE google_oauth_states ADD COLUMN terms_accepted_at TEXT;
