import {
  type Db,
  emailDeliveries,
  emailRamps,
  emailSettings,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { and, eq, exists, getTableColumns, gte, inArray, sql } from 'drizzle-orm';
import { config } from '~/config';
import { inOrder } from '~/lib/sequence';
import { logger } from '~/logger';
import { defineSchedule } from '~/modules/jobs/jobs';
import { openOrg } from '~/modules/plans/standing';
import { isActive, limitOf, RAMP_RULES, type RampRow, rampMode, rampOf } from './ramp';
import { missesEventsKey, noticeHalted, noticeMissingEventsKey } from './rampNotices';

const log = logger.child({ component: 'email ramp' });

const DAY = 24 * 60 * 60 * 1000;

/** Emails the server took; of them, the provider reported these bounced or marked as spam. */
const TAKEN = ['sent', 'delivered', 'bounced', 'complained'] as const;

/** Where the rates count from: the window, or since sending was resumed. */
export const windowStart = (ramp: RampRow, now = new Date()) => {
  const start = new Date(now.getTime() - RAMP_RULES.windowDays * DAY);

  return ramp.resumedAt && ramp.resumedAt > start ? ramp.resumedAt : start;
};

const countOf = (...statuses: (typeof TAKEN)[number][]) =>
  sql<number>`count(*) filter (where ${inArray(emailDeliveries.status, statuses)})`.mapWith(Number);

/** Emails taken, bounced and complained about, of those a query reads from the delivery log. */
const counts = {
  sent: countOf(...TAKEN).as('sent'),
  bounced: countOf('bounced').as('bounced'),
  complained: countOf('complained').as('complained'),
};

const rateOf = ({ sent, bounced, complained }: Record<keyof typeof counts, number>) =>
  sent ? (bounced + complained) / sent : 0;

/** What the organisation sent since `since`, and how much of it came back. */
export const windowStats = async (client: Db, since: Date) => {
  const [row] = await client
    .select(counts)
    .from(emailDeliveries)
    .where(gte(emailDeliveries.createdAt, since));

  const counted = row ?? { sent: 0, bounced: 0, complained: 0 };

  return { since, ...counted, rate: rateOf(counted) };
};

type WindowStats = Awaited<ReturnType<typeof windowStats>>;

/** Emails the window must hold before the limit may go up: a day's worth of the current step. */
export const advanceSample = (tier: number) => Math.max(RAMP_RULES.minSample, limitOf(tier));

/** The tier may move once a day: when it may next. */
export const nextMoveAt = (ramp: Pick<RampRow, 'tierChangedAt'>) =>
  ramp.tierChangedAt ? new Date(ramp.tierChangedAt.getTime() + DAY) : null;

type Judgement = { halt: string; percent: string; sent: number } | { tier: number } | null;

/** What the window's rates say for the ramp: halt, a step down or up, or nothing. */
const judge = (
  ramp: Pick<RampRow, 'haltedAt' | 'tier' | 'tierChangedAt'>,
  stats: Pick<WindowStats, 'sent' | 'rate'>,
  now = new Date(),
): Judgement => {
  if (ramp.haltedAt) return null;

  const judged = stats.sent >= RAMP_RULES.minSample;
  const movable = (nextMoveAt(ramp) ?? now) <= now;
  const percent = (stats.rate * 100).toFixed(1);

  if (judged && stats.rate >= RAMP_RULES.haltAt) {
    return {
      halt: `Bounces and complaints reached ${percent}% of ${stats.sent} emails over the last ${RAMP_RULES.windowDays} days`,
      percent,
      sent: stats.sent,
    };
  }

  if (judged && stats.rate >= RAMP_RULES.stepDownAt)
    return movable && ramp.tier > 0 ? { tier: ramp.tier - 1 } : null;

  const top = RAMP_RULES.tiers.length - 1;

  if (
    stats.rate < RAMP_RULES.advanceBelow &&
    stats.sent >= advanceSample(ramp.tier) &&
    movable &&
    ramp.tier < top
  )
    return { tier: ramp.tier + 1 };

  return null;
};

/**
 * Measures the scope's organisation's rates and moves its ramp: up or down a
 * step, or halted (admins told once). Off or unmeasured ramps only note the
 * time. Then tells admins, once, if the provider's events are refused for want of a key.
 */
export const evaluateRamp = async (client: Db) => {
  const ramp = await rampOf(client, true);
  const active = isActive(await rampMode(client), ramp);
  const verdict = active ? judge(ramp, await windowStats(client, windowStart(ramp))) : null;

  await client.update(emailRamps).set({
    evaluatedAt: new Date(),
    ...(verdict && 'tier' in verdict ? { tier: verdict.tier, tierChangedAt: new Date() } : {}),
    ...(verdict && 'halt' in verdict ? { haltedAt: new Date(), haltReason: verdict.halt } : {}),
    updatedAt: new Date(),
  });

  if (verdict && 'halt' in verdict) await noticeHalted(client, verdict);

  if (verdict && 'tier' in verdict)
    log.info({ from: ramp.tier, to: verdict.tier }, 'email ramp moved a step');

  await noticeMissingEventsKey(client);

  return verdict;
};

/**
 * The open organisations whose ramp is to move, or whose admins are to hear that events are refused.
 * One statement measures them all: with hundreds that ever sent an email, a look into each takes
 * longer than the schedule has.
 */
const dueOrgs = async (tx: Db) => {
  const start = new Date(Date.now() - RAMP_RULES.windowDays * DAY);

  const measured = tx
    .select(counts)
    .from(emailDeliveries)
    .where(
      and(
        eq(emailDeliveries.orgId, emailRamps.orgId),
        gte(
          emailDeliveries.createdAt,
          sql`greatest(${start.toISOString()}::timestamptz, ${emailRamps.resumedAt})`,
        ),
      ),
    )
    .as('measured');

  const refused = tx
    .select({ orgId: emailSettings.orgId })
    .from(emailSettings)
    .where(and(eq(emailSettings.orgId, emailRamps.orgId), missesEventsKey));

  const ramps = await tx
    .select({
      ...getTableColumns(emailRamps),
      sent: measured.sent,
      bounced: measured.bounced,
      complained: measured.complained,
      isRefused: sql<boolean>`${exists(refused)}`,
    })
    .from(emailRamps)
    .innerJoinLateral(measured, sql`true`)
    .where(openOrg(emailRamps));

  return ramps.filter(
    (ramp) =>
      judge(ramp, { sent: ramp.sent, rate: rateOf(ramp) }) !== null ||
      (ramp.isRefused && !ramp.eventsNoticeAt && !config.email.managed),
  );
};

/** Moves the ramps that are due, each in its organisation's scope; one that fails doesn't stop the rest. */
const evaluateRamps = async () => {
  const due = await withSystem('email ramp', dueOrgs);

  await inOrder(due, async ({ orgId }) => {
    try {
      await withOrg(orgId, (tx) => evaluateRamp(tx));
    } catch (error) {
      log.error({ err: error, orgId }, 'email ramp not evaluated');
    }
  });
};

/** Measures every ramp every `evaluateMinutes`. */
export const rampSchedule = defineSchedule({
  queue: 'email.ramp',
  cron: `*/${RAMP_RULES.evaluateMinutes} * * * *`,
  run: evaluateRamps,
});
