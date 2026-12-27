import { LicenseBanner } from '~/modules/license/LicenseBanner';
import { PlanBanner } from '~/modules/plan/PlanBanner';
import { SupportBanner } from '~/modules/plan/SupportBanner';

/** The lines above every page, each there only when it has something to say. */
export const Banners = () => (
  <>
    <PlanBanner />
    <LicenseBanner />
    <SupportBanner />
  </>
);
