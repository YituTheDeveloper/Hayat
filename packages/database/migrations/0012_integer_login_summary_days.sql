UPDATE "notifications"
SET "payload" = jsonb_set(
      jsonb_set(
        "payload",
        '{usedLeaveDays}',
        to_jsonb(round(("payload"->>'usedLeaveDays')::numeric)::integer),
        true
      ),
      '{expiredLeaveDays}',
      to_jsonb(round(("payload"->>'expiredLeaveDays')::numeric)::integer),
      true
    ),
    "message" = format(
      'Annual leave: %s day(s) used and %s day(s) expired. Professional credentials: %s expired and %s expiring within 90 days%s.',
      round(("payload"->>'usedLeaveDays')::numeric)::integer,
      round(("payload"->>'expiredLeaveDays')::numeric)::integer,
      coalesce("payload"->>'expiredCredentials', '0'),
      coalesce("payload"->>'credentialsExpiringWithin90Days', '0'),
      CASE
        WHEN "payload"->>'nearestCredentialDays' IS NULL THEN ''
        ELSE format('; the next expires in %s day(s)', ("payload"->>'nearestCredentialDays')::integer)
      END
    )
WHERE "type" = 'LOGIN_SUMMARY'
  AND "payload" ? 'usedLeaveDays'
  AND "payload" ? 'expiredLeaveDays';
