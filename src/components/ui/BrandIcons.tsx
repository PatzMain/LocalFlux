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
 * Official Twitter / X Vector Brand Icon (Simple Icons standard)
 */
export const TwitterXIcon: React.FC<SvgProps> = ({ className, ...props }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    role="img"
    aria-label="Twitter / X"
    className={className}
    {...props}
  >
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

/**
 * Official TikTok Vector Brand Icon (Simple Icons standard)
 */
export const TikTokIcon: React.FC<SvgProps> = ({ className, ...props }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    role="img"
    aria-label="TikTok"
    className={className}
    {...props}
  >
    <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.64 1.82 2.89 3.5 2.75 1.57-.04 2.95-1.17 3.24-2.71.13-.67.14-1.36.14-2.04.02-4.99.01-9.98.01-14.97z" />
  </svg>
);

/**
 * Official Twitch Vector Brand Icon (Simple Icons standard)
 */
export const TwitchIcon: React.FC<SvgProps> = ({ className, ...props }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    role="img"
    aria-label="Twitch"
    className={className}
    {...props}
  >
    <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z" />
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

