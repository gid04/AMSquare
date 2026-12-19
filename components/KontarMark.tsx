import React from 'react';

// Kontar's logomark, drawn in the current text colour. Marks businesses that are linked to Kontar.
export const KontarMark: React.FC<{ className?: string; title?: string }> = ({ className = 'w-3 h-3', title }) => (
  <svg viewBox="0 0 180.02 282.3" className={className} fill="currentColor" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
    {title && <title>{title}</title>}
    <path d="M147.37,162.39c-.99-3.41-4.12-5.76-7.67-5.76h-47.12c-5.32,0-9.15,5.1-7.67,10.21l31.8,109.7c.99,3.41,4.12,5.76,7.67,5.76h47.12c5.32,0,9.15-5.1,7.67-10.21l-31.8-109.7ZM126.59,271.37l-30.09-103.81h40.99l30.09,103.81h-40.99Z" />
    <path d="M7.77,156.63h39.11c4.29,0,7.77,3.48,7.77,7.77v20.9c0,4.29-3.48,7.77-7.77,7.77H7.77c-4.29,0-7.77-3.48-7.77-7.77v-20.89c0-4.29,3.48-7.77,7.77-7.77Z" />
    <rect y="200.34" width="72.68" height="36.43" rx="8.61" ry="8.61" />
    <rect y="244.05" width="89.24" height="38.25" rx="8.71" ry="8.71" />
    <path d="M172.61,0h-54.04c-3.34,0-6.26,2.23-7.14,5.45l-29.47,107.47V7.24c0-4-3.24-7.24-7.24-7.24H6.64C2.97,0,0,2.97,0,6.64v130.6c0,3.67,2.97,6.64,6.64,6.64h133.3c3.39,0,6.35-2.3,7.18-5.59L179.79,9.23c1.19-4.68-2.35-9.23-7.18-9.23ZM71.03,132.95h-24.66V10.93h24.66v122.03Z" />
  </svg>
);
