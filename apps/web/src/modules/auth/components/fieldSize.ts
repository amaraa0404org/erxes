import { createContext, useContext } from 'react';

/** How tall a form's fields and button are: `xl` on a page with that one form, such as sign-in. */
export const FieldSizeContext = createContext<'default' | 'xl'>('default');

export const useFieldSize = () => useContext(FieldSizeContext);
