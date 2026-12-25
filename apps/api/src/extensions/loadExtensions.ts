import type { Extension, ExtensionModule } from '@erxes/extension';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { extensionTools } from './tools';

const NamedExtension = z.custom<Extension>(
  (value) => z.object({ name: z.string().min(1) }).safeParse(value).success,
);

const Factory = z.custom<Extract<ExtensionModule, (...tools: never[]) => unknown>>(
  (value) => typeof value === 'function',
);

const Module = z.object({ extension: z.union([Factory, NamedExtension]) });

/** The extension a module exports; `from` names it when it exports none. */
export const extensionOf = async (from: string, exported: unknown) => {
  const given = Module.safeParse(exported).data?.extension;

  const made = NamedExtension.safeParse(
    typeof given === 'function' ? await given(extensionTools) : given,
  );

  if (!made.success) {
    throw new Error(`${from}: export "extension", an object with a name`);
  }

  return made.data;
};

const loadExtension = async (file: string) =>
  extensionOf(file, await import(pathToFileURL(resolve(file)).href));

/** The extensions `ERXES_EXTENSIONS` names: JavaScript or TypeScript files beside the server, in order. */
export const loadExtensions = (files: string[]) => Promise.all(files.map(loadExtension));
