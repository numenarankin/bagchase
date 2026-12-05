import type { SVGProps } from "react";

export function TieLogo({
  strokeWidth = 1.85,
  ...props
}: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M9 2h6l-1.2 4.5h-3.6L9 2Z" />
      <path d="M10.2 6.5 8 17.2 12 22l4-4.8-2.2-10.7" />
    </svg>
  );
}
