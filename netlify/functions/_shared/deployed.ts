/**
 * True on the live Netlify site. Netlify gives every deployed function a
 * SITE_ID; local dev and tests have none. Used to pick SAFE defaults when a
 * protection was never configured, so forgetting a setting is not the same as
 * switching the protection off.
 */
export const isDeployed = (): boolean => Boolean((process.env.SITE_ID || '').trim());
