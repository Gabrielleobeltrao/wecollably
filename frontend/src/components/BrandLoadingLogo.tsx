import type { CSSProperties } from "react"

const logoMask: CSSProperties = {
  // Use the transparent PNG as the mask so the shine clips reliably in Safari too.
  maskImage: "url('/wecollably.png')",
  maskRepeat: "no-repeat",
  maskPosition: "center",
  maskSize: "contain",
  WebkitMaskImage: "url('/wecollably.png')",
  WebkitMaskRepeat: "no-repeat",
  WebkitMaskPosition: "center",
  WebkitMaskSize: "contain",
}

export default function BrandLoadingLogo({ className = "" }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`wecollably-loader-mark relative ${className}`}>
      <img src="/wecollably.svg" alt="" draggable={false} className="wecollably-loader-logo" />
      <span className="wecollably-loader-shine" style={logoMask}>
        <span className="wecollably-loader-shine-band" />
      </span>
      <sup className="pointer-events-none absolute -right-1 -top-1 z-10 text-[8px] font-bold leading-none text-[#2f2b54]">™</sup>
    </span>
  )
}
