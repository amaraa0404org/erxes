// @vitest-environment happy-dom
import { createElement } from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vite-plus/test';
import { WorkspacesContext } from '~/modules/workspaces/workspaces';
import { MainOnboarding } from '../MainOnboarding';
import {
  button,
  callsTo,
  click,
  heading,
  landed,
  render,
  reset,
  setUp,
  stepNames,
  unmount,
} from './onboardingHarness';
import { stubbed } from './sessionStub';

vi.mock('~/modules/auth/session', async () => (await import('./sessionStub')).sessionModule);

const ACCOUNT = {
  personal: true,
  billingEnabled: false,
  homeOrgId: 'o1',
  organizations: [],
  current: null,
};

const renderWithAccount = () =>
  render(createElement(WorkspacesContext, { value: ACCOUNT }, createElement(MainOnboarding)));

beforeAll(setUp);

beforeEach(() => {
  reset();
  // A member made from an account has no password of its own.
  stubbed.hasPassword = false;
});

afterEach(() => {
  stubbed.role = 'owner';
  stubbed.hasPassword = true;
  unmount();
});

it('asks the owner of a new workspace about the workspace only, not what their account has', async () => {
  await renderWithAccount();

  await vi.waitFor(() => expect(heading()).toBe('What kind of business is Acme?'));
  expect(stepNames()).toEqual(['Business', 'Goal', 'Team']);
  expect(button('Back')).toBeUndefined();

  await click('Skip');
  await vi.waitFor(() => expect(heading()).toBe('What do you want to do first?'));
  await click('Back');
  await vi.waitFor(() => expect(heading()).toBe('What kind of business is Acme?'));
});

it('lets someone who joined a team straight in', async () => {
  stubbed.role = 'member';

  await renderWithAccount();

  await vi.waitFor(() => expect(landed()).toBe('/'));
  expect(callsTo('/auth/onboarded')).toEqual([]);
});
