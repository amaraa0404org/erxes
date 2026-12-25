import type { ServerPage } from '@erxes/core-contract';
import { IconServer2 } from '@tabler/icons-react';

export const serverPageIcon = IconServer2;

/** The page's name in the reader's language; English for any but Mongolian. */
export const serverPageTitle = ({ title }: ServerPage, language: string) =>
  language === 'mn' ? title.mn : title.en;
