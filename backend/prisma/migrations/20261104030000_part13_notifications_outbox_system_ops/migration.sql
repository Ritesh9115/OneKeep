-- Migration: 20261104030000_part13_notifications_outbox_system_ops
-- Part 13: Notifications, Outbox & System Ops Enhancements

-- 1. Index for stale worker claim recovery and monitoring
CREATE INDEX IF NOT EXISTS "idx_toe_stale_claim" ON "transactional_outbox_events"("status", "claimed_at");

-- 2. Allow business operations running under onekeep_app to enqueue outbox events in PENDING status
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'transactional_outbox_events' 
          AND policyname = 'transactional_outbox_events_insert'
    ) THEN
        CREATE POLICY "transactional_outbox_events_insert" 
        ON "transactional_outbox_events" 
        FOR INSERT 
        TO onekeep_app 
        WITH CHECK (status = 'PENDING');
    END IF;
END $$;

