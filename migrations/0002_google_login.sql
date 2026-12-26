-- Travel Khata migration 0002: Google sign-in.
-- google_sub = Google ka stable user id (sub claim). Email badle to bhi
-- account wahi rehta hai, isliye pehchan sub se hoti hai, email se nahi.
-- Google-only users ke password_hash/recovery_hash me sentinel
-- '!google-only!' rehta hai (verifyPassword use hamesha reject karta hai),
-- isliye users table dobara banane ki zarurat nahi padi.
ALTER TABLE users ADD COLUMN google_sub TEXT;

CREATE UNIQUE INDEX idx_users_google_sub
  ON users(google_sub) WHERE google_sub IS NOT NULL;
