type BrandWordmarkProps = {
  className?: string
  trademarkClassName?: string
  trademarkColor?: string
}

export function BrandWordmark({ className = "", trademarkClassName = "", trademarkColor = "#5e51a8" }: BrandWordmarkProps) {
  return (
    <span className={className}>
      WeCollably
      <sup
        aria-hidden="true"
        style={{ color: trademarkColor, WebkitTextFillColor: trademarkColor }}
        className={"ml-[0.04em] align-super text-[0.52em] font-semibold leading-none " + trademarkClassName}
      >™</sup>
    </span>
  )
}

type BrandLogoMarkProps = {
  imageClassName: string
  className?: string
  trademarkClassName?: string
  src?: string
  alt?: string
}

export function BrandLogoMark({ imageClassName, className = "", trademarkClassName = "", src = "/wecollably.svg", alt = "" }: BrandLogoMarkProps) {
  return (
    <span className={"relative inline-flex shrink-0 " + className}>
      <img src={src} alt={alt} draggable={false} className={"block " + imageClassName} />
      <sup aria-hidden="true" className={"pointer-events-none absolute -right-0.5 -top-0.5 z-10 text-[8px] font-bold leading-none " + trademarkClassName}>™</sup>
    </span>
  )
}
