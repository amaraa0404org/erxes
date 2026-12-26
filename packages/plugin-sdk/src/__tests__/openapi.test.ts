import { oc } from '@orpc/contract';
import { OpenAPIGenerator } from '@orpc/openapi';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { pluginOpenApi } from '../openapi';

const generate = vi.spyOn(OpenAPIGenerator.prototype, 'generate');

const memberDoc = () =>
  pluginOpenApi(
    { list: oc },
    {
      plugin: 'hr',
      audience: 'member',
      title: 'HR',
      version: '1.0.0',
      server: 'https://hr.example.com/api',
      prefix: '/v1',
    },
  );

afterEach(() => generate.mockClear());

it('makes a document when it is first asked for, and once', async () => {
  const doc = memberDoc();

  expect(generate).not.toHaveBeenCalled();

  expect(Object.keys((await doc).paths ?? {})).toEqual(['/v1/list']);
  expect(await doc).toBe(await doc);
  expect(generate).toHaveBeenCalledOnce();
});

it('tries again after it failed', async () => {
  const doc = memberDoc();

  generate.mockRejectedValueOnce(new Error('no memory'));

  await expect(doc).rejects.toThrow('no memory');
  expect((await doc).info.title).toBe('HR');
});
