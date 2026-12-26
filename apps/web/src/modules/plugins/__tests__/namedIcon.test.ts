import { expect, it } from 'vite-plus/test';
import { iconFile } from '../namedIcon';

it('finds an icon’s file by its own name and by its component’s', () => {
  expect(
    ['map-2', 'IconMap2', 'IconBuildingSkyscraper', 'IconAB2', 'Icon3dCubeSphere'].map(iconFile),
  ).toEqual(['map-2', 'map-2', 'building-skyscraper', 'a-b-2', '3d-cube-sphere']);
});
