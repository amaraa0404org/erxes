/**
 * The job queue's schema: pg-boss's tables (`apps/api/src/modules/jobs`).
 * They have no `org_id`; a job carries its organisation in its data.
 */
export const QUEUE_SCHEMA = 'core_queue';
