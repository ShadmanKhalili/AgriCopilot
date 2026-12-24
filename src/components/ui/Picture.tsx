import React from 'react';

/**
 * The picture of a service or of a choice, so it can be found without reading.
 * One picture per thing, the same everywhere it appears. The files are in
 * `public/pictures/`, named by tab id (or `cost-<category>`), and are saved for
 * offline use with the rest of the app.
 */
export default function Picture({ name, className = 'w-12 h-12' }: { name: string; className?: string }) {
  return <img src={`/pictures/${name}.svg`} alt="" draggable={false} className={`shrink-0 ${className}`} />;
}
