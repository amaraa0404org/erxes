// @vitest-environment happy-dom
import { act } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vite-plus/test';
import { setupDomRender } from '../../../lib/render-in-dom';
import { PageTabs } from './PageTabs';

const render = setupDomRender();

/** The test app's addresses, as an app keeps its own. */
const paths = { posts: '/posts', tags: '/posts/tags' };

const Tabs = () => {
  const { pathname } = useLocation();

  return (
    <PageTabs
      label="Blog"
      tabs={[
        { name: 'Posts', to: paths.posts, active: pathname === paths.posts },
        { name: 'Tags', to: paths.tags, active: pathname === paths.tags },
      ]}
    />
  );
};

describe('PageTabs', () => {
  it('links each page and marks the open one', () => {
    const container = render(
      <MemoryRouter initialEntries={[paths.posts]}>
        <Tabs />
      </MemoryRouter>,
    );

    const tabs = [...container.querySelectorAll('nav[aria-label="Blog"] a')];
    const open = () => tabs.filter((tab) => tab.getAttribute('aria-current') === 'page');

    expect(tabs.map((tab) => tab.getAttribute('href'))).toEqual([paths.posts, paths.tags]);
    expect(open().map((tab) => tab.textContent)).toEqual(['Posts']);

    act(() => {
      tabs[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(open().map((tab) => tab.textContent)).toEqual(['Tags']);
  });
});
