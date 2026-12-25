const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Whether this could be an email: core has the last word. */
export const isEmail = (value: string) => EMAIL.test(value.trim());
