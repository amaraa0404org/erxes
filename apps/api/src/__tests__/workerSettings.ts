import { resolve } from 'node:path';
import { experimental_readRawConfig } from 'wrangler';
import { config } from '~/config';
import { testDatabaseUrl } from './db';
import { RUNTIME_PASSWORD, TEST_RUNTIME_ROLE } from './globalSetup';
import { HR_SECRET } from './plugin';

export const API = resolve(import.meta.dirname, '../..');

/** What a test changes in the settings of the Workers it starts. */
export interface Settings {
  /** Over the settings core's Worker has here. */
  vars?: Record<string, string>;
  /** How many deploys the test makes, the first one too: each is a Worker of its own. */
  deploys?: number;
  /** Those of them whose agents can't start. */
  broken?: number[];
  /** Those of them whose settings core refuses: neither its requests nor its jobs can start. */
  refused?: number[];
  /** Over the settings the doorbell's Worker has here. */
  doorbellVars?: Record<string, string>;
  /** Without it requests reach Postgres as the doorbell does. */
  hasHyperdrive?: boolean;
  /** The gateway `erxes-discord` connects bots to: without one that Worker isn't there. */
  discordGateway?: () => string;
}

const settingsOf = (file: string) =>
  experimental_readRawConfig({ config: resolve(API, file) }).rawConfig;

const entry = (name: string) => resolve(import.meta.dirname, `${name}.entry.ts`);

const indexes = (length: number) => Array.from({ length }, (_, index) => index);

/** The test's database as Hyperdrive logs in to it: as the runtime role itself. */
export const hyperdriveTo = (role: string, password: string) => {
  const database = new URL(testDatabaseUrl());

  database.username = role;
  database.password = password;

  return [{ binding: 'HYPERDRIVE', id: 'test', localConnectionString: database.href }];
};

/** The name of core's Worker, of each deploy. */
export const nameOf = (deploy: number) => (deploy ? `erxes-core-${deploy}` : 'erxes-core');

/** A class of core's Worker, of each deploy but `here`, whose Worker this is for. */
const objectsOf = (name: string, className: string, deploys: number, here?: number) =>
  indexes(deploys).map((index) => ({
    name: `${name}_${index}`,
    class_name: className,
    ...(index === here ? {} : { script_name: nameOf(index) }),
  }));

/** The settings core's Worker deploys with, on the test's entry and database. */
const coreWorker = (
  deploy: number,
  modelUrl: string,
  { vars, deploys = 1, broken = [], refused = [], hasHyperdrive = true }: Settings,
) => {
  const { vpc_services: _tunnel, hyperdrive: _production, ...raw } = settingsOf('wrangler.jsonc');

  return {
    ...raw,
    name: nameOf(deploy),
    main: entry('worker'),
    durable_objects: {
      bindings: [
        ...(raw.durable_objects?.bindings ?? []),
        ...objectsOf('CORE', 'Core', deploys, deploy),
        ...objectsOf('AGENT', 'Agent', deploys, deploy),
      ],
    },
    ...(hasHyperdrive ? { hyperdrive: hyperdriveTo(TEST_RUNTIME_ROLE, RUNTIME_PASSWORD) } : {}),
    vars: {
      ...raw.vars,
      TEST_DEPLOY: String(deploy),
      TEST_BROKEN: String(broken.includes(deploy)),
      DATA_URL: testDatabaseUrl(),
      DATA_ROLE: TEST_RUNTIME_ROLE,
      CORE_JWT_SECRET: config.auth.jwtSecret,
      CORE_SIGNING_KEY: refused.includes(deploy) ? 'no key' : (config.auth.signingKey ?? ''),
      CORE_PLUGIN_KEYS: `hr:${HR_SECRET}`,
      ASSISTANT_KIMI_URL: modelUrl,
      LOG_LEVEL: 'silent',
      // One installation's settings: at many workspaces the assistant is each person's own.
      CORE_MULTI_ORG: 'false',
      CORE_ACCOUNT_REGISTRATION: 'false',
      APP_URLS_RETIRED: '',
      ...vars,
    },
  };
};

interface Service {
  binding: string;
  service: string;
  entrypoint?: string;
}

/** Core's Worker as the settings bind it, of each deploy. */
const ofEachDeploy = (services: Service[], deploys: number) =>
  services.flatMap((service) =>
    indexes(deploys).map((index) => ({
      ...service,
      binding: `${service.binding}_${index}`,
      service: nameOf(index),
    })),
  );

/** The settings the doorbell's Worker deploys with, on the test's entry and database. */
const doorbellWorker = ({ deploys = 1, doorbellVars }: Settings) => {
  const { vpc_services: _tunnel, ...raw } = settingsOf('wrangler.doorbell.jsonc');

  return {
    ...raw,
    main: entry('doorbell'),
    durable_objects: {
      bindings: [...(raw.durable_objects?.bindings ?? []), ...objectsOf('AGENT', 'Agent', deploys)],
    },
    services: ofEachDeploy(raw.services ?? [], deploys),
    vars: {
      ...raw.vars,
      DATA_URL: testDatabaseUrl(),
      DATA_ROLE: TEST_RUNTIME_ROLE,
      ...doorbellVars,
    },
  };
};

/** The settings the Worker of Discord's connections deploys with, on the test's entry and gateway. */
const discordWorker = (deploys: number, gateway: string) => {
  const raw = settingsOf('wrangler.discord.jsonc');

  return {
    ...raw,
    main: entry('discord'),
    services: ofEachDeploy(raw.services ?? [], deploys),
    vars: { ...raw.vars, DISCORD_GATEWAY_URL: gateway },
  };
};

/** Web's Worker, bound to core's of each deploy. */
const frontWorker = (deploys: number, others: string[]) => ({
  name: 'front',
  main: entry('workerFront'),
  compatibility_date: settingsOf('wrangler.jsonc').compatibility_date,
  vars: { TEST_DEPLOYS: String(deploys) },
  services: [
    ...indexes(deploys).map((index) => ({ binding: `DEPLOY_${index}`, service: nameOf(index) })),
    ...others.map((name) => ({ binding: name.toUpperCase(), service: `erxes-${name}` })),
  ],
});

/** The Workers of a test, web's first. */
export const workersOf = (settings: Settings, modelUrl: string) => {
  const { deploys = 1, discordGateway } = settings;
  const discord = discordGateway ? [discordWorker(deploys, discordGateway())] : [];

  return [
    frontWorker(deploys, ['doorbell', 'live', ...(discordGateway ? ['discord'] : [])]),
    ...indexes(deploys).map((index) => coreWorker(index, modelUrl, settings)),
    doorbellWorker(settings),
    { ...settingsOf('wrangler.live.jsonc'), main: entry('live') },
    ...discord,
  ];
};
