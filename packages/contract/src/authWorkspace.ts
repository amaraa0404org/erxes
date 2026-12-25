import { z } from 'zod';
import { base, OrganizationId, Subdomain } from './authBase';
import { PluginName } from './values';

/** An app's way into a workspace: a plugin's employee API, by its OpenAPI document. */
const EmployeeApi = z.object({
  plugin: PluginName,
  /** The document's address; its `servers` name where the API answers. */
  docs: z.url(),
});

export const workspaceContract = {
  workspace: base
    .route({
      method: 'GET',
      path: '/auth/workspace',
      summary: 'Find a workspace for an employee app',
      description:
        "The organisation sign-in finds (`organizationId` under CORE_MULTI_ORG, `subdomain`, else without CORE_MULTI_ORG the address or DEFAULT_SUBDOMAIN, else a self-hosted server's only one) and its running plugins' employee APIs, so an employee app signs in there. 404 NOT_FOUND when that names none",
    })
    .input(z.object({ subdomain: Subdomain, organizationId: OrganizationId }))
    .output(
      z.object({
        organization: z.object({ id: z.string(), name: z.string() }),
        employeeApis: z.array(EmployeeApi),
      }),
    ),
};
