import type { CSSProperties } from "react"

const logoMask: CSSProperties = {
  maskImage: "url('/wecollably.svg')",
  maskRepeat: "no-repeat",
  maskPosition: "center",
  maskSize: "contain",
  WebkitMaskImage: "url('/wecollably.svg')",
  WebkitMaskRepeat: "no-repeat",
  WebkitMaskPosition: "center",
  WebkitMaskSize: "contain",
}

export default function BrandLoadingLogo({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`wecollably-loader-mark ${className}`} style={logoMask}>
    <span className="wecollably-loader-gradient" />
  </span>
}
