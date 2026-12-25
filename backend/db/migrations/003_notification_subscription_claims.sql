alter table notification_subscriptions
  add column if not exists claimed_at timestamptz;
