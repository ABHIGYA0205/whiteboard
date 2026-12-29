import type { CSSProperties } from "react";

type CanvasFlowLogoProps = {
  size?: number;
  className?: string;
  style?: CSSProperties;
};

/** A C for Canvas, drawn by a live cursor. Keep it in step with public/icon.svg. */
export function CanvasFlowLogo({ size = 32, className, style }: CanvasFlowLogoProps) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} aria-hidden="true"
      style={{ display: "inline-block", verticalAlign: "middle", flexShrink: 0, ...style }}>
      <rect width="64" height="64" rx="17" fill="#6431f5" />
      <path d="M40.2 19.8A16.5 16.5 0 1 0 31.4 47.7" fill="none" stroke="#fff" strokeWidth="8.4" strokeLinecap="round" />
      <path d="M34 30.5L54 38.3L45.4 42.6L41.2 51.2Z" fill="#ffd93b" stroke="#ffd93b" strokeWidth="4" strokeLinejoin="round" />
    </svg>
  );
}
