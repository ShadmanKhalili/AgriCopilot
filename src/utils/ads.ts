/**
 * Google AdSense, loaded only after the app itself is up, so it never competes
 * with the first screen on a slow connection. Live site only. Set
 * `VITE_ENABLE_ADS=false` in Netlify (and redeploy) to leave it out.
 */
const AD_SCRIPT = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8691248886116699';
const WAIT_MS = 4000;

export const adsEnabled = (env: { PROD?: boolean; VITE_ENABLE_ADS?: string }): boolean =>
  env.PROD === true && String(env.VITE_ENABLE_ADS ?? '').trim().toLowerCase() !== 'false';

export const loadAdsWhenIdle = (): void => {
  if (!adsEnabled({ PROD: import.meta.env.PROD, VITE_ENABLE_ADS: import.meta.env.VITE_ENABLE_ADS })) return;
  const add = () =>
    setTimeout(() => {
      const script = document.createElement('script');
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.src = AD_SCRIPT;
      document.head.appendChild(script);
    }, WAIT_MS);
  if (document.readyState === 'complete') add();
  else window.addEventListener('load', add, { once: true });
};
