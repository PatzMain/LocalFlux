import * as React from "react";

export type SvgProps = React.SVGProps<SVGSVGElement>;

/**
 * Official YouTube Vector Brand Icon (Simple Icons standard)
 */
export const YouTubeIcon: React.FC<SvgProps> = ({ className, ...props }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    role="img"
    aria-label="YouTube"
    className={className}
    {...props}
  >
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  </svg>
);

/**
 * Official Spotify Vector Brand Icon (Simple Icons standard)
 */
export const SpotifyIcon: React.FC<SvgProps> = ({ className, ...props }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    role="img"
    aria-label="Spotify"
    className={className}
    {...props}
  >
    <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.485 17.307a.754.754 0 0 1-1.036.25c-2.836-1.733-6.406-2.125-10.61-1.164a.753.753 0 1 1-.336-1.468c4.604-1.05 8.56-.607 11.732 1.346.36.22.47.69.25 1.036zm1.464-3.26a.944.944 0 0 1-1.298.311c-3.246-1.996-8.196-2.573-12.037-1.408a.945.945 0 0 1-.555-1.805c4.385-1.332 9.845-.69 13.579 1.605a.944.944 0 0 1 .311 1.297zm.126-3.393c-3.892-2.311-10.315-2.525-14.032-1.396a1.134 1.134 0 0 1-.665-2.169c4.27-1.306 11.353-1.056 15.808 1.587a1.133 1.133 0 0 1-1.111 1.978z" />
  </svg>
);

/**
 * Direct / Global Web Media Icon
 */
export const DirectMediaIcon: React.FC<SvgProps> = ({ className, ...props }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    role="img"
    aria-label="Direct Media"
    className={className}
    {...props}
  >
    <circle cx="12" cy="12" r="10" />
    <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
    <path d="M2 12h20" />
  </svg>
);
