import { oc } from '@orpc/contract';
import { z } from 'zod';
import { COMMON_ERRORS, ERRORS } from './errors';

/** Names the organisation where the address doesn't. */
export const Subdomain = z.string().trim().max(63).optional();

/**
 * Names the organisation by its id, which never changes (CORE_MULTI_ORG, where one address serves
 * every organisation). 409 NOT_ENABLED without it.
 */
export const OrganizationId = z.string().trim().min(1).max(64).optional();

const {
  ALREADY_ENABLED,
  BEYOND_OWN_PERMISSIONS,
  BUILTIN_ROLE,
  CHALLENGE_EXPIRED,
  CROSS_SITE,
  FIXED_ROLE,
  INVALID_CREDENTIALS,
  INVALID_LINK,
  LIMIT_EXCEEDED,
  NOT_ENABLED,
  NOT_INVITED,
  NOT_SET_UP,
  ORGANIZATION_REQUIRED,
  OWNER_ONLY,
  OWNER_ONLY_PERMISSION,
  ROLE_IN_USE,
  ROLE_NOT_FOUND,
  SAME_PASSWORD,
  SETUP_DISABLED,
  SETUP_DONE,
  TOO_MANY_ATTEMPTS,
  UNKNOWN_PERMISSION,
  WRONG_CODE,
  WRONG_PASSWORD,
} = ERRORS;

/** What the auth procedures answer with besides the common errors. */
export const base = oc.errors({
  ...COMMON_ERRORS,
  ALREADY_ENABLED,
  BEYOND_OWN_PERMISSIONS,
  BUILTIN_ROLE,
  CHALLENGE_EXPIRED,
  CROSS_SITE,
  FIXED_ROLE,
  INVALID_CREDENTIALS,
  INVALID_LINK,
  LIMIT_EXCEEDED,
  NOT_ENABLED,
  NOT_INVITED,
  NOT_SET_UP,
  ORGANIZATION_REQUIRED,
  OWNER_ONLY,
  OWNER_ONLY_PERMISSION,
  ROLE_IN_USE,
  ROLE_NOT_FOUND,
  SAME_PASSWORD,
  SETUP_DISABLED,
  SETUP_DONE,
  TOO_MANY_ATTEMPTS,
  UNKNOWN_PERMISSION,
  WRONG_CODE,
  WRONG_PASSWORD,
});
